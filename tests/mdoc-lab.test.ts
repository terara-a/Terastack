import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Tagged} from 'cborg';
import {fields, prepare, devicePayload, unpack, inspect, namespace} from '../examples/mdoc-lab/protocol.js';
import {demoDocument, encryptDemo} from '../examples/mdoc-lab/demo.js';

const origin = 'https://example.com';
const session = () => prepare(origin, ['age_over_18']);

test('OpenID4VP 1.0 Appendix B.2.6.2 DC API handover example', async () => {
  const jwk = {kty:'EC', crv:'P-256', x:'DxiH5Q4Yx3UrukE2lWCErq8N8bqC9CHLLrAwLz5BmE0',
    y:'XtLM4-3h5o3HUH0MHVJV0kyq0iBlrBwlh8qEDMZ4-Pc', use:'enc', alg:'ECDH-ES', kid:'1'};
  const request = {data:{nonce:'exc7gBkxjx1rdc9udRrveKvSsJIq80avlXeLHhGwqtA',client_metadata:{jwks:{keys:[jwk]}}}};
  const payload = await devicePayload(origin, request, new Tagged(24, Uint8Array.of(0xa0)));
  const [name,[reader,device,[label,hash]]] = unpack(unpack(payload).value);
  assert.equal(name,'DeviceAuthentication');
  assert.equal(reader,null);
  assert.equal(device,null);
  assert.equal(label,'OpenID4VPDCAPIHandover');
  assert.equal(Buffer.from(hash).toString('hex'),'fbece366f4212f9762c74cfdbf83b8c69e371d5d68cea09cb4c48ca6daab761a');
});

test('DCQL restricts attributes and each request has a new ephemeral key and nonce',async()=>{
  const a = await session(), b = await session();
  const data = a.request.data;
  assert.equal(a.request.protocol,'openid4vp-v1-unsigned');
  assert.equal(data.response_mode,'dc_api.jwt');
  assert.equal(data.client_id,undefined);
  assert.deepEqual(data.dcql_query.credentials[0].claims,[{path:[namespace,'age_over_18'],intent_to_retain:false}]);
  assert.notEqual(data.nonce,b.request.data.nonce);
  assert.notEqual(data.client_metadata.jwks.keys[0].x,b.request.data.client_metadata.jwks.keys[0].x);
  assert.equal(data.client_metadata.jwks.keys[0].d,undefined);
  assert.equal(a.privateKey.extractable,false);
  for (const invalid of [[],['portrait'],['family_name','family_name']])
    await assert.rejects(prepare(origin,invalid),/selection/);
});

test('JWE → CBOR → issuer and device signatures → selected attributes',async()=>{
  const s = await prepare(origin, fields);
  const response = await encryptDemo(s.request, await demoDocument(s.request, origin));
  const result = await inspect(s,Object.create(response));
  assert.deepEqual(result.attributes,{age_over_18:true,issuing_country:'JP',family_name:'サンプル'});
  assert.equal(result.header.enc,'A128GCM');
  assert.match(result.fingerprint,/^[\w-]{43}$/);
});

test('rejects plaintext, wallet errors, wrong protocol, wrong key and changed ciphertext',async()=>{
  const s = await session();
  const c = await encryptDemo(s.request, await demoDocument(s.request, origin));
  await assert.rejects(inspect(s,{...c,data:{vp_token:{}}}),/encrypted/);
  await assert.rejects(inspect(s,{...c,data:{error:'denied'}}),/wallet/);
  await assert.rejects(inspect(s,{...c,protocol:'other'}),/protocol/);
  await assert.rejects(inspect(await session(),c),/decrypt/);
  const parts = c.data.response.split('.');
  parts[3] = (parts[3][0]==='A'?'B':'A') + parts[3].slice(1);
  await assert.rejects(inspect(s,{...c,data:{response:parts.join('.')}}),/decrypt/);
});

test('tampering inside a freshly authenticated JWE fails before releasing attributes',async()=>{
  const s = await session();
  const doc = await demoDocument(s.request, origin);
  const check = async reason => assert.rejects(inspect(s,await encryptDemo(s.request,doc)),reason);
  const issuerSig = doc.issuerSigned.issuerAuth[3];
  issuerSig[0] ^= 1;
  await check(/issuer/);
  issuerSig[0] ^= 1;
  const item = doc.issuerSigned.nameSpaces[namespace][0].value;
  item[item.length-1] ^= 1;
  await check(/digest/);
  item[item.length-1] ^= 1;
  doc.deviceSigned.deviceAuth.deviceSignature[3][0] ^= 1;
  await check(/device/);
});

test('a valid presentation cannot be substituted across origins, nonces, response keys or claims',async()=>{
  const s = await session();
  const doc = await demoDocument(s.request,origin);
  const c = await encryptDemo(s.request,doc);
  await assert.rejects(inspect({...s,origin:'https://other.example'},c),/device/);
  await assert.rejects(inspect({...s,names:['family_name']},c),/claims/);
  const b = await session();
  b.request.data.nonce = s.request.data.nonce;
  await assert.rejects(inspect(b,await encryptDemo(b.request,doc)),/device/);
  s.request.data.nonce = 'changed';
  await assert.rejects(inspect(s,c),/device/);
});
