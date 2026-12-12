// Shared by the unverified response inspector and the mDL signature lab.
import {compactDecrypt, exportJWK, generateKeyPair} from 'jose';

export async function responseKeys() {
  const {privateKey, publicKey} = await generateKeyPair('ECDH-ES', {crv:'P-256'});
  const jwk = {...await exportJWK(publicKey), use:'enc', alg:'ECDH-ES', kid:'1'};
  return {privateKey, jwk};
}

export async function decryptResponse(response, privateKey) {
  if (typeof response !== 'string' || response.length > 524288) throw new Error('encrypted');
  const {plaintext, protectedHeader} = await compactDecrypt(response, privateKey, {
    keyManagementAlgorithms:['ECDH-ES'], contentEncryptionAlgorithms:['A128GCM']
  }).catch(() => { throw new Error('decrypt'); });
  if (protectedHeader.kid !== '1' || protectedHeader.epk?.crv !== 'P-256') throw new Error('encrypted');
  const data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(plaintext));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('encrypted');
  return {data, protectedHeader};
}
