import {inspectMessage} from '../../site/samples/web-nfc/ndef.js';

// Android exposes the NDEF Text status and language bytes, unlike Web NFC.
export function adaptRecord({tnf,type,id,payload,uri}) {
  const data=Uint8Array.from(atob(payload), c=>c.charCodeAt(0));
  const raw={id,data,recordType:'TNF '+tnf+' / '+type};
  if (tnf===1 && type==='T' && data.length) {
    const offset=1+(data[0]&63);
    if (offset<=data.length && !(data[0]&64)) {
      return {recordType:'text',id,encoding:data[0]&128?'utf-16':'utf-8',
        lang:new TextDecoder().decode(data.subarray(1,offset)),data:data.subarray(offset)};
    }
  }
  if (tnf===1 && type==='U' && uri) return {id,recordType:'url',data:new TextEncoder().encode(uri)};
  if (tnf===2) return {id,recordType:'mime',mediaType:type,data};
  if (tnf===3) return {...raw,recordType:"Absolute URI · "+type};
  if (tnf===4) return {...raw,recordType:type};
  return raw;
}

export function inspectNdef(tag) {
  const records=(tag.records??[]).map(adaptRecord);
  return inspectMessage({serialNumber:tag.uid,message:{records}}).records;
}

export function createReader(plugin, {busy,display,failed}) {
  let active;
  return {
    async start(mode) {
      if (active) return;
      const run=active={};
      busy(true);
      try {
        const result=await plugin.scan({mode});
        if (active===run) display(result);
      } catch (error) {
        if (active===run) failed(error.code);
      } finally {
        if (active===run) {
          active=undefined;
          busy(false);
        }
      }
    },
    stop() {
      if (!active) return;
      active=undefined;
      busy(false);
      return plugin.stop();
    }
  };
}
