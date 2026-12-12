import 'reflect-metadata';
import {
  X509Certificate, BasicConstraintsExtension, KeyUsagesExtension, KeyUsageFlags,
  ExtendedKeyUsageExtension, CRLDistributionPointsExtension, AuthorityInfoAccessExtension
} from '@peculiar/x509';
import {Tagged} from 'cborg';
import {base64url, calculateJwkThumbprint} from 'jose';
import {multipazPem} from './multipaz.js';

export const multipaz = new X509Certificate(multipazPem);
const fingerprint = async bytes => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
const mdocSigner = '1.0.18013.5.1.2';
const keyUsage = (cert, flag) => Boolean(cert.getExtension(KeyUsagesExtension)?.usages & flag);
const canIssue = cert => cert.getExtension(BasicConstraintsExtension)?.ca === true &&
  keyUsage(cert, KeyUsageFlags.keyCertSign);
const signature = async (cert, root) => {
  try {
    return await cert.verify({publicKey:root.publicKey, signatureOnly:true});
  } catch {
    return false;
  }
};

// Only a single preselected CA may serve as an anchor. Never promote a peer's x5chain.
export async function loadAnchor(bytes) {
  if (!bytes.byteLength || bytes.byteLength > 65536) throw new Error('anchor');
  let cert;
  if (bytes[0] === 0x30) {
    cert = new X509Certificate(bytes);
    if (cert.rawData.byteLength !== bytes.byteLength) throw new Error('anchor');
  } else {
    const pem = new TextDecoder().decode(bytes).trim();
    if (!/^-----BEGIN CERTIFICATE-----[a-zA-Z0-9+/=\s]+-----END CERTIFICATE-----$/.test(pem))
      throw new Error('anchor');
    cert = new X509Certificate(pem);
  }
  if (!canIssue(cert) || cert.subject !== cert.issuer || !await signature(cert, cert))
    throw new Error('anchor');
  return cert;
}

function period(from, until, now) {
  if (!Number.isFinite(from) || !Number.isFinite(until) || from >= until) return 'invalid';
  return now < from ? 'early' : now > until ? 'expired' : 'current';
}

// Require tagged RFC 3339 dates. Date.parse alone normalizes impossible calendar dates.
function instant(value) {
  if (!(value instanceof Tagged) || value.tag !== 0 || typeof value.value !== 'string') return NaN;
  const text = value.value;
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(text)) return NaN;
  const day = new Date(text.slice(0,10));
  if (!Number.isFinite(+day) || day.toISOString().slice(0,10) !== text.slice(0,10)) return NaN;
  return Date.parse(text);
}

export function validity(info, now) {
  const dates = info instanceof Map ? info : new Map();
  const [signed,from,until,update] = ['signed','validFrom','validUntil','expectedUpdate']
    .map(name => instant(dates.get(name)));
  const ordered = signed <= from && (!dates.has('expectedUpdate') || (from <= update && update <= until));
  const state = ordered ? period(from,until,now) : 'invalid';
  const iso = n => Number.isFinite(n) ? new Date(n).toISOString() : null;
  return {
    signed:iso(signed), validFrom:iso(from), validUntil:iso(until), expectedUpdate:iso(update),
    state, remainingSeconds:state === 'invalid' ? null : Math.max(0, Math.floor((until-now)/1000)),
    updateDue:state === 'current' && now >= update
  };
}

export async function certificateInfo(cert, now) {
  const points = cert.getExtension(CRLDistributionPointsExtension)?.distributionPoints ?? [];
  const access = cert.getExtension(AuthorityInfoAccessExtension)?.ocsp ?? [];
  return {
    subject:cert.subject, issuer:cert.issuer, serial:cert.serialNumber,
    notBefore:cert.notBefore.toISOString(), notAfter:cert.notAfter.toISOString(),
    state:period(+cert.notBefore,+cert.notAfter,now), fingerprint:await fingerprint(cert.rawData),
    crl:Array.from(points).flatMap(p => Array.from(p.distributionPoint?.fullName ?? [], n => n.uniformResourceIdentifier).filter(Boolean)),
    ocsp:Array.from(access).filter(n => n.type === 'url').map(n => n.value)
  };
}

export async function reportTrust({cert, anchor=multipaz, mso, payload, jwk, now=Date.now()}) {
  const validityInfo = validity(mso.get('validityInfo'), now);
  const signed = Date.parse(validityInfo.signed);
  const signer = await certificateInfo(cert, now);
  const iaca = await certificateInfo(anchor, now);
  const eku = cert.getExtension(ExtendedKeyUsageExtension);
  const checks = {
    issuerName:cert.issuer === anchor.subject,
    issuerSignature:await signature(cert, anchor),
    ca:canIssue(anchor) && anchor.subject === anchor.issuer && await signature(anchor, anchor),
    signerUsage:!cert.getExtension(BasicConstraintsExtension)?.ca &&
      keyUsage(cert, KeyUsageFlags.digitalSignature) && !keyUsage(cert, KeyUsageFlags.keyCertSign) &&
      !!eku?.usages.includes(mdocSigner),
    signedInPeriod:signed >= +cert.notBefore && signed <= +cert.notAfter &&
      signed >= +anchor.notBefore && signed <= +anchor.notAfter,
    currentCertificates:signer.state === 'current' && iaca.state === 'current'
  };
  const status = mso.get('status');
  const list = status instanceof Map ? status.get('status_list') : null;
  const uri = list instanceof Map ? list.get('uri') : null;
  return {
    checkedAt:new Date(now).toISOString(), signer, iaca, checks,
    directMatch:Object.values(checks).every(Boolean),
    validity:validityInfo, msoFingerprint:await fingerprint(payload),
    device:{algorithm:'ES256', jwk, fingerprint:await calculateJwkThumbprint(jwk)},
    revocation:{checked:false, statusPresent:mso.has('status'), listUri:typeof uri==='string' ? uri : null}
  };
}

export function compare(previous, report) {
  return {device:previous.device === report.device.fingerprint, mso:previous.mso === report.msoFingerprint};
}
