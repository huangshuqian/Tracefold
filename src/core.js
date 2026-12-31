'use strict';
const Trace = (() => {
  const DAY = 86400000;
  const date = d => new Date(d * DAY).toISOString().slice(0,10);
  const day = s => Math.floor(Date.parse(s) / DAY);
  const firstDay=day('0002-01-01'),lastDay=day('9999-12-31');
  const id = s => typeof s === 'string' ? s.slice(0,256).trim() : '';
  const parts = s => s.split(/[\\/]/).filter(Boolean);
  const fields = ['input_tokens','output_tokens','cache_creation_input_tokens','cache_read_input_tokens'];
  const sum = a => a.reduce((x,y) => x+y,0);
  const value = (a,k) => k === 0 ? sum(a) : a[k-1];

  const formats=typeof module!=='undefined'?require('./formats.js'):TraceFormats;
  const sessionKey=(tool,sid)=>tool+'\0'+sid;

  function collector() {
    const rows=new Map(),parents=new Map(),names=new Map();
    const responses=new Map(),snapshots=[];
    const stats={files:0,invalid:0,missing:0,weak:0,conflicts:0,duplicates:0,orphan:0,failed:0};
    let serial=0;
    function add({tool,sid,agent='',project,model,timestamp,a,key,root='',priority=0,counter,checkpoint=false}){
      const d=typeof timestamp==='number' && Number.isSafeInteger(timestamp)?Math.floor(timestamp/DAY):
        typeof timestamp==='string' && /^\d{4}-\d\d-\d\dT/.test(timestamp)?day(timestamp):NaN;
      if(!Number.isFinite(d)||d<firstDay||d>lastDay||
         !a.every(v=>Number.isSafeInteger(v)&&v>=0)||!Number.isSafeInteger(sum(a))){
        stats.invalid++;return;
      }
      const group=sessionKey(tool,sid);
      if(project && (!agent||!names.has(group)))names.set(group,project);
      const index=key?tool+'\0'+key:++serial;
      const rec={tool,d,sid,agent,a,model:id(model)||'unknown',root,raw:a.slice(),copies:1,priority};
      if(checkpoint)rec.checkpoint=true;
      if(tool==='Codex' && counter!==undefined){
        // Limits snapshots can use a different cumulative counter from the response.
        // Keep distinct response IDs even when both counters and token counts coincide.
        const fingerprint=sessionKey(agent||sid,a.join(','));
        const item={index,counter,time:Date.parse(timestamp)};
        if(!priority){snapshots.push({...item,fingerprint,rec});return;}
        if(!responses.has(fingerprint))responses.set(fingerprint,[]);
        responses.get(fingerprint).push(item);
      }
      merge(index,rec);
    }
    function merge(index,rec){
      const {a,agent,priority}=rec;
      const old=rows.get(index);
      if(!old){rows.set(index,rec);return;}
      stats.duplicates++;
      if(old.a.some((v,i)=>v!==a[i]))stats.conflicts++;
      const preferOld=old.priority!==priority?old.priority>priority:
        sum(old.a)>sum(a)||(sum(old.a)===sum(a)&&(!old.agent||!!agent));
      const keep=preferOld?old:rec;
      keep.raw=a.map((v,i)=>v+old.raw[i]);
      keep.copies=old.copies+1;
      rows.set(index,keep);
    }
    function file(path){
      stats.files++;
      const p=parts(path),base=p.at(-1).replace(/\.jsonl$/i,'');
      const sub=p.lastIndexOf('subagents'),root=sub>0?p[sub-1]:'';
      const fileAgent=base.startsWith('agent-')?base.slice(6):'';
      const project=p[sub>=0?sub-2:p.length-2]||'';
      return formats.parser(path,add,stats,r=>{
        const sid=root||id(r.sessionId)||base;
        if(r.type==='user'){
          const child=id(r.toolUseResult?.agentId);
          if(child)parents.set(child,sid);
          return;
        }
        const m=r.message;
        if(r.type!=='assistant'||m?.model==='<synthetic>')return;
        if(!m?.usage||typeof m.usage!=='object'){stats.missing++;return;}
        if(!fields.some(k=>m.usage[k]!=null)){stats.invalid++;return;}
        const mid=id(m.id),req=id(r.requestId);
        if(!mid)stats.weak++;
        add({tool:'Claude Code',sid,root,project:parts(id(r.cwd)).at(-1)||project,
          agent:id(r.agentId)||fileAgent||(sub>=0||r.isSidechain?base:''),
          model:m.model,timestamp:r.timestamp,a:fields.map(k=>m.usage[k]??0),
          key:mid?'m'+mid:req?'r'+req:''});
      });
    }
    function finish(){
      for(const s of snapshots){
        let match,nearest=Infinity;
        for(const r of responses.get(s.fingerprint)||[]){
          const distance=Math.abs(r.time-s.time);
          if(r.counter && r.counter===s.counter){match=r;break;}
          if(distance<=300000 && distance<nearest){match=r;nearest=distance;}
        }
        merge(match?.index??s.index,s.rec);
      }
      snapshots.length=0;
      responses.clear();
      const data=[...rows.values()],mains=new Set(),unlinked=new Set(),tools=new Map();
      let first=Infinity,last=-Infinity;
      for(const r of data)if(!r.agent)mains.add(sessionKey(r.tool,r.sid));
      for(const r of data){
        const original=sessionKey(r.tool,r.sid);
        if(r.agent && r.tool==='Claude Code')r.sid=r.root||parents.get(r.agent)||r.sid;
        const group=sessionKey(r.tool,r.sid);
        if(r.agent&&!mains.has(group))unlinked.add(group);
        r.project=names.get(group)||names.get(original)||r.tool;
        first=Math.min(first,r.d);last=Math.max(last,r.d);
        if(!tools.has(r.tool))tools.set(r.tool,new Set());
        tools.get(r.tool).add(r.model);
      }
      stats.orphan=unlinked.size;
      return {data,stats,first,last,tools:[...tools.keys()].sort(),
        modelsByTool:Object.fromEntries([...tools].map(([tool,models])=>[tool,[...models].sort()])),
        models:[...new Set(data.map(r=>r.model))].sort()};
    }
    return {file,stats,finish,add};
  }

  const logPath = f => f.webkitRelativePath || f.name;
  const isLog = path => /\.(?:jsonl?|csv)$/i.test(path) &&
    !/(^|[\\/])(?:audit\.jsonl|(?:auth|credentials|oauth_creds|settings|package|package-lock)\.json)$/i.test(path);

  async function droppedFiles(transfer,signal) {
    // The drag data store is only readable during the synchronous drop event.
    const items=Array.from(transfer.items || []).filter(item=>item.kind==='file');
    if(!items.length || !items[0].getAsFileSystemHandle) {
      if(items.some(item=>item.webkitGetAsEntry?.()?.isDirectory)) throw Error('Folder drop unavailable');
      return Array.from(transfer.files);
    }
    const roots=await Promise.all(items.map(item=>{
      // A loose file needs no directory access, even when dropped alongside folders.
      if(item.webkitGetAsEntry?.()?.isFile) return item.getAsFile();
      return item.getAsFileSystemHandle();
    }));
    const files=[];
    async function visit(entry,prefix='') {
      signal?.throwIfAborted();
      if(!entry) throw Error('Unavailable drop entry');
      const path=prefix+entry.name;
      if(entry.kind==='directory') {
        for await(const child of entry.values()) await visit(child,path+'/');
      } else if(isLog(entry.name)) {
        // Open lazily so an unreadable file is counted like a picker read error.
        files.push(entry.kind==='file' ? {webkitRelativePath:path,open:()=>entry.getFile()} : entry);
      }
    }
    for(const root of roots) await visit(root);
    return files;
  }

  // One file at a time. Do not keep conversations, prompts, paths or message IDs in the result.
  async function read(input,progress=()=>{},signal) {
    const files=Array.from(input).filter(f=>isLog(logPath(f)));
    const c=collector();
    for(let i=0;i<files.length;i++){
      signal?.throwIfAborted();
      const f=files[i], feed=c.file(logPath(f)), decoder=new TextDecoder();
      let carry='',skip=false;
      try {
        const file=f.open ? await f.open() : f;
        if(/\.json$/i.test(logPath(f))){
          // Windows PowerShell may redirect a JSON export as UTF-16LE.
          const bytes=new Uint8Array(await file.arrayBuffer());
          signal?.throwIfAborted();
          const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8';
          feed(new TextDecoder(encoding).decode(bytes));
        }else{
          const reader=file.stream().getReader();
          let chunks=0;
          while(true){
            const {done,value}=await reader.read();
            if(signal?.aborted) { await reader.cancel(); signal.throwIfAborted(); }
            const lines=(carry+decoder.decode(value,{stream:!done})).split('\n');
            carry=done?'':lines.pop();
            for(const line of lines) {
              if(skip) skip=false;
              else feed(line);
            }
            if(done) break;
            if(skip || carry.length>16777216) {
              if(!skip) c.stats.invalid++;
              skip=true; carry='';
            }
            if(++chunks%32===0) await new Promise(r=>setTimeout(r,0));
          }
        }
      } catch { signal?.throwIfAborted(); c.stats.failed++; }
      progress(i+1,files.length);
    }
    return c.finish();
  }

  function period(data,start,n,k,model,tool){
    const days=Array.from({length:n},(_,i)=>({d:start+i,main:0,sub:0,calls:0}));
    const sessions=new Map();
    const t={start,end:start+n-1,main:0,sub:0,raw:0,calls:0,duplicates:0,days};
    for(const r of data){
      const b=days[r.d-start];
      if(!b || (model && r.model!==model) || (tool && r.tool!==tool)) continue;
      const v=value(r.a,k), type=r.agent?'sub':'main';
      b[type]+=v; b.calls++; t[type]+=v; t.calls++; t.raw+=value(r.raw,k); t.duplicates+=r.copies-1;
      const key=sessionKey(r.tool,r.sid);
      if(!sessions.has(key)) sessions.set(key,{key,tool:r.tool,id:r.sid,project:r.project,models:new Set(),main:0,sub:0,total:0,calls:0,agents:new Map(),last:r.d});
      const s=sessions.get(key);
      s[type]+=v; s.calls++; s.total+=v; s.models.add(r.model); s.last=Math.max(s.last,r.d);
      if(!s.agents.has(r.agent)) s.agents.set(r.agent,{id:r.agent,models:new Set(),a:[0,0,0,0],calls:0,total:0});
      const agent=s.agents.get(r.agent);
      agent.models.add(r.model); agent.total+=v; agent.calls++;
      r.a.forEach((v,i)=>agent.a[i]+=v);
    }
    t.total=t.main+t.sub;
    t.active=days.filter(d=>d.calls).length;
    t.sessions=[...sessions.values()].sort((a,b)=>b.total-a.total);
    t.agents=0;
    for(const s of t.sessions) {
      s.count=s.agents.size-Number(s.agents.has(''));
      t.agents+=s.count;
      s.list=[...s.agents.values()].sort((a,b)=>b.total-a.total);
    }
    return t;
  }
  function compare(db,end,n,k=0,model='',tool='') {
    const now=period(db.data,end-n+1,n,k,model,tool),prev=period(db.data,end-2*n+1,n,k,model,tool);
    const before=new Map(prev.sessions.map(s=>[s.key,s]));
    for(const s of now.sessions){
      const old=before.get(s.key);
      s.prior=old?.sub||0;
      s.growth=s.sub-s.prior;
      s.seen=!!old;
    }
    return {now,prev};
  }
  // Disjoint tools can be combined without keeping raw files or a message ID index.
  function combine(a,b){
    if(a.tools.some(tool=>b.tools.includes(tool)))return null;
    const stats=Object.fromEntries(Object.keys(a.stats).map(k=>[k,a.stats[k]+b.stats[k]]));
    return {data:a.data.concat(b.data),stats,first:Math.min(a.first,b.first),last:Math.max(a.last,b.last),
      tools:a.tools.concat(b.tools).sort(),models:[...new Set([...a.models,...b.models])].sort(),
      modelsByTool:{...a.modelsByTool,...b.modelsByTool}};
  }
  function byModel(db,end,n,k=0){
    const groups=new Map();
    for(const r of db.data){
      if(r.d>end||r.d<=end-2*n)continue;
      const key=sessionKey(r.tool,r.model);
      if(!groups.has(key))groups.set(key,{tool:r.tool,model:r.model,calls:0,total:0,prior:0});
      const g=groups.get(key);
      if(r.d>end-n){g.calls++;g.total+=value(r.a,k);}
      else g.prior+=value(r.a,k);
    }
    return [...groups.values()].sort((a,b)=>b.total-a.total||b.prior-a.prior);
  }
  function demo(){
    const c=collector(), end=day('2026-12-30');
    const projects=['atlas-web','payments-api','orbit-mobile','design-system','docs-site','search-index','event-worker','studio-cli','auth-service','dashboard','infra','webhooks'];
    const sizes=[5,6,4,7,5,8,5,6,4,7,6,8,5,7,6,9,7,11,8,5,7,12,9,16,11,8,14,10];
    let unique=0;
    const catalog=[
      ['Claude Code','claude-opus-4-6'],['Codex','gpt-5.3-codex'],['Gemini CLI','gemini-2.5-pro'],
      ['OpenCode','deepseek-chat'],['Cursor','auto'],['Codex','gpt-5.4'],['Claude Code','claude-sonnet-4-6'],
      ['OpenCode','qwen3-coder'],['Gemini CLI','gemini-2.5-flash'],['Cursor','gpt-5.4'],
      ['OpenCode','kimi-k2'],['Claude Code','claude-haiku-4-5']
    ];
    c.stats.files=catalog.length;
    sizes.forEach((size,i)=>{
      const dateStr=date(end-27+i);
      const ratio=i<14?.43:(size>=11?.85:.61);
      const nums=i<14?[0,1,2,3]:[0,1,2,3+(i%9)];
      nums.forEach((idx,j)=>{
        const sid=['c41be892','a08de91f','9e31cc02','12a56bc2','43fecc01','13bf1acc','b0000aca','ca16ffab','be19ffd4','4e098f6b','351990fc','610c9aed'][idx];
        const [tool,model]=catalog[idx];
        const count=['Cursor','Gemini CLI'].includes(tool)?0:[12,6,3,2][j];
        const weight=[.46,.26,.17,.11][j];
        const fraction=count?ratio+[.12,-.06,-.13,-.19][j]:0;
        for(let ai=0;ai<=count;ai++){
          const agent=ai?sid.slice(0,4)+'ab'+(20+ai):'';
          const amount=size*1024000*weight*(ai?fraction*2*(count+1-ai)/(count*(count+1)):1-fraction);
          const calls=Math.ceil(amount/82000);
          for(let z=0;z<calls;z++){
            const a=[.065,.025,.115,.795].map(w=>Math.round(amount/calls*w));
            const rec={tool,model,agent,a,key:String(++unique),timestamp:dateStr+'T09:00:00Z',
              sid:tool==='Cursor'?dateStr+' · '+model:sid,project:tool==='Cursor'?'Cursor':projects[idx]};
            c.add(rec); if(unique%5===0 && tool!=='Cursor')c.add(rec);
          }
        }
      });
    });
    return c.finish();
  }
  return {collector,droppedFiles,read,compare,combine,byModel,demo,day,date,value};
})();
if(typeof module!=='undefined') module.exports=Trace;
