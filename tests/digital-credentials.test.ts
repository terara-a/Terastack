import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PROTOCOL,DEFAULT_QUERY,buildRequest,supportStatus,inspectResponse,createPresentationClient,sampleResponse} from '../site/samples/digital-credentials/presentation.js';
const query=JSON.stringify(DEFAULT_QUERY);
test('minimal age query requests only age_over_18; every unsigned dc_api invocation gets a fresh nonce',()=>{
  const a=buildRequest(query),b=buildRequest(query);
  assert.equal(a.protocol,PROTOCOL);assert.equal(a.data.response_mode,'dc_api');assert.equal(a.data.response_type,'vp_token');
  assert.match(a.data.nonce,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(a.data.nonce,b.data.nonce);
  assert.deepEqual(a.data.dcql_query.credentials[0].claims,[{path:['org.iso.18013.5.1','age_over_18']}]);
  for(const key of ['client_id','state','expected_origins','response_uri','redirect_uri','request_uri']) assert.ok(!(key in a.data));
});
test('invalid JSON, non-object query, empty/oversized lists and duplicate IDs never reach the API',()=>{
  for(const text of ['bad','null','[]','{}','{"credentials":[]}',JSON.stringify({credentials:[{id:'same',format:'mso_mdoc'},{id:'same',format:'mso_mdoc'}]}),JSON.stringify({credentials:[{id:'one'}]}),JSON.stringify({credentials:[{id:1,format:'mso_mdoc'}]}),JSON.stringify({credentials:Array.from({length:9},(_,i)=>({id:String(i),format:'mso_mdoc'}))})]) assert.throws(()=>buildRequest(text),/query/);
  assert.throws(()=>buildRequest('x'.repeat(32769)),/query_too_large/);
  const other=buildRequest(JSON.stringify({credentials:[{id:'custom',format:'dc+sd-jwt',meta:{vct_values:['https://example.org/test']}}]}));
  assert.equal(other.data.dcql_query.credentials[0].format,'dc+sd-jwt');
});
test('support checks distinguish API, protocol permission and missing optional detection without implying wallet availability',()=>{
  const args={DigitalCredential:class {},credentials:{get(){}},secure:true,topLevel:true};
  assert.equal(supportStatus({...args,secure:false}).reason,'https_required');assert.equal(supportStatus({...args,topLevel:false}).reason,'top_level_required');
  assert.equal(supportStatus({...args,DigitalCredential:undefined}).available,false);
  assert.equal(supportStatus({...args,credentials:undefined}).available,false);
  assert.equal(supportStatus(args).reason,'protocol_check_unavailable');
  class Denied {static userAgentAllowsProtocol(){return false;}}
  class Allowed {static userAgentAllowsProtocol(p){return p===PROTOCOL;}}
  assert.equal(supportStatus({...args,DigitalCredential:Denied}).reason,'protocol_not_allowed');
  assert.equal(supportStatus({...args,DigitalCredential:Allowed}).available,true);
});
test('DigitalCredential prototype properties are read explicitly; all data remains unverified and errors stay errors',()=>{
  class Response {get type(){return 'digital';}get protocol(){return PROTOCOL;}get data(){return {vp_token:{age:['opaque-not-verified']}};}}
  const result=inspectResponse(new Response());assert.equal(result.kind,'presentation');assert.equal(result.verification,'未検証');assert.match(result.preview,/opaque-not-verified/);
  assert.equal(inspectResponse({type:'digital',protocol:PROTOCOL,data:{error:'access_denied'}}).kind,'protocol-error');
  assert.equal(inspectResponse({type:'digital',protocol:PROTOCOL,data:{response:'opaque-encrypted-value'}}).kind,'unrecognised-response');
  assert.equal(inspectResponse({type:'digital',protocol:PROTOCOL,data:{}}).kind,'unrecognised-response');
  for(const value of [null,{...sampleResponse(),type:'password'},{...sampleResponse(),protocol:'other'},{...sampleResponse(),data:null}]) assert.throws(()=>inspectResponse(value),/credential/);
  const large=inspectResponse({type:'digital',protocol:PROTOCOL,data:{vp_token:{age:['x'.repeat(100000)]}}});assert.equal(large.preview.length,65536);assert.equal(large.truncated,true);
});
function setup() {
  const pending=[],states=[],results=[],errors=[];
  const credentials={get(options){return new Promise((resolve,reject)=>pending.push({options,resolve,reject}));}};
  return {pending,states,results,errors,client:createPresentationClient({credentials,onState:s=>states.push(s),onResult:r=>results.push(r),onError:e=>errors.push(e)})};
}
test('get is invoked synchronously with required mediation, correct digital options and a request-bound origin',async()=>{
  const {client,pending,results,states}=setup(),request=buildRequest(query),expected=structuredClone(request);
  const run=client.request(request,'https://verifier.example');assert.equal(pending.length,1);assert.equal(states.at(-1),'requesting');
  assert.equal(pending[0].options.mediation,'required');assert.deepEqual(pending[0].options.digital.requests,[expected]);
  request.data.nonce='mutated';pending[0].resolve(sampleResponse());assert.equal(await run,true);
  assert.equal(results[0].request.data.nonce,expected.data.nonce);assert.equal(results[0].origin,'https://verifier.example');assert.equal(states.at(-1),'idle');
});
test('cancel/clear prevents a late result from restoring data or overriding a new pending request',async()=>{
  const {client,pending,states,results,errors}=setup();const old=client.request(buildRequest(query),'https://v.example');
  assert.equal(await client.request(buildRequest(query),'https://v.example'),false);assert.equal(pending.length,1);
  client.cancel();assert.equal(pending[0].options.signal.aborted,true);
  const fresh=client.request(buildRequest(query),'https://v.example');pending[0].resolve(sampleResponse());assert.equal(await old,false);
  assert.equal(states.at(-1),'requesting');assert.deepEqual(results,[]);assert.deepEqual(errors,[]);
  pending[1].resolve(sampleResponse());assert.equal(await fresh,true);assert.equal(results.length,1);
});
test('API rejection, no result and wallet protocol errors are separated; stale cancellations do not surface as fresh errors',async()=>{
  const {client,pending,results,errors}=setup();
  const denied=client.request(buildRequest(query),'https://v.example');pending[0].reject(new DOMException('denied','NotAllowedError'));assert.equal(await denied,false);assert.equal(errors[0].name,'NotAllowedError');
  const empty=client.request(buildRequest(query),'https://v.example');pending[1].resolve(null);assert.equal(await empty,false);assert.equal(errors[1].message,'no_credential');
  const protocolError=client.request(buildRequest(query),'https://v.example');pending[2].resolve({type:'digital',protocol:PROTOCOL,data:{error:'invalid_request'}});assert.equal(await protocolError,true);assert.equal(results[0].result.kind,'protocol-error');
  const old=client.request(buildRequest(query),'https://v.example');client.cancel();pending[3].reject(new DOMException('abort','AbortError'));assert.equal(await old,false);assert.equal(errors.length,2);
});

import {createHash, createPrivateKey, verify, X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createMyNumberHandler, createMyNumberRequest} from '../examples/google-wallet/request.js';
import {bindMyNumber, prepareMyNumberPresentation, SIGNED_PROTOCOL} from '../site/samples/digital-credentials/google-wallet.js';

const origin = 'https://rp.example';
function fixture() {
  // Ephemeral, self-signed fixture. No RP secrets or real document identifiers.
  const pem = execFileSync('openssl', ['req','-new','-x509','-nodes','-newkey','ec',
    '-pkeyopt','ec_paramgen_curve:P-256','-subj','/CN=rp.example','-keyout','-','-out','-'],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  return {origin,certificate:pem.slice(pem.indexOf('-----BEGIN CERTIFICATE')),
    signingKey:createPrivateKey(pem),metadata:'dGVzdA',
    profile:{doctype:'example.test',paths:[['example.ns','example_claim']]}};
}
test('RP signs the configured mdoc request and keeps fresh response keys server-side',()=>{
  const config=fixture(), cert=new X509Certificate(config.certificate);
  const {request,session}=createMyNumberRequest(config);
  const [h,p,s]=request.data.request.split('.');
  assert.equal(request.protocol,SIGNED_PROTOCOL);
  assert.ok(verify('sha256',Buffer.from(h+'.'+p),{key:cert.publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')));
  const header=JSON.parse(Buffer.from(h,'base64url').toString());
  const payload=JSON.parse(Buffer.from(p,'base64url').toString());
  assert.deepEqual(header.x5c,[cert.raw.toString('base64')]);
  assert.equal(payload.client_id,'x509_hash:'+createHash('sha256').update(cert.raw).digest('base64url'));
  assert.deepEqual(payload.expected_origins,[origin]);
  assert.equal(payload.response_mode,'dc_api.jwt');
  assert.equal(payload.client_metadata.gw_rp_metadata_bytes,config.metadata);
  assert.deepEqual(payload.dcql_query.credentials,[{id:'mynumber',format:'mso_mdoc',meta:{doctype_value:'example.test'},
    claims:[{path:config.profile.paths[0],intent_to_retain:false}]}]);
  assert.equal(payload.nonce,session.nonce);
  assert.equal(payload.client_metadata.jwks.keys[0].d,undefined);
  assert.equal(payload.client_metadata.jwks.keys[0].x,session.privateKey.export({format:'jwk'}).x);
  const retry=createMyNumberRequest(config);
  assert.notEqual(retry.session.nonce,session.nonce);
  assert.notEqual(retry.session.jwk.x,session.jwk.x);
  for(const bad of [{origin:'http://rp.example'},{origin:origin+'/path'},{metadata:''},{profile:undefined},
    {profile:{doctype:'test',paths:[]}},{signingKey:fixture().signingKey}])
    assert.throws(()=>createMyNumberRequest({...config,...bad}));
});

test('RP → signed DC API → opaque JWE → one-time server session',async()=>{
  const store=new Map(), received=[];
  const handler=createMyNumberHandler(fixture(),{
    put(id,session,ttl){assert.equal(ttl,120);store.set(id,session);},
    take(id){const session=store.get(id);store.delete(id);return session;}
  },(response,session)=>{received.push({response,session});return response==="abc..iv.cipher.tag";});
  const post=(body,source=origin)=>handler(new Request(origin+'/api',{method:'POST',
    headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(body)}));
  assert.equal((await post({action:'prepare'},'https://other.example')).status,403);
  const res=await post({action:'prepare'});
  assert.equal(res.headers.get('cache-control'),'no-store');
  const body=await res.json();
  assert.deepEqual(Object.keys(body).sort(),['id','request']);
  const {id,request}=body;
  const {pending,credentials}=walletMock();
  const wallet=prepareMyNumberPresentation(request,credentials);
  const result=wallet.present();
  assert.deepEqual(pending[0].options.digital.requests,[request]);
  await assert.rejects(wallet.present(),/already_used/);
  pending[0].resolve({type:'digital',protocol:SIGNED_PROTOCOL,data:{response:'abc..iv.cipher.tag'}});
  const submit={action:'submit',id,response:await result};
  assert.equal((await post(submit)).status,204);
  assert.equal((await post(submit)).status,409);
  assert.equal(received.length,1);
  assert.equal(received[0].response,'abc..iv.cipher.tag');
  assert.ok(received[0].session.privateKey);
  const next=await (await post({action:'prepare'})).json();
  assert.equal((await post({...submit,id:next.id,response:'invalid'})).status,422);
});
function walletMock(){
  const pending=[];
  return {pending,credentials:{secure:true,topLevel:true,DigitalCredential:{userAgentAllowsProtocol:p=>p===SIGNED_PROTOCOL},
    credentials:{get:options=>new Promise(resolve=>pending.push({options,resolve}))}}};
}
test('no unsigned fallback, plaintext response, wallet error or late result',async()=>{
  const {pending,credentials}=walletMock();
  const req={protocol:SIGNED_PROTOCOL,data:{request:'a.b.c'}};
  assert.throws(()=>prepareMyNumberPresentation(buildRequest(query),credentials),/invalid_signed/);
  assert.throws(()=>prepareMyNumberPresentation(req,{...credentials,secure:false}),/https_required/);
  for(const data of [{vp_token:{}},{error:'invalid_request'},{response:'plain'}]){
    const promise=prepareMyNumberPresentation(req,credentials).present();
    pending.pop().resolve({type:'digital',protocol:SIGNED_PROTOCOL,data});
    await assert.rejects(promise,/wallet_protocol_error|expected_encrypted_response/);
  }
  const wallet=prepareMyNumberPresentation(req,credentials);
  const promise=wallet.present();
  wallet.cancel();
  assert.ok(pending[0].options.signal.aborted);
  pending[0].resolve({type:'digital',protocol:SIGNED_PROTOCOL,data:{response:'abc..iv.cipher.tag'}});
  await assert.rejects(promise,{name:'AbortError'});
});
test('configured page prepares separately, submits only ciphertext and suppresses canceled results',async t=>{
  const {pending,credentials}=walletMock();
  const calls=[], buttons={}, id='A'.repeat(43);
  const request={protocol:SIGNED_PROTOCOL,data:{request:'a.b.c'}};
  const section={dataset:{endpoint:'/api/mynumber'},querySelector:key=>buttons[key]??={}};
  const win={DigitalCredential:credentials.DigitalCredential,isSecureContext:true,addEventListener(){}};
  win.top=win.self=win;
  for(const [key,value] of Object.entries({location:new URL(origin),window:win,navigator:credentials,
    fetch:async(url,options)=>{
      assert.equal(url.href,origin+'/api/mynumber');
      calls.push(JSON.parse(options.body));
      return Response.json({id,request});
    }})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);
  }
  bindMyNumber(section);
  const click=name=>buttons['#mynumber-'+name].onclick();
  const credential={type:'digital',protocol:SIGNED_PROTOCOL,data:{response:'abc..iv.cipher.tag',other:'unused'}};
  await click('prepare');
  assert.equal(pending.length,0);
  const first=click('present');
  click('cancel');
  pending[0].resolve(credential);
  await first;
  assert.deepEqual(calls,[{action:'prepare'}]);
  await click('prepare');
  const second=click('present');
  pending[1].resolve(credential);
  await second;
  assert.deepEqual(calls.slice(1),[{action:'prepare'},{action:'submit',id,response:credential.data.response}]);
  assert.equal(buttons['#mynumber-present'].disabled,true);
});

import {presetQuery} from '../site/samples/digital-credentials/presentation.js';
import {responseKeys,decryptResponse} from '../examples/dc-encryption.js';
import {CompactEncrypt,importJWK} from 'jose';

test('presets bind the age attribute to the correct document and namespace',()=>{
  for(const [name,doctype,ns] of [
    ['mdl','org.iso.18013.5.1.mDL','org.iso.18013.5.1'],
    ['google','com.google.wallet.idcard.1','org.iso.18013.5.1'],
    ['photo','org.iso.23220.photoid.1','org.iso.23220.1']
  ]) {
    const [c]=presetQuery(name).credentials;
    assert.equal(c.meta.doctype_value,doctype);
    assert.equal(c.claims.length,1);
    assert.deepEqual(c.claims[0].path,[ns,'age_over_18']);
  }
  const custom=presetQuery('custom',{doctype:' example ',namespace:'test',claim:'flag'});
  assert.equal(custom.credentials[0].meta.doctype_value,'example');
  assert.deepEqual(custom.credentials[0].claims[0].path,['test','flag']);
  assert.throws(()=>presetQuery('custom',{doctype:'a',namespace:' ',claim:'b'}),/invalid_custom/);
  assert.throws(()=>presetQuery('bad'),/invalid_custom/);
});

test('encrypted inspector unwraps authenticated JWE but treats the contained credential as unverified',async()=>{
  const {jwk,privateKey}=await responseKeys();
  const request=buildRequest(query,jwk);
  assert.equal(request.data.response_mode,'dc_api.jwt');
  assert.equal(request.data.client_metadata.jwks.keys[0].d,undefined);
  assert.equal(privateKey.extractable,false);
  assert.throws(()=>buildRequest(query,{...jwk,d:'private'}),/encrypted/);
  const response=await new CompactEncrypt(new TextEncoder().encode(JSON.stringify(sampleResponse().data)))
    .setProtectedHeader({alg:'ECDH-ES',enc:'A128GCM',kid:jwk.kid}).encrypt(await importJWK(jwk,'ECDH-ES'));
  const {client,pending,results}=setup();
  const run=client.request(request,origin,value=>decryptResponse(value,privateKey));
  assert.deepEqual(pending[0].options.digital.requests,[request]);
  pending[0].resolve({type:'digital',protocol:PROTOCOL,data:{response}});
  assert.equal(await run,true);
  assert.equal(results[0].result.verification,'未検証');
  assert.match(results[0].result.preview,/SAMPLE_ONLY_NOT_A_REAL_MDOC/);
});

test('encrypted inspector rejects plaintext and stale decryption while surfacing protocol errors',async()=>{
  const request=buildRequest(query,(await responseKeys()).jwk);
  const {client,pending,results,errors}=setup();
  const plain=client.request(request,origin);
  pending[0].resolve(sampleResponse());
  assert.equal(await plain,false);
  assert.equal(errors[0].message,'encrypted');
  const denied=client.request(request,origin);
  pending[1].resolve({type:'digital',protocol:PROTOCOL,data:{error:'access_denied'}});
  assert.equal(await denied,true);
  assert.equal(results[0].result.kind,'protocol-error');
  const {promise,resolve}=Promise.withResolvers();
  const late=client.request(request,origin,()=>promise);
  pending[2].resolve({type:'digital',protocol:PROTOCOL,data:{response:'delayed'}});
  await Promise.resolve();
  client.cancel();
  resolve({data:sampleResponse().data});
  assert.equal(await late,false);
  assert.equal(results.length,1);
});
