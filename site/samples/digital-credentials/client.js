import {PROTOCOL,presetQuery,buildRequest,supportStatus,createPresentationClient,inspectResponse,sampleResponse} from './presentation.js';
const $=id=>document.getElementById(id);
const environment={DigitalCredential:window.DigitalCredential,credentials:navigator.credentials,secure:window.isSecureContext,topLevel:window.top===window.self};
const support=supportStatus(environment);
const supportMessages={https_required:'HTTPSで開いてください。',top_level_required:'このページを埋め込みではなく直接開いてください。',api_unavailable:'このブラウザにはDigital Credentials APIがありません。',protocol_not_allowed:'ブラウザがopenid4vp-v1-unsignedを許可していません。',protocol_allowed:'APIとプロトコルの利用が許可されています。ウォレット・証明書の有無は未確認です。',protocol_check_unavailable:'APIは検出しました。プロトコルの事前照会は使えないため、実際の要求で確認します。'};
const errors={NotAllowedError:'提示が許可されませんでした。キャンセル、ウォレット側の方針、該当証明書がない場合などがあります。',NotSupportedError:'ブラウザ・OS・ウォレットがこの要求方式に対応していません。',AbortError:'要求を中止しました。',SecurityError:'HTTPS・ページの表示状態・ブラウザの許可を確認してください。',InvalidStateError:'他の要求を閉じ、ページを最前面に戻してもう一度試してください。',TypeError:'ブラウザまたはウォレットが要求形式を受け付けませんでした。',NetworkError:'ウォレットとの処理を完了できませんでした。',query_too_large:'DCQL queryは32768文字以内で入力してください。',invalid_query_json:'DCQL queryを正しいJSONで入力してください。',invalid_dcql_query:'credentials配列を1〜8件、重複しないidとformatを指定してください。',no_credential:'証明書の応答は返りませんでした。',unexpected_credential:'期待したDigitalCredential・プロトコル・応答データではありません。検証結果としては扱いません。'};
let state='idle';
const show=(id,value)=>{$(id).textContent=typeof value==='string'?value:JSON.stringify(value,null,2);};
const status=(text,error=false)=>{$('status').textContent=text;$('status').dataset.error=String(error);};
function clearResult() {show('response','まだ応答はありません。');show('context',{});$('source').textContent='未受信';$('result-note').textContent='受信後も、証明書の検証は行いません。';}
function display(result,source,context) {
  show('response',result.preview);show('context',context);$('source').textContent=source;
  $('result-note').textContent=(context.sample?'架空の応答を表示しています。':result.kind==='protocol-error'?'ウォレットがプロトコルエラーを返しました。':result.kind==='unrecognised-response'?'想定したvp_tokenの形式ではありません。':'提示応答を受信しました。')+' 署名・発行者の信頼・失効・holder binding・nonce/Originとの結合は未検証です。'+(result.truncated?' 表示は先頭65536文字までです。':'');
}

const encrypted=()=>$('mode').value==='dc_api.jwt';
const customFields=['doctype','namespace','claim'];
let preparing, prepared;
const labels={protocol_allowed:'許可',protocol_not_allowed:'不許可',protocol_check_unavailable:'照会不可'};
show('support',supportMessages[support.reason]);
show('protocol',PROTOCOL);
show('diagnostics',{
  Origin:location.origin, 'セキュアコンテキスト':environment.secure, '最上位ページ':environment.topLevel,
  DigitalCredential:!!environment.DigitalCredential, 'navigator.credentials.get':typeof navigator.credentials?.get==='function',
  'Web Crypto':!!crypto.subtle,
  ...Object.fromEntries([PROTOCOL,'openid4vp-v1-signed','org-iso-mdoc'].map(protocol=>{
    const {reason}=supportStatus(environment,protocol);
    return [protocol,labels[reason]??'判定不可'];
  }))
});
Object.assign(errors,{
  invalid_custom:'doctype・名前空間・属性名を入力してください。',
  encrypted:'暗号化応答の形式・サイズ・鍵IDが一致しません。',
  decrypt:'JWEの復号に失敗しました。ECDH-ES / P-256 / A128GCM に対応しています。',
  prepare_failed:'暗号鍵を準備できません。HTTPSとWeb Cryptoの対応を確認してください。'
});

