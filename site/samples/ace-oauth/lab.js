import {createLab} from './protocol/ace.js';
import {Peer} from './transport/webrtc.js';
import {parseObserveResponse,waterStatus} from './protocol/observe.js';
const $=id=>document.getElementById(id);
const lab=await createLab();
let noticeCount=0;
const log=text=>{
  const li=document.createElement('li');li.textContent=new Date().toLocaleTimeString()+' '+text;
  $('trace').prepend(li);while($('trace').children.length>40)$('trace').lastChild.remove();
};
function renderWater(){
  const status=waterStatus(lab.rs.state.water);
  const percent=status.remaining_ml/3500*100;
  $('water-card').dataset.low=String(status.low);
  $('water-card').style.setProperty('--water-level',percent+'%');
  $('water').textContent=(status.remaining_ml/1000).toFixed(2)+' L';
  $('water-percent').textContent=Math.round(percent)+'%';
  $('water-progress').value=status.remaining_ml;
  $('water-progress').setAttribute('aria-valuetext',status.remaining_ml+' mL / 3500 mL');
  $('water-status').textContent=status.low?'水量不足':'正常';
  $('water-alert').textContent=status.low?'水量不足です。補充してください。':'水量は十分です。通知閾値：700 mL以下';
  $('consume').disabled=status.remaining_ml===0;
  $('refill').disabled=status.remaining_ml===3500;
}
function recordNotice(id,packet){
  const r=parseObserveResponse(packet);
  $('notice-count').textContent=String(++noticeCount);
  const stopped=r.code==='4.01';
  $('notice-card').dataset.kind=stopped?'stopped':r.status.low?'low':'sent';
  $('notice-title').textContent=stopped?'購読終了 · 4.01 Unauthorized':r.status.low?'水量不足通知を送信 · 2.05':'水量通知を送信 · 2.05';
  $('notice-detail').textContent=stopped?id+'：失効または期限切れ。以後の通知を停止。':id+'：残水量 '+(r.status.remaining_ml/1000).toFixed(2)+' L / Observe '+r.sequence;
  $('notice-time').textContent=new Date().toLocaleTimeString();
  log(id+' Observe → '+r.code+(r.sequence==null?'':' / seq='+r.sequence));
}
function connectionChip(role,connected){
  const chip=$(role+'-chip');chip.dataset.connected=String(connected);
  chip.textContent=(role==='owner'?'所有者':'業者')+(connected?' 接続中':' 未接続');
}
function render(){
  $('as-state').textContent=lab.as.online?'Online':'Offline';
  $('as-card').dataset.online=String(lab.as.online);
  $('trl-local').textContent=String(lab.rs.revokedCount);
  $('sync-count').textContent=String(lab.rs.syncCount);
  $('light').dataset.on=String(lab.rs.state.light);
  $('light').textContent=lab.rs.state.light?'ON':'OFF';
  renderWater();
  $('observer-count').textContent=String(lab.rs.observers.size);
  $('water-level').value=String(Math.round(lab.rs.state.water*100));
  $('food').textContent=lab.rs.state.food+' g / '+lab.rs.state.feedings+' 回';
  const selected=$('device').value;
  $('device').replaceChildren(...lab.as.devices().map(d=>{const o=document.createElement('option');o.value=d.id;o.textContent=d.id+(d.active?' (有効)':' (失効)');return o}));
  if([...$('device').options].some(o=>o.value===selected))$('device').value=selected;
  $('revoke').disabled=!lab.as.online||!lab.as.devices().some(d=>d.active);
  $('sync').disabled=!lab.as.online;
  try{$('trl-as').textContent=JSON.stringify(lab.as.fullSet(),null,2)}catch{$('trl-as').textContent='AS offline'}
}
const dispatch=(id,send)=>async(op,data)=>{
  const result=await lab.call(id,op,data,send);
  log(id+' '+op+' → '+(result.code||'CWT issued'));render();return result;
};
$('water-level').oninput=()=>{lab.rs.setWater(Number($('water-level').value)/100);render()};
$('consume').onclick=()=>{const before=lab.rs.state.water;lab.rs.setWater(Math.max(0,Math.round((before-.5)*100)/100));log('RS: 水を'+Math.round((before-lab.rs.state.water)*1000)+'mL消費（残 '+lab.rs.state.water.toFixed(2)+' L）');render()};
$('refill').onclick=()=>{lab.rs.setWater(3.5);log('RS: 満水に補充');render()};
$('online').onchange=()=>{lab.as.online=$('online').checked;render();log('AS '+$('as-state').textContent)};
$('revoke').onclick=()=>{try{lab.as.revokeDevice($('device').value);log('AS: revoked '+$('device').value);render()}catch(e){log(e.message)}};
$('sync').onclick=()=>{try{lab.sync();log('RS: TRL full set synced');render()}catch(e){log(e.message)}};
let serial=0;
for(const role of ['owner','vendor']){
  const q=id=>$(role+'-'+id);
  let peer,activeId;
  q('offer').onclick=async()=>{
    q('offer').disabled=true;q('accept').disabled=true;
    try{
      if(activeId)lab.rs.observers.disconnect(activeId);
      peer?.close();const id=role+'-'+(++serial);activeId=id;lab.bindRole(id,role);
      const next=new Peer(s=>{
        if(peer!==next)return;
        q('connection').textContent=s;connectionChip(role,next.dc?.readyState==='open'&&!['closed','failed','disconnected'].includes(s));log(id+' WebRTC '+s);
        if(['closed','failed','disconnected'].includes(s)){lab.rs.observers.disconnect(id);render()}
      });
      peer=next;
      q('signal-out').value=await next.offer(dispatch(id,packet=>{next.notify(packet);recordNotice(id,packet);}));
      q('accept').disabled=false;
    }catch(e){log(e.message)}finally{q('offer').disabled=false}
  };
  q('accept').onclick=async()=>{try{await peer.accept(q('signal-in').value);q('accept').disabled=true}catch(e){log(e.message)}};
  q('disconnect').onclick=()=>{if(activeId)lab.rs.observers.disconnect(activeId);peer?.close();render();q('accept').disabled=true;q('connection').textContent='切断';connectionChip(role,false)};
}
setInterval(()=>{lab.rs.observers.update();$('observer-count').textContent=String(lab.rs.observers.size)},1000);
render();log('Lab started — no introspection endpoint');
