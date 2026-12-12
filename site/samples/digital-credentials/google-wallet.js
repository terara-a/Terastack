import {supportStatus} from './presentation.js';

export const SIGNED_PROTOCOL = 'openid4vp-v1-signed';

// Prepare before the click. Only accept the RP server's request, never the DCQL editor.
export function prepareMyNumberPresentation(request, env = {
  DigitalCredential:window.DigitalCredential, credentials:navigator.credentials,
  secure:window.isSecureContext, topLevel:window.top === window.self
}) {
  const support = supportStatus(env, SIGNED_PROTOCOL);
  if (!support.available) throw new Error(support.reason);
  const jws = request?.data?.request;
  if (request?.protocol !== SIGNED_PROTOCOL || typeof jws !== 'string' ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jws)) throw new Error('invalid_signed_request');

  const controller = new AbortController();
  let used = false;
  return {
    cancel() { controller.abort(); },
    async present() {
      const {signal} = controller;
      signal.throwIfAborted();
      if (used) throw new Error('request_already_used');
      used = true;
      // Call get synchronously in the click handler, without awaiting server I/O.
      const credential = await env.credentials.get({
        digital:{requests:[{protocol:SIGNED_PROTOCOL, data:{request:jws}}]},
        mediation:'required', signal
      });
      signal.throwIfAborted();
      if (credential?.type !== 'digital' || credential.protocol !== SIGNED_PROTOCOL)
        throw new Error('unexpected_credential');
      const data = credential.data;
      if (data?.error !== undefined) throw new Error('wallet_protocol_error');
      // ECDH-ES direct key agreement has an empty encrypted-key segment.
      if (typeof data?.response !== 'string' || !/^[\w-]+\.\.[\w-]+\.[\w-]+\.[\w-]+$/.test(data.response))
        throw new Error('expected_encrypted_response');
      return data.response; // Opaque JWE for the verifier. Never render it in the inspector.
    }
  };
}

export function bindMyNumber(section) {
  const endpoint = new URL(section.dataset.endpoint, location.href);
  if (endpoint.origin !== location.origin || endpoint.protocol !== 'https:') return;
  const get = name => section.querySelector('#mynumber-' + name);
  const prepare = get('prepare'), present = get('present'), cancel = get('cancel');
  let active;
  function update(message) {
    get('status').textContent = message;
    prepare.disabled = !!active;
    present.disabled = !active?.ready;
    cancel.disabled = !active;
  }
  function reset(message) {
    clearTimeout(active?.timer);
    active?.wallet?.cancel();
    active?.controller.abort();
    active = undefined;
    update(message);
  }
  async function post(body, signal) {
    const res = await fetch(endpoint, {
      method:'POST', mode:'same-origin', redirect:'error', cache:'no-store', signal,
      headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
    });
    if (!res.ok) throw new Error('rp_failed');
    return res;
  }
  prepare.onclick = async () => {
    if (active) return;
    const run = active = {controller:new AbortController()};
    run.timer = setTimeout(() => reset('要求の有効期限が切れました。再度準備してください。'), 120000);
    update('署名付き要求を準備しています。');
    try {
      const res = await post({action:'prepare'}, run.controller.signal);
      const {id, request} = await res.json();
      if (active !== run) return;
      if (typeof id !== 'string' || !/^[\w-]{43}$/.test(id)) throw new Error('invalid_session');
      run.id = id;
      run.wallet = prepareMyNumberPresentation(request);
      run.ready = true;
      update('ウォレットで提示項目を確認してください。許可すると暗号化応答を確認用サーバーへ送信します。');
    } catch {
      if (active === run) reset('準備できませんでした。ブラウザの対応状況とサーバー設定を確認してください。');
    }
  };
  present.onclick = async () => {
    const run = active;
    if (!run?.ready) return;
    run.ready = false;
    update('ウォレットからの応答を待っています。');
    try {
      const response = await run.wallet.present();
      if (active !== run) return;
      update('確認用サーバーに送信しています。');
      await post({action:'submit', id:run.id, response}, run.controller.signal);
      if (active === run) reset('送信が完了しました。この画面では本人確認の判定を行いません。');
    } catch {
      if (active === run) reset('提示または送信が完了しませんでした。再試行には新しい要求が必要です。');
    }
  };
  cancel.onclick = () => reset('中止しました。送信済みのデータは取り消せません。');
  window.addEventListener('pagehide', () => reset('再度要求を準備してください。'));
  get('actions').hidden = false;
  update('署名付き要求を準備してから提示を開始してください。');
}
