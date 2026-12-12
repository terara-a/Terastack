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
