for(const path of ['protocol/cwt.js','protocol/ace.js','protocol/observe.js','transport/webrtc.js','client.js','lab.js']){
  const detail=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');
  summary.textContent=path;detail.append(summary,pre);document.getElementById('sources').append(detail);
  try{const r=await fetch('./'+path);if(!r.ok)throw Error();pre.textContent=await r.text()}catch{pre.textContent='取得できませんでした'}
}
