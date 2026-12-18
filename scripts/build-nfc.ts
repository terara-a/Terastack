import {build} from 'esbuild';
import {copyFile, mkdir, rm} from 'node:fs/promises';
import config from '../capacitor.config.json' with {type:'json'};

const {webDir} = config;
if (webDir !== '.cache/nfc-app') throw new Error('Unexpected NFC staging directory');
await rm(webDir, {recursive:true, force:true});
await mkdir(webDir, {recursive:true});
await copyFile('mobile/nfc/index.html', webDir + '/index.html');
await build({
  entryPoints:['mobile/nfc/client.js','mobile/nfc/app.css'],
  outdir:webDir, bundle:true, format:'esm', platform:'browser', target:'chrome90', legalComments:'eof'
});
