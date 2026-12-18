import {gameResult} from '../site/games/oauth-karuta/game.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, cp, readFile, writeFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {publicData, buildPages} from '../scripts/build-pages.ts';
test('public snapshot contains related documents and counts, never raw index or private fields', () => {
  const data = publicData({version:2,lastSuccess:'2026-11-11T00:00:00Z',index:{rfc9635:['','',true],rfc1:['','',false],'draft-new':['00','',null]}},
    [{started:'2026-11-11T00:00:00Z',changedCount:3,secret:'DO-NOT-PUBLISH'}], {
    rfc9635:{status:'confirmed',rev:'',title:'GNAP',reason:'Delegated access',url:'javascript:alert(1)',secret:'DO-NOT-PUBLISH'},rfc1:{status:'excluded'},'bad<script>':{status:'confirmed',title:'Bad'}
  });
  assert.deepEqual(data.counts,{total:3,rfc:2,draft:1,relevant:1,unrelated:1,pending:1});
  assert.equal(data.documents.length,1); assert.equal(data.documents[0].url,'https://datatracker.ietf.org/doc/rfc9635/');
  assert.equal(data.daily[0].changed,3); assert.ok(!('evaluationStatus' in data));
  assert.ok(!JSON.stringify(data).includes('DO-NOT-PUBLISH')); assert.ok(!('index' in data));
});
test('history is newest first and bounded; empty catalogs remain honest', () => {
  const reports = Array.from({length:35},(_,i)=>({started:new Date(Date.UTC(2026,0,i+1)).toISOString(),changedCount:i,relevant:[]}));
  const data = publicData({version:2,index:{}},reports);
  assert.equal(data.daily.length,30); assert.equal(data.daily[0].changed,34);
  assert.equal(data.counts.total,0); assert.deepEqual(data.documents,[]); assert.ok(!('evaluationStatus' in data));
});
test('site build is repeatable and publishes only whitelisted static files',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pages-'));
  try {
    await cp('site',`${root}/site`,{recursive:true}); await mkdir(`${root}/catalog`);
    await writeFile(`${root}/catalog/state.json`,JSON.stringify({version:2,index:{rfc1:['','',null]}}));
    await writeFile(`${root}/catalog/karuta-aliases.json`, JSON.stringify({12345:["RTR","リフレッシュトークンローテーション"]}));
    await writeFile(`${root}/catalog/private-key.txt`,'NEVER-PUBLISH');
    await mkdir(`${root}/reports/evaluation`,{recursive:true});
    await writeFile(`${root}/reports/evaluation/latest.json`,'not valid JSON: legacy data must not be read');
    await buildPages(root); const first=await readFile(`${root}/dist/data.json`,'utf8');
    await writeFile(`${root}/dist/samples/pkce/obsolete-source.txt`,'removed source');
    await buildPages(root);
    assert.equal(await readFile(`${root}/dist/data.json`,'utf8'),first);
    assert.deepEqual((await readdir(`${root}/dist`)).sort(),['.nojekyll','app.js','data.json','favicon.png','favicon.svg','games','index.html','samples','style.css']);
    assert.deepEqual(JSON.parse(first).karutaAliases, {12345:["RTR","リフレッシュトークンローテーション"]});
    assert.ok(!first.includes('NEVER-PUBLISH'));
    const home = await readFile(`${root}/dist/index.html`, 'utf8');
    const menu = await readFile(`${root}/dist/games/index.html`, 'utf8');
    for (const slug of ['oauth-karuta', 'kushinama', 'high-low', 'flow']) {
      assert.ok(menu.includes(`href="./${slug}/"`));
      const files = await readdir(`${root}/dist/games/${slug}`);
      for (const file of ['index.html', 'client.js']) assert.ok(files.includes(file));
    }
    for (const file of ['shared.js', 'arcade.css', 'flow/levels.js', 'high-low/game.js', 'kushinama/game.js', 'jwt-inspector/sign.svg']) {
      assert.equal(await readFile(`${root}/dist/games/${file}`, 'utf8'), await readFile(`site/games/${file}`, 'utf8'));
    }
    const app = 'https://terara-a.github.io/jwt-appraiser/';
    assert.ok(menu.includes(`href="${app}"`));
    const redirect = await readFile(`${root}/dist/games/jwt-inspector/index.html`, 'utf8');
    assert.ok(redirect.includes(`<meta http-equiv="refresh" content="0; url=${app}">`));
    assert.ok(redirect.includes(`<a href="${app}">`));
    assert.ok(redirect.includes(`property="og:image" content="${app}og.png"`));
    const game = await readFile(`${root}/dist/games/oauth-karuta/index.html`, 'utf8');
    const meta = Object.fromEntries([...game.split('</head>')[0].matchAll(
      /<meta (?:name|property)="([^"]+)" content="([^"]+)"/g
    )].map(([, key, value]) => [key, value]));
    const gameUrl = `https://terara-a.github.io/Terastack/games/oauth-karuta/`;
    assert.ok(game.includes(`<link rel="canonical" href="${gameUrl}">`));
    assert.equal(meta['og:url'], gameUrl);
    assert.equal(meta['og:image'], gameUrl + 'og.png');
    assert.equal(meta['twitter:card'], 'summary_large_image');
    for (const field of ['title', 'description', 'image', 'image:alt']) {
      assert.ok(meta['og:' + field]);
      assert.equal(meta['twitter:' + field], meta['og:' + field]);
    }
    const png = await readFile(`${root}/dist/games/oauth-karuta/og.png`);
    assert.equal(png.readUInt32BE(16), Number(meta['og:image:width']));
    assert.equal(png.readUInt32BE(20), Number(meta['og:image:height']));
    for (const file of ['index.html','client.js','game.js','examples.js']) {
      assert.equal(await readFile(`${root}/dist/games/oauth-karuta/${file}`, 'utf8'), await readFile(`site/games/oauth-karuta/${file}`, 'utf8'));
    }
    const nav = home.match(/<nav[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? '';
    assert.deepEqual([...nav.matchAll(/href="([^"]+)"/g)].map(link => link[1]),
      ['#catalog', '#updates', './samples/', './games/']);
    assert.match(home, /<footer[^>]*>[\s\S]*?href="https:\/\/github.com\/terara-a\/Terastack"/);
    const images = new Set<string>();
    for (let score = 0; score <= 10; score++) {
      const url = gameUrl + 'result/' + score + '/';
      const shared = new URL(gameResult(score, 10, score, false).shareUrl);
      assert.equal(shared.searchParams.get('url'), url);
      const dir = `${root}/dist/games/oauth-karuta/result/${score}`;
      const page = await readFile(join(dir, 'index.html'), 'utf8');
      assert.ok(page.includes(`<meta property="og:url" content="${url}">`));
      assert.ok(page.includes(`<meta property="og:image" content="${url}og.png">`));
      assert.ok(page.includes(`<meta name="twitter:image" content="${url}og.png">`));
      assert.ok(page.includes(`${score} / 10 問正解（正答率 ${score * 10}%）`));
      assert.ok(page.includes('<a href="../../">'));
      const image = await readFile(join(dir, 'og.png'));
      assert.equal(image.readUInt32BE(16), 1200);
      assert.equal(image.readUInt32BE(20), 630);
      images.add(image.toString('base64'));
    }
    assert.equal(images.size, 11);
    for (const result of [gameResult(10, 10, 10, true), gameResult(3, 4, 2, false)]) {
      assert.equal(new URL(result.shareUrl).searchParams.get('url'), gameUrl);
    }
    assert.ok((await readFile(`${root}/dist/samples/pkce/index.html`,'utf8')).includes('認可コード'));
    assert.deepEqual((await readdir(`${root}/dist/samples/pkce`)).sort(),['client.js','code.html','code.js','index.html','protocol.js','sample.css']);
    for(const file of ['index.html','code.html','client.js','code.js','model.js','sample.css']) {
      assert.equal(await readFile(`${root}/dist/samples/ephemeral-workplace/${file}`,'utf8'), await readFile(`site/samples/ephemeral-workplace/${file}`,'utf8'));
    }
    assert.ok((await readFile(`${root}/dist/samples/index.html`,'utf8')).includes('./ephemeral-workplace/'));
    for(const file of ['index.html','code.html','client.js','code.js','ndef.js','scanner.js','sample.css']) {
      assert.equal(await readFile(`${root}/dist/samples/web-nfc/${file}`,'utf8'), await readFile(`site/samples/web-nfc/${file}`,'utf8'));
    }
    const nfcPage = await readFile(`${root}/dist/samples/web-nfc/index.html`,'utf8');
    assert.ok(nfcPage.includes('href="https://terara-a.github.io/Terastack/samples/web-nfc/Terastack-NFC-debug.zip" download'));
    assert.ok((await readFile(`${root}/dist/samples/index.html`,'utf8')).includes('./web-nfc/'));
    for(const file of ['index.html','code.html','client.js','code.js','presentation.js','google-wallet.js','sample.css']) {
      assert.equal(await readFile(`${root}/dist/samples/digital-credentials/${file}`,'utf8'),await readFile(`site/samples/digital-credentials/${file}`,'utf8'));
    }
    const lab=await readFile(`${root}/dist/samples/mdoc-lab/index.html`,'utf8');
    for (const id of ['anchor','compare','revocation','binding','dates','checks']) assert.ok(lab.includes(`id="${id}"`));
    assert.match(lab,/connect-src 'none'/);
    assert.match(lab,/src="\.\/lab.js"/);
    assert.match(await readFile(`${root}/dist/samples/mdoc-lab/lab.js`,'utf8'),/OpenID4VPDCAPIHandover/);
    const inspector=await readFile(`${root}/dist/samples/digital-credentials/index.html`,'utf8');
    assert.ok(inspector.includes('../mdoc-lab/'));
    assert.match(inspector,/id="diagnostics"/);
    assert.match(inspector,/value="dc_api.jwt"/);
    assert.ok((await readFile(`${root}/dist/samples/digital-credentials/encryption.js`,"utf8")).includes("decryptResponse"));
    assert.match(inspector,/hidden id="mynumber-actions"/);
    assert.doesNotMatch(inspector,/data-endpoint/);
    const comparison=await readFile(`${root}/dist/samples/cards-wallets/index.html`,'utf8');
    assert.ok(comparison.includes('../web-nfc/'));assert.ok(comparison.includes('../digital-credentials/'));
    assert.ok(home.includes('href="./style.css"')); assert.ok(home.includes('src="./app.js"'));
  } finally { await rm(root,{recursive:true}); }
});
test('reviewed specifications override candidates and excluded or stale revisions are hidden',()=>{
 const state={version:2,index:{rfc9635:['','',null],'draft-new':['02','today',null],rfc1:['','',null]}};
 const reviewed={rfc9635:{status:'confirmed',title:'GNAP',rev:'',reason:'Reviewed'},rfc1:{status:'excluded'},'draft-new':{status:'confirmed',rev:'01',title:'Old review'}};
 const candidates={rfc9635:{rev:'',title:'Machine'},rfc1:{rev:'',title:'Excluded'},'draft-new':{rev:'01',time:'yesterday',title:'Stale'}};
 const result=publicData(state,[],reviewed,candidates,{screened:3});
 assert.equal(result.documents.length,1); assert.equal(result.documents[0].status,'confirmed'); assert.equal(result.documents[0].title,'GNAP');
 assert.equal(result.review.confirmed,1); assert.equal(result.review.unreviewed,1);
 const candidate=publicData(state,[],{}, {'draft-new':{rev:'02',time:'today',title:'Current candidate',reason:'Similar'}});
 assert.equal(candidate.documents[0].status,'candidate');
});

test('OpenID appears by source and publication stage without becoming human-confirmed',()=>{
 const openid={lastSuccess:'2026-11-11T00:00:00Z',documents:{'new-01':{title:'Unknown OpenID protocol',url:'https://openid.net/specs/new-01.html',stage:"Implementer's Draft",revision:'01',listed:true,checkedAt:'2026-11-11T00:00:00Z',etag:'PRIVATE-CACHE'},retired:{listed:false}}};
 const data=publicData({version:2,index:{rfc1:['','',null]}},[],{},{},null,openid);
 assert.equal(data.counts.total,2);assert.equal(data.openidCount,1);assert.equal(data.review.confirmed,0);assert.equal(data.review.unreviewed,2);
 assert.equal(data.documents[0].source,'OpenID Foundation');assert.equal(data.documents[0].stage,"Implementer's Draft");assert.equal(data.documents[0].status,'listed');
 assert.equal(data.openidCollection,openid.lastSuccess);assert.ok(!JSON.stringify(data).includes('PRIVATE-CACHE'));
 assert.throws(()=>publicData({version:2,index:{}},[],{},{},null,{documents:{evil:{listed:true,title:'bad',url:'javascript:alert(1)'}}}));
});

const openidName='openid-connect-core-1_0';
const openidDoc={title:'Collected title',url:`https://openid.net/specs/${openidName}.html`,revision:'1_0',stage:'Final',listed:true,sha256:'a'.repeat(64),checkedAt:'2026-11-12T00:00:00Z'};
const openidDecision={status:'confirmed',url:openidDoc.url,rev:'1_0',sha256:openidDoc.sha256,title:'Reviewed title',reason:'原文を確認し、認証結果を伝える仕様であることを確認した。',reviewedAt:'2026-11-12T09:00:00+09:00',reviewedBy:'OpenAI Codex（AI）'};
const openidReviews=(patch={})=>({[`openid:${openidName}`]:{...openidDecision,...patch}});
const withReview=(reviews:any,patch={},documents:any=null)=>publicData({version:2,index:{}},[],reviews,{},null,{documents:documents ?? {[openidName]:{...openidDoc,...patch}}});

test('OpenID confirmation requires exact URL, revision and body hash; timestamps do not invalidate it',()=>{
 const data=withReview(openidReviews(),{checkedAt:'2026-11-13T00:00:00Z',etag:'new HTTP validator',title:'Changed listing title'});
 assert.equal(data.documents[0].status,'confirmed');assert.equal(data.documents[0].reason,openidDecision.reason);assert.equal(data.documents[0].title,'Reviewed title');
 assert.equal(data.documents[0].reviewedAt,openidDecision.reviewedAt);assert.equal(data.documents[0].reviewedBy,'OpenAI Codex（AI）');
 assert.equal(data.review.confirmed,1);assert.equal(data.review.listed,0);assert.equal(data.review.unreviewed,0);assert.equal(data.counts.pending,0);
 assert.ok(!JSON.stringify(data).includes(openidDoc.sha256));
});
test('changed or missing OpenID body and changed revision become needs_review without rewriting human decisions',()=>{
 const reviews=openidReviews();const before=JSON.stringify(reviews);
 for(const patch of [{sha256:'b'.repeat(64)},{sha256:undefined},{sha256:'malformed'},{revision:'1_1'}]) {
  const data=withReview(reviews,patch);
  assert.equal(data.documents[0].status,'needs_review');assert.equal(data.documents[0].title,openidDoc.title);assert.ok(data.documents[0].reviewNotice);
  assert.equal(data.review.confirmed,0);assert.equal(data.review.needsReview,1);assert.equal(data.review.unreviewed,1);
 }
 assert.equal(JSON.stringify(reviews),before);
});
test('OpenID exclusions are bound to the same fingerprint and reopen when changed',()=>{
 const reviews=openidReviews({status:'excluded'});
 const data=withReview(reviews);
 assert.equal(data.documents.length,0);assert.equal(data.openidCount,1);assert.equal(data.counts.total,1);assert.equal(data.counts.unrelated,1);assert.equal(data.counts.pending,0);
 const updated=withReview(reviews,{sha256:'b'.repeat(64)});
 assert.equal(updated.documents[0].status,'needs_review');assert.equal(updated.counts.unrelated,0);assert.equal(updated.counts.pending,1);
});
test('a new OpenID URL never inherits another edition review and removed entries stay hidden',()=>{
 const other='openid-connect-core-1_1';
 const data=withReview(openidReviews(),{}, {[openidName]:{...openidDoc,listed:false},[other]:{...openidDoc,url:`https://openid.net/specs/${other}.html`,revision:'1_1'}});
 assert.equal(data.documents.length,1);assert.equal(data.documents[0].name,other);assert.equal(data.documents[0].status,'listed');assert.equal(data.review.confirmed,0);
 assert.equal(withReview({[openidName]:openidDecision}).documents[0].status,'listed');
});
test('invalid OpenID review records fail the build instead of confirming or hiding documents',()=>{
 for(const patch of [{status:'listed'},{reviewedBy:42},{reviewedBy:' '},{url:'https://evil.example/spec'},{rev:undefined},{sha256:undefined},{sha256:'bad'},{reason:' '},{title:''},{reviewedAt:'today'},{reviewedAt:'2026-11-12T00:00:00'}]) assert.throws(()=>withReview(openidReviews(patch)),/Invalid OpenID review/);
 assert.throws(()=>withReview({'openid:../bad':openidDecision}),/Invalid OpenID review/);
});

test('legacy OpenID review without attribution remains supported without inventing a reviewer',()=>{
 const reviews=openidReviews();delete reviews[`openid:${openidName}`].reviewedBy;
 const data=withReview(reviews);assert.equal(data.documents[0].status,'confirmed');assert.ok(!('reviewedBy' in data.documents[0]));
});

test('additional OpenID URL is visible without falsely claiming official-list membership or confirmation',()=>{
 const doc={...openidDoc,discovery:'additional'};
 const data=publicData({version:2,index:{}},[],{}, {},null,{documents:{[openidName]:doc}});
 assert.equal(data.documents[0].status,'listed');assert.equal(data.documents[0].discovery,'additional');assert.ok(data.documents[0].reason.includes('追加監視'));assert.ok(!data.documents[0].reason.includes('公式仕様一覧'));assert.equal(data.review.confirmed,0);
});
