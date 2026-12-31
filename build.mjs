import {readFileSync, writeFileSync} from 'node:fs';
const read = p=>readFileSync(new URL('./src/'+p,import.meta.url),'utf8').replaceAll('\r\n','\n');
const html = read('shell.html')
  .replace('<!--license-->',()=>`<!--\n${read('../LICENSE')}--> `)
  .replace('/*style*/',()=>read('style.css'))
  .replace('/*core*/',()=>read('formats.js')+'\n'+read('core.js'))
  .replace('/*app*/',()=>read('app.js'));
writeFileSync(new URL('Tracefold.html',import.meta.url),html);
console.log('Tracefold.html', Buffer.byteLength(html),'bytes');
