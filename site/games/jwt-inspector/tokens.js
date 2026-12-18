import {slip} from './passage.js';

// Only locally issued game tickets enter this module. Keys live for one page load.
const pairs = new Map();
const algorithm = {name:'ECDSA', hash:'SHA-256'};
const utf8 = new TextEncoder();

export function ledger(day) {
  return [
    ['akari', 'A1', day < 5 ? '有効' : '失効'],
    ['akari', 'A2', day < 5 ? '待機中' : '有効'],
    ['nagi', 'N1', day < 3 ? '有効' : '協定停止']
  ];
}

function keys(id) {
  if (!pairs.has(id)) {
    const params = id === 'legacy'
      ? {name:'RSASSA-PKCS1-v1_5', modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:'SHA-256'}
      : {name:'ECDSA', namedCurve:'P-256'};
    pairs.set(id, crypto.subtle.generateKey(params, false, ['sign','verify']));
  }
  return pairs.get(id);
}

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
}

function bytes(part) {
  return Uint8Array.from(atob(part.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0));
}

export function decode(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header,payload] = parts;
  const read = data => JSON.parse(new TextDecoder().decode(bytes(data)));
  return {header:read(header), payload:read(payload)};
}

export async function issue({header, payload, signature, originalAudience, opaque}) {
  if (opaque) return slip;
  // The last-day courier changed cargo to gate after the issuer signed the pass.
  const input = [header,payload].map(value => encode(utf8.encode(JSON.stringify(value)))).join('.');
  const original = originalAudience ? input.split('.')[0] + '.' + encode(utf8.encode(JSON.stringify({...payload, aud:originalAudience}))) : input;
  const legacy = header.alg === 'RS256';
  const {privateKey} = await keys(legacy ? 'legacy' : payload.iss + '/' + header.kid);
  const signed = await crypto.subtle.sign(legacy ? 'RSASSA-PKCS1-v1_5' : algorithm, privateKey, utf8.encode(original));
  const proof = new Uint8Array(signed);
  if (signature === false && !originalAudience) proof[0] ^= 1; // Damaged pass on the first day.
  return input + '.' + encode(proof);
}

export async function verify(token, selected, day) {
  const decoded = decode(token);
  if (!decoded) return {checked:false, message:'JWT の形式ではないため、署名を検証できません。'};
  const {header, payload} = decoded;
  if (header.alg !== 'ES256') return {checked:false, message:'方式が対象外のため、署名の照合前に停止しました。'};
  const known = ledger(day).some(([iss,kid]) => selected === iss + '/' + kid);
  if (!known) throw new Error('Unknown ledger entry');
  const {publicKey} = await keys(selected);
  const [head, body, proof] = token.split('.');
  const valid = await crypto.subtle.verify(algorithm, publicKey, bytes(proof), utf8.encode(head + '.' + body));
  const checked = selected === payload.iss + '/' + header.kid;
  const message = !checked ? '鍵が違います。iss と kid を再確認してください。'
    : valid ? '署名は一致。鍵の状態と港の規則も確認してください。' : '署名は不一致です。';
  return {checked, valid, message};
}
