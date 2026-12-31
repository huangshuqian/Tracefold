'use strict';
const Trace = (() => {
  const DAY = 86400000;
  const date = d => new Date(d * DAY).toISOString().slice(0,10);
  const day = s => Math.floor(Date.parse(s) / DAY);
  const id = s => typeof s === 'string' ? s.slice(0,256).trim() : '';
  const parts = s => s.split(/[\\/]/).filter(Boolean);
  const fields = ['input_tokens','output_tokens','cache_creation_input_tokens','cache_read_input_tokens'];
  const sum = a => a.reduce((x,y) => x+y,0);
  const value = (a,k) => k === 0 ? sum(a) : a[k-1];

  function collector() {
    const rows = new Map(), parents = new Map(), names = new Map();
    const stats = {files:0, invalid:0, missing:0, weak:0, conflicts:0, duplicates:0, orphan:0, failed:0};
    let serial = 0;
    function file(path) {
      stats.files++;
      const p = parts(path), base = p.at(-1).replace(/\.jsonl$/i,'');
      const sub = p.lastIndexOf('subagents'), root = sub > 0 ? p[sub-1] : '';
      const fileAgent = base.startsWith('agent-') ? base.slice(6) : '';
      const project = p[sub >= 0 ? sub-2 : p.length-2] || '';
      return line => {
        if(!line.trim()) return;
        let r;
        try { r=JSON.parse(line); } catch { stats.invalid++; return; }
        const sid = root || id(r?.sessionId) || base;
        if(r?.type === 'user') {
          const child = id(r.toolUseResult?.agentId);
          if(child) parents.set(child,sid);
          return;
        }
        const m = r?.message;
        if (r?.type !== 'assistant' || m?.model === '<synthetic>') return;
        if(!m?.usage || typeof m.usage !== 'object') { stats.missing++; return; }
        const d = typeof r.timestamp==='string' ? day(r.timestamp) : NaN;
        const a = fields.map(k => m.usage[k] ?? 0);
        if (!Number.isFinite(d) || !/^\d{4}-\d\d-\d\dT/.test(r.timestamp) ||
            !fields.some(k=>m.usage[k]!=null) || !a.every(x=>Number.isSafeInteger(x)&&x>=0) || !Number.isSafeInteger(sum(a))) {
          stats.invalid++; return;
        }
        const agent = id(r.agentId) || fileAgent || (sub>=0 || r.isSidechain ? base : '');
        const label = parts(id(r.cwd)).at(-1) || project;
        if(label && (!agent || !names.has(sid))) names.set(sid,label);
        const mid=id(m.id), req=id(r.requestId);
        if(!mid) stats.weak++;
        const key=mid?'m'+mid:req?'r'+req:'u'+(++serial);
        const old = rows.get(key);
        const rec={d,sid,agent,a,model:id(m.model)||'unknown',root,raw:a.slice(),copies:1};
        if(old) {
          stats.duplicates++;
          if (old.a.some((v,i)=>v!==a[i])) stats.conflicts++;
          const keep = sum(old.a)>sum(a) || (sum(old.a)===sum(a) && (!old.agent || !!agent)) ? old : rec;
          keep.raw=a.map((v,i)=>v+old.raw[i]);
          keep.copies=old.copies+1;
          rows.set(key,keep);
        } else rows.set(key,rec);
      };
    }
    function finish() {
      const data = [...rows.values()], mains=new Set(data.filter(r=>!r.agent).map(r=>r.sid)), unlinked=new Set();
      let first=Infinity,last=-Infinity;
      for(const r of data) {
        const original=r.sid;
        if (r.agent) {
          r.sid = r.root || parents.get(r.agent) || r.sid;
          if(!mains.has(r.sid)) unlinked.add(r.sid);
        }
        r.project=names.get(r.sid)||names.get(original)||'—';
        first=Math.min(first,r.d); last=Math.max(last,r.d);
      }
      stats.orphan=unlinked.size;
      return {data,stats,first,last,models:[...new Set(data.map(r=>r.model))].sort()};
    }
    return {file,stats,finish};
  }

  const logPath = f => f.webkitRelativePath || f.name;
  const isLog = path => /\.jsonl$/i.test(path) && !/(^|[\\/])audit\.jsonl$/i.test(path);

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
      } catch { signal?.throwIfAborted(); c.stats.failed++; }
      progress(i+1,files.length);
    }
    return c.finish();
  }

  function period(data,start,n,k,model){
    const days=Array.from({length:n},(_,i)=>({d:start+i,main:0,sub:0,calls:0}));
    const sessions=new Map();
    const t={start,end:start+n-1,main:0,sub:0,raw:0,calls:0,duplicates:0,days};
    for(const r of data){
      const b=days[r.d-start];
      if(!b || (model && r.model!==model)) continue;
      const v=value(r.a,k), type=r.agent?'sub':'main';
      b[type]+=v; b.calls++; t[type]+=v; t.calls++; t.raw+=value(r.raw,k); t.duplicates+=r.copies-1;
      if(!sessions.has(r.sid)) sessions.set(r.sid,{id:r.sid,project:r.project,models:new Set(),main:0,sub:0,total:0,calls:0,agents:new Map(),last:r.d});
      const s=sessions.get(r.sid);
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
  function compare(db,end,n,k=0,model='') {
    const now=period(db.data,end-n+1,n,k,model),prev=period(db.data,end-2*n+1,n,k,model);
    const before=new Map(prev.sessions.map(s=>[s.id,s]));
    for(const s of now.sessions){
      const old=before.get(s.id);
      s.prior=old?.sub||0;
      s.growth=s.sub-s.prior;
      s.seen=!!old;
    }
    return {now,prev};
  }
  function demo(){
    const c=collector(), end=day('2026-12-30');
    const projects=['atlas-web','payments-api','orbit-mobile','design-system','docs-site','search-index','event-worker','studio-cli','auth-service','dashboard','infra','webhooks'];
    const sizes=[5,6,4,7,5,8,5,6,4,7,6,8,5,7,6,9,7,11,8,5,7,12,9,16,11,8,14,10];
    let unique=0;
    const feeds=new Map();
    sizes.forEach((size,i)=>{
      const dateStr=date(end-27+i);
      const ratio=i<14?.43:(size>=11?.85:.61);
      const nums=i<14?[0,1,2,3]:[0,1,2,3+(i%9)];
      nums.forEach((idx,j)=>{
        const sid=['c41be892','a08de91f','9e31cc02','12a56bc2','43fecc01','13bf1acc','b0000aca','ca16ffab','be19ffd4','4e098f6b','351990fc','610c9aed'][idx];
        const model=['claude-opus-4-6','claude-sonnet-4-6','claude-opus-4-6','claude-haiku-4-5'][j];
        const count=[12,6,3,2][j];
        const weight=[.46,.26,.17,.11][j];
        const fraction=ratio+[.12,-.06,-.13,-.19][j];
        for(let ai=0;ai<=count;ai++){
          const agent=ai?sid.slice(0,4)+'ab'+(20+ai):'';
          const path=agent?sid+'/subagents/agent-'+agent+'.jsonl':sid+'.jsonl';
          if(!feeds.has(path))feeds.set(path,c.file(path));
          const feed=feeds.get(path);
          const amount=size*1024000*weight*(ai?fraction*2*(count+1-ai)/(count*(count+1)):1-fraction);
          const calls=Math.ceil(amount/82000);
          for(let z=0;z<calls;z++){
            const usage=Object.fromEntries(fields.map((f,k)=>[f,Math.round(amount/calls*[.065,.025,.115,.795][k])]));
            const line=JSON.stringify({type:'assistant',sessionId:sid,agentId:agent,cwd:'/demo/'+projects[idx],timestamp:dateStr+'T09:00:00Z',message:{id:'demo'+(++unique),model,usage}});
            feed(line); if(unique%5===0) feed(line);
          }
        }
      });
    });
    return c.finish();
  }
  return {collector,droppedFiles,read,compare,demo,day,date,value};
})();
if(typeof module!=='undefined') module.exports=Trace;
