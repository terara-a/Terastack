import test from 'node:test';
import assert from 'node:assert/strict';
import {createLab,AceClient,ResourceServer} from '../site/samples/ace-oauth/protocol/ace.js';
import {keyPair,tokenHash,b64,unb64,verifyCwt} from '../site/samples/ace-oauth/protocol/cwt.js';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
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
test('sample entry points use local bundles; APK has network permission only',async()=>{
  const manifest=await readFile('mobile/ace/android/app/src/main/AndroidManifest.xml','utf8');
  assert.match(manifest,/android.permission.INTERNET/);
  assert.doesNotMatch(manifest,/android.permission.(NFC|CAMERA|RECORD_AUDIO)/);
  for(const [file,bundle] of [['index.html','lab.bundle.js'],['client.html','client.bundle.js']]){
    const html=await readFile('site/samples/ace-oauth/'+file,'utf8');
    assert.ok(html.includes(bundle));assert.match(html,/script-src 'self'/);
  }
});
