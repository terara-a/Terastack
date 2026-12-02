import {WorkplaceDemo} from './model.js';
const $=id=>document.getElementById(id);
const show=(id,value)=>{$(id).textContent=typeof value==='string'?value:JSON.stringify(value,null,2);};
const errors={login_required:'先に役を選んで認証してください。',assignment_inactive:'勤務・招待が有効期間外です。既存セッションでも利用できません。',work_token_invalid:'現場API用トークンが期限切れです。再認証してください。',permission_denied:'この役・割当には対象作業の権限がありません。',self_inspection_denied:'組み立て担当者と同じ本人です。社内OPの別subでも自己検品は拒否します。',assembly_incomplete:'先に残りの組み立てを完了してください。',inspection_required:'出荷承認には合格の検品結果が必要です。',draft_required:'先に所見の下書きを保存してください。',invalid_opinion:'所見は1〜1000文字で入力してください。',time_cannot_reverse:'この操作では時計を戻せません。「最初から」でリセットできます。',work_locked:'検品・出荷の記録があるため、この操作はできません。',already_approved:'すでに出荷承認済みです。'};
let demo;
const enable=ready=>document.querySelectorAll('button').forEach(button=>{button.disabled=!ready;});
function render() {
  const s=demo.snapshot();
  $('clock').textContent=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'short'}).format(new Date(s.now))+'（日本時間）';
  const current=s.session,work=s.workRecords.find(w=>w.id===current?.work);
  $('current-assignment').textContent=current?current.assignmentId+' / '+current.work:'未認証';
  $('current-sub').textContent=current?current.sub.slice(0,12)+'…'+current.sub.slice(-6):'—';
  $('current-progress').textContent=work?work.completed+' / '+work.target+' 台':'—';
  $('current-comparison').textContent=current?.comparison?(current.comparison.sameReference?'直前と同じ参照番号。subは新しい値です。':'直前とは異なる参照番号です。'):'認証すると今回の割当を表示します。';
  show('session',s.session??'未認証');show('products',s.workRecords);show('opinions',s.opinions);show('attendance',s.attendanceExport);
  $('events').replaceChildren(...s.events.map(event=>{const li=document.createElement('li');li.textContent=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(event.at))+' '+event.text;return li;}));
}
async function run(action,label='準備') {
  enable(false);$('status').dataset.error='false';show('backoffice','管理側の確認結果はここにだけ表示します。');
  try { const result=await action();render();if(result!==undefined) show('response',result);$('status').textContent=typeof result==='string'?result:label+'：完了。割当と進捗、下のAPI応答を確認できます。'; }
  catch(error) { if(demo) render();$('status').dataset.error='true';$('status').textContent='拒否：'+(errors[error.message]??error.message);show('response',{error:error.message}); }
  finally {enable(Boolean(demo));}
}
for(const button of document.querySelectorAll('[data-login]')) button.addEventListener('click',()=>run(async()=>{
  show('authentication','認証処理中…');$('opinion').value='';
  let result;
  try {result=await demo.login(button.dataset.login);}
  catch(error) {show('authentication',{error:error.message});throw error;}
  show('authentication',result);
  if(result.session.permissions.includes('opinion:write')) $('opinion').value=demo.readDraft();
  return {assignmentId:result.session.assignmentId,work:result.session.work,permissions:result.session.permissions};
},button.textContent));
const actions={
  read:()=>demo.readProgress(),'read-old':()=>demo.readProgress('WO-42'),
  assemble:()=>{demo.completeAssembly();return demo.readProgress();},
  'clock-out':()=>{demo.clockOut();return '割当IDと終業時刻を労務へ返しました。';},
  inspect:()=>{demo.inspect();return demo.readProgress();},
  approve:()=>{demo.approveShipment();return demo.readProgress();},
  'save-draft':()=>{demo.saveDraft($('opinion').value);return '招待の割当IDに下書きを保存しました。';},
  'read-draft':()=>{const draft=demo.readDraft();$('opinion').value=draft;return {draft};},
  submit:()=>{demo.submitOpinion();$('opinion').value='';return '所見を製品記録へ提出しました。';},
  'next-day':()=>{demo.nextDay();return '時計を1日進めました。認証し直してから操作してください。';},
  'next-week':()=>{demo.nextWeek();return '翌週の勤務か次の招待で認証してください。';},
  'near-expiry':()=>{demo.nearInvitationExpiry();return '招待期限の1分前です。外部担当者で認証してください。';},
  expire:()=>{demo.expireInvitation();return '招待が終了しました。「進捗を取得」で既存セッションからのアクセスを試してください。';},
  backoffice:()=>{show('backoffice',demo.backoffice());return '本人との対応は管理側の確認欄だけに表示しました。';}
};
for(const button of document.querySelectorAll('[data-action]')) button.addEventListener('click',()=>run(actions[button.dataset.action],button.textContent));
async function reset() {
  demo=await WorkplaceDemo.create();$('opinion').value='';show('authentication','まだ認証していません。');show('response','作業者で再認証し、12台完了の進捗を取得してください。');
}
$('reset').addEventListener('click',()=>run(reset));
run(reset);
