'use strict';
// Usage sources and the CLI that reviews a file are independent choices.
function agentChoices(host,getKeys){
  const labels={codex:'Codex',archive:'Codex',antigravity:'Antigravity',agy:'Antigravity CLI'};
  const connected=()=>getKeys().filter(k=>labels[k]);
  let found={};
  let modelCache={},modelsLoaded={};
  const fallbackModels={
    codex:[],
    claude:[
      {id:'claude-opus-5-6',label:'Opus 5.6'},
      {id:'claude-opus-5-5',label:'Opus 5.5'},
      {id:'claude-sonnet-5-6',label:'Sonnet 5.6'},
      {id:'claude-sonnet-5-5',label:'Sonnet 5.5'},
      {id:'claude-fable-5-2',label:'Fable 5.2'},
      {id:'claude-haiku-5-5',label:'Haiku 5.5'}
    ],
    antigravity:[
      {id:'gemini-4-neon-xhigh',label:'Gemini Neon (XHigh)'},
      {id:'gemini-4-carbon-medium',label:'Gemini Carbon (Medium)'},
      {id:'gemini-helium-medium',label:'Gemini Helium (Medium)'},
      {id:'gemini-4-hydrogen-medium',label:'Gemini Hydrogen (Medium)'},
      {id:'gemini-pro-orchestrator-neon',label:'Orchestrator (Neon)'},
      {id:'gemini-pro-orchestrator',label:'Orchestrator (Carbon)'},
      {id:'claude-opus-5-5-medium',label:'Claude Opus 5.5 (Medium)'},
      {id:'claude-sonnet-5-5-medium',label:'Claude Sonnet 5.5 (Medium)'}
    ]
  };
  const refresh=async()=>{
    found=await host.Sources().catch(()=>({}));
    if(!host.AgentModels)return;
    for(const key of ['codex','claude','antigravity']){
      // Antigravity's list comes from its running local server, so refresh it
      // whenever a panel opens; the other catalogs are static or slow.
      if(key!=='antigravity'&&modelsLoaded[key])continue;
      try{
        const list=await host.AgentModels(key);
        if(Array.isArray(list)&&list.length){
          modelCache[key]=list.map(m=>({id:String(m.id||m.ID||''),label:String(m.label||m.Label||m.id||m.ID||'')})).filter(m=>m.id);
          modelsLoaded[key]=true;
        }
      }catch{}
    }
  };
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
  const cli={selected:'codex',models:{codex:'',claude:'',antigravity:''}};
  function cliOptions(status){
    const available=[['codex','Codex',status.Codex],['claude','Claude Code',status.Claude],['antigravity','Antigravity',status.Antigravity]].filter(a=>a[2]);
    if(!available.some(a=>a[0]===cli.selected)&&available.length)cli.selected=available[0][0];
    return available.map(([key,label])=>`<option value="${key}" ${key===cli.selected?'selected':''}>${label}</option>`).join('');
  }
  const models=key=>{
    const list=modelCache[key]&&modelCache[key].length?modelCache[key]:fallbackModels[key]||[];
    return list;
  };
  const modelValue=key=>cli.models[key]||'';
  const modelLabel=(key,id)=>{
    if(!id)return '';
    const found=models(key).find(m=>m.id===id);
    return found?.label||id;
  };
  function modelPicker(id,key){
    const value=modelValue(key),list=models(key);
    const custom=!!value&&!list.some(m=>m.id===value);
    const options=`<option value="">${T('跟随默认','Use default')}</option>`+
      list.map(m=>`<option value="${esc(m.id)}" ${m.id===value?'selected':''}>${esc(m.label||m.id)}</option>`).join('')+
      `<option value="__custom__" ${custom?'selected':''}>${T('自定义模型 ID…','Custom model ID…')}</option>`;
    return `<label class="usageChoice modelChoice">${T('模型','Model')}<select id="${id}" aria-label="${T('模型','Model')}">${options}</select></label>
      <input type="text" id="${id}Custom" class="modelCustom" aria-label="${T('自定义模型 ID','Custom model ID')}" placeholder="${T('输入模型 ID','Enter model ID')}" value="${custom?esc(value):''}" ${custom?'':'hidden'} maxlength="120">`;
  }
  function bindModel(id,key){
    const select=$('#'+id),custom=$('#'+id+'Custom');
    if(!select)return;
    select.onchange=()=>{
      if(select.value==='__custom__'){
        if(custom){custom.hidden=false;custom.focus();cli.models[key]=custom.value.trim();}
      }else{
        cli.models[key]=select.value;
        if(custom){custom.hidden=true;custom.value='';}
      }
    };
    if(custom)custom.oninput=()=>{if(select.value==='__custom__')cli.models[key]=custom.value.trim();};
  }
  return {refresh,keys,select,initial,cli,cliOptions,models,modelValue,modelLabel,modelPicker,bindModel};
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
