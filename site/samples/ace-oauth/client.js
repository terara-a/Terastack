import {AceClient} from './protocol/ace.js';
import {keyPair} from './protocol/cwt.js';
import {Peer} from './transport/webrtc.js';
const $=id=>document.getElementById(id);
export async function mountClient(root,call,log=()=>{}) {
  const keys=await keyPair(), client=new AceClient(keys,call);
  const q=id=>root.querySelector('[data-id="'+id+'"]');
  let busy=false,registered=false;
  const show=(text)=>{q('result').textContent=text;log(text)};
  const run=fn=>async()=>{if(busy)return;busy=true;for(const b of root.querySelectorAll('button'))b.disabled=true;try{await fn()}catch(e){show(e.message)}finally{busy=false;for(const b of root.querySelectorAll('button'))b.disabled=false}};
  q('issue').onclick=run(async()=>{
    if(!registered){const r=await call('register',{key:await client.publicKey()});if(r.code!=='2.01')throw Error(r.message||'Registration failed');registered=true}
    const r=await client.issue(q('scope').value,Number(q('ttl').value));
    q('token').textContent=r.access_token;show('AS: CWT issued / '+r.scope);
  });
  q('present').onclick=run(async()=>{const r=await client.present();show(r.code+' '+r.message)});
  for(const btn of root.querySelectorAll('[data-path]'))btn.onclick=run(async()=>{
    const method=btn.dataset.method,path=btn.dataset.path;
    const value=btn.dataset.value==='true'?true:btn.dataset.value==='false'?false:btn.dataset.value;
    const r=await client.operate(method,path,value);
    show(r.code+' '+(r.message||JSON.stringify(r.state)));
  });
  return client;
}
export const clientMarkup=`<div class="fields"><label>Scope <select data-id="scope"><option value="read write">read write</option><option value="read">read</option></select></label>
<label>有効期間 <select data-id="ttl"><option value="300">5分</option><option value="10">10秒</option></select></label></div>
<div class="actions"><button data-id="issue">トークン取得</button><button data-id="present">RSへ提示</button></div>
<div class="actions"><button data-method="GET" data-path="/light">状態取得</button><button data-method="PUT" data-path="/light" data-value="true">ライト ON</button><button data-method="PUT" data-path="/light" data-value="false">ライト OFF</button><button data-method="PUT" data-path="/water" data-value="refill">仮想給水</button><button data-method="PUT" data-path="/feeder" data-value="feed">仮想給餌</button></div>
<p role="status" data-id="result">未操作</p><details><summary>Access Token (CWT / COSE_Sign1)</summary><pre data-id="token">未取得</pre></details>`;
if($('remote-client')){
  let peer, client;
  const status=s=>{$('connection').textContent=s};
  $('answer').onclick=async()=>{
    $('answer').disabled=true;
    try {
      peer?.close();peer=new Peer(status);
      $('signal-out').value=await peer.answer($('signal-in').value);
      const root=$('remote-client');root.innerHTML=clientMarkup;
      client=await mountClient(root,(op,data)=>peer.call(op,data));
      status('AnswerをPCへ貼り付けて接続してください');
    }catch(e){status(e.message)}finally{$('answer').disabled=false}
  };
  $('disconnect').onclick=()=>{peer?.close();status('切断');$('remote-client').replaceChildren();$('signal-out').value=''};
}
