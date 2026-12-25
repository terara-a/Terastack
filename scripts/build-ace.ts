import {build} from 'esbuild';
import {copyFile,mkdir,rm} from 'node:fs/promises';
const out='mobile/ace/android/app/src/main/assets';
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
await Promise.all([
  copyFile('mobile/ace/index.html',out+'/index.html'),
  copyFile('site/style.css',out+'/style.css'),
  copyFile('site/samples/ace-oauth/sample.css',out+'/sample.css'),
  build({entryPoints:['site/samples/ace-oauth/client.js'],outfile:out+'/client.bundle.js',bundle:true,platform:'browser',format:'esm',target:'es2022',legalComments:'eof'})
]);
