import test from 'node:test';
import assert from 'node:assert/strict';
import {createLab,AceClient,ResourceServer} from '../site/samples/ace-oauth/protocol/ace.js';
import {keyPair,tokenHash,b64,unb64,verifyCwt} from '../site/samples/ace-oauth/protocol/cwt.js';
import {createHash} from 'node:crypto';
import {readFile,access} from 'node:fs/promises';
import {observeToken,observeRequest,parseObserveRequest,parseObserveResponse,WATER_PATH,isNewerObserve} from '../site/samples/ace-oauth/protocol/observe.js';
async function setup(scope='read write',ttl=300) {
  let seconds=1000;
  const lab=await createLab({now:()=>seconds});
  const call=(op,data)=>lab.call('android-1',op,data);
  const c=new AceClient(await keyPair(),call);
  assert.equal((await call('register',{key:await c.publicKey()})).code,'2.01');
  const issued=await c.issue(scope,ttl);
  assert.equal((await c.present()).code,'2.01');
  return {lab,c,issued,advance:n=>{seconds+=n}};
}
test('tagged CWT has actual COSE signature, claims and RFC 9770 token hash',async()=>{
  const {lab,issued}=await setup();
  const claims=await verifyCwt(lab.as.verificationKey,issued.access_token);
  assert.equal(claims.get(3),'virtual-home');
  assert.equal(claims.get(9),'read write');
  assert.equal(claims.get(8).get(1).get(1),2);
  const expected=Buffer.concat([Buffer.from([1]),createHash('sha256').update(issued.access_token,'ascii').digest()]).toString('base64url');
  assert.equal(await tokenHash(issued.access_token),expected);
  const raw=unb64(issued.access_token);raw[raw.length-1]^=1;
  assert.equal((await lab.rs.accept(b64(raw))).code,'4.01');
});
test('no introspection: offline AS still permits already granted operation',async()=>{
  const {lab,c}=await setup();lab.as.online=false;
  assert.equal((await c.operate('PUT','/light',true)).code,'2.04');
  assert.equal(lab.rs.state.light,true);
  await assert.rejects(c.issue('read write'),/offline/);
  assert.throws(()=>lab.sync(),/offline/);
});
test('device disabled, delayed revocation, sync and replay rejection',async()=>{
  const {lab,c,issued}=await setup();
  lab.as.revokeDevice('android-1');
  await assert.rejects(c.issue('read write'),/disabled/);
  assert.equal((await c.operate('PUT','/light',true)).code,'2.04');
  const pending=await c.prepare('PUT','/light',false);
  lab.sync();
  assert.equal(lab.rs.revokedCount,1);
  assert.equal((await lab.rs.request(pending)).code,'4.01');
  assert.equal((await c.operate('PUT','/light',false)).code,'4.01');
  assert.equal((await lab.rs.accept(issued.access_token)).code,'4.01');
  assert.equal(lab.rs.state.light,true);
});
test('scope, expiration and wrong audience',async()=>{
  const {lab,c,issued,advance}=await setup('read',10);
  assert.equal((await c.operate('GET','/light')).code,'2.05');
  assert.equal((await c.operate('PUT','/light',true)).code,'4.03');
  const wrong=new ResourceServer(lab.as.verificationKey,{audience:'other',now:()=>1000});
  assert.equal((await wrong.accept(issued.access_token)).code,'4.01');
  advance(10);
  assert.equal((await c.operate('GET','/light')).code,'4.01');
});
test('stolen token, modified operation and replay fail PoP',async()=>{
  const {lab,c,issued}=await setup();
  const attacker=new AceClient(await keyPair(),(op,data)=>lab.call('evil',op,data));
  attacker.token=issued.access_token;attacker.hash=issued.token_hash;
  assert.equal((await attacker.present()).code,'2.01');
  assert.equal((await attacker.operate('PUT','/light',true)).code,'4.01');
  const request=await c.prepare('PUT','/light',true);
  assert.equal((await lab.rs.request({...request,value:false})).code,'4.01');
  assert.equal((await lab.rs.request(request)).code,'4.01');
  const good=await c.prepare('PUT','/light',true);
  assert.equal((await lab.rs.request(good)).code,'2.04');
  assert.equal((await lab.rs.request(good)).code,'4.01');
});
test('full set expires at AS, RS retains revocation knowledge; new lab invalidates old tokens',async()=>{
  const {lab,issued,advance}=await setup('read write',10);
  lab.as.revokeDevice('android-1');lab.sync();advance(11);
  assert.deepEqual(lab.as.fullSet(),[]);
  lab.sync();assert.equal(lab.rs.revokedCount,1);
  assert.equal((await lab.rs.accept(issued.access_token)).code,'4.01');
  const fresh=await createLab({now:()=>1000});
  assert.equal((await fresh.rs.accept(issued.access_token)).code,'4.01');
});
test('virtual resources only, and no introspection endpoint',async()=>{
  const {lab,c}=await setup();
  assert.equal((await c.operate('PUT','/feeder','feed')).state.food,290);
  assert.equal((await c.operate('PUT','/water','refill')).state.water,3.5);
  assert.equal((await lab.call('android-1','introspect',{})).code,'4.04');
});
test('sample entry points use local bundles; APK has network and notification permissions',async()=>{
  const manifest=await readFile('mobile/ace/android/app/src/main/AndroidManifest.xml','utf8');
  assert.match(manifest,/android.permission.INTERNET/);
  assert.doesNotMatch(manifest,/android.permission.(NFC|CAMERA|RECORD_AUDIO)/);
  assert.match(manifest,/android.permission.POST_NOTIFICATIONS/);
  const html=await readFile('site/samples/ace-oauth/index.html','utf8');
  assert.ok(html.includes('lab.bundle.js'));assert.match(html,/script-src 'self'/);
  assert.doesNotMatch(html,/local-client|client\.html/);
  await assert.rejects(access('site/samples/ace-oauth/client.html'));
});

