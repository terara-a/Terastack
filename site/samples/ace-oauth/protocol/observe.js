// RFC 7252 UDP message encoding subset + RFC 7641 Observe.
// The lab transports these datagrams in a private WebRTC JSON envelope, not UDP.
import {bytes,b64,unb64} from './cwt.js';
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
export const WATER_PATH='/water/status', MAX_AGE=30, LOW_WATER_ML=700;
const GET=1,CONTENT=69,UNAUTHORIZED=129;
const uint=n=>n===0?new Uint8Array():Uint8Array.from(n<=255?[n]:n<=65535?[n>>8,n&255]:[n>>16,(n>>8)&255,n&255]);
const number=b=>{if(b.length>3 || (b.length && b[0]===0))throw Error('Invalid CoAP uint');return b.reduce((n,v)=>n*256+v,0)};
const mid=()=>{const b=bytes(2);return b[0]*256+b[1]};
function encode({code,token,options=[],payload=new Uint8Array(),id=mid()}){
  const t=unb64(token);
  if(t.length!==8)throw Error('Expected 8-byte CoAP Token');
  const out=[0x50|t.length,code,id>>8,id&255,...t]; // version 1, NON
  let last=0;
  for(const [n,v] of options){
    const delta=n-last;if(delta<0||delta>12||v.length>12)throw Error('Unsupported option size');
    out.push((delta<<4)|v.length,...v);last=n;
  }
  if(payload.length)out.push(255,...payload);
  return b64(Uint8Array.from(out));
}
function decode(packet){
  const raw=unb64(packet);
  if(raw.length<12 || raw.length>1024 || raw[0]!==0x58)throw Error('Unsupported CoAP message');
  const token=b64(raw.slice(4,12)),options=[];let i=12,n=0;
  while(i<raw.length && raw[i]!==255){
    const h=raw[i++],delta=h>>4,len=h&15;
    if(delta>12||len>12||i+len>raw.length)throw Error('Invalid CoAP option');
    n+=delta;options.push([n,raw.slice(i,i+len)]);i+=len;
  }
  let payload=new Uint8Array();
  if(i<raw.length){if(++i===raw.length)throw Error('Empty payload marker');payload=raw.slice(i)}
  return {code:raw[1],token,id:raw[2]*256+raw[3],options,payload};
}
export const observeToken=()=>b64(bytes(8));
export function observeRequest(token,register=true){
  return encode({code:GET,token,options:[[6,uint(register?0:1)],[11,encoder.encode('water')],[11,encoder.encode('status')]]});
}
export function parseObserveRequest(packet){
  const m=decode(packet);
  if(m.code!==GET||m.payload.length||m.options.length!==3||m.options[0][0]!==6||m.options[1][0]!==11||m.options[2][0]!==11||
      decoder.decode(m.options[1][1])!=='water'||decoder.decode(m.options[2][1])!=='status')throw Error('Expected GET /water/status Observe');
  const option=number(m.options[0][1]);if(option!==0&&option!==1)throw Error('Invalid Observe option');
  return {token:m.token,register:option===0};
}
export const waterStatus=water=>({remaining_ml:Math.round(water*1000),low:Math.round(water*1000)<=LOW_WATER_ML});
export function observeResponse(token,status,sequence=null){
  const options=sequence===null?[]:[[6,uint(sequence)]];
  options.push([12,uint(50)],[14,uint(MAX_AGE)]);
  return encode({code:CONTENT,token,options,payload:encoder.encode(JSON.stringify(status))});
}
export const observeUnauthorized=token=>encode({code:UNAUTHORIZED,token});
export function parseObserveResponse(packet){
  const m=decode(packet);
  if(m.code===UNAUTHORIZED && m.options.length===0 && !m.payload.length)return {token:m.token,code:'4.01'};
  if(m.code!==CONTENT)throw Error('Unexpected CoAP response');
  const observed=m.options.length===3;
  if(!(observed||m.options.length===2))throw Error('Invalid response options');
  const offset=observed?1:0;
  if((observed&&m.options[0][0]!==6)||m.options[offset][0]!==12||number(m.options[offset][1])!==50||
      m.options[offset+1][0]!==14||number(m.options[offset+1][1])!==MAX_AGE)throw Error('Invalid response options');
  const status=JSON.parse(decoder.decode(m.payload));
  if(!Number.isInteger(status.remaining_ml)||status.remaining_ml<0||status.remaining_ml>3500||
      status.low!==(status.remaining_ml<=LOW_WATER_ML))throw Error('Invalid water representation');
  return {token:m.token,code:'2.05',sequence:observed?number(m.options[0][1]):null,maxAge:MAX_AGE,status};
}
// RFC 7641 §3.4: 24-bit serial arithmetic, with the 128-second freshness rule.
export function isNewerObserve(previous,next,elapsedSeconds){
  if(previous===null||elapsedSeconds>128)return true;
  const diff=(next-previous+0x1000000)%0x1000000;
  return diff>0&&diff<0x800000;
}

export class ObserveRegistry {
  #entries=new Map();
  constructor({now,authorized,status}){this.now=now;this.authorized=authorized;this.status=status}
  get size(){return this.#entries.size}
  handle({peer,hash,packet,send}){
    const {token,register}=parseObserveRequest(packet);
    const key=peer+':'+token;
    if(!this.authorized(hash))return observeUnauthorized(token);
    if(!register){
      const previous=this.#entries.get(key);
      if(previous&&previous.hash!==hash)return observeUnauthorized(token);
      this.#entries.delete(key);
      return observeResponse(token,this.status());
    }
    if(typeof send!=='function')throw Error('Missing notification channel');
    const previous=this.#entries.get(key);
    if(previous&&previous.hash!==hash)return observeUnauthorized(token);
    // Each endpoint may observe this resource once in the lab.
    for(const [k,e] of this.#entries)if(e.peer===peer&&k!==key)this.#entries.delete(k);
    if(!previous&&this.#entries.size>=128)throw Error('Too many observers');
    const sequence=previous?(previous.sequence+1)%0x1000000:0;
    this.#entries.set(key,{peer,hash,token,send,sequence,last:this.now()});
    return observeResponse(token,this.status(),sequence);
  }
  disconnect(peer){for(const [key,e] of this.#entries)if(e.peer===peer)this.#entries.delete(key)}
  update(changed=false){
    for(const [key,e] of this.#entries){
      try{
        if(!this.authorized(e.hash)){
          this.#entries.delete(key);
          e.send(observeUnauthorized(e.token)); // terminal error: no Observe option
        }else if(changed||this.now()-e.last>=15){
          e.sequence=(e.sequence+1)%0x1000000;e.last=this.now();
          e.send(observeResponse(e.token,this.status(),e.sequence));
        }
      }catch{this.#entries.delete(key)}
    }
  }
}
