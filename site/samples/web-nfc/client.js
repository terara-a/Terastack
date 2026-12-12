import {inspectMessage,sampleMessage} from './ndef.js';
import {createScanner} from './scanner.js';
const $=id=>document.getElementById(id);
const node=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;};
const secure=window.isSecureContext,topLevel=window.top===window.self,available=typeof window.NDEFReader==='function';
const supported=secure && topLevel && available;
const messages={NotAllowedError:'NFCの利用が許可されませんでした。ブラウザのサイト設定を確認してから、もう一度開始してください。',NotSupportedError:'端末またはブラウザがNFCの読み取りに対応していません。',NotReadableError:'NFCを開始できません。端末のNFC設定や他のNFCアプリの使用状況を確認してください。',SecurityError:'HTTPSのページを直接開き、画面を最前面にして開始してください。',InvalidStateError:'現在の状態では開始できません。ページを最前面に戻して試してください。',AbortError:'読み取りを停止しました。',ReadingError:'タグを検出しましたが、NDEFデータを読み取れませんでした。NDEF対応タグか確認し、位置を変えてもう一度かざしてください。'};
let state='idle',history=[];
const status=(text,error=false)=>{$('status').textContent=text;$('status').dataset.error=String(error);};
function controls() {$('start').disabled=!supported || state!=='idle';$('stop').disabled=state==='idle';}
function renderRecord(record,index) {
  const article=node('article',undefined,'record');article.append(node('h4',`${index}. ${record.recordType||'型不明'}`));
  article.append(node('p',`mediaType: ${record.mediaType||'—'} / id: ${record.id||'—'} / encoding: ${record.encoding||'—'} / lang: ${record.lang||'—'}`,'meta'));
  article.append(node('p',`ペイロード ${record.byteLength??'不明'} バイト / 表示 ${record.previewBytes??0} バイト`,'meta'));
  if(record.text!==undefined) article.append(node('h5','テキストとしての表示'),node('pre',record.text||'（空文字列）'));
  if(record.json!==undefined) article.append(node('h5','JSONとしての表示'),node('pre',JSON.stringify(record.json,null,2)));
  article.append(node('h5','ペイロード（16進数）'),node('pre',record.hex||'（データなし）'));
  if(record.truncated) article.append(node('p','先頭2048バイトだけを表示しています。','notice'));
  for(const key of ['note','nestedNote']) if(record[key]) article.append(node('p',record[key],'notice'));
  if(record.records) {article.append(node('h5','内部NDEFレコード'));record.records.forEach((r,i)=>article.append(renderRecord(r,`${index}.${i+1}`)));}
  return article;
}
function render() {
  $('count').textContent=history.length?`直近 ${history.length} 件（最大5件）`:'まだ結果はありません。';
  if(!history.length) {$('results').replaceChildren(node('p','読み取りを開始するか、サンプルデータを表示してください。','empty'));return;}
  $('results').replaceChildren(...history.map(entry=>{
    const article=node('article',undefined,'reading');
    article.append(node('span',entry.source,'badge'),node('h3',entry.at),node('p',`serialNumber: ${entry.message.serialNumber||'（なし・未提供）'}`,'meta'),node('p',`トップレベルのレコード数：${entry.message.recordCount}`));
    if(entry.message.note) article.append(node('p',entry.message.note,'notice'));
    if(!entry.message.records.length) article.append(node('p','NDEFメッセージは空です。'));
    entry.message.records.forEach((r,i)=>article.append(renderRecord(r,String(i+1))));return article;
  }));
}
function add(event,source) {
  const message=inspectMessage(event);
  history.unshift({source,message,at:new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'medium'}).format(new Date())});history=history.slice(0,5);render();
}
const scanner=createScanner({Reader:window.NDEFReader,
  onState:next=>{state=next;controls();status(next==='requesting'?'NFCの開始・許可を待っています…':next==='scanning'?'読み取り待機中です。NDEF対応タグをかざしてください。':'読み取りを停止しました。');},
  onReading:event=>{add(event,'実タグからの読み取り');status('NDEFデータを読み取りました。別のタグを読むか、「停止」を押してください。');},
  onError:error=>status(messages[error?.name]??'読み取り処理に失敗しました。停止してからもう一度開始してください。',true)
});
$('support').textContent=!secure?'HTTPSで開いてください。現在のページは安全なコンテキストではありません。':!topLevel?'埋め込み画面では起動できません。このページを直接開いてください。':!available?'このブラウザではWeb NFCを利用できません。対応するAndroid端末・ブラウザで開いてください。':'Web NFC APIを利用できます。実際の読み取り可否は端末・NFC設定・タグで確認してください。';
status(supported?'開始ボタンを押すとNFCの読み取りを起動します。':'この環境では実タグの読み取りを開始できません。サンプルデータの表示は試せます。');controls();
$('start').addEventListener('click',()=>{if(document.visibilityState!=='visible'){status('ページを最前面で表示して開始してください。',true);return;}scanner.start();});
$('stop').addEventListener('click',()=>scanner.stop());
$('clear').addEventListener('click',()=>{history=[];render();status(state==='idle'?'表示した結果を消しました。':'表示した結果を消しました。NFCの読み取りは継続中です。');});
$('sample').addEventListener('click',()=>{scanner.stop();add(sampleMessage(),'サンプルデータ（実カードではありません）');status('架空のサンプルデータを表示しました。実カードの読み取りは行っていません。');});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible') scanner.stop();});
window.addEventListener('pagehide',()=>scanner.stop());
