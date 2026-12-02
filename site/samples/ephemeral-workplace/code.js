try {
  for(const [id,path] of [['model','./model.js'],['client','./client.js'],['protocol','../ephemeral-subject/protocol.js'],['pkce','../pkce/protocol.js']]) {
    const response=await fetch(path);if(!response.ok) throw new Error('source_unavailable');
    document.getElementById(id).textContent=await response.text();
  }
  document.getElementById('source-status').textContent='現在の公開版で実行するソースです。';
} catch { document.getElementById('source-status').textContent='ソースを取得できませんでした。GitHubのリポジトリを参照してください。'; }