function controls() {
  const busy=state!=='idle' || !!preparing;
  for(const id of ['preset','mode',...customFields,'query','preview','reset-query']) $(id).disabled=busy;
  const incomplete=$('preset').value==='custom' && !$('query').value;
  $('preview').disabled=busy || incomplete;
  $('request').disabled=busy || incomplete || !support.available || (encrypted() && !prepared);
  $('cancel').disabled=!busy;
  $('preview').textContent=encrypted()?'鍵を準備してプレビュー':'要求のプレビュー';
}
function reset() {
  preparing=prepared=undefined;
  client.cancel();
  clearResult();
  show('request-data',{});
  $('failure').hidden=true;
  show('error-detail','');
  controls();
  status(encrypted()?'鍵を準備してから提示を求めてください。':'要求内容を確認して、提示を求めてください。');
}
function failure(error,stage) {
  const code=Object.hasOwn(errors,error?.message)?error.message:error?.name??'unknown';
  const detail={stage,code,protocol:PROTOCOL,response_mode:$('mode').value};
  // Show bounded browser diagnostics via textContent. Never stringify arbitrary errors.
  if(error instanceof DOMException || error instanceof TypeError) detail.message=error.message.slice(0,512);
  show('error-detail',detail);
  $('failure').hidden=false;
  $('failure').open=true;
  status((Object.hasOwn(errors,code)?errors[code]:'要求を完了できませんでした。')+
    (encrypted() && !prepared?' 再試行には鍵を準備してください。':''),true);
}
const client=createPresentationClient({
  credentials:navigator.credentials,
  onState:next=>{
    state=next;
    controls();
    if(next==='requesting') status('ブラウザ・ウォレットで提示項目を確認してください。');
  },
  onResult:({result,request,origin})=>{
    const mode=request.data.response_mode;
    display(result,'ウォレット応答（未検証）',{origin,expectedAudience:'origin:'+origin,
      nonce:request.data.nonce,protocol:request.protocol,response_mode:mode});
    if(result.kind==='protocol-error') status('ウォレットがエラーを返しました。下の応答欄を確認してください。',true);
    else if(result.kind!=='presentation') status('応答に想定したvp_tokenがありません。',true);
    else status((mode==='dc_api.jwt'?'暗号化応答を復号しました。':'提示応答を受信しました。')+'証明書は未検証です。');
  },
  onError:error=>failure(error,['decrypt','encrypted'].includes(error?.message)?'JWE':'DC API')
});
function applyPreset() {
  reset();
  const value=$('preset').value;
  $('custom').hidden=value!=='custom';
  if(value==='manual') {
    $('editor').open=true;
    show('hint','DCQLを直接編集できます。証明書の仕様に合わせてください。');
    return;
  }
  try {
    const query=presetQuery(value,Object.fromEntries(customFields.map(id=>[id,$(id).value])));
    $('query').value=JSON.stringify(query,null,2);
    const c=query.credentials[0];
    show('hint',[c.meta.doctype_value,...c.claims[0].path].join(' / ')+
      (['photo','google'].includes(value)?' 。Google ID passは新旧の形式を個別に試せます。Googleの登録条件は引き続き適用されます。':''));
  } catch {
    $('query').value='';
    show('hint',errors.invalid_custom);
  }
  controls();
}
$('preset').onchange=applyPreset;
for(const id of customFields) $(id).oninput=applyPreset;
$('query').oninput=()=>{ $('preset').value='manual'; applyPreset(); };
$('mode').onchange=reset;
$('reset-query').onclick=()=>{
  $('preset').value='mdl';
  $('mode').value='dc_api';
  $('doctype').value=$('namespace').value='';
  $('claim').value='age_over_18';
  applyPreset();
};
function preview(keys) {
  const request=buildRequest($('query').value,keys?.jwk);
  show('request-data',request);
  return request;
}
$('preview').onclick=async()=>{
  reset();
  const run=preparing={};
  controls();
  try {
    if(encrypted()) {
      status('一時鍵を生成しています。');
      const {responseKeys,decryptResponse}=await import('./encryption.js');
      const {jwk,privateKey}=await responseKeys();
      if(preparing!==run) return;
      prepared={jwk,decrypt:response=>decryptResponse(response,privateKey)};
    }
    preview(prepared);
    $('request-data').closest('details').open=true;
    status('プレビューです。提示を求めると新しいnonceを使います。');
  } catch(error) {
    if(preparing!==run) return;
    prepared=undefined;
    failure(Object.hasOwn(errors,error.message)?error:new Error('prepare_failed'),'要求の準備');
  } finally {
    if(preparing===run) {preparing=undefined;controls();}
  }
};
$('request').onclick=()=>{
  if(document.visibilityState!=='visible') return status('ページを最前面にしてください。',true);
  if(encrypted() && !prepared) return;
  clearResult();
  $('failure').hidden=true;
  const keys=prepared;
  prepared=undefined;
  controls();
  try {client.request(preview(keys),location.origin,keys?.decrypt);}
  catch(error) {failure(error,'要求の作成');}
};
$('cancel').onclick=()=>{reset();status('要求を中止しました。');};
$('clear').onclick=reset;
$('sample').onclick=()=>{
  reset();
  display(inspectResponse(sampleResponse()),'サンプルデータ（実証明書ではありません）',{sample:true});
  status('架空の表示例です。APIは呼び出していません。');
};
window.addEventListener('pagehide',reset);
applyPreset();

if ($('mynumber').dataset.endpoint) {
  import('./google-wallet.js').then(({bindMyNumber}) => bindMyNumber($('mynumber')));
}
