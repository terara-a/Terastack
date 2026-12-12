import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Tagged} from 'cborg';
import {fields, prepare, devicePayload, unpack, inspect, namespace} from '../examples/mdoc-lab/protocol.js';
import {demoAuthority, demoDocument, encryptDemo} from '../examples/mdoc-lab/demo.js';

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

import {X509CertificateGenerator, CRLDistributionPointsExtension,
  AuthorityInfoAccessExtension, KeyUsagesExtension, KeyUsageFlags} from '@peculiar/x509';
import {algorithm} from '../examples/mdoc-lab/protocol.js';
import {multipaz, loadAnchor, reportTrust, validity, compare} from '../examples/mdoc-lab/trust.js';

test('pinned Multipaz EC anchor validates in DER and PEM and exposes CRL information', async()=>{
  const der = new Uint8Array(multipaz.rawData);
  const pem = new TextEncoder().encode(multipaz.toString('pem'));
  for (const data of [der,pem]) {
    const cert = await loadAnchor(data);
    assert.equal(Buffer.from(await cert.getThumbprint('SHA-256')).toString('hex'),
      '3a7c05a9a461057c6d9227b507d3edf4048561650d96b1063d33b09aced2d83d');
  }
  const invalid = der.slice();
  invalid[invalid.length-1] ^= 1;
  for (const input of [invalid, new Uint8Array(65537), new Uint8Array([...pem,...pem]), new Uint8Array()])
    await assert.rejects(loadAnchor(input));
  const s=await session(), doc=await demoDocument(s.request,origin);
  await assert.rejects(loadAnchor(doc.issuerSigned.issuerAuth[1].get(33)));
  const {trust}=await inspect(s,await encryptDemo(s.request,doc));
  assert.equal(trust.directMatch,false);
  assert.match(trust.iaca.crl[0],/\/crl$/);
  assert.equal(trust.revocation.checked,false);
});

test('direct issuance uses a separately selected CA, even for a matching issuer name and supplied chain',async()=>{
  const s=await session(), a=await demoAuthority(), other=await demoAuthority();
  const doc=await demoDocument(s.request,origin,a);
  const header=doc.issuerSigned.issuerAuth[1];
  header.set(33,[header.get(33),new Uint8Array(a.cert.rawData)]);
  const c=await encryptDemo(s.request,doc);
  const {trust}=await inspect(s,c,a.cert);
  assert.equal(trust.directMatch,true);
  assert.equal(trust.validity.state,'current');
  assert.equal(trust.device.algorithm,'ES256');
  assert.equal(trust.device.jwk.d,undefined);
  const wrong=(await inspect(s,c,other.cert)).trust;
  assert.equal(wrong.checks.issuerName,true);
  assert.equal(wrong.checks.issuerSignature,false);
  assert.equal(wrong.directMatch,false);
  const previous={device:trust.device.fingerprint,mso:trust.msoFingerprint};
  assert.deepEqual(compare(previous,wrong),{device:true,mso:true});
  const fresh=await inspect(s,await encryptDemo(s.request,await demoDocument(s.request,origin,a)),a.cert);
  assert.deepEqual(compare(previous,fresh.trust),{device:false,mso:false});
});

test('MSO distinguishes update due, expiry, not yet valid and malformed timestamps',()=>{
  const tag = day => new Tagged(0,'2026-01-0'+day+'T00:00:00Z');
  const info = new Map([['signed',tag(1)],['validFrom',tag(2)],['validUntil',tag(4)],['expectedUpdate',tag(3)]]);
  const at = day => validity(info,Date.parse(tag(day).value));
  assert.equal(at(1).state,'early');
  assert.equal(at(2).updateDue,false);
  assert.equal(at(3).state,'current');
  assert.equal(at(3).updateDue,true);
  assert.equal(at(3).remainingSeconds,86400);
  assert.equal(at(5).state,'expired');
  assert.equal(at(5).remainingSeconds,0);
  info.delete('expectedUpdate');
  assert.equal(at(3).state,'current');
  assert.equal(at(3).expectedUpdate,null);
  for(const bad of [tag(1),tag(2).value,new Tagged(0,'2026-02-30T00:00:00Z'),null]){
    info.set('validUntil',bad);
    assert.equal(at(3).state,'invalid');
  }
  assert.equal(validity(undefined,Date.now()).state,'invalid');
});

test('signer validity, usage and revocation hints are independent of the signature',async()=>{
  const a=await demoAuthority();
  const keys=await crypto.subtle.generateKey(algorithm,true,['sign','verify']);
  const now=Date.now();
  const cert=await X509CertificateGenerator.create({
    subject:'CN=No mDL EKU',issuer:a.cert.subject,publicKey:keys.publicKey,
    signingKey:a.privateKey,signingAlgorithm:algorithm,
    notBefore:new Date(now-60000),notAfter:new Date(now+60000),
    extensions:[new KeyUsagesExtension(KeyUsageFlags.digitalSignature,true),
      new CRLDistributionPointsExtension(['https://issuer.invalid/crl']),
      new AuthorityInfoAccessExtension({ocsp:'https://issuer.invalid/ocsp'})]
  });
  const status=new Map([['status_list',new Map([['uri','https://issuer.invalid/status']])]]);
  const report=await reportTrust({cert,anchor:a.cert,now:now+120000,payload:new Uint8Array(),
    jwk:await crypto.subtle.exportKey('jwk',keys.publicKey),mso:new Map([['status',status]])});
  assert.equal(report.checks.issuerSignature,true);
  assert.equal(report.checks.signerUsage,false);
  assert.equal(report.checks.currentCertificates,false);
  assert.equal(report.directMatch,false);
  assert.equal(report.signer.state,'expired');
  assert.deepEqual(report.signer.crl,['https://issuer.invalid/crl']);
  assert.deepEqual(report.signer.ocsp,['https://issuer.invalid/ocsp']);
  assert.deepEqual(report.revocation,{checked:false,statusPresent:true,listUri:'https://issuer.invalid/status'});
});
