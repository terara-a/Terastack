// CWT (RFC 8392) in tagged COSE_Sign1 (RFC 9052), ES256.
import {encode, decode} from 'cborg';
export const bytes = n => crypto.getRandomValues(new Uint8Array(n));
export const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export function unb64(s) {
  if (typeof s !== 'string' || s.length > 65536 || !/^[A-Za-z0-9_-]+$/.test(s)) throw Error('Invalid base64url');
  const b = Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
  if (b64(b)!==s) throw Error('Non-canonical base64url');
  return b;
}
const utf8 = new TextEncoder();
const opts = {useMaps:true, rejectDuplicateMapKeys:true, allowIndefinite:false};
export const keyPair = () => crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, false, ['sign','verify']);
export async function publicCose(key) {
  const {x,y} = await crypto.subtle.exportKey('jwk',key);
  return new Map([[1,2],[-1,1],[-2,unb64(x)],[-3,unb64(y)]]);
}
export async function importCose(key) {
  if (!(key instanceof Map) || key.size!==4 || key.get(1)!==2 || key.get(-1)!==1 ||
      !(key.get(-2) instanceof Uint8Array) || key.get(-2).length!==32 ||
      !(key.get(-3) instanceof Uint8Array) || key.get(-3).length!==32) throw Error('Invalid P-256 COSE_Key');
  return crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:b64(key.get(-2)),y:b64(key.get(-3)),ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
}
export const sign = async (key, data) => new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,data));
export const verify = (key, signature, data) => crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signature,data);
const protectedHeader=encode(new Map([[1,-7]]));
const structure = (header,payload) => encode(['Signature1',header,new Uint8Array(),payload]);
export async function issueCwt(key, claims) {
  const payload=encode(claims);
  const signature=await sign(key,structure(protectedHeader,payload));
  const body=encode([protectedHeader,new Map(),payload,signature]);
  // CBOR tags 61 (CWT), 18 (COSE_Sign1), required by our fixed encoding.
  return b64(Uint8Array.from([0xd8,0x3d,0xd2,...body]));
}
export async function verifyCwt(key, token) {
  const raw=unb64(token);
  if (raw[0]!==0xd8 || raw[1]!==0x3d || raw[2]!==0xd2) throw Error('Invalid CWT tags');
  const msg=decode(raw.slice(3),opts);
  if (!Array.isArray(msg) || msg.length!==4) throw Error('Invalid COSE_Sign1');
  const [header,unprotected,payload,sig]=msg;
  if (!(header instanceof Uint8Array) || b64(header)!==b64(protectedHeader) ||
      !(unprotected instanceof Map) || unprotected.size!==0 ||
      !(payload instanceof Uint8Array) || !(sig instanceof Uint8Array) || sig.length!==64 ||
      !await verify(key,sig,structure(header,payload))) throw Error('Invalid COSE signature');
  const claims=decode(payload,opts);
  if (!(claims instanceof Map)) throw Error('Invalid CWT claims');
  return claims;
}
export const encodeKey = key => b64(encode(key));
export const decodeKey = key => decode(unb64(key),opts);
// RFC 9770 §4: hash ASCII base64url tagged CWT, RFC 6920 binary hash (1 = SHA-256).
export async function tokenHash(token) {
  unb64(token);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(token)));
  return b64(Uint8Array.from([1,...hash]));
}
export function proofBytes(hash,nonce,method,path,value) {
  return encode(['Terastack-ACE-PoP-v1',hash,nonce,method,path,value ?? null]);
}
