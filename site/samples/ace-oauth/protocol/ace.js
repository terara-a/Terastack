import {bytes,b64,unb64,keyPair,publicCose,importCose,issueCwt,verifyCwt,tokenHash,encodeKey,decodeKey,sign,verify,proofBytes} from './cwt.js';
import {ObserveRegistry,WATER_PATH,waterStatus,parseObserveResponse} from './observe.js';
const clock=()=>Math.floor(Date.now()/1000);
const paths=['/light','/water','/feeder'];
const vendorScopes=['water:read','water:read water:refill'];
const scopes=['read','read write',...vendorScopes];
const denied=(code,message)=>({code,message});
export class AuthorizationServer {
  #signing; #devices=new Map(); #tokens=new Map(); #revoked=new Set(); #maintenance=new Map();
  online=true;
  constructor(signing,{now=clock,issuer='terastack-as',audience='virtual-home'}={}) {
    this.#signing=signing; this.now=now; this.issuer=issuer; this.audience=audience;
  }
  get verificationKey(){return this.#signing.publicKey}
  async register(id,key,role='owner') {
    if(!['owner','vendor'].includes(role))throw Error('Invalid role');
    if (!this.online) throw Error('AS offline');
    if (this.#devices.has(id)) throw Error('Device already registered');
    const cose=decodeKey(key); await importCose(cose);
    if (!this.online || this.#devices.has(id)) throw Error('AS offline or already registered');
    this.#devices.set(id,{key:cose,active:true,role});
  }
  async issue(id,scope,ttl=300) {
    if(this.#devices.get(id)?.role!=='owner'||!['read','read write'].includes(scope))throw Error('Owner grant required; vendor needs approval');
    return this.#issue(id,scope,ttl);
  }
  async #issue(id,scope,ttl,deadline=Infinity) {
    if (!this.online) throw Error('AS offline');
    const device=this.#devices.get(id);
    if (!device?.active) throw Error('Device disabled or not registered');
    if (!scopes.includes(scope) || !Number.isInteger(ttl) || ttl<1 || ttl>300) throw Error('Invalid scope or TTL');
    const exp=Math.min(this.now()+ttl,deadline);
    if(exp<=this.now())throw Error('Grant expired');
    const token=await issueCwt(this.#signing.privateKey,new Map([
      [1,this.issuer],[2,id],[3,this.audience],[4,exp],[6,this.now()],[7,bytes(16)],
      [8,new Map([[1,device.key]])],[9,scope]
    ]));
    const hash=await tokenHash(token);
    // Re-check after asynchronous crypto: revocation must not race issuance.
    if (!this.online || !device.active || exp<=this.now()) throw Error('Device disabled, expired or AS offline');
    this.#tokens.set(hash,{id,exp});
    return {access_token:token,expires_in:exp-this.now(),scope,token_hash:hash};
  }

  #require(id,role){
    if(!this.online)throw Error('AS offline');
    const d=this.#devices.get(id);if(!d?.active||d.role!==role)throw Error('Role not authorized');
  }
  #expire(){
    for(const r of this.#maintenance.values())if(['pending','approved','issued'].includes(r.status)&&r.expires<=this.now())r.status='expired';
  }
  requestMaintenance(id,scope,ttl){
    this.#require(id,'vendor');this.#expire();
    if(!['read write',...vendorScopes].includes(scope)||![10,60,300].includes(ttl))throw Error('Invalid maintenance request');
    if([...this.#maintenance.values()].some(r=>r.vendor===id&&['pending','approved','issuing'].includes(r.status)))throw Error('Request already active');
    if(this.#maintenance.size>=128)throw Error('Too many maintenance requests; reset lab');
    const requestId=b64(bytes(16)),binding=b64(bytes(4));
    // The AS, not the caller, caps the requested permission to water-only.
    const allowed=scope==='read write'?'water:read water:refill':scope;
    const r={id:requestId,vendor:id,requested:scope,allowed,ttl,binding,audience:this.audience,status:'pending',expires:this.now()+120};
    this.#maintenance.set(requestId,r);return {code:'2.01',...r};
  }
  listMaintenance(id) {
    this.#require(id,'owner');this.#expire();
    return {code:'2.05',requests:[...this.#maintenance.values()].map(r=>({...r}))};
  }
  decideMaintenance(id,requestId,approve,scope,ttl){
    this.#require(id,'owner');this.#expire();
    const r=this.#maintenance.get(requestId);
    if(!r||r.status!=='pending'||!this.#devices.get(r.vendor)?.active)throw Error('Request no longer pending');
    if(approve===false){r.status='denied';return {code:'2.04',status:r.status}}
    if(approve!==true||!vendorScopes.includes(scope)||!scope.split(' ').every(s=>r.allowed.split(' ').includes(s))||
       ![10,60,300].includes(ttl)||ttl>r.ttl)throw Error('Approval exceeds requested policy');
    r.scope=scope;r.ttl=ttl;r.status='approved';r.expires=this.now()+ttl;
    return {code:'2.04',status:r.status};
  }
  async pollMaintenance(id,requestId){
    this.#require(id,'vendor');this.#expire();
    const r=this.#maintenance.get(requestId);
    if(!r||r.vendor!==id)throw Error('Unknown maintenance request');
    if(r.status!=='approved')return {code:'2.05',status:r.status};
    r.status='issuing'; // one-time, including concurrent polls
    try{
      const grant=await this.#issue(id,r.scope,r.ttl,r.expires);
      if(r.status!=='issuing'){this.#revoked.add(grant.token_hash);throw Error('Grant revoked')}
      r.status='issued';r.tokenHash=grant.token_hash;return {code:'2.05',status:'issued',...grant};
    }catch(e){if(r.status!=='revoked')r.status='expired';throw e}
  }
  revokeMaintenance(id,requestId){
    this.#require(id,'owner');this.#expire();const r=this.#maintenance.get(requestId);
    if(!r||!['pending','approved','issuing','issued'].includes(r.status))throw Error('No active request');
    if(r.tokenHash)this.#revoked.add(r.tokenHash);r.status='revoked';return {code:'2.04',status:r.status};
  }
  revokeDevice(id) {
    if (!this.online) throw Error('AS offline');
    const device=this.#devices.get(id);
    if (!device) throw Error('Unknown device');
    device.active=false;
    for(const r of this.#maintenance.values())if(r.vendor===id&&['pending','approved','issued','issuing'].includes(r.status))r.status='revoked';
    for (const [hash,t] of this.#tokens) if(t.id===id && t.exp>this.now()) this.#revoked.add(hash);
  }
  fullSet() {
    if (!this.online) throw Error('AS offline');
    for(const [hash,t] of this.#tokens) if(t.exp<=this.now()){this.#tokens.delete(hash);this.#revoked.delete(hash)}
    return [...this.#revoked];
  }
  devices(){return [...this.#devices].map(([id,d])=>({id,active:d.active,role:d.role}))}
}
export class ResourceServer {
  #key; #tokens=new Map(); #revoked=new Set(); #challenges=new Map();
  state={light:false,water:2.4,food:300,feedings:0};
  syncCount=0;
  constructor(key,{now=clock,issuer='terastack-as',audience='virtual-home'}={}) {
    this.#key=key;this.now=now;this.issuer=issuer;this.audience=audience;
    this.observers=new ObserveRegistry({now,authorized:hash=>!!this.#valid(hash),status:()=>waterStatus(this.state.water)});
  }
  get revokedCount(){return this.#revoked.size}
  // Full-set snapshot from a trusted AS link. Retain learned hashes for the lab session.
  sync(fullSet) {
    if (!Array.isArray(fullSet) || fullSet.some(h=>{try{return unb64(h).length!==33||unb64(h)[0]!==1}catch{return true}})) throw Error('Invalid TRL');
    for(const h of fullSet){this.#revoked.add(h);this.#tokens.delete(h)}
    for(const [n,c] of this.#challenges) if(this.#revoked.has(c.hash))this.#challenges.delete(n);
    this.syncCount++;
    this.observers.update();
  }
  async accept(token) {
    try {
      const hash=await tokenHash(token), c=await verifyCwt(this.#key,token);
      if(c.get(1)!==this.issuer || c.get(3)!==this.audience || typeof c.get(2)!=='string' ||
          !Number.isSafeInteger(c.get(4)) || c.get(4)<=this.now() ||
          !scopes.includes(c.get(9)) || this.#revoked.has(hash)) throw Error('Claims invalid, expired or revoked');
      const cnf=c.get(8);
      const key=await importCose(cnf instanceof Map?cnf.get(1):null);
      if(this.#revoked.has(hash)||c.get(4)<=this.now())throw Error('Expired or revoked');
      this.#tokens.set(hash,{key,exp:c.get(4),scope:c.get(9)});
      return {code:'2.01',message:'CWT verified locally',hash};
    }catch{return denied('4.01','Invalid, expired or revoked CWT')}
  }
  #valid(hash) {
    const t=this.#tokens.get(hash);
    if(!t || this.#revoked.has(hash) || t.exp<=this.now()) {this.#tokens.delete(hash);return null}
    return t;
  }
  challenge(hash) {
    if(!this.#valid(hash))return denied('4.01','Token missing, expired or revoked');
    for(const [n,c] of this.#challenges)if(c.until<=this.now())this.#challenges.delete(n);
    if(this.#challenges.size>=128)return denied('5.03','Too many pending challenges');
    const nonce=b64(bytes(24)); this.#challenges.set(nonce,{hash,until:this.now()+30});
    return {code:'2.05',nonce};
  }
  setWater(water) {
    if(!Number.isFinite(water)||water<0||water>3.5)throw Error('Invalid water amount');
    const changed=this.state.water!==water;this.state.water=water;this.observers.update(changed);
  }
  async request({hash,nonce,method,path,value,proof},context={}) {
    const t=this.#valid(hash);
    if(!t)return denied('4.01','Token missing, expired or revoked');
    const challenge=this.#challenges.get(nonce);
    if(!challenge || challenge.hash!==hash || challenge.until<=this.now())return denied('4.01','Invalid or replayed challenge');
    this.#challenges.delete(nonce);
    try {
      if (!await verify(t.key,unb64(proof),proofBytes(hash,nonce,method,path,value)))throw Error();
    }catch{return denied('4.01','Proof of possession failed')}
    if(!this.#valid(hash))return denied('4.01','Token expired or revoked');
    if(vendorScopes.includes(t.scope)){
      const allowedRead=method==='GET'&&[WATER_PATH,'/water'].includes(path);
      const allowedWrite=method==='PUT'&&path==='/water'&&value==='refill'&&t.scope.includes('water:refill');
      if(!allowedRead&&!allowedWrite)return denied('4.03','Maintenance scope restricted to water');
      if(method==='GET'&&path==='/water')return {code:'2.05',state:waterStatus(this.state.water)};
      if(allowedWrite){this.setWater(3.5);return {code:'2.04',state:waterStatus(this.state.water)}}
    }
    if(path===WATER_PATH && method==='GET'){
      try {
        const packet=this.observers.handle({peer:context.peer,send:context.send,hash,packet:value});
        return {code:parseObserveResponse(packet).code,packet};
      }catch{return denied('4.00','Invalid Observe request')}
    }
    if(!paths.includes(path))return denied('4.04','Unknown resource');
    if(method==='GET')return {code:'2.05',state:{...this.state}};
    if(method!=='PUT'||t.scope!=='read write')return denied('4.03','Insufficient scope');
    if(path==='/light' && typeof value==='boolean')this.state.light=value;
    else if(path==='/water' && value==='refill')this.setWater(3.5);
    else if(path==='/feeder' && value==='feed' && this.state.food>=10){this.state.food-=10;this.state.feedings++}
    else return denied('4.00','Invalid operation');
    return {code:'2.04',state:{...this.state}};
  }
}
export class AceClient {
  #keys;
  constructor(keys,call){this.#keys=keys;this.call=call}
  async publicKey(){return encodeKey(await publicCose(this.#keys.publicKey))}
  async issue(scope,ttl=300) {
    const result=await this.call('token',{scope,ttl});
    if(!result.access_token)throw Error(result.message||'Token rejected');
    this.token=result.access_token;this.hash=await tokenHash(this.token);
    return result;
  }
  async useGrant(result){if(!result.access_token)throw Error('No issued access token');this.token=result.access_token;this.hash=await tokenHash(this.token);return result}
  async present(){if(!this.token)throw Error('Acquire a token first');return this.call('authz-info',{token:this.token})}
  async prepare(method,path,value) {
    const challenge=await this.call('challenge',{hash:this.hash});
    if(!challenge.nonce)return challenge;
    const {nonce}=challenge,hash=this.hash;
    return {hash,nonce,method,path,value,proof:b64(await sign(this.#keys.privateKey,proofBytes(hash,nonce,method,path,value)))};
  }
  async operate(method,path,value) {
    const req=await this.prepare(method,path,value);
    return req.code?req:this.call('resource',req);
  }
}
export async function createLab(options={}) {
  const as=new AuthorizationServer(await keyPair(),options);
  const rs=new ResourceServer(as.verificationKey,options);
  const roles=new Map();
  const bindRole=(id,role)=>{if(roles.has(id)||!['owner','vendor'].includes(role))throw Error('Invalid pairing role');roles.set(id,role)};
  const call=async (id,operation,data,send)=>{
    try {
      switch(operation){
        case 'session': return {code:'2.05',role:roles.get(id)||'owner'};
        case 'register': await as.register(id,data.key,roles.get(id)||'owner');return {code:'2.01'};
        case 'maintenance-request': return as.requestMaintenance(id,data.scope,data.ttl);
        case 'maintenance-list': return as.listMaintenance(id);
        case 'maintenance-decide': return as.decideMaintenance(id,data.id,data.approve,data.scope,data.ttl);
        case 'maintenance-poll': return await as.pollMaintenance(id,data.id);
        case 'maintenance-revoke': return as.revokeMaintenance(id,data.id);
        case 'token': return await as.issue(id,data.scope,data.ttl);
        case 'authz-info': return await rs.accept(data.token);
        case 'challenge': return rs.challenge(data.hash);
        case 'resource': return await rs.request(data,{peer:id,send});
        default: return denied('4.04','Unknown endpoint');
      }
    }catch(e){return denied('4.01',e.message)}
  };
  return {as,rs,call,bindRole,sync:()=>rs.sync(as.fullSet())};
}
