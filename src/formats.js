'use strict';
// Translate provider-specific records to [uncached input, output, cache writes, cache reads].
// Only the normalized usage and display labels leave the parser.
const TraceFormats=(()=>{
  const clean=x=>typeof x==='string'?x.trim().slice(0,256):'';
  const leaf=x=>clean(x).split(/[\\/]/).filter(Boolean).at(-1);
  const valid=x=>Number.isSafeInteger(x)&&x>=0;
  const plus=(x=0,y=0)=>valid(x)&&valid(y)?x+y:NaN;
  const less=(x=0,y=0)=>valid(x)&&valid(y)?x-y:NaN;
  const has=(t,keys)=>keys.some(k=>t?.[k]!=null);
  const signature=(...items)=>JSON.stringify(items);

  function codex(base,add,stats){
    let thread=base,parent='',project='',model='',previous;
    const usage=u=>{
      if(!has(u,['input_tokens','output_tokens']))return;
      const read=u.cached_input_tokens??u.cache_read_input_tokens??0,write=u.cache_write_input_tokens??0;
      const output=u.output_tokens??0;
      // Codex reports cached input inside input, and reasoning inside output.
      const input=less(u.input_tokens,read);
      const separate=write && valid(u.total_tokens) && u.total_tokens===plus(u.input_tokens,output)+write;
      return [separate?input:less(input,write),output,write,read];
    };
    return r=>{
      const p=r.payload;
      if(!p)return;
      if(r.type==='session_meta'){
        thread=clean(p.id)||base;
        const subagent=p.source?.subagent;
        const spawned=subagent?.thread_spawn;
        parent=clean(spawned?.parent_thread_id);
        // Some clients identify a worker with subagent.other and only a root session ID.
        if(subagent && clean(p.session_id) && p.session_id!==thread)parent=clean(p.session_id);
        project=leaf(p.cwd);
        model=clean(p.model);
        previous=undefined;
        return;
      }
      if(r.type==='turn_context'){
        model=clean(p.model)||model;
        project=leaf(p.cwd)||project;
        return;
      }
      const type=r.type==='event_msg'?p.type:r.type;
      if(type!=='token_count' && type!=='token_usage_record')return;
      const detailed=type==='token_usage_record';
      const info=detailed?p:p.info;
      if(!info)return; // Rate limit updates without usage.
      const total=detailed?info.thread_token_usage:info.total_token_usage;
      const cumulative=usage(total);
      let a=usage(detailed?info.usage:info.last_token_usage);
      if(!detailed && cumulative?.every(valid)){
        if(!a){
          a=previous?cumulative.map((v,i)=>v-previous[i]):cumulative;
          if(a.some(v=>v<0))a=cumulative; // Counter reset.
        }
        previous=cumulative;
      }
      if(!a){stats.missing++;return;}
      if(a.every(v=>v===0))return;
      const sid=clean(p.thread_id)||thread;
      // One response may appear both as a usage record and as several limit snapshots.
      const counter=valid(total?.total_tokens)&&total.total_tokens>0 ? total.total_tokens :
        cumulative?.every(valid)?cumulative.reduce((a,b)=>a+b,0):0;
      const response=detailed && clean(p.response_id);
      const key=response?signature(sid,'response',response):
        counter?signature(sid,'total',counter):signature(sid,r.timestamp,a);
      add({tool:'Codex',sid:parent||sid,agent:parent?sid:'',project,model:clean(p.model)||model,
        key,timestamp:r.timestamp,a,priority:detailed?1:0,counter});
    };
  }

  function gemini(base,project,add){
    let sid=base;
    return r=>{
      if(r.sessionId && (r.projectHash || Array.isArray(r.messages) || !r.type))sid=clean(r.sessionId)||sid;
      if(r.$set?.sessionId)sid=clean(r.$set.sessionId)||sid;
      const messages=Array.isArray(r.messages)?r.messages:[r];
      for(const m of messages){
        const t=m?.tokens;
        // JSONL can contain an initial message followed by its usage-enriched version.
        if(m?.type!=='gemini'||!has(t,['input','output','cached','thoughts','tool']))continue;
        const cached=t.cached??0;
        const input=less(t.input,cached);
        const output=plus(t.output,t.thoughts);
        add({tool:'Gemini CLI',sid,project,model:m.model,timestamp:m.timestamp,
          key:clean(m.id)&&signature(sid,clean(m.id)),a:[plus(input,t.tool),output,0,cached]});
      }
    };
  }

  function opencode(r,add,stats){
    const info=r.info,sid=clean(info.id),parent=clean(info.parentID);
    const project=leaf(info.directory)||leaf(info.location?.directory)||leaf(info.subpath);
    for(const item of r.messages){
      const m=item?.info||item;
      if(!m || !['assistant','compaction'].includes(m.role||m.type))continue;
      const t=m.tokens;
      if(!has(t,['input','output','reasoning'])&&!has(t?.cache,['read','write'])){stats.missing++;continue;}
      const model=clean(m.modelID)||clean(m.model?.modelID)||clean(m.model?.id)||clean(m.model);
      const timestamp=m.time?.created??m.time?.start??m.timestamp;
      add({tool:'OpenCode',sid:parent||sid,agent:parent?sid:'',project,model,timestamp,
        key:clean(m.id)&&signature(sid,clean(m.id)),
        a:[t.input??0,plus(t.output,t.reasoning),t.cache?.write??0,t.cache?.read??0]});
    }
  }

  function csvRow(line){
    const cells=[];
    let value='',quoted=false;
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(c==='"'){
        if(quoted && line[i+1]==='"'){value+='"';i++;}
        else quoted=!quoted;
      }else if(c===','&&!quoted){cells.push(value.trim());value='';}
      else value+=c;
    }
    if(quoted)return null;
    cells.push(value.trim());
    return cells;
  }
  function cursor(add,stats){
    let columns;
    const count=v=>/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v)?Number(v.replaceAll(',','')):NaN;
    return line=>{
      if(columns===null)return;
      const cells=csvRow(line);
      if(!cells){stats.invalid++;return;}
      if(!columns){
        const names=cells.map(v=>v.toLowerCase().replace(/[^a-z0-9]/g,''));
        const col=(...keys)=>names.findIndex(k=>keys.includes(k));
        columns={date:col('date','timestamp'),model:col('model'),id:col('requestid','eventid'),
          input:col('inputwocachewrite','inputwithoutcachewrite','inputtokens','input'),
          write:col('inputwcachewrite','inputwithcachewrite','cachewrite','cachewritetokens'),
          output:col('outputtokens','output'),read:col('cacheread','cachereadtokens')};
        if([columns.date,columns.model,columns.input,columns.output].includes(-1) ||
            (columns.write<0 && columns.read<0)){
          columns=null;stats.files--;
        }
        return;
      }
      const get=k=>cells[columns[k]];
      const tokens=k=>columns[k]<0?0:count(get(k));
      const a=['input','output','write','read'].map(tokens);
      if(a.every(v=>v===0))return;
      const timestamp=get('date')||'';
      const model=clean(get('model'));
      // Without a session identifier these are daily usage groups, not chat threads.
      const ms=/^\d{4}-\d\d-\d\d(?:[T ]|$)/.test(timestamp)?Date.parse(timestamp):NaN;
      if(!Number.isFinite(ms)){stats.invalid++;return;}
      add({tool:'Cursor',sid:new Date(ms).toISOString().slice(0,10)+' · '+model,project:'Cursor',
        model,timestamp:ms,key:clean(get('id')),a});
    };
  }

  function parser(path,add,stats,claude){
    const parts=path.split(/[\\/]/).filter(Boolean);
    const base=parts.at(-1).replace(/\.(?:jsonl?|db)$/i,'');
    const nativeDB=parts.length===2 && /\.db$/i.test(path) && ['antigravity','agy'].includes(parts[0]);
    const project=parts.at(-2)==='chats'?parts.at(-3):parts.at(-2);
    const readCodex=codex(base,add,stats),readGemini=gemini(base,project,add);
    const readCsv=/\.csv$/i.test(path)?cursor(add,stats):null;
    return line=>{
      if(!line.trim())return;
      if(readCsv)return readCsv(line);
      let r;
      try{r=JSON.parse(line);}catch{stats.invalid++;return;}
      if(!r||typeof r!=='object')return;
      if(nativeDB){
        if(!Array.isArray(r.a)||r.a.length!==4){stats.invalid++;return;}
        const tool=parts[0]==='agy'?'Antigravity CLI':'Antigravity';
        const key=clean(r.id);
        if(!key)stats.weak++;
        return add({tool,sid:base,model:r.model,key,timestamp:r.timestamp,a:r.a,checkpoint:r.checkpoint===true});
      }
      if(r.payload && ['session_meta','turn_context','event_msg','token_usage_record','token_count'].includes(r.type))return readCodex(r);
      if(Array.isArray(r.messages)&&clean(r.info?.id))return opencode(r,add,stats);
      if(r.type==='gemini'||r.projectHash||r.$set||Array.isArray(r.messages)||(!r.type&&r.sessionId))return readGemini(r);
      if(/\.json$/i.test(path)){stats.files--;return;}
      claude(r);
    };
  }
  return {parser};
})();
if(typeof module!=='undefined')module.exports=TraceFormats;
