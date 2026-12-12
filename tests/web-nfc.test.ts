import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectMessage,sampleMessage} from '../site/samples/web-nfc/ndef.js';
import {createScanner} from '../site/samples/web-nfc/scanner.js';
const view=bytes=>new DataView(Uint8Array.from(bytes).buffer);
const utf8=text=>view(new TextEncoder().encode(text));
const inspect=records=>inspectMessage({serialNumber:'',message:{records}});

test('NDEF text, expanded URL, JSON, binary and nested records retain their metadata and payloads',()=>{
  const data=inspectMessage(sampleMessage());
  assert.equal(data.recordCount,5);assert.equal(data.records[0].text,'こんにちは、NDEF！');assert.equal(data.records[0].lang,'ja');
  assert.equal(data.records[1].text,'https://example.org/ndef-demo');
  assert.deepEqual(data.records[2].json,{item:'sample',quantity:3});
  assert.equal(data.records[3].hex,'00 10 7f 80 ff');assert.ok(!('text' in data.records[3]));
  assert.equal(data.records[4].records[1].text,'リンクのタイトル');
});
test('DataView offsets exclude adjacent bytes and NFC UTF-16 handles BE default and both BOMs',()=>{
  const buffer=Uint8Array.from([255,72,105,255]);
  const [offset,be,le,bom]=inspect([
    {recordType:'text',encoding:'utf-8',data:new DataView(buffer.buffer,1,2)},
    {recordType:'text',encoding:'utf-16',data:view([0x30,0x42])},
    {recordType:'text',encoding:'utf-16',data:view([0xff,0xfe,0x42,0x30])},
    {recordType:'text',encoding:'utf-16',data:view([0xfe,0xff,0x30,0x42])}
  ]).records;
  assert.equal(offset.text,'Hi');assert.equal(offset.byteLength,2);assert.equal(offset.hex,'48 69');
  assert.equal(be.text,'あ');assert.equal(le.text,'あ');assert.equal(bom.text,'あ');
});
test('empty, unknown, malformed text and malformed nested payloads remain inspectable',()=>{
  assert.deepEqual(inspect([]).records,[]);
  const [empty,unknown,invalid,nested]=inspect([
    {recordType:'empty',data:null},
    {recordType:'example.org:opaque',data:view([0xfe,0xff])},
    {recordType:'text',encoding:'utf-8',data:view([0xff])},
    {recordType:'smart-poster',data:view([0xff]),toRecords:()=>{throw new Error('bad nesting');}}
  ]).records;
  assert.equal(empty.byteLength,0);assert.equal(unknown.hex,'fe ff');assert.ok(!('text' in unknown));
  assert.ok(invalid.note);assert.equal(invalid.hex,'ff');assert.ok(nested.nestedNote);
  assert.throws(()=>inspectMessage({message:null}),/invalid_ndef_message/);
});
test('JSON suffix types and charset are decoded without interpreting HTML or following links',()=>{
  const [json,html,url]=inspect([
    {recordType:'mime',mediaType:'application/ld+json; charset=UTF-8',data:utf8('{"url":"javascript:alert(1)"}')},
    {recordType:'mime',mediaType:'text/html',data:utf8('<img src="https://example.org/pixel" onerror="alert(1)">')},
    {recordType:'url',data:utf8('javascript:alert(1)')}
  ]).records;
  assert.equal(json.json.url,'javascript:alert(1)');assert.match(html.text,/<img/);assert.equal(url.text,'javascript:alert(1)');
});
test('payload previews, total records and nesting are bounded, including recursive toRecords',()=>{
  const long=inspect([{recordType:'text',encoding:'utf-8',data:utf8('a'.repeat(2047)+'あ'+'b'.repeat(100))}]).records[0];
  assert.equal(long.previewBytes,2048);assert.equal(long.truncated,true);assert.equal(long.text,'a'.repeat(2047));
  const many=inspect(Array.from({length:40},()=>({recordType:'empty'})));assert.equal(many.records.length,32);assert.ok(many.note);
  const loop={recordType:'smart-poster',data:null,toRecords:()=>[loop]};
  let deep=inspect([loop]).records[0];for(let i=0;i<3;i++) deep=deep.records[0];assert.ok(deep.nestedNote);assert.ok(!deep.records);
  const broad={recordType:'smart-poster',data:null,toRecords:()=>Array.from({length:100},()=>({recordType:'empty'}))};
  assert.equal(inspect([broad]).records[0].records.length,31);
});

class Reader extends EventTarget {
  static instances=[];
  signal;resolve;reject;
  constructor(){super();Reader.instances.push(this);}
  scan({signal}){this.signal=signal;return new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject;signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'})),{once:true});});}
}
const setup=()=>{
  const states=[],readings=[],errors=[];
  const scanner=createScanner({Reader,onState:s=>states.push(s),onReading:e=>readings.push(e),onError:e=>errors.push(e.name)});
  return {scanner,states,readings,errors,last:()=>Reader.instances.at(-1)};
};
test('scan starts only once, receives read and read-error events, then aborts and detaches on stop',async()=>{
  const {scanner,states,readings,errors,last}=setup();const started=scanner.start(),reader=last();
  assert.deepEqual(states,['requesting']);assert.equal(await scanner.start(),false);reader.resolve();assert.equal(await started,true);
  reader.dispatchEvent(new Event('reading'));reader.dispatchEvent(new Event('readingerror'));
  assert.equal(readings.length,1);assert.deepEqual(errors,['ReadingError']);assert.equal(states.at(-1),'scanning');
  scanner.stop();assert.equal(reader.signal.aborted,true);reader.dispatchEvent(new Event('reading'));assert.equal(readings.length,1);assert.equal(states.at(-1),'idle');
});
test('a stopped permission request cannot restart scanning or overwrite a newer permission failure',async()=>{
  const {scanner,states,errors,last}=setup();const old=scanner.start();scanner.stop();const fresh=scanner.start(),reader=last();
  assert.equal(await old,false);assert.equal(states.at(-1),'requesting');assert.deepEqual(errors,[]);
  reader.reject(Object.assign(new Error('denied'),{name:'NotAllowedError'}));assert.equal(await fresh,false);assert.equal(states.at(-1),'idle');assert.deepEqual(errors,['NotAllowedError']);
});
test('late resolution from an aborted scan does not change current session state',async()=>{
  class LateReader extends Reader {scan({signal}){this.signal=signal;return new Promise(resolve=>{this.resolve=resolve;});}}
  const states=[];const scanner=createScanner({Reader:LateReader,onState:s=>states.push(s)});
  const first=scanner.start(),old=Reader.instances.at(-1);scanner.stop();const next=scanner.start(),fresh=Reader.instances.at(-1);
  old.resolve();assert.equal(await first,false);assert.equal(states.at(-1),'requesting');fresh.resolve();assert.equal(await next,true);scanner.stop();
});
test('missing hardware and read-decoding errors surface without leaving start stuck',async()=>{
  const errors=[],states=[];const missing=createScanner({Reader:class {constructor(){throw Object.assign(new Error('no hardware'),{name:'NotSupportedError'});}},onError:e=>errors.push(e.name),onState:s=>states.push(s)});
  assert.equal(await missing.start(),false);assert.deepEqual(errors,['NotSupportedError']);assert.equal(states.at(-1),'idle');
  const scanner=createScanner({Reader,onReading:()=>{throw new Error('invalid_data');},onError:e=>errors.push(e.message)});
  const pending=scanner.start(),r=Reader.instances.at(-1);r.resolve();await pending;r.dispatchEvent(new Event('reading'));assert.equal(errors.at(-1),'invalid_data');scanner.stop();
});
