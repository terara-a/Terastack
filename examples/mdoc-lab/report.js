import {compare} from './trust.js';

const el = id => document.getElementById(id);
const states = {current:'期間内', expired:'期限切れ', early:'開始前', invalid:'欠落または日時の不整合'};
const mark = valid => valid ? 'ok' : 'warn';
const outcome = valid => valid ? '一致' : '不一致';
const time = iso => iso ? new Date(iso).toLocaleString('ja-JP',{timeZoneName:'short'}) : '—';
const period = cert => [states[cert.state], mark(cert.state === 'current')];
const rows = ['summary','dates','binding','signer','root','checks','revocation'];
function show(id, entries) {
  const list = el(id);
  for (const [label,value,state] of entries) {
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    if (state) description.dataset.state = state;
    list.append(term,description);
  }
}
function certificate(id, cert) {
  show(id,[
    ['Subject',cert.subject],['Issuer',cert.issuer],['Serial',cert.serial],
    ['有効期間',...period(cert)],['Not Before',time(cert.notBefore)],['Not After',time(cert.notAfter)],
    ['SHA-256（Base64url）',cert.fingerprint]
  ]);
}
function remaining(seconds) {
  if (seconds === null) return '計算不可';
  return Math.floor(seconds/86400)+'日 '+Math.floor(seconds%86400/3600)+'時間 '+
    Math.floor(seconds%3600/60)+'分 '+seconds%60+'秒';
}
export function resetReport() {
  el('report').hidden = true;
  for (const id of rows) el(id).replaceChildren();
  for (const id of ['comparison','checked']) el(id).textContent = '';
}

export function renderReport(report, source, previous) {
  const {validity:v, device, signer, iaca, checks, revocation, directMatch} = report;
  show('summary',[
    ['発行者署名・属性ハッシュ','一致','ok'],
    ['端末署名・今回の要求との結合','一致','ok'],
    [source+' からの直接発行',directMatch?'照合条件を満たす':'照合条件を満たさない',mark(directMatch)],
    ['署名用証明書',...period(signer)],['MSO',...period(v)],
    ['失効状態','未確認（外部照会なし）','warn']
  ]);
  el('checked').textContent = '確認時点の端末時刻　'+time(report.checkedAt)+'　｜　'+source;
  show('dates',[
    ['署名日時 / signed',time(v.signed)],['開始 / validFrom',time(v.validFrom)],
    ['期限 / validUntil',time(v.validUntil)],['確認時点の残り時間',remaining(v.remainingSeconds)],
    ['更新予定 / expectedUpdate',time(v.expectedUpdate)+(v.updateDue?'（更新予定を経過）':'')],
    ['MSOの指紋（SHA-256）',report.msoFingerprint]
  ]);
  show('binding',[
    ['端末署名',device.algorithm+' / '+device.jwk.crv],['Origin・nonce・応答暗号化鍵','照合済み','ok'],
    ['公開鍵の指紋（RFC 7638）',device.fingerprint],['公開鍵 x',device.jwk.x],['公開鍵 y',device.jwk.y]
  ]);
  certificate('signer',signer);
  certificate('root',iaca);
  show('checks',Object.entries({
    ca:'IACAのCA属性・鍵用途・自己署名',issuerName:'発行者名',issuerSignature:'IACAによる直接署名',
    signerUsage:'mDL署名用の鍵用途',signedInPeriod:'MSO署名時の両証明書の期間',currentCertificates:'確認時の両証明書の期間'
  }).map(([key,label]) => [label,checks[key]?'適合':'不適合・確認不可',mark(checks[key])]));
  show('revocation',[
    ['MSO status',revocation.statusPresent?'記載あり':'記載なし'],
    ['Status List URI',revocation.listUri ?? '取得できず'],
    ['署名用証明書 CRL',signer.crl.join(' / ') || 'URIなし'],['署名用証明書 OCSP',signer.ocsp.join(' / ') || 'URIなし'],
    ['IACA CRL',iaca.crl.join(' / ') || 'URIなし'],['IACA OCSP',iaca.ocsp.join(' / ') || 'URIなし']
  ]);
  if (el('compare').checked) {
    el('comparison').textContent = '次の提示と比較するため、今回の指紋を保持します。';
    if (previous) {
      const delta = compare(previous, report);
      el('comparison').textContent = '前回との比較　端末公開鍵：'+outcome(delta.device)+' ／ MSO：'+outcome(delta.mso)+
        '。指紋の変化だけで端末変更や失効は判断できません。';
    }
  }
  el('report').hidden = false;
}
