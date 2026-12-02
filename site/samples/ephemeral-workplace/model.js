// All actors are in one browser. Private fields illustrate data ownership, not a security boundary.
import {DemoProvider, verifyIDToken} from '../ephemeral-subject/protocol.js';
import {randomValue, challenge, checkState} from '../pkce/protocol.js';
export const DAY = 86400000;
export const START = Date.parse('2026-12-02T12:00:00+09:00');
export const CLIENT = Object.freeze({client_id:'workplace-rp',redirect_uri:'https://workplace.example/callback',sector:'https://workplace.example',subject_type:'ephemeral'});
export const ISSUERS = Object.freeze({agency:'https://agency.example',staff:'https://employer.example',guest:'https://inspection-company.example'});
// Fixture keys represent OP account selection in the demo. They are never ID Token claims.
const ACCOUNTS = {
  worker:{op:'agency',claim:'matching_reference',ref:'match-today'},
  'worker-next':{op:'agency',claim:'matching_reference',ref:'match-next-week'},
  self:{op:'staff',claim:'staff_reference',ref:'staff-self'},
  inspector:{op:'staff',claim:'staff_reference',ref:'staff-inspector'},
  approver:{op:'staff',claim:'staff_reference',ref:'staff-approver'},
  auditor:{op:'staff',claim:'staff_reference',ref:'staff-auditor'},
  guest:{op:'guest',claim:'invitation_reference',ref:'invite-42'},
  'guest-other':{op:'guest',claim:'invitation_reference',ref:'invite-other-person'},
  'guest-next':{op:'guest',claim:'invitation_reference',ref:'invite-84'}
};
class WorkplaceProvider extends DemoProvider {
  attributes(account) {
    const fixture=ACCOUNTS[account];
    if (!fixture || ISSUERS[fixture.op]!==this.issuer) throw new Error('unknown_account');
    return {[fixture.claim]:fixture.ref};
  }
  identityClaims(record) { return record.attributes; }
}
const clone=value=>structuredClone(value);
const referenceKeys=['matching_reference','staff_reference','invitation_reference'];
const evidenceKey=(issuer,reference)=>JSON.stringify([issuer,reference]);
const requireValue=(condition,error)=>{if(!condition) throw new Error(error);};

