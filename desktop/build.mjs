import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
function run(cmd,args,env={}){
  const proc=spawnSync(cmd,args,{stdio:'inherit',env:{...process.env,...env}});
  if(proc.error)throw proc.error;
  if(proc.status!==0)process.exit(proc.status??1);
}
const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n');
run(process.execPath,['../build.mjs']);
mkdirSync('assets',{recursive:true});
const html=read('../Tracefold.html')
  .replace("script-src 'unsafe-inline'","script-src 'self' 'unsafe-inline'")
  .replace('AI Token Usage</span>','Desktop</span>')
  .replace('</header>','</header>\n<div id="native" class="wrap"></div>')
  .replace('</style>',()=>read('client.css')+read('panel.css')+read('center.css')+read('optimize.css')+read('onboard.css')+'</style>')
  .replace('</body>',()=>'<script>'+['insights.js','diagnosis.js','switch.js','center.js','panel.js','optimize.js','onboard.js','client.js'].map(read).join('\n')+'</script>\n</body>');
writeFileSync('assets/index.html',html);
if(process.argv.includes('--prepare'))process.exit(0);

const dist=resolve('../dist');
mkdirSync(dist,{recursive:true});
run('go',['run','./internal/branding']);
const build=['build','-tags','production','-trimpath','-buildvcs=false','-ldflags'];
if(process.platform==='win32'){
  run('go',[...build,'-s -w -H windowsgui','-o',resolve(dist,'Tracefold.exe'),'.'],{GOARCH:'amd64',CGO_ENABLED:'0'});
}else if(process.platform==='darwin'){
  const app=resolve(dist,'Tracefold.app'),content=app+'/Contents',binary=content+'/MacOS/Tracefold';
  mkdirSync(content+'/MacOS',{recursive:true});
  mkdirSync(content+'/Resources',{recursive:true});
  writeFileSync(content+'/Info.plist',read('Info.plist'));
  const icons='assets/Tracefold.iconset';
  mkdirSync(icons,{recursive:true});
  for(const size of [16,32,128,256,512])for(const scale of [1,2]){
    run('sips',['-z',String(size*scale),String(size*scale),'assets/mark.png','--out',
      `${icons}/icon_${size}x${size}${scale===2?'@2x':''}.png`]);
  }
  run('iconutil',['-c','icns',icons,'-o',content+'/Resources/Tracefold.icns']);
  for(const arch of ['arm64','amd64']){
    run('go',[...build,'-s -w','-o','assets/'+arch,'.'],{GOARCH:arch,CGO_ENABLED:'1',MACOSX_DEPLOYMENT_TARGET:'12.0'});
  }
  run('lipo',['-create','assets/arm64','assets/amd64','-output',binary]);
  run('codesign',['--force','--sign','-',app]);
  run('codesign',['--verify','--strict',app]);
  run('ditto',['-c','-k','--keepParent',app,dist+'/Tracefold-macOS.zip']);
}else throw new Error('Build this client on Windows or macOS.');
console.log('Tracefold Desktop',dist);
