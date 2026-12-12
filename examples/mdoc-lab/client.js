import {prepare, inspect} from './protocol.js';
import {multipaz, loadAnchor} from './trust.js';
import {resetReport, renderReport} from './report.js';
import {demoAuthority, demoDocument, encryptDemo} from './demo.js';
import {supportStatus} from '../../site/samples/digital-credentials/presentation.js';

const el = id => document.getElementById(id);
const inputs = [...document.querySelectorAll('fieldset input[type=checkbox]')];
const supported = supportStatus({DigitalCredential:window.DigitalCredential, credentials:navigator.credentials,
  secure:window.isSecureContext, topLevel:window.top === window.self}).available;
const messages = {
  NotAllowedError:'提示がキャンセルされたか、対応する証明書がありません。',
  AbortError:'提示が中止されました。',
  anchor:'有効な自己署名CA公開証明書をPEMまたはDERで1枚だけ選択してください（64 KiB以内）。',
  wallet:'ウォレットがエラーを返しました。',
  protocol:'要求したプロトコルの応答を受信できませんでした。',
  encrypted:'対応する暗号化応答を確認できません。',
  decrypt:'復号に失敗しました。鍵・暗号方式・認証タグを確認してください。',
  issuer:'発行者署名が一致しません。',
  digest:'属性のハッシュが一致しません。',
  claims:'要求した証明書または属性と一致しません。',
  device:'端末署名が今回の要求と一致しません。'
};
const selected = () => inputs.filter(input => input.checked).map(input => input.value);
let current, previous;
function update(message, error = false) {
  el('status').textContent = message;
  el('status').dataset.error = String(error);
  el('demo').disabled = !!current || !selected().length;
  el('prepare').disabled = !supported || el('demo').disabled;
  el('present').disabled = !current?.ready;
  for (const input of [...inputs,el('compare'),el('anchor'),el('default-anchor')]) input.disabled = !!current;
}
function clear() {
  previous = undefined;
  el('compare').checked = false;
  el('anchor').value = '';
  clearView();
}
function clearView() {
  resetReport();
  current?.controller.abort();
  current = undefined;
  el('result').hidden = true;
  el('attributes').replaceChildren();
  el('json').textContent = '';
  el('request').textContent = '未作成';
  update(selected().length ? '属性を選び、検証方法を選択してください。' : '属性を1つ以上選択してください。');
}
function failure(run, error) {
  if (current !== run) return;
  clearView();
  update(messages[error.name] ?? messages[error.message] ?? '形式が非対応か、検証に失敗しました。', true);
}
async function start(demo) {
  if (current) return;
  clearView();
  const run = current = {controller:new AbortController(), demo};
  update('今回の要求専用の鍵を作成しています。');
  try {
    const file = el('anchor').files[0];
    run.source = demo ? 'デモ用一時IACA' : file ? '選択したテストIACA' : 'Multipaz テストIACA';
    if (!demo) {
      run.anchor = multipaz;
      if (file) {
        try {
          if (file.size > 65536) throw new Error();
          run.anchor = await loadAnchor(new Uint8Array(await file.arrayBuffer()));
        } catch { throw new Error('anchor'); }
        if (current !== run) return;
      }
    }
    const session = await prepare(location.origin, selected());
    if (current !== run) return;
    run.session = session;
    run.ready = true;
    el('request').textContent = JSON.stringify(session.request, null, 2);
    if (demo) await present();
    else update('準備できました。「提示を求める」を押してください。');
  } catch (error) { failure(run, error); }
}
async function present() {
  const run = current;
  if (!run?.ready) return;
  run.ready = false;
  const {session, demo} = run;
  update(demo ? '架空の証明書に署名しています。' : 'ウォレットの応答を待っています。');
  try {
    // External flow must reach get() within the button's user activation.
    const authority = demo ? await demoAuthority() : undefined;
    if (current !== run) return;
    const credential = demo
      ? await encryptDemo(session.request, await demoDocument(session.request, session.origin, authority))
      : await navigator.credentials.get({digital:{requests:[structuredClone(session.request)]},
          mediation:'required', signal:run.controller.signal});
    if (current !== run) return;
    update('応答を復号して署名を検証しています。');
    const result = await inspect(session, credential, authority?.cert ?? run.anchor);
    if (current !== run) return;
    for (const [name,value] of Object.entries(result.attributes)) {
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = name;
      description.textContent = String(value);
      el('attributes').append(term, description);
    }
    const {trust} = result;
    renderReport(trust,run.source,previous?.source === run.source ? previous : null);
    if (el('compare').checked) previous = {
      source:run.source, device:trust.device.fingerprint, mso:trust.msoFingerprint
    };
    el('json').textContent = JSON.stringify(result, null, 2);
    el('result').hidden = false;
    current = undefined;
    const warning = !trust.directMatch || trust.validity.state !== 'current';
    update((demo ? '架空のmDL' : 'ウォレット応答') + (warning
      ? ' ｜ 署名は一致しましたが、IACAまたは期間の確認に注意が必要です。'
      : ' ｜ 署名・直接発行・期間を確認しました。失効状態は未確認です。'), warning);
  } catch (error) { failure(run, error); }
}
el('support').textContent = supported ? '提示APIを検出しました。証明書の有無は未確認です。'
  : 'この環境では提示APIを利用できません。架空のmDLで試せます。';
el('demo').onclick = () => start(true);
el('prepare').onclick = () => start(false);
el('present').onclick = present;
el('clear').onclick = clear;
for (const input of inputs) input.onchange = clearView;
el('anchor').onchange = el('compare').onchange = () => {
  previous = undefined;
  clearView();
};
el('default-anchor').onclick = () => {
  el('anchor').value = '';
  el('anchor').onchange();
};
window.addEventListener('pagehide', clear);
clear();