// Employer-owned authority. The person map never enters the RP's snapshot or ID Token.
export class WorkAuthority {
  #assignments = new Map(); #references = new Map(); #tokens = new Map(); #now;
  constructor({now=()=>Date.now()}={}) {
    this.#now=now;
    const add=(account,id,person,work,permissions,from=START-DAY,until=START+30*DAY)=>{
      const a=ACCOUNTS[account];
      const assignment={id,person,work,permissions,from,until,issuer:ISSUERS[a.op],claim:a.claim,reference:a.ref};
      this.#assignments.set(id,assignment);
      this.#references.set(evidenceKey(assignment.issuer,a.ref),assignment);
    };
    add('worker','shift-today','person-A','WO-42',['progress:read','assembly:write','attendance:write'],START-4*3600000,START+6*3600000);
    add('worker-next','shift-next-week','person-A','WO-84',['progress:read','assembly:write','attendance:write'],START+7*DAY-4*3600000,START+7*DAY+6*3600000);
    add('self','staff-self','person-A','WO-42',['progress:read','inspection:write']);
    add('inspector','staff-inspector','person-B','WO-42',['progress:read','inspection:write']);
    add('approver','staff-approver','person-C','WO-42',['progress:read','shipment:approve']);
    add('auditor','staff-auditor','person-D','WO-42',['audit:read','payroll:read']);
    add('guest','invitation-42','guest-A','WO-42',['progress:read','opinion:write'],START-DAY,START+7*DAY);
    add('guest-other','invitation-other-person','guest-B','WO-42',['progress:read','opinion:write'],START-DAY,START+7*DAY);
    add('guest-next','invitation-84','guest-A','WO-84',['progress:read','opinion:write'],START+7*DAY,START+14*DAY);
  }
  #active(assignment) {
    requireValue(assignment && assignment.from<=this.#now() && this.#now()<assignment.until,'assignment_inactive');
    return assignment;
  }
  // Called by the BFF role only after signature, pinned issuer, aud, nonce and expiry validation.
  // This is not an HTTP endpoint or a standardized token-exchange protocol.
  issueForVerifiedIdentity(claims) {
    const keys=referenceKeys.filter(k=>typeof claims[k]==='string');
    requireValue(keys.length===1,'invalid_work_reference');
    const assignment=this.#references.get(evidenceKey(claims.iss,claims[keys[0]]));
    requireValue(assignment && assignment.claim===keys[0],'invalid_work_reference');
    this.#active(assignment);
    const accessToken=randomValue(),expiresAt=this.#now()+5*60000;
    this.#tokens.set(accessToken,{assignmentId:assignment.id,expiresAt});
    return {accessToken,expiresAt,assignmentId:assignment.id,work:assignment.work,permissions:clone(assignment.permissions)};
  }
  #authorize(token,permission,work) {
    const record=this.#tokens.get(token);
    requireValue(record && this.#now()<record.expiresAt,'work_token_invalid');
    const assignment=this.#active(this.#assignments.get(record.assignmentId));
    requireValue(assignment.permissions.includes(permission) && (work===undefined || assignment.work===work),'permission_denied');
    return assignment;
  }
  authorize(token,permission,work) {
    const a=this.#authorize(token,permission,work);
    return {assignmentId:a.id,work:a.work};
  }
  checkIndependentInspector(token,work,assemblyReferences) {
    const inspector=this.#authorize(token,'inspection:write',work);
    requireValue(assemblyReferences.every(id=>this.#assignments.has(id)),'unknown_assembler');
    requireValue(assemblyReferences.every(id=>this.#assignments.get(id).person!==inspector.person),'self_inspection_denied');
    return {assignmentId:inspector.id,independent:true};
  }
  resolveForAudit(token,reference) {
    const a=this.#assignments.get(reference);
    requireValue(a,'unknown_audit_reference');
    this.#authorize(token,'audit:read',a.work);
    return {assignmentId:a.id,person:a.person};
  }
  resolveForPayroll(token,reference) {
    const a=this.#assignments.get(reference);
    requireValue(a,'unknown_payroll_reference');
    this.#authorize(token,'payroll:read',a.work);
    return {assignmentId:a.id,person:a.person};
  }
  invitationExpiry() { return this.#assignments.get('invitation-42').until; }
}

export class WorkplaceDemo {
  #providers; #authority; #clock=START; #session=null; #lastClaims=null; #sessionView=null;
  #works; #drafts=new Map(); #opinions=[]; #attendance=[]; #events=[]; #sequence=0;
  constructor(providers) {
    this.#providers=providers;
    this.#authority=new WorkAuthority({now:()=>this.#clock});
    this.#works=new Map([
      ['WO-42',{id:'WO-42',target:20,completed:12,procedureVersion:'assembly-v3',assemblers:['shift-today'],inspection:null,shipment:null}],
      ['WO-84',{id:'WO-84',target:20,completed:0,procedureVersion:'assembly-v3',assemblers:[],inspection:null,shipment:null}]
    ]);
  }
  static async create() {
    const demo=new WorkplaceDemo({});
    // Separate keys and issuers for agency, employer and inspection company.
    for(const [op,issuer] of Object.entries(ISSUERS)) {
      const provider=await WorkplaceProvider.create({issuer,now:()=>demo.#clock});
      provider.register(CLIENT);demo.#providers[op]=provider;
    }
    return demo;
  }
  #log(text) { this.#events.unshift({at:new Date(this.#clock).toISOString(),text});this.#events=this.#events.slice(0,40); }
  async login(account) {
    const fixture=ACCOUNTS[account];requireValue(fixture,'unknown_account');
    // A failed login must not retain an earlier actor's privileges.
    this.#session=null;this.#sessionView=null;
    const provider=this.#providers[fixture.op],issuer=ISSUERS[fixture.op];
    const verifier=randomValue(),state=randomValue(),nonce=randomValue();
    const request={response_type:'code',client_id:CLIENT.client_id,redirect_uri:CLIENT.redirect_uri,scope:'openid',state,nonce,code_challenge:await challenge(verifier),code_challenge_method:'S256'};
    const callback=new URL(provider.authorize(request,account));
    checkState(state,callback.searchParams.get('state'));
    const token=await provider.exchange({grant_type:'authorization_code',client_id:CLIENT.client_id,redirect_uri:CLIENT.redirect_uri,code:callback.searchParams.get('code'),code_verifier:verifier});
    const claims=await verifyIDToken(token.id_token,await provider.jwks(),{issuer,client_id:CLIENT.client_id,nonce,now:this.#clock});
    const grant=this.#authority.issueForVerifiedIdentity(claims);
    const referenceKey=fixture.claim;
    const previous=this.#lastClaims;
    this.#session={...grant,claims};this.#lastClaims=claims;
    this.#sessionView={issuer,sub:claims.sub,referenceType:referenceKey,reference:claims[referenceKey],assignmentId:grant.assignmentId,work:grant.work,permissions:grant.permissions,tokenIssuer:'就業先の権限管理（模擬）',tokenAudience:'現場API（模擬）',tokenExpiresAt:new Date(grant.expiresAt).toISOString(),comparison:previous?{sameIssuer:previous.iss===issuer,sameSub:previous.iss===issuer && previous.sub===claims.sub,sameReference:previous.iss===issuer && previous[referenceKey]===claims[referenceKey]}:null};
    this.#log('ID Token検証 → 勤務・招待の照会 → 現場API用トークン発行：'+grant.assignmentId);
    return clone({request,claims,registration:CLIENT,metadata:provider.metadata(),session:this.#sessionView});
  }
  #current() { requireValue(this.#session,'login_required');return this.#session; }
  #resource(permission,work) {
    const session=this.#current(),resource=work??session.work;
    const auth=this.#authority.authorize(session.accessToken,permission,resource);
    return {session,auth,record:this.#works.get(resource)};
  }
  readProgress(work) { const {record}=this.#resource('progress:read',work);return clone(record); }
  completeAssembly() {
    const {auth,record}=this.#resource('assembly:write');
    requireValue(!record.inspection && !record.shipment,'work_locked');
    record.completed=record.target;
    if(!record.assemblers.includes(auth.assignmentId)) record.assemblers.push(auth.assignmentId);
    this.#log(record.id+'：20台の組み立て完了（'+auth.assignmentId+'）');
  }
  clockOut() {
    const {auth}=this.#resource('attendance:write');
    this.#attendance.push({assignmentId:auth.assignmentId,type:'clock_out',at:new Date(this.#clock).toISOString()});
    this.#log('労務への打刻：割当IDと終業時刻');
  }
  inspect() {
    const {session,record}=this.#resource('inspection:write');
    requireValue(record.completed===record.target,'assembly_incomplete');
    requireValue(!record.inspection && !record.shipment,'work_locked');
    const check=this.#authority.checkIndependentInspector(session.accessToken,record.id,record.assemblers);
    record.inspection={id:'inspection-'+(++this.#sequence),result:'pass',procedureVersion:record.procedureVersion,inspectorReference:check.assignmentId,at:new Date(this.#clock).toISOString()};
    this.#log('別人の照合結果を確認 → '+record.id+'の検品合格を保存');
  }
  approveShipment() {
    const {auth,record}=this.#resource('shipment:approve');
    requireValue(record.inspection?.result==='pass','inspection_required');
    requireValue(!record.shipment,'already_approved');
    record.shipment={inspectionId:record.inspection.id,approverReference:auth.assignmentId,at:new Date(this.#clock).toISOString()};
    this.#log(record.id+'：検品結果・承認時刻・承認者参照を保存');
  }
  saveDraft(text) {
    const {auth}=this.#resource('opinion:write');
    requireValue(typeof text==='string' && text.trim().length>0 && text.length<=1000,'invalid_opinion');
    this.#drafts.set(auth.assignmentId,text.trim());this.#log('招待にひも付く所見下書きを保存：'+auth.assignmentId);
  }
  readDraft() { const {auth}=this.#resource('opinion:write');return this.#drafts.get(auth.assignmentId)??''; }
  submitOpinion() {
    const {auth}=this.#resource('opinion:write'),text=this.#drafts.get(auth.assignmentId);
    requireValue(text,'draft_required');
    this.#opinions.push({id:'opinion-'+(++this.#sequence),work:auth.work,invitationReference:auth.assignmentId,text,at:new Date(this.#clock).toISOString()});
    this.#drafts.delete(auth.assignmentId);this.#log('提出した所見を製品記録へ保存（招待終了後も保持）');
  }
  backoffice() {
    const session=this.#current();
    // Explicit privileged role; results are returned only to the management view.
    const shipment=this.#works.get('WO-42').shipment;
    const audit=shipment?{...clone(shipment),...this.#authority.resolveForAudit(session.accessToken,shipment.approverReference)}:null;
    this.#authority.authorize(session.accessToken,'audit:read');
    const payroll=this.#attendance.map(event=>({...event,...this.#authority.resolveForPayroll(session.accessToken,event.assignmentId)}));
    return {audit,payroll};
  }
  nextDay() { this.#clock+=DAY;this.#log('時計を1日進めました。再認証が必要です。'); }
  nextWeek() { requireValue(this.#clock<=START+7*DAY,'time_cannot_reverse');this.#clock=START+7*DAY;this.#log('翌週へ。新しい勤務・招待には別の参照番号を使用します。'); }
  nearInvitationExpiry() { const t=this.#authority.invitationExpiry()-60000;requireValue(this.#clock<=t,'time_cannot_reverse');this.#clock=t;this.#log('招待終了の1分前。外部担当者で再認証してください。'); }
  expireInvitation() { const t=this.#authority.invitationExpiry();requireValue(this.#clock<=t,'time_cannot_reverse');this.#clock=t;this.#log('招待期限に到達。既存トークンでも毎回の有効性確認で拒否します。'); }
  snapshot() {
    // Teaching dashboard can view stored records; protected access goes through readProgress/readDraft.
    return clone({now:new Date(this.#clock).toISOString(),session:this.#sessionView,workRecords:[...this.#works.values()],opinions:this.#opinions,attendanceExport:this.#attendance,events:this.#events});
  }
}
