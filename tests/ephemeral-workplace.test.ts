import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WorkplaceDemo,WorkAuthority,START,DAY,ISSUERS} from '../site/samples/ephemeral-workplace/model.js';
import {DemoProvider,verifyIDToken} from '../site/samples/ephemeral-subject/protocol.js';
const rejects=(action,message)=>assert.throws(action,new RegExp(message));

test('new signed sub resumes the same shift without an RP person ID; ID Token is bound to issuer and client',async()=>{
  const d=await WorkplaceDemo.create();const a=await d.login('worker');const b=await d.login('worker');
  assert.notEqual(a.claims.sub,b.claims.sub);assert.equal(a.claims.matching_reference,b.claims.matching_reference);
  assert.equal(a.session.assignmentId,b.session.assignmentId);assert.equal(d.readProgress().completed,12);
  assert.deepEqual(b.session.comparison,{sameIssuer:true,sameSub:false,sameReference:true});
  assert.equal(b.registration.subject_type,'ephemeral');assert.ok(b.metadata.subject_types_supported.includes('ephemeral'));
  assert.ok(!('subject_type' in b.request));assert.equal(b.request.scope,'openid');assert.equal(b.claims.iss,ISSUERS.agency);
  assert.equal(b.claims.aud,b.registration.client_id);assert.ok(b.claims.nonce);assert.ok(b.claims.exp>b.claims.iat);
  assert.ok(!JSON.stringify({a,b,rp:d.snapshot()}).includes('person-A'));
});
test('assembly, attendance, independent inspection and shipment retain bounded accountability references',async()=>{
  const d=await WorkplaceDemo.create();await d.login('worker');d.completeAssembly();d.clockOut();
  assert.equal(d.readProgress().completed,20);assert.equal(d.snapshot().attendanceExport[0].assignmentId,'shift-today');
  await d.login('inspector');d.inspect();const inspected=d.readProgress();
  await d.login('approver');d.approveShipment();const shipped=d.readProgress();
  assert.equal(shipped.shipment.inspectionId,inspected.inspection.id);assert.equal(shipped.inspection.procedureVersion,'assembly-v3');
  assert.equal(shipped.shipment.approverReference,'staff-approver');rejects(()=>d.backoffice(),'permission_denied');
  await d.login('auditor');assert.deepEqual(d.backoffice().audit,{...shipped.shipment,assignmentId:'staff-approver',person:'person-C'});
  assert.equal(d.backoffice().payroll[0].person,'person-A');
  assert.ok(!JSON.stringify(d.snapshot()).includes('person-A'));
});
test('self inspection is denied across different OPs and subjects; partial assembly and missing evidence fail closed',async()=>{
  const d=await WorkplaceDemo.create();const worker=await d.login('worker');
  await d.login('inspector');rejects(()=>d.inspect(),'assembly_incomplete');
  await d.login('worker');d.completeAssembly();
  const self=await d.login('self');assert.notEqual(worker.claims.iss,self.claims.iss);assert.notEqual(worker.claims.sub,self.claims.sub);
  rejects(()=>d.inspect(),'self_inspection_denied');assert.equal(d.readProgress().inspection,null);
  await d.login('approver');rejects(()=>d.approveShipment(),'inspection_required');assert.equal(d.readProgress().shipment,null);
});
test('guest can resume a draft on the next day, cannot inspect/approve/clock out, and cannot borrow another invitation draft',async()=>{
  const d=await WorkplaceDemo.create();const a=await d.login('guest');d.saveDraft('追加確認の下書き');
  d.nextDay();rejects(()=>d.readDraft(),'work_token_invalid');
  const b=await d.login('guest');assert.notEqual(a.claims.sub,b.claims.sub);assert.equal(d.readDraft(),'追加確認の下書き');
  for(const op of [()=>d.inspect(),()=>d.approveShipment(),()=>d.clockOut(),()=>d.completeAssembly(),()=>d.backoffice()]) rejects(op,'permission_denied');
  await d.login('guest-other');assert.equal(d.readDraft(),'');d.saveDraft('別の招待の下書き');
  await d.login('guest');assert.equal(d.readDraft(),'追加確認の下書き');d.submitOpinion();assert.equal(d.readDraft(),'');
  assert.equal(d.snapshot().opinions[0].invitationReference,'invitation-42');
});
test('invitation expiry stops an unexpired existing API token, preserves submitted opinions and rejects reauthentication',async()=>{
  const d=await WorkplaceDemo.create();d.nearInvitationExpiry();const g=await d.login('guest');d.saveDraft('提出済み所見');d.submitOpinion();
  const tokenExpiry=Date.parse(g.session.tokenExpiresAt);d.expireInvitation();assert.ok(Date.parse(d.snapshot().now)<tokenExpiry);
  for(const op of [()=>d.readProgress(),()=>d.readDraft(),()=>d.saveDraft('期限後'),()=>d.submitOpinion()]) rejects(op,'assignment_inactive');
  assert.equal(d.snapshot().opinions.length,1);await assert.rejects(d.login('guest'),/assignment_inactive/);
  rejects(()=>d.readProgress(),'login_required');assert.equal(d.snapshot().session,null);
});
test('next week uses new references and work with no borrowed progress or draft; old API resource access is refused',async()=>{
  const d=await WorkplaceDemo.create();const a=await d.login('worker');d.completeAssembly();await d.login('guest');d.saveDraft('前回だけの下書き');
  d.nextWeek();const b=await d.login('worker-next');assert.notEqual(a.claims.matching_reference,b.claims.matching_reference);assert.notEqual(a.session.assignmentId,b.session.assignmentId);
  assert.equal(d.readProgress().id,'WO-84');assert.equal(d.readProgress().completed,0);assert.equal(b.session.comparison.sameReference,false);
  rejects(()=>d.readProgress('WO-42'),'permission_denied');await d.login('guest-next');assert.equal(d.readDraft(),'');
  rejects(()=>d.readProgress('WO-42'),'permission_denied');assert.equal(d.snapshot().workRecords[0].completed,20);
});
test('inactive shifts, invalid references, issuer mixups and arbitrary tokens cannot obtain workplace access',async()=>{
  const d=await WorkplaceDemo.create();await assert.rejects(d.login('worker-next'),/assignment_inactive/);
  let now=START;const authority=new WorkAuthority({now:()=>now});
  rejects(()=>authority.issueForVerifiedIdentity({iss:ISSUERS.staff,matching_reference:'match-today'}),'invalid_work_reference');
  rejects(()=>authority.issueForVerifiedIdentity({iss:ISSUERS.agency,staff_reference:'match-today'}),'invalid_work_reference');
  rejects(()=>authority.issueForVerifiedIdentity({iss:ISSUERS.agency,matching_reference:'missing'}),'invalid_work_reference');
  rejects(()=>authority.issueForVerifiedIdentity({iss:ISSUERS.agency,matching_reference:'match-today',staff_reference:'staff-self'}),'invalid_work_reference');
  const grant=authority.issueForVerifiedIdentity({iss:ISSUERS.agency,matching_reference:'match-today'});
  rejects(()=>authority.authorize('op-token','progress:read','WO-42'),'work_token_invalid');
  rejects(()=>authority.authorize(grant.accessToken,'progress:read','WO-84'),'permission_denied');
  rejects(()=>authority.resolveForAudit(grant.accessToken,'staff-approver'),'permission_denied');
  now+=5*60000;rejects(()=>authority.authorize(grant.accessToken,'progress:read','WO-42'),'work_token_invalid');
  now=START+7*DAY;rejects(()=>authority.issueForVerifiedIdentity({iss:ISSUERS.agency,matching_reference:'match-today'}),'assignment_inactive');
});
test('trusted issuer configuration is pinned during signed ID Token verification',async()=>{
  const provider=await DemoProvider.create({issuer:ISSUERS.agency});
  provider.register({client_id:'test',redirect_uri:'https://rp.example/callback',sector:'https://rp.example',subject_type:'ephemeral'});
  const {beginAuthentication,finishAuthentication}=await import('../site/samples/ephemeral-subject/protocol.js');
  const result=await finishAuthentication(provider,await beginAuthentication(provider,{client_id:'test',redirect_uri:'https://rp.example/callback',sector:'https://rp.example',subject_type:'ephemeral'}));
  assert.equal(result.claims.iss,ISSUERS.agency);
  await assert.rejects(verifyIDToken(result.token.id_token,await provider.jwks(),{issuer:ISSUERS.guest,client_id:'test',nonce:result.claims.nonce}),/invalid_id_token/);
});
test('invalid opinions and repeated approvals do not overwrite evidence',async()=>{
  const d=await WorkplaceDemo.create();await d.login('guest');rejects(()=>d.saveDraft(' '),'invalid_opinion');rejects(()=>d.saveDraft('x'.repeat(1001)),'invalid_opinion');
  await d.login('worker');d.completeAssembly();await d.login('inspector');d.inspect();const before=d.readProgress().inspection;
  rejects(()=>d.inspect(),'work_locked');assert.deepEqual(d.readProgress().inspection,before);
  await d.login('approver');d.approveShipment();const approval=d.readProgress().shipment;rejects(()=>d.approveShipment(),'already_approved');assert.deepEqual(d.readProgress().shipment,approval);
});
