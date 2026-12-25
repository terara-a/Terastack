// Manual, out-of-band SDP exchange. No signaling backend, STUN or TURN.
export class Peer {
  constructor(onStatus=()=>{},onEvent=()=>{}) {
    this.pc=new RTCPeerConnection({iceServers:[]});
    this.pending=new Map();this.onStatus=onStatus;this.onEvent=onEvent;
    this.pc.onconnectionstatechange=()=>onStatus(this.pc.connectionState);
  }
  attach(dc,handler) {
    this.dc=dc;
    dc.onopen=()=>this.onStatus('open');
    dc.onclose=()=>{this.onStatus('closed');for(const p of this.pending.values())p.reject(Error('Channel closed'));this.pending.clear()};
    dc.onmessage=async e=>{
      if(typeof e.data!=='string'||e.data.length>65536)return;
      let msg;try{msg=JSON.parse(e.data)}catch{return}
      if(!msg)return;
      if(msg.type==='event'&&msg.topic==='water-observe'&&typeof msg.packet==='string'){this.onEvent(msg.packet);return}
      if(typeof msg.id!=='string')return;
      if(msg.type==='response'){
        const p=this.pending.get(msg.id);if(p){this.pending.delete(msg.id);p.resolve(msg.data)}
      }else if(msg.type==='request'&&handler){
        let data;try{data=await handler(msg.op,msg.data??{})}catch{data={code:'5.00',message:'Request failed'}}
        if(dc.readyState==='open')dc.send(JSON.stringify({type:'response',id:msg.id,data}));
      }
    };
  }
  async gather(description) {
    await this.pc.setLocalDescription(description);
    if(this.pc.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
      const finish=()=>{clearTimeout(timer);this.pc.removeEventListener('icegatheringstatechange',check)};
      const check=()=>{if(this.pc.iceGatheringState==='complete'){finish();resolve()}};
      const timer=setTimeout(()=>{finish();reject(Error('ICE gathering timeout; retry'))},15000);
      this.pc.addEventListener('icegatheringstatechange',check);check();
    });
    return JSON.stringify(this.pc.localDescription);
  }
  async offer(handler) {
    this.attach(this.pc.createDataChannel('ace-demo'),handler);
    return this.gather(await this.pc.createOffer());
  }
  async answer(offer,handler) {
    this.pc.ondatachannel=e=>this.attach(e.channel,handler);
    await this.pc.setRemoteDescription(parseDescription(offer,'offer'));
    return this.gather(await this.pc.createAnswer());
  }
  async accept(answer){await this.pc.setRemoteDescription(parseDescription(answer,'answer'))}
  notify(packet) {
    if(this.dc?.readyState!=='open')throw Error('Channel closed');
    this.dc.send(JSON.stringify({type:'event',topic:'water-observe',packet}));
  }
  call(op,data) {
    if(this.dc?.readyState!=='open')return Promise.reject(Error('WebRTC is not connected'));
    const id=crypto.randomUUID();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Request timed out'))},10000);
      this.pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});
      try{this.dc.send(JSON.stringify({type:'request',id,op,data}))}catch(e){this.pending.delete(id);clearTimeout(timer);reject(e)}
    });
  }
  close(){this.dc?.close();this.pc.close();for(const p of this.pending.values())p.reject(Error('Disconnected'));this.pending.clear()}
}
function parseDescription(text,type){
  if(typeof text!=='string'||text.length>65536)throw Error('Invalid SDP');
  const d=JSON.parse(text);
  if(d?.type!==type||typeof d.sdp!=='string')throw Error('Invalid SDP type');
  return {type,sdp:d.sdp};
}
