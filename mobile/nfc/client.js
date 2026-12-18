import {registerPlugin} from '@capacitor/core';
import {createReader,inspectNdef} from './reader.js';

const nfc=registerPlugin('NfcReader');
const el=id=>document.getElementById(id);
function append(parent,tag,value) {
  const node=document.createElement(tag);
  node.textContent=String(value);
  parent.append(node);
  return node;
}
function status(text,error=false) {
  el('status').textContent=text;
  el('status').dataset.error=String(error);
}
function clear() {
  el('result').hidden=true;
  for (const id of ['tech','fields','records']) el(id).replaceChildren();
}
const swMessages={
  '9000':'NDEFアプリを選択できました。','6A82':'NDEFアプリが見つかりません。',
  NOT_ISO_DEP:'ISO-DEP非対応のため送信していません。',
  IO_ERROR:'通信に失敗しました。タグを動かさずに再試行してください。',
  INVALID_RESPONSE:'ステータスワードを取得できませんでした。'
};
function display(tag) {
  for (const tech of tag.technologies) append(el('tech'),'span',tech);
  const fields={'識別子（UID / IDm）':tag.uid||'未提供',...tag.info};
  if (tag.sw) {
    fields['SELECT 応答']=tag.sw;
    append(el('records'),'p',swMessages[tag.sw]??'カードが返したステータスワードを表示しています。');
  } else {
    fields['NDEF レコード']=tag.count??'取得なし';
    const records=inspectNdef(tag);
    if (tag.count>records.length) append(el('records'),'p','先頭32件を表示しています。');
    for (const [i,record] of records.entries()) {
      const article=append(el('records'),'article','');
      article.className='record';
      append(article,'h3',(i+1)+'. '+record.recordType);
      append(article,'p',[record.mediaType,record.lang,record.encoding,record.id].filter(Boolean).join(' / '));
      if (record.text!==undefined) append(article,'pre',record.json!==undefined?JSON.stringify(record.json,null,2):record.text);
      if (record.note) append(article,'p',record.note);
      const detail=append(article,'details','');
      append(detail,'summary','表示用データの16進数（'+record.byteLength+' バイト'+(record.truncated?'・先頭2048バイトを表示':'')+'）');
      append(detail,'pre',record.hex);
    }
  }
  for (const [key,value] of Object.entries(fields)) {
    append(el('fields'),'dt',key);
    append(el('fields'),'dd',value);
  }
  el('result').hidden=false;
  status('タグを検出しました。下に結果を表示しています。');
}

const errors={
  TIMEOUT:'30秒経過しました。もう一度開始してください。',
  NO_NFC:'NFCに対応していません。',DISABLED:'Androidの設定でNFCを有効にしてください。',
  BACKGROUND:'画面を最前面にして開始してください。',STOPPED:'読み取りを中止しました。',
  READ_FAILED:'読み取れませんでした。タグの位置を確認してください。'
};
let busy=false,available=false;
const reader=createReader(nfc,{
  display,failed:code=>status(errors[code]??'NFCを開始できません。端末の設定を確認してください。',true),
  busy(value) {
    busy=value;
    el('stop').disabled=!busy;
    el('start').disabled=busy||!available;
    el('mode').disabled=busy;
  }
});
async function refresh() {
  try {
    const state=await nfc.status();
    available=state.available;
    el('support').textContent=!available?errors.NO_NFC:state.enabled?'NFC 有効 ・ 1枚ずつ読み取り':errors.DISABLED;
  } catch {
    available=false;
    el('support').textContent='AndroidのTerastack NFCアプリで開いてください。';
  }
  el('start').disabled=busy||!available;
}
el('mode').onchange=()=>{
  clear();
  el('hint').textContent=el('mode').value==='inspect'
    ?'NDEFがない場合も、通信方式とタグの識別情報を表示します。'
    :'テスト用Type 4タグ向け。ISO-DEPで固定のSELECT APDU（00 A4 04 00 07 D2 76 00 00 85 01 01 00）を1回だけ送り、応答の末尾2バイトを表示します。';
  status('開始後に端末の背面をタグに近づけます。');
};
el('start').onclick=()=>{
  if (busy || document.hidden) return;
  clear();
  status('待機中です。30秒以内にタグをかざしてください。');
  reader.start(el('mode').value);
};
function stop() {
  reader.stop()?.catch(()=>status('停止状態を確認できません。',true));
  status('読み取りを中止しました。');
}
el('stop').onclick=stop;
el('clear').onclick=()=>{clear();status('結果を消去しました。');};
function leave() {
  stop();
  clear();
  el('mode').value='inspect';
  el('mode').onchange();
}
document.addEventListener('visibilitychange',()=>document.hidden?leave():refresh());
window.addEventListener('pagehide',leave);
el('mode').onchange();
refresh();
