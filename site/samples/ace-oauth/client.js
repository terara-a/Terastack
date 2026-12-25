import {AceClient} from './protocol/ace.js';
import {keyPair} from './protocol/cwt.js';
import {Peer} from './transport/webrtc.js';
import {WATER_PATH,observeToken,observeRequest,parseObserveResponse,isNewerObserve} from './protocol/observe.js';
const $=id=>document.getElementById(id);
async function mountClient(root,call) {
  const client=new AceClient(await keyPair(),call);
  const q=id=>root.querySelector('[data-id="'+id+'"]');
  let busy=false,closed=false,registered=false,subscription=null;
  const show=text=>{q('result').textContent=text};
  const clear=text=>{subscription=null;q('observe-state').textContent=text;q('water-notice').hidden=true};
  const receive=packet=>{
    try{
      const r=parseObserveResponse(packet);
      if(!subscription||r.token!==subscription.token)return;
      if(r.code==='4.01'){clear('購読停止: トークン失効または期限切れ');q('water-value').textContent='取得不可';return}
      if(r.sequence===null){clear('購読解除');return}
      const now=Date.now()/1000;
      if(!isNewerObserve(subscription.sequence,r.sequence,now-subscription.last))return;
      const wasLow=subscription.low;
      subscription.sequence=r.sequence;subscription.last=now;subscription.maxAge=r.maxAge;subscription.low=r.status.low;
      q('observe-state').textContent='購読中 · 2.05 Observe '+r.sequence;
      q('water-value').textContent=(r.status.remaining_ml/1000).toFixed(2)+' L';
      q('water-notice').hidden=!r.status.low;
      if(r.status.low&&!wasLow)globalThis.AceNotifications?.postMessage('low-water');
    }catch{show('不正なObserve応答を破棄')}
  };
  const run=fn=>async()=>{if(busy||closed)return;busy=true;for(const b of root.querySelectorAll('button'))b.disabled=true;try{await fn()}catch(e){show(e.message)}finally{busy=false;for(const b of root.querySelectorAll('button'))b.disabled=closed}};
  q('issue').onclick=run(async()=>{
    if(subscription)throw Error('先に購読を解除してください');
    if(!registered){const r=await call('register',{key:await client.publicKey()});if(r.code!=='2.01')throw Error(r.message||'Registration failed');registered=true}
    const r=await client.issue(q('scope').value,Number(q('ttl').value));
    q('token').textContent=r.access_token;show('AS: CWT issued / '+r.scope);
  });
  q('present').onclick=run(async()=>{const r=await client.present();show(r.code+' '+r.message)});
  q('subscribe').onclick=run(async()=>{
    if(subscription)throw Error('すでに購読中です');
    const token=observeToken();
    subscription={token,sequence:null,last:Date.now()/1000,maxAge:30,low:false};
    try{
      const r=await client.operate('GET',WATER_PATH,observeRequest(token));
      if(!r.packet)throw Error(r.code+' '+r.message);
      receive(r.packet);
      if(subscription&&subscription.sequence===null)throw Error('Observe登録に失敗');
    }catch(e){clear('未購読');throw e}
  });
  q('unsubscribe').onclick=run(async()=>{
    if(!subscription)return;
    const r=await client.operate('GET',WATER_PATH,observeRequest(subscription.token,false));
    if(r.packet)receive(r.packet);
    else {clear('購読解除 / '+r.code);show(r.message||r.code)}
  });
  q('notification-permission').hidden=!globalThis.AceNotifications;
  q('notification-permission').onclick=()=>globalThis.AceNotifications?.postMessage('permission');
  for(const btn of root.querySelectorAll('[data-path]'))btn.onclick=run(async()=>{
    const method=btn.dataset.method,path=btn.dataset.path;
    const value=btn.dataset.value==='true'?true:btn.dataset.value==='false'?false:btn.dataset.value;
    const r=await client.operate(method,path,value);
    show(r.code+' '+(r.message||JSON.stringify(r.state)));
  });
  const timer=setInterval(()=>{
    if(subscription&&subscription.sequence!==null&&Date.now()/1000-subscription.last>subscription.maxAge){
      q('observe-state').textContent='購読中 · データが古くなりました（再購読推奨）';
      q('water-value').textContent='鮮度切れ';q('water-notice').hidden=true;
    }
  },1000);
  return {receive,close:()=>{closed=true;clearInterval(timer);clear('切断');q('water-value').textContent='取得不可';for(const b of root.querySelectorAll('button'))b.disabled=true}};
}
const clientMarkup=`<div class="fields"><label>Scope <select data-id="scope"><option value="read write">read write</option><option value="read">read</option></select></label>
<label>有効期間 <select data-id="ttl"><option value="300">5分</option><option value="10">10秒</option></select></label></div>
<div class="actions"><button data-id="issue">トークン取得</button><button data-id="present">RSへ提示</button></div>
<section class="ace-panel"><h2>水量通知 · CoAP Observe</h2><p data-id="observe-state" role="status">未購読</p><p>残水量：<strong data-id="water-value">未取得</strong></p><p data-id="water-notice" class="water-warning" role="alert" hidden>水量不足です。補充してください。</p><div class="actions"><button data-id="subscribe">水量を購読</button><button data-id="unsubscribe">購読解除</button><button data-id="notification-permission" hidden>端末通知を許可</button></div></section>
<div class="actions"><button data-method="GET" data-path="/light">状態取得</button><button data-method="PUT" data-path="/light" data-value="true">ライト ON</button><button data-method="PUT" data-path="/light" data-value="false">ライト OFF</button><button data-method="PUT" data-path="/water" data-value="refill">仮想給水</button><button data-method="PUT" data-path="/feeder" data-value="feed">仮想給餌</button></div>
<p role="status" data-id="result">未操作</p><details><summary>Access Token (CWT / COSE_Sign1)</summary><pre data-id="token">未取得</pre></details>`;
if($('remote-client')){
  let peer, client;
  const status=s=>{$('connection').textContent=s};
  $('answer').onclick=async()=>{
    $('answer').disabled=true;
    try {
      client?.close();peer?.close();client=null;
      const next=new Peer(s=>{
        if(peer!==next)return;
        status(s);
        if(['closed','failed','disconnected'].includes(s))client?.close();
      },packet=>{if(peer===next)client?.receive(packet)});
      peer=next;
      const root=$('remote-client');root.innerHTML=clientMarkup;
      client=await mountClient(root,(op,data)=>next.call(op,data));
      $('signal-out').value=await next.answer($('signal-in').value);
      status('AnswerをPCへ貼り付けて接続してください');
    }catch(e){client?.close();peer?.close();status(e.message)}finally{$('answer').disabled=false}
  };
  $('disconnect').onclick=()=>{client?.close();peer?.close();status('切断');$('remote-client').replaceChildren();$('signal-out').value=''};
}