test('ACE Android launcher and notification use Terastack resources',async()=>{
  const base='mobile/ace/android/app/src/main/';
  const manifest=await readFile(base+'AndroidManifest.xml','utf8');
  assert.match(manifest,/android:icon="@mipmap\/ic_launcher"/);
  assert.match(manifest,/android:roundIcon="@mipmap\/ic_launcher"/);
  const legacy=await readFile(base+'res/mipmap-anydpi/ic_launcher.xml','utf8');
  const adaptive=await readFile(base+'res/mipmap-anydpi-v26/ic_launcher.xml','utf8');
  const foreground=await readFile(base+'res/drawable/terastack_ace_foreground.xml','utf8');
  const small=await readFile(base+'res/drawable/ic_notification.xml','utf8');
  const colors=await readFile(base+'res/values/colors.xml','utf8');
  assert.match(legacy,/@color\/terastack_green/);
  assert.match(adaptive,/@color\/terastack_green/);
  assert.match(adaptive,/@drawable\/terastack_ace_foreground/);
  assert.match(foreground,/#F5F7F2/);
  assert.match(colors,/#166C55/);
  assert.match(small,/android:width="24dp"/);
  assert.deepEqual([...small.matchAll(/android:fillColor="([^"]+)"/g)].map(m=>m[1]),['#FFFFFF']);
  const activity=await readFile(base+'java/io/github/teraraa/terastack/ace/MainActivity.java','utf8');
  assert.match(activity,/setSmallIcon\(R\.drawable\.ic_notification\)/);
  assert.match(activity,/setColor\(getColor\(R\.color\.terastack_green\)\)/);
  assert.doesNotMatch(activity,/android\.R\.drawable\.ic_dialog_alert/);
});

async function observeSetup(ttl=300) {
  let now=1000;
  const events=[];
  const lab=await createLab({now:()=>now});
  const call=(op,data)=>lab.call('android-1',op,data,packet=>events.push(parseObserveResponse(packet)));
  const c=new AceClient(await keyPair(),call);
  await call('register',{key:await c.publicKey()});
  await c.issue('read',ttl);await c.present();
  const token=observeToken();
  const subscribe=()=>c.operate('GET',WATER_PATH,observeRequest(token));
  return {lab,c,token,subscribe,events,advance:n=>{now+=n;lab.rs.observers.update()}};
}
test('CoAP Observe encodes RFC 7252 header, GET, Token and Observe option 0/1',()=>{
  const token=b64(new Uint8Array(8));
  const packet=observeRequest(token);
  const raw=unb64(packet);
  assert.deepEqual([...raw.slice(0,2)],[0x58,1]); // NON, GET
  assert.equal(raw[12],0x60); // Observe with empty value (0)
  assert.equal(raw[13],0x55); // Uri-Path delta 5, length 5
  assert.deepEqual(parseObserveRequest(packet),{token,register:true});
  assert.deepEqual(parseObserveRequest(observeRequest(token,false)),{token,register:false});
  assert.throws(()=>parseObserveRequest(b64(raw.slice(0,-1))));
});
test('read-only subscription initial state, low-water push and heartbeat work with AS offline',async()=>{
  const {lab,subscribe,events,advance,token}=await observeSetup();
  const initial=parseObserveResponse((await subscribe()).packet);
  assert.equal(initial.token,token);assert.equal(initial.sequence,0);assert.equal(initial.status.low,false);
  lab.as.online=false;
  lab.rs.setWater(.6);
  assert.deepEqual(events[0].status,{remaining_ml:600,low:true});
  assert.equal(events[0].sequence,1);
  lab.rs.setWater(.6);assert.equal(events.length,1);
  advance(15);assert.equal(events[1].sequence,2);
  assert.equal(events[1].maxAge,30);
});
test('TRL sync sends final unauthorized without Observe then no further notifications',async()=>{
  const {lab,subscribe,events,token}=await observeSetup();
  await subscribe();lab.as.revokeDevice('android-1');
  lab.rs.setWater(.6);assert.equal(events[0].status.low,true);
  lab.sync();assert.deepEqual(events[1],{token,code:'4.01'});
  assert.equal(lab.rs.observers.size,0);
  lab.rs.setWater(.3);assert.equal(events.length,2);
  assert.equal((await subscribe()).code,'4.01');
});
test('token expiry stops even without water changes, cancel stops, disconnect removes',async()=>{
  const {lab,c,subscribe,events,advance,token}=await observeSetup(10);
  await subscribe();advance(10);assert.equal(events[0].code,'4.01');
  assert.equal(lab.rs.observers.size,0);
  const second=await observeSetup();
  await second.subscribe();
  const cancelled=parseObserveResponse((await second.c.operate('GET',WATER_PATH,observeRequest(second.token,false))).packet);
  assert.equal(cancelled.sequence,null);assert.equal(second.lab.rs.observers.size,0);
  await second.subscribe();second.lab.rs.observers.disconnect('android-1');
  second.lab.rs.setWater(.1);assert.equal(second.events.length,0);
});
test('invalid PoP, replay and unauthorized subscribe do not register observers',async()=>{
  const {lab,c,token}=await observeSetup();
  const req=await c.prepare('GET',WATER_PATH,observeRequest(token));
  const bad=await lab.call('android-1','resource',{...req,value:observeRequest(observeToken())},()=>{});
  assert.equal(bad.code,'4.01');assert.equal(lab.rs.observers.size,0);
  assert.equal((await lab.call('android-1','resource',req,()=>{})).code,'4.01');
  assert.equal(lab.rs.observers.size,0);
  assert.equal((await lab.call('unregistered','resource',{hash:'bad'},()=>{})).code,'4.01');
});
test('serial arithmetic handles wrap, duplicates and stale sequence',()=>{
  assert.equal(isNewerObserve(0xffffff,0,1),true);
  assert.equal(isNewerObserve(1,1,1),false);
  assert.equal(isNewerObserve(5,4,1),false);
  assert.equal(isNewerObserve(5,4,129),true);
});

test('WebRTC notification envelope dispatches independently of pending RPCs', async()=>{
  const {Peer}=await import('../site/samples/ace-oauth/transport/webrtc.js');
  const events=[], sent=[];
  const rs=Object.assign(Object.create(Peer.prototype),{pending:new Map(),onStatus:()=>{},onEvent:()=>{}});
  const client=Object.assign(Object.create(Peer.prototype),{pending:new Map(),onStatus:()=>{},onEvent:p=>events.push(p)});
  const a={readyState:'open',send:msg=>{sent.push(JSON.parse(msg));void b.onmessage({data:msg})}};
  const b={readyState:'open',send:msg=>void a.onmessage({data:msg})};
  rs.attach(a,async()=>({code:'2.05'}));client.attach(b);
  const pending=client.call('test',{});
  rs.notify('example-packet');
  assert.deepEqual(events,['example-packet']);
  assert.deepEqual(await pending,{code:'2.05'});
  assert.equal(sent[0].type,'event');
  assert.equal(client.pending.size,0);
});

async function maintenanceSetup(){
  let now=1000;
  const lab=await createLab({now:()=>now});
  const events=[];
  const add=async(id,role)=>{
    lab.bindRole(id,role);
    const call=(op,data)=>lab.call(id,op,data,p=>events.push(parseObserveResponse(p)));
    const client=new AceClient(await keyPair(),call);
    assert.equal((await call('register',{key:await client.publicKey(),role:'owner'})).code,'2.01');
    return {client,call};
  };
  return {lab,owner:await add('owner','owner'),vendor:await add('vendor','vendor'),other:await add('other','vendor'),events,advance:n=>{now+=n;lab.rs.observers.update()}};
}
test('maintenance requires owner approval, caps scope, binds one-time CWT to vendor PoP key',async()=>{
  const {lab,owner,vendor,other}=await maintenanceSetup();
  assert.equal((await vendor.call('session',{})).role,'vendor');
  assert.equal((await vendor.call('token',{scope:'read write',ttl:300})).code,'4.01');
  assert.equal((await vendor.call('maintenance-list',{})).code,'4.01');
  const req=await vendor.call('maintenance-request',{scope:'read write',ttl:60});
  assert.equal(req.allowed,'water:read water:refill');
  assert.equal((await vendor.call('maintenance-poll',{id:req.id})).status,'pending');
  assert.equal((await other.call('maintenance-poll',{id:req.id})).code,'4.01');
  assert.equal((await vendor.call('maintenance-decide',{id:req.id,approve:true,scope:req.allowed,ttl:60})).code,'4.01');
  assert.equal((await owner.call('maintenance-decide',{id:req.id,approve:true,scope:'read write',ttl:60})).code,'4.01');
  assert.equal((await owner.call('maintenance-decide',{id:req.id,approve:true,scope:req.allowed,ttl:300})).code,'4.01');
  assert.equal((await owner.call('maintenance-list',{})).requests[0].binding,req.binding);
  assert.equal((await owner.call('maintenance-decide',{id:req.id,approve:true,scope:'water:read',ttl:10})).code,'2.04');
  const polls=await Promise.all([vendor.call('maintenance-poll',{id:req.id}),vendor.call('maintenance-poll',{id:req.id})]);
  assert.equal(polls.filter(r=>r.access_token).length,1);
  const token=polls.find(r=>r.access_token);
  assert.equal(token.scope,'water:read');
  await vendor.client.useGrant(token);
  assert.equal((await vendor.client.present()).code,'2.01');
  assert.deepEqual((await vendor.client.operate('GET','/water',null)).state,{remaining_ml:2400,low:false});
  assert.equal((await vendor.client.operate('PUT','/water','refill')).code,'4.03');
  assert.equal((await vendor.client.operate('GET','/light',null)).code,'4.03');
  assert.equal((await vendor.client.operate('PUT','/feeder','feed')).code,'4.03');
  await other.client.useGrant(token);
  assert.equal((await other.client.present()).code,'2.01'); // presentation is not proof
  assert.equal((await other.client.operate('GET','/water',null)).code,'4.01');
  lab.as.online=false;
  assert.equal((await vendor.client.operate('GET','/water',null)).code,'2.05');
});
test('maintenance owner revocation stops Observe after local TRL sync; denial and expiry block minting',async()=>{
  const {lab,owner,vendor,other,events,advance}=await maintenanceSetup();
  const request=await vendor.call('maintenance-request',{scope:'water:read water:refill',ttl:60});
  await owner.call('maintenance-decide',{id:request.id,approve:true,scope:request.allowed,ttl:60});
  await vendor.client.useGrant(await vendor.call('maintenance-poll',{id:request.id}));
  await vendor.client.present();
  assert.equal((await vendor.client.operate('GET',WATER_PATH,observeRequest(observeToken()))).code,'2.05');
  assert.equal((await vendor.client.operate('PUT','/water','refill')).code,'2.04');
  assert.equal((await owner.call('maintenance-revoke',{id:request.id})).code,'2.04');
  assert.equal((await vendor.client.operate('GET','/water',null)).code,'2.05');
  lab.sync();assert.equal(events.at(-1).code,'4.01');
  assert.equal((await vendor.client.operate('GET','/water',null)).code,'4.01');
  const denied=await other.call('maintenance-request',{scope:'water:read',ttl:10});
  await owner.call('maintenance-decide',{id:denied.id,approve:false});
  assert.equal((await other.call('maintenance-poll',{id:denied.id})).status,'denied');
  const expired=await other.call('maintenance-request',{scope:'water:read',ttl:10});
  advance(120);
  assert.equal((await other.call('maintenance-poll',{id:expired.id})).status,'expired');
  const approved=await other.call('maintenance-request',{scope:'water:read',ttl:10});
  await owner.call('maintenance-decide',{id:approved.id,approve:true,scope:approved.allowed,ttl:10});
  advance(10);
  assert.equal((await other.call('maintenance-poll',{id:approved.id})).status,'expired');
});

test('owner and vendor have separate Android tasks and independent pairing panels',async()=>{
  const base='mobile/ace/android/app/src/main/';
  const manifest=await readFile(base+'AndroidManifest.xml','utf8');
  assert.match(manifest,/android:name="\.VendorActivity" android:exported="false"/);
  assert.match(manifest,/android:taskAffinity="io\.github\.teraraa\.terastack\.ace\.vendor"/);
  const activity=await readFile(base+'java/io/github/teraraa/terastack/ace/MainActivity.java','utf8');
  assert.match(activity,/FLAG_ACTIVITY_NEW_TASK/);
  const vendor=await readFile(base+'java/io/github/teraraa/terastack/ace/VendorActivity.java','utf8');
  assert.match(vendor,/extends MainActivity/);
  const html=await readFile('site/samples/ace-oauth/index.html','utf8');
  for(const role of ['owner','vendor'])for(const id of ['offer','accept','disconnect','signal-in','signal-out','connection'])assert.match(html,new RegExp('id="'+role+'-'+id+'"'));
});

test('water dashboard reflects real RS consumption, Observe events and TRL termination',async t=>{
  const html=await readFile('site/samples/ace-oauth/index.html','utf8');
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  const node=()=>{
    const n={textContent:'',value:'',dataset:{},checked:true,children:[],style:{setProperty(k,v){this[k]=v}},setAttribute(k,v){this[k]=v},
      replaceChildren(...c){this.children=c;if(c.length&&!c.some(o=>o.value===this.value))this.value=c[0].value},
      prepend(c){this.children.unshift(c)}};
    Object.defineProperties(n,{options:{get:()=>n.children},lastChild:{get:()=>({remove(){n.children.pop()}})}});
    return n;
  };
  const elements=Object.fromEntries(ids.map(id=>[id,node()]));
  const get=id=>{assert.ok(elements[id],'missing DOM id '+id);return elements[id]};
  const originalDocument=globalThis.document,originalRtc=globalThis.RTCPeerConnection;
  globalThis.document={getElementById:get,createElement:node};
  globalThis.RTCPeerConnection=class {};
  t.after(()=>{if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;
    if(originalRtc===undefined)delete globalThis.RTCPeerConnection;else globalThis.RTCPeerConnection=originalRtc});
  t.mock.method(globalThis,'setInterval',()=>0);
  const {Peer}=await import('../site/samples/ace-oauth/transport/webrtc.js');
  let call;
  t.mock.method(Peer.prototype,'offer',async function(handler){
    call=handler;this.dc={readyState:'open'};this.onStatus('open');return '{}';
  });
  t.mock.method(Peer.prototype,'notify',()=>{});
  await import('../site/samples/ace-oauth/lab.js');
  assert.equal(get('water').textContent,'2.40 L');
  assert.equal(get('water-progress').value,2400);
  assert.equal(get('water-card').dataset.low,'false');
  assert.equal(get('water-percent').textContent,'69%');
  get('water-level').value='70';get('water-level').oninput();
  assert.equal(get('water-card').dataset.low,'true');
  assert.equal(get('water-card').style['--water-level'],'20%');
  assert.equal(get('water-status').textContent,'水量不足');
  assert.equal(get('notice-title').textContent,''); // no asynchronous notification without a subscriber
  get('refill').onclick();assert.equal(get('water-progress').value,3500);
  assert.equal(get('refill').disabled,true);
  await get('owner-offer').onclick();
  assert.equal(get('owner-chip').dataset.connected,'true');
  const c=new AceClient(await keyPair(),call);
  await call('register',{key:await c.publicKey()});await c.issue('read');await c.present();
  await c.operate('GET',WATER_PATH,observeRequest(observeToken()));
  assert.equal(get('observer-count').textContent,'1');
  get('online').checked=false;get('online').onchange();
  assert.equal(get('as-state').textContent,'Offline');
  get('water-level').value='60';get('water-level').oninput();
  assert.equal(get('water-card').dataset.low,'true');
  assert.equal(get('notice-card').dataset.kind,'low');
  assert.equal(get('notice-count').textContent,'1');
  get('online').checked=true;get('online').onchange();
  get('revoke').onclick();get('sync').onclick();
  assert.equal(get('notice-card').dataset.kind,'stopped');
  assert.match(get('notice-title').textContent,/4.01 Unauthorized/);
  assert.equal(get('observer-count').textContent,'0');
  assert.equal(get('notice-count').textContent,'2');
  get('refill').onclick();
  assert.equal(get('notice-count').textContent,'2');
  assert.equal(get('water-card').dataset.low,'false');
});
