// Inspect browser-exposed NDEF payloads, not a raw dump of NFC card memory.
const PREVIEW_BYTES=2048, MAX_RECORDS=32, MAX_DEPTH=3;
const bytesOf=data=>{
  if(data==null) return new Uint8Array();
  if(!ArrayBuffer.isView(data)) throw new Error('invalid_record_data');
  return new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
};
function decode(bytes,encoding,truncated) {
  let label=(encoding||'utf-8').toLowerCase();
  // NFC Text RTD: without a BOM, UTF-16 defaults to big-endian.
  if(label==='utf-16') label=bytes[0]===0xff && bytes[1]===0xfe?'utf-16le':'utf-16be';
  return new TextDecoder(label,{fatal:true}).decode(bytes,{stream:truncated});
}
function describe(record,depth,budget) {
  budget.remaining--;
  const info={recordType:String(record.recordType??''),mediaType:String(record.mediaType??''),id:String(record.id??''),encoding:String(record.encoding??''),lang:String(record.lang??'')};
  try {
    const all=bytesOf(record.data),bytes=all.subarray(0,PREVIEW_BYTES);
    info.byteLength=all.byteLength;info.previewBytes=bytes.byteLength;info.truncated=all.byteLength>bytes.byteLength;
    info.hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(' ');
    const media=info.mediaType.split(';')[0].trim().toLowerCase();
    const json=media==='application/json'||/^application\/[^;]+\+json$/.test(media);
    if(['text','url','absolute-url'].includes(info.recordType) || (info.recordType==='mime' && (media.startsWith('text/') || json))) {
      const charset=info.mediaType.match(/charset\s*=\s*"?([^;"\s]+)/i)?.[1];
      try {
        info.text=decode(bytes,info.recordType==='text'?info.encoding:charset,info.truncated);
        if(json && !info.truncated) {
          try {info.json=JSON.parse(info.text);} catch {info.note='JSONとしては解析できません。文字列とバイト列を表示します。';}
        }
      } catch {info.note='指定の文字コードではデコードできません。バイト列を確認してください。';}
    }
  } catch {info.note='ペイロードを取得できませんでした。';}
  if(info.recordType==='smart-poster' || info.recordType.includes(':')) {
    if(depth>=MAX_DEPTH || budget.remaining<=0) info.nestedNote='入れ子の表示上限に達しました。';
    else if(typeof record.toRecords==='function') {
      try {
        const nested=record.toRecords();
        if(nested) {
          info.records=[];
          for(const child of nested) {
            if(budget.remaining<=0) {info.nestedNote='レコードの表示上限に達しました。';break;}
            info.records.push(describe(child,depth+1,budget));
          }
        }
      } catch {info.nestedNote='内部NDEFとしては解析できません。元のペイロードを確認してください。';}
    }
  }
  return info;
}
export function inspectMessage(event) {
  if(!event.message || !Array.isArray(event.message.records)) throw new Error('invalid_ndef_message');
  const budget={remaining:MAX_RECORDS},records=[];
  for(const record of event.message.records) {
    if(budget.remaining<=0) break;
    records.push(describe(record,0,budget));
  }
  return {serialNumber:String(event.serialNumber??''),recordCount:event.message.records.length,records,
    ...(records.length<event.message.records.length?{note:'レコードの表示上限に達しました。'}:{})};
}
// A clearly labelled fixture for browsers/devices without NFC. No actual scan or tag write.
export function sampleMessage() {
  const data=bytes=>new DataView(Uint8Array.from(bytes).buffer);
  const text=s=>data(new TextEncoder().encode(s));
  const url={recordType:'url',data:text('https://example.org/ndef-demo')};
  const uriPayload=[0x04,...new TextEncoder().encode('example.org/ndef-demo')];
  const titlePayload=[0x02,0x6a,0x61,...new TextEncoder().encode('リンクのタイトル')];
  const posterBytes=[0x91,0x01,uriPayload.length,0x55,...uriPayload,0x51,0x01,titlePayload.length,0x54,...titlePayload];
  return {serialNumber:'',message:{records:[
    {recordType:'text',encoding:'utf-8',lang:'ja',id:'greeting',data:text('こんにちは、NDEF！')},
    url,
    {recordType:'mime',mediaType:'application/json',data:text('{"item":"sample","quantity":3}')},
    {recordType:'mime',mediaType:'application/octet-stream',data:data([0,16,127,128,255])},
    {recordType:'smart-poster',data:data(posterBytes),toRecords:()=>[url,{recordType:'text',lang:'ja',encoding:'utf-8',data:text('リンクのタイトル')} ]}
  ]}};
}
