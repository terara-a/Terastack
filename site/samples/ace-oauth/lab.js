import {createLab} from './protocol/ace.js';
import {Peer} from './transport/webrtc.js';
import {parseObserveResponse} from './protocol/observe.js';
const $=id=>document.getElementById(id);
const lab=await createLab();
const log=text=>{
  const li=document.createElement('li');li.textContent=new Date().toLocaleTimeString()+' '+text;
  $('trace').prepend(li);while($('trace').children.length>40)$('trace').lastChild.remove();
};
function render(){
  $('as-state').textContent=lab.as.online?'Online':'Offline';
  $('trl-local').textContent=String(lab.rs.revokedCount);
  $('sync-count').textContent=String(lab.rs.syncCount);
  $('light').dataset.on=String(lab.rs.state.light);
  $('light').textContent=lab.rs.state.light?'ON':'OFF';
  $('water').textContent=lab.rs.state.water.toFixed(1)+' L';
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
$('consume').onclick=()=>{lab.rs.setWater(Math.max(0,Math.round((lab.rs.state.water-.5)*100)/100));render()};
$('refill').onclick=()=>{lab.rs.setWater(3.5);render()};
$('online').onchange=()=>{lab.as.online=$('online').checked;render();log('AS '+$('as-state').textContent)};
$('revoke').onclick=()=>{try{lab.as.revokeDevice($('device').value);log('AS: revoked '+$('device').value);render()}catch(e){log(e.message)}};
$('sync').onclick=()=>{try{lab.sync();log('RS: TRL full set synced');render()}catch(e){log(e.message)}};
let peer,serial=0,activeId;
$('offer').onclick=async()=>{
  $('offer').disabled=true; $('accept').disabled=true;
  try{
    if(activeId)lab.rs.observers.disconnect(activeId);
    peer?.close();const id='remote-'+(++serial);activeId=id;
    const next=new Peer(s=>{
      if(peer!==next)return;
      $('connection').textContent=s;log('WebRTC '+s);
      if(['closed','failed','disconnected'].includes(s)){lab.rs.observers.disconnect(id);render()}
    });
    peer=next;
    $('signal-out').value=await next.offer(dispatch(id,packet=>{next.notify(packet);const r=parseObserveResponse(packet);log(id+' Observe → '+r.code+(r.sequence==null?'':' / seq='+r.sequence));}));$('accept').disabled=false;
  }catch(e){log(e.message)}finally{$('offer').disabled=false}
};
$('accept').onclick=async()=>{try{await peer.accept($('signal-in').value);$('accept').disabled=true}catch(e){log(e.message)}};
$('disconnect').onclick=()=>{if(activeId)lab.rs.observers.disconnect(activeId);peer?.close();render();$('accept').disabled=true;$('connection').textContent='切断'};
setInterval(()=>{lab.rs.observers.update();$('observer-count').textContent=String(lab.rs.observers.size)},1000);
render();log('Lab started — no introspection endpoint');
