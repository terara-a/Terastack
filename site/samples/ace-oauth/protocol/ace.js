import {bytes,b64,unb64,keyPair,publicCose,importCose,issueCwt,verifyCwt,tokenHash,encodeKey,decodeKey,sign,verify,proofBytes} from './cwt.js';
import {ObserveRegistry,WATER_PATH,waterStatus,parseObserveResponse} from './observe.js';
const clock=()=>Math.floor(Date.now()/1000);
const paths=['/light','/water','/feeder'];
const scopes=['read','read write'];
const denied=(code,message)=>({code,message});
export class AuthorizationServer {
  #signing; #devices=new Map(); #tokens=new Map(); #revoked=new Set();
  online=true;
  constructor(signing,{now=clock,issuer='terastack-as',audience='virtual-home'}={}) {
    this.#signing=signing; this.now=now; this.issuer=issuer; this.audience=audience;
  }
  get verificationKey(){return this.#signing.publicKey}
  async register(id,key) {
    if (!this.online) throw Error('AS offline');
    if (this.#devices.has(id)) throw Error('Device already registered');
    const cose=decodeKey(key); await importCose(cose);
    if (!this.online || this.#devices.has(id)) throw Error('AS offline or already registered');
    this.#devices.set(id,{key:cose,active:true});
  }
  async issue(id,scope,ttl=300) {
    if (!this.online) throw Error('AS offline');
    const device=this.#devices.get(id);
    if (!device?.active) throw Error('Device disabled or not registered');
    if (!scopes.includes(scope) || !Number.isInteger(ttl) || ttl<1 || ttl>300) throw Error('Invalid scope or TTL');
    const exp=this.now()+ttl;
    const token=await issueCwt(this.#signing.privateKey,new Map([
      [1,this.issuer],[2,id],[3,this.audience],[4,exp],[6,this.now()],[7,bytes(16)],
      [8,new Map([[1,device.key]])],[9,scope]
    ]));
    const hash=await tokenHash(token);
    // Re-check after asynchronous crypto: revocation must not race issuance.
    if (!this.online || !device.active) throw Error('Device disabled or AS offline');
    this.#tokens.set(hash,{id,exp});
    return {access_token:token,expires_in:ttl,scope,token_hash:hash};
  }
  revokeDevice(id) {
    if (!this.online) throw Error('AS offline');
    const device=this.#devices.get(id);
    if (!device) throw Error('Unknown device');
    device.active=false;
    for (const [hash,t] of this.#tokens) if(t.id===id && t.exp>this.now()) this.#revoked.add(hash);
  }
  fullSet() {
    if (!this.online) throw Error('AS offline');
    for(const [hash,t] of this.#tokens) if(t.exp<=this.now()){this.#tokens.delete(hash);this.#revoked.delete(hash)}
    return [...this.#revoked];
  }
  devices(){return [...this.#devices].map(([id,d])=>({id,active:d.active}))}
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
  const call=async (id,operation,data,send)=>{
    try {
      switch(operation){
        case 'register': await as.register(id,data.key);return {code:'2.01'};
        case 'token': return await as.issue(id,data.scope,data.ttl);
        case 'authz-info': return await rs.accept(data.token);
        case 'challenge': return rs.challenge(data.hash);
        case 'resource': return await rs.request(data,{peer:id,send});
        default: return denied('4.04','Unknown endpoint');
      }
    }catch(e){return denied('4.01',e.message)}
  };
  return {as,rs,call,sync:()=>rs.sync(as.fullSet())};
}
