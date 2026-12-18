import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createReader,inspectNdef} from '../mobile/nfc/reader.js';

const payload=(bytes:number[])=>Buffer.from(bytes).toString('base64');
test('Android RTD text removes language, handles UTF-16 and retains malformed bytes',()=>{
  const [ja,utf16,bad]=inspectNdef({records:[
    {tnf:1,type:'T',payload:payload([2,106,97,...Buffer.from('日本語')])},
    {tnf:1,type:'T',payload:payload([128,0,65])},
    {tnf:1,type:'T',payload:payload([6,97])}
  ]});
  assert.equal(ja.lang,'ja');
  assert.equal(ja.text,'日本語');
  assert.equal(utf16.text,'A');
  assert.equal(bad.text,undefined);
  assert.equal(bad.hex,'06 61');
});
test('NDEF is optional, URLs stay text, JSON and opaque payloads share the Web NFC decoder',()=>{
  assert.deepEqual(inspectNdef({uid:'AB',technologies:['IsoDep']}),[]);
  const [url,json,opaque]=inspectNdef({records:[
    {tnf:1,type:'U',uri:'https://example.org/',payload:'AA=='},
    {tnf:2,type:'application/json',payload:Buffer.from('{"ok":1}').toString('base64')},
    {tnf:5,type:'',payload:Buffer.alloc(2200).toString('base64')}
  ]});
  assert.equal(url.text,'https://example.org/');
  assert.deepEqual(json.json,{ok:1});
  assert.equal(opaque.previewBytes,2048);
  assert.equal(opaque.truncated,true);
});
test('one scan at a time, cancel discards late tags and leaves a new session alone',async()=>{
  const modes=[],scans=[],displayed=[],states=[];
  let stops=0;
  const reader=createReader({
    scan({mode}) { modes.push(mode);const scan=Promise.withResolvers();scans.push(scan);return scan.promise; },
    stop(){stops++;}
  },{busy:v=>states.push(v),display:v=>displayed.push(v),failed:assert.fail});
  const first=reader.start('inspect');
  await reader.start('inspect');
  reader.stop();
  const next=reader.start('selectNdef');
  scans[0].resolve('old');
  await first;
  assert.equal(states.at(-1),true);
  scans[1].resolve('fresh');
  await next;
  assert.deepEqual(modes,['inspect','selectNdef']);
  assert.deepEqual(displayed,['fresh']);
  assert.deepEqual(states,[true,false,true,false]);
  assert.equal(stops,1);
});
test('a timeout permits retry and only propagates the error code',async()=>{
  const failures=[],states=[];
  const reader=createReader({async scan(){throw {code:'TIMEOUT',message:'private'};}},
    {busy:v=>states.push(v),display:assert.fail,failed:v=>failures.push(v)});
  await reader.start('inspect');
  await reader.start('inspect');
  assert.deepEqual(failures,['TIMEOUT','TIMEOUT']);
  assert.deepEqual(states,[true,false,true,false]);
});
