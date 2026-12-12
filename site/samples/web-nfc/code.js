try {
  for(const name of ['client','scanner','ndef']) {
    const response=await fetch(`./${name}.js`);if(!response.ok) throw new Error('source_unavailable');
    document.getElementById(name).textContent=await response.text();
  }
  document.getElementById('source-status').textContent='現在の公開版で実行するソースです。';
} catch {document.getElementById('source-status').textContent='ソースを取得できませんでした。GitHubのリポジトリを参照してください。';}
