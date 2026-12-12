// Presentation only: this module receives opaque wallet data; it does not verify credentials.
export const PROTOCOL='openid4vp-v1-unsigned';
export const DEFAULT_QUERY={credentials:[{id:'age',format:'mso_mdoc',meta:{doctype_value:'org.iso.18013.5.1.mDL'},claims:[{path:['org.iso.18013.5.1','age_over_18']}]}]};
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const fail=code=>{throw new Error(code);};
const formats = new Map([
  ['photo',['org.iso.23220.photoid.1','org.iso.23220.1']],
  ['google',['com.google.wallet.idcard.1','org.iso.18013.5.1']]
]);
export function presetQuery(preset, custom = {}) {
  if(preset==='mdl') return structuredClone(DEFAULT_QUERY);
  const [doctype,namespace] = preset==='custom' ? [custom.doctype,custom.namespace] : formats.get(preset) ?? [];
  const claim = preset==='custom' ? custom.claim : 'age_over_18';
  if(![doctype,namespace,claim].every(s=>typeof s==='string' && s.trim() && s.length<=256)) fail('invalid_custom');
  return {credentials:[{id:preset==='custom'?'custom':'age',format:'mso_mdoc',meta:{doctype_value:doctype.trim()},
    claims:[{path:[namespace.trim(),claim.trim()],intent_to_retain:false}]}]};
}

export function buildRequest(queryText,jwk) {
  if(typeof queryText!=='string' || queryText.length>32768) fail('query_too_large');
  let query;try {query=JSON.parse(queryText);}catch {fail('invalid_query_json');}
  if(!object(query) || !Array.isArray(query.credentials) || query.credentials.length<1 || query.credentials.length>8) fail('invalid_dcql_query');
  const ids=new Set();
  for(const credential of query.credentials) {
    if(!object(credential) || typeof credential.id!=='string' || !/^[A-Za-z0-9_-]{1,64}$/.test(credential.id??'') || ids.has(credential.id) || typeof credential.format!=='string' || !credential.format.trim()) fail('invalid_dcql_query');
    ids.add(credential.id);
  }
  // Fresh for every API invocation, including retries. Never reuse a preview's nonce.
  const nonce=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const data={response_type:'vp_token',response_mode:'dc_api',nonce,dcql_query:query};
  if(jwk) {
    if(jwk.d || jwk.kty!=='EC' || jwk.crv!=='P-256' || !jwk.x || !jwk.y) fail('encrypted');
    data.response_mode='dc_api.jwt';
    data.client_metadata={jwks:{keys:[jwk]}};
    if(query.credentials.every(c=>c.format==='mso_mdoc')) {
      data.client_metadata.vp_formats_supported={mso_mdoc:{issuerauth_alg_values:[-7],deviceauth_alg_values:[-7]}};
    }
  }
  return {protocol:PROTOCOL,data};
}
export function supportStatus({DigitalCredential,credentials,secure,topLevel},protocol=PROTOCOL) {
  if(!secure) return {available:false,reason:'https_required'};
  if(!topLevel) return {available:false,reason:'top_level_required'};
  if(typeof DigitalCredential==='undefined' || typeof credentials?.get!=='function') return {available:false,reason:'api_unavailable'};
  if(typeof DigitalCredential.userAgentAllowsProtocol==='function') {
    try {return DigitalCredential.userAgentAllowsProtocol(protocol)?{available:true,reason:'protocol_allowed'}:{available:false,reason:'protocol_not_allowed'};}
    catch {return {available:true,reason:'protocol_check_unavailable'};}
  }
  return {available:true,reason:'protocol_check_unavailable'};
}
export function inspectResponse(credential,requestedProtocol=PROTOCOL) {
  if(!credential) fail('no_credential');
  if(credential.type!=='digital' || credential.protocol!==requestedProtocol || !object(credential.data)) fail('unexpected_credential');
  const data=credential.data;
  const kind=typeof data.error==='string'?'protocol-error':object(data.vp_token)?'presentation':'unrecognised-response';
  // DigitalCredential properties live on its prototype: read them explicitly, not via spread.
  const raw=JSON.stringify({type:credential.type,protocol:credential.protocol,data},null,2);
  return {kind,verification:'未検証',preview:raw.slice(0,65536),truncated:raw.length>65536};
}
export function createPresentationClient({credentials,onState=()=>{},onResult=()=>{},onError=()=>{}}) {
  let current=null;
  return {
    async request(request,origin,decrypt) {
      if(current) return false;
      const session={controller:new AbortController(),request:structuredClone(request),origin};
      current=session;onState('requesting');
      try {
        // No await before get(): preserve the button's transient user activation.
        let credential=await credentials.get({digital:{requests:[session.request]},mediation:'required',signal:session.controller.signal});
        if(current!==session) return false;
        if(session.request.data.response_mode==='dc_api.jwt') {
          if(!credential) fail('no_credential');
          if(credential.type!=='digital' || credential.protocol!==session.request.protocol || !object(credential.data)) fail('unexpected_credential');
          if(typeof credential.data.error!=='string') {
            if(typeof decrypt!=='function' || typeof credential.data.response!=='string') fail('encrypted');
            const {data}=await decrypt(credential.data.response);
            if(current!==session) return false;
            credential={type:credential.type,protocol:credential.protocol,data};
          }
        }
        const result=inspectResponse(credential,session.request.protocol);
        current=null;onState('idle');
        onResult({result,request:session.request,origin:session.origin});return true;
      } catch(error) {
        if(current!==session) return false;
        current=null;session.controller.abort();onState('idle');onError(error);return false;
      }
    },
    cancel() {
      if(!current) return;
      const session=current;current=null;session.controller.abort();onState('idle');
    }
  };
}
export function sampleResponse() {
  return {type:'digital',protocol:PROTOCOL,data:{vp_token:{age:['SAMPLE_ONLY_NOT_A_REAL_MDOC']}}};
}
