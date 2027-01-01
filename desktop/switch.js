'use strict';
// Usage sources and the CLI that reviews a file are independent choices.
function agentChoices(host,getKeys){
  const labels={codex:'Codex',archive:'Codex',antigravity:'Antigravity',agy:'Antigravity CLI'};
  const connected=()=>getKeys().filter(k=>labels[k]);
  let found={};
  const refresh=async()=>{found=await host.Sources().catch(()=>({}));};
  const names=()=>[...new Set([...connected(),...Object.keys(labels).filter(k=>k!=='archive'&&found[k])].map(k=>labels[k]))];
  function keys(agent){
    if(!agent)return connected();
    const chosen=connected().filter(k=>labels[k]===agent);
    if(chosen.length)return chosen;
    return Object.keys(labels).filter(k=>k!=='archive'&&found[k]&&labels[k]===agent);
  }
  function select(id,agent){
    const original=[...new Set(connected().map(k=>labels[k]))];
    const options=names().map(name=>`<option value="${name}" ${name===agent?'selected':''}>${name}</option>`).join('');
    return `<label class="usageChoice">${T('查看用量','Usage from')}<select id="${id}">
      ${original.length>1?`<option value="">${T('全部已连接工具','All connected tools')}</option>`:''}${options}</select></label>`;
  }
  const initial=()=>new Set(connected().map(k=>labels[k])).size===1?labels[connected()[0]]:'';
  const cli={selected:'codex'};
  function cliOptions(status){
    const available=[['codex','Codex',status.Codex],['agy','Antigravity CLI',status.Antigravity]].filter(a=>a[2]);
    if(!available.some(a=>a[0]===cli.selected)&&available.length)cli.selected=available[0][0];
    return available.map(([key,label])=>`<option value="${key}" ${key===cli.selected?'selected':''}>${label}</option>`).join('');
  }
  return {refresh,keys,select,initial,cli,cliOptions};
}
function skillState(g){
  if(g.size?.State==='optimized')return T('已优化','Optimized');
  if(g.size?.State==='restored')return T('已恢复','Restored');
  if(g.size?.State==='changed')return T('文件已变','File changed');
  if(g.otherCopy)return T('其他副本已优化','Other copy optimized');
  return '';
}
function skillStatusText(g){
  if(g.size?.State==='optimized'&&g.size.Updated){
    const n=g.events.filter(e=>e.r.At>=g.size.Updated).length;
    return n?T(`已优化 · 改后已用 ${n} 次`,`Optimized · ${n} load${n===1?'':'s'} since`):T('已优化 · 等使用数据','Optimized · no new loads yet');
  }
  return skillState(g)||T(`读取 ${g.events.length} 次 · 重复 ${g.repeats} 次`,`${g.events.length} loads · ${g.repeats} repeats`);
}
