import {createLab} from './protocol/ace.js';
import {mountClient,clientMarkup} from './client.js';
import {Peer} from './transport/webrtc.js';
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
  $('food').textContent=lab.rs.state.food+' g / '+lab.rs.state.feedings+' 回';
  const selected=$('device').value;
  $('device').replaceChildren(...lab.as.devices().map(d=>{const o=document.createElement('option');o.value=d.id;o.textContent=d.id+(d.active?' (有効)':' (失効)');return o}));
  if([...$('device').options].some(o=>o.value===selected))$('device').value=selected;
  $('revoke').disabled=!lab.as.online||!lab.as.devices().some(d=>d.active);
  $('sync').disabled=!lab.as.online;
  try{$('trl-as').textContent=JSON.stringify(lab.as.fullSet(),null,2)}catch{$('trl-as').textContent='AS offline'}
}
const dispatch=id=>async(op,data)=>{
  const result=await lab.call(id,op,data);
  log(id+' '+op+' → '+(result.code||'CWT issued'));render();return result;
};
$('local-client').innerHTML=clientMarkup;
await mountClient($('local-client'),dispatch('browser-client'));
$('online').onchange=()=>{lab.as.online=$('online').checked;render();log('AS '+$('as-state').textContent)};
$('revoke').onclick=()=>{try{lab.as.revokeDevice($('device').value);log('AS: revoked '+$('device').value);render()}catch(e){log(e.message)}};
$('sync').onclick=()=>{try{lab.sync();log('RS: TRL full set synced');render()}catch(e){log(e.message)}};
let peer,serial=0;
$('offer').onclick=async()=>{
  $('offer').disabled=true; $('accept').disabled=true;
  try{
    peer?.close();const id='remote-'+(++serial);
    peer=new Peer(s=>{$('connection').textContent=s;log('WebRTC '+s)});
    $('signal-out').value=await peer.offer(dispatch(id));$('accept').disabled=false;
  }catch(e){log(e.message)}finally{$('offer').disabled=false}
};
$('accept').onclick=async()=>{try{await peer.accept($('signal-in').value);$('accept').disabled=true}catch(e){log(e.message)}};
$('disconnect').onclick=()=>{peer?.close();$('accept').disabled=true;$('connection').textContent='切断'};
render();log('Lab started — no introspection endpoint');
