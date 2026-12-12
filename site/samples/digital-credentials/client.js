import {PROTOCOL,DEFAULT_QUERY,buildRequest,supportStatus,createPresentationClient,inspectResponse,sampleResponse} from './presentation.js';
const $=id=>document.getElementById(id);
const support=supportStatus({DigitalCredential:window.DigitalCredential,credentials:navigator.credentials,secure:window.isSecureContext,topLevel:window.top===window.self});
const supportMessages={https_required:'HTTPSで開いてください。',top_level_required:'このページを埋め込みではなく直接開いてください。',api_unavailable:'このブラウザにはDigital Credentials APIがありません。',protocol_not_allowed:'ブラウザがopenid4vp-v1-unsignedを許可していません。',protocol_allowed:'APIとプロトコルの利用が許可されています。ウォレット・証明書の有無は未確認です。',protocol_check_unavailable:'APIは検出しました。プロトコルの事前照会は使えないため、実際の要求で確認します。'};
const errors={NotAllowedError:'提示が許可されませんでした。キャンセル、ウォレット側の方針、該当証明書がない場合などがあります。',NotSupportedError:'ブラウザ・OS・ウォレットがこの要求方式に対応していません。',AbortError:'要求を中止しました。',SecurityError:'HTTPS・ページの表示状態・ブラウザの許可を確認してください。',InvalidStateError:'他の要求を閉じ、ページを最前面に戻してもう一度試してください。',TypeError:'ブラウザまたはウォレットが要求形式を受け付けませんでした。',NetworkError:'ウォレットとの処理を完了できませんでした。',query_too_large:'DCQL queryは32768文字以内で入力してください。',invalid_query_json:'DCQL queryを正しいJSONで入力してください。',invalid_dcql_query:'credentials配列を1〜8件、重複しないidとformatを指定してください。',no_credential:'証明書の応答は返りませんでした。',unexpected_credential:'期待したDigitalCredential・プロトコル・応答データではありません。検証結果としては扱いません。'};
let state='idle';
const show=(id,value)=>{$(id).textContent=typeof value==='string'?value:JSON.stringify(value,null,2);};
const status=(text,error=false)=>{$('status').textContent=text;$('status').dataset.error=String(error);};
function controls() {$('request').disabled=!support.available || state!=='idle';$('cancel').disabled=state==='idle';$('query').disabled=state!=='idle';$('preview').disabled=state!=='idle';$('reset-query').disabled=state!=='idle';}
function clearResult() {show('response','まだ応答はありません。');show('context',{});$('source').textContent='未受信';$('result-note').textContent='受信後も、証明書の検証は行いません。';}
function display(result,source,context) {
  show('response',result.preview);show('context',context);$('source').textContent=source;
  $('result-note').textContent=(context.sample?'架空の応答を表示しています。':result.kind==='protocol-error'?'ウォレットがプロトコルエラーを返しました。':result.kind==='unrecognised-response'?'想定したvp_tokenの形式ではありません。':'提示応答を受信しました。')+' 署名・発行者の信頼・失効・holder binding・nonce/Originとの結合は未検証です。'+(result.truncated?' 表示は先頭65536文字までです。':'');
}
const client=createPresentationClient({credentials:navigator.credentials,
  onState:next=>{state=next;controls();if(next==='requesting')status('ブラウザ・ウォレットで、求められた操作を確認してください。');},
  onResult:({result,request,origin})=>{display(result,'ウォレット応答（未検証）',{origin,expectedAudience:'origin:'+origin,nonce:request.data.nonce,protocol:request.protocol});status(context.sample?'架空の応答を表示しています。':result.kind==='protocol-error'?'ウォレットからエラー応答を受信しました。':result.kind==='presentation'?'提示応答を受信しました。本人確認や年齢判定は行っていません。':'形式を確認できない応答を受信しました。',result.kind!=='presentation');},
  onError:error=>{status(errors[error?.name]??errors[error?.message]??'要求を完了できませんでした。ウォレットと対応形式を確認してください。',true);}
});
$('support').textContent=supportMessages[support.reason];$('query').value=JSON.stringify(DEFAULT_QUERY,null,2);
show('protocol',PROTOCOL);status('要求内容を確認して、ボタンからウォレットを呼び出してください。');controls();
function preview() {const request=buildRequest($('query').value);show('request-data',request);$('request-data').closest('details').open=true;return request;}
$('preview').addEventListener('click',()=>{try {preview();status('要求のプレビューです。実際の呼び出し時にはnonceを新しく生成します。');}catch(error){status(errors[error.message]??'要求を作成できませんでした。',true);}});
$('reset-query').addEventListener('click',()=>{$('query').value=JSON.stringify(DEFAULT_QUERY,null,2);show('request-data',{});status('mDLのage_over_18だけを要求する初期値に戻しました。');});
$('request').addEventListener('click',()=>{
  if(document.visibilityState!=='visible'){status('ページを最前面にして要求してください。',true);return;}
  clearResult();
  try {const request=preview();client.request(request,location.origin);}catch(error){status(errors[error.message]??'要求を作成できませんでした。',true);}
});
$('cancel').addEventListener('click',()=>{client.cancel();status('要求を中止しました。遅れて届く応答は表示しません。');});
$('clear').addEventListener('click',()=>{client.cancel();clearResult();show('request-data',{});status('進行中の要求を中止し、応答と要求プレビューを消しました。');});
$('sample').addEventListener('click',()=>{client.cancel();clearResult();show('request-data',{});display(inspectResponse(sampleResponse()),'サンプルデータ（実証明書ではありません）',{sample:true,note:'架空の応答です。APIやウォレットを呼び出していません。'});status('架空の表示例です。ウォレットの提示や証明書の検証は行っていません。');});
// Native wallet UI may hide this page: unlike NFC scanning, do not abort on visibilitychange.
window.addEventListener('pagehide',()=>client.cancel());

// Only the RP deployment supplies a same-origin endpoint and disclosure notice.
if ($('mynumber').dataset.endpoint) {
  import('./google-wallet.js').then(({bindMyNumber}) => bindMyNumber($('mynumber')));
}
