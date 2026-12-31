const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const T=require('./src/core.js');
const day=T.day('2026-12-22');
const example=path=>new File([readFileSync('examples/demo-project/'+path)],path);
const files=[example('main-001.jsonl'),example('main-001/subagents/agent-agent001.jsonl')];
test('native Antigravity usage merges copied responses, retaining checkpoints and distinct tools',()=>{
  const c=T.collector();
  const row={timestamp:day*86400000,model:'Gemini',id:'abc',a:[100,20,3,50]};
  const feed=c.file('antigravity/example.db');
  feed(JSON.stringify(row));
  feed(JSON.stringify({...row,id:'compact',checkpoint:true,a:[1,2,0,1]}));
  c.file('antigravity/copy.db')(JSON.stringify(row));
  c.file('agy/example.db')(JSON.stringify(row));
  feed(JSON.stringify({...row,a:[3,1]}));
  const db=c.finish();
  assert.equal(db.stats.invalid,1);
  assert.equal(db.stats.duplicates,1);
  assert.equal(db.data.filter(r=>r.checkpoint).length,1);
  assert.deepEqual(db.tools,['Antigravity','Antigravity CLI']);
  assert.equal(T.compare(db,day,1,0,'','Antigravity').now.total,177);
  assert.equal(T.compare(db,day,1,4,'','Antigravity CLI').now.total,50);
  assert.equal(T.compare(db,day,1).now.total,350);
  assert.equal(T.compare(db,day,1).now.sessions.length,2);
});
test('a desktop folder skips audit files and reads nested project logs',async()=>{
  const f=new File([record(100)],'s.jsonl');
  Object.defineProperty(f,'webkitRelativePath',{value:'local-agent-mode-sessions/example/.claude/projects/session/s.jsonl'});
  const audit=new File([record(500,'audit')],'audit.jsonl');
  const db=await T.read([f,audit]);
  assert.equal(db.stats.files,1);
  assert.equal(T.compare(db,day,1).now.total,100);
});
const record=(n,id='a',opts={})=>JSON.stringify({type:'assistant',sessionId:'s',timestamp:'2026-12-22T01:10:00Z',message:{id,model:'X',usage:{input_tokens:n}},...opts});
function build(...lines){
  const c=T.collector();lines.forEach(c.file('s.jsonl'));return c.finish();
}
function dropped(...entries){
  return {items:entries.map(entry=>({kind:'file',getAsFileSystemHandle:async()=>entry}))};
}
function directory(name,...entries){
  return {name,kind:'directory',async *values(){
    for(const entry of entries){
      if(entry instanceof Error)throw entry;
      yield entry;
    }
  }};
}
test('folder drops preserve parent paths and collect all roots during drop',async()=>{
  const opened=[],progress=[];
  function entry(name,line){
    return {kind:'file',name,async getFile(){
      opened.push(name);
      return new File([line],name);
    }};
  }
  const agents=directory('subagents',entry('agent-x.JSONL',record(30,'b',{sessionId:'other'})));
  const dir=directory('.claude',entry('AUDIT.JSONL','bad'),entry('readme.txt','bad'),
    directory('session',entry('s.jsonl',record(10)),directory('s',agents)));
  const transfer=dropped(dir,entry('extra.jsonl',record(5,'c')));
  const pending=T.droppedFiles(transfer);
  transfer.items.forEach(item=>item.getAsFileSystemHandle=()=>null);
  const files=await pending;
  assert.deepEqual(opened,[]);
  const db=await T.read(files,(i,n)=>progress.push([i,n]));
  assert.deepEqual(opened,['s.jsonl','agent-x.JSONL','extra.jsonl']);
  assert.deepEqual(progress,[[1,3],[2,3],[3,3]]);
  const n=T.compare(db,day,1).now;
  assert.deepEqual([n.total,n.sub,n.sessions.length,n.agents,db.stats.orphan],[45,30,1,1,0]);
  assert.doesNotMatch(JSON.stringify(db),/desktop|\.claude|subagents/);
});
test('plain file drops still work and skipped files do not inflate progress',async()=>{
  const transfer={files:[new File(['bad'],'audit.jsonl'),...files,new File(['bad'],'extra.txt')]};
  const pending=T.droppedFiles(transfer);
  transfer.files.length=0;
  const progress=[];
  const db=await T.read(await pending,(i,n)=>progress.push([i,n]));
  assert.deepEqual(progress,[[1,2],[2,2]]);
  assert.equal(T.compare(db,day,14).now.total,4000);
  const folder={kind:'file',webkitGetAsEntry:()=>({isDirectory:true})};
  await assert.rejects(T.droppedFiles({items:[folder],files}),/Folder drop unavailable/);
});
test('incomplete folder scans reject and individual file errors are counted',async()=>{
  const ok={kind:'file',webkitGetAsEntry:()=>({isFile:true}),getAsFile:()=>files[0]};
  const bad={kind:'file',name:'bad.jsonl',async getFile(){throw Error('unreadable')}};
  await assert.rejects(T.droppedFiles(dropped(directory('project',bad,Error('scan failed')))),/scan failed/);
  const transfer=dropped(bad);
  transfer.items.push(ok);
  const db=await T.read(await T.droppedFiles(transfer));
  assert.deepEqual([db.stats.files,db.stats.failed,db.data.length],[2,1,2]);
});
test('cancelled imports stop scanning and parsing',async()=>{
  const scan=new AbortController();
  const pending=T.droppedFiles(dropped(directory('project',{name:'log.jsonl'})),scan.signal);
  scan.abort();
  await assert.rejects(pending,{name:'AbortError'});
  const parse=new AbortController();
  let count=0;
  await assert.rejects(T.read(files,()=>{count++;parse.abort();},parse.signal),{name:'AbortError'});
  assert.equal(count,1);
});
test('baseline and deduplication with streamed files',async()=>{
  const db=await T.read(files);
  const {now:n,prev:p}=T.compare(db,day,14);
  assert.deepEqual([n.total,n.sub,n.main,n.raw,n.calls,n.duplicates,p.total],[4000,3200,800,4800,2,1,1000]);
  assert.deepEqual([n.sessions.length,n.sessions[0].growth,n.sessions[0].count,n.agents],[1,3200,1,1]);
  assert.equal(JSON.stringify(db).includes('PrivatePrompt'),false);
  assert.equal(T.compare(db,day,14,4).now.total,3100);
  assert.equal(T.compare(db,day,14,0,'claude-opus-4-6').now.total,3200);
});
test('folder takes precedence over the child session ID',()=>{
  const c=T.collector();
  c.file('P/main.jsonl')(record(40,'a',{sessionId:'main'}));
  c.file('P/main/subagents/agent-abc.jsonl')(record(120,'b',{sessionId:'another'}));
  const db=c.finish(),s=T.compare(db,day,1).now.sessions;
  assert.equal(s.length,1);assert.equal(s[0].sub,120);assert.equal(s[0].project,'P');
});
test('cross-file duplicate keeps largest snapshot',()=>{
  const c=T.collector();
  c.file('s.jsonl')(record(5));c.file('copy.jsonl')(record(80));c.file('other.jsonl')(record(12));
  const db=c.finish(), n=T.compare(db,day,1).now;
  assert.equal(n.total,80);assert.equal(n.raw,97);assert.equal(db.stats.conflicts,2);
});
test('unkeyed and request-only rows',()=>{
  const req=record(7,'',{requestId:'a'});
  const db=build(req,req,record(15,''),record(15,''));
  assert.equal(T.compare(db,day,1).now.total,37);
  assert.equal(db.stats.weak,4);
});
test('broken and unsupported lines do not inflate totals',()=>{
  const db=build('{','null','',record(-5),record('10'),record(8,'q',{timestamp:'invalid'}),record(4,'c',{type:'user'}),record(2,'d',{message:{}}),record(1));
  assert.equal(db.stats.invalid,4);assert.equal(db.stats.missing,1);assert.equal(db.data.length,1);
});
test('UTC half-open windows and prior matched growth',()=>{
  const db=build(record(6,'a',{agentId:'p'}),record(8,'b',{agentId:'p',timestamp:'2026-12-22T03:00:00+08:00'}),record(25,'c',{sessionId:'different',timestamp:'2026-12-23T00:00:00Z'}));
  const {now,prev}=T.compare(db,day,1);
  assert.equal(now.total,6);assert.equal(prev.total,8);assert.equal(now.sessions[0].growth,-2);
  assert.equal(db.stats.orphan,1);
});
test('very small UTF8 chunks, CRLF, last line without newline',async()=>{
  const bytes=new TextEncoder().encode(record(4,'a',{cwd:'E:\\中文'})+'\r\n'+record(6,'b',{cwd:'E:\\中文'}));
  const f={name:'s.jsonl',stream:()=>new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close();}})};
  const db=await T.read([f]);
  assert.equal(db.data[0].project,'中文');assert.equal(T.compare(db,day,1).now.total,10);
});
test('read failure is reported, unrelated CSV and text files ignored',async()=>{
  const db=await T.read([{name:'fail.jsonl',stream(){throw Error()}},new File(['id,name\n1,B'],'ignore.csv'),{name:'ignore.txt'},files[0]]);
  assert.equal(db.stats.failed,1);assert.equal(db.stats.files,2);assert.equal(db.data.length,2);
});
test('sample daily totals agree with agent detail for every metric',()=>{
  const db=T.demo();
  for(const n of [1,7,14,30])for(let k=0;k<=4;k++){
    const {now:t}=T.compare(db,db.last,n,k);
    assert.equal(t.total,t.days.reduce((v,x)=>v+x.main+x.sub,0));
    assert.equal(t.total,t.sessions.flatMap(x=>x.list).reduce((v,x)=>v+x.total,0));
  }
});
const extra=['rollout-demo.jsonl','rollout-child.jsonl','session-gemini.json','session-opencode.json','usage-events.csv']
  .map(name=>new File([readFileSync('examples/multi-tool/'+name)],name));
const timestamp='2026-12-22T09:00:00Z';
const jsonl=(...rows)=>new File([rows.map(x=>JSON.stringify(x)).join('\n')],'sample.jsonl');
const event=payload=>({timestamp,type:'event_msg',payload:{type:'token_count',info:payload}});
test('five tools keep identical session and message IDs separate and filter by model and tool',async()=>{
  const db=await T.read([...files,...extra]);
  assert.deepEqual(db.tools,['Claude Code','Codex','Cursor','Gemini CLI','OpenCode']);
  assert.deepEqual(db.modelsByTool.Codex,['gpt-5.3-codex','gpt-5.4']);
  const {now,prev}=T.compare(db,day,14);
  assert.deepEqual([now.total,now.raw,now.calls,now.sub,now.sessions.length,prev.total],[7000,8900,7,3400,5,1000]);
  assert.deepEqual(db.tools.map(t=>T.compare(db,day,14,0,'',t).now.total),[4000,1300,750,600,350]);
  assert.equal(T.compare(db,day,14,0,'gpt-5.4').now.total,950);
  assert.equal(T.compare(db,day,14,0,'gpt-5.4','Codex').now.total,200);
  assert.equal(now.sessions.find(s=>s.tool==='Codex').seen,false);
  assert.equal(db.stats.orphan,0);
  assert.equal(db.stats.conflicts,0);
  for(let k=0;k<5;k++){
    const groups=T.byModel(db,day,14,k),result=T.compare(db,day,14,k);
    assert.equal(groups.reduce((a,b)=>a+b.total,0),result.now.total);
    assert.equal(groups.reduce((a,b)=>a+b.prior,0),result.prev.total);
  }
  assert.doesNotMatch(JSON.stringify(db),/PrivateResponse|PrivateHash|Private, Example|msg_1/);
});
test('appending another tool matches one import and overlapping tools are rejected',async()=>{
  const a=await T.read(files),b=await T.read(extra);
  const both=T.combine(a,b);
  assert.deepEqual(T.compare(both,day,14),T.compare(await T.read([...files,...extra]),day,14));
  assert.equal(T.combine(both,b),null);
  assert.equal(a.tools.length,1);
});
test('Codex uses per-call usage, merges repeated counters, and separates cached input without adding reasoning twice',async()=>{
  const first={input_tokens:120,cached_input_tokens:100,output_tokens:10,reasoning_output_tokens:8,total_tokens:130};
  const second={input_tokens:180,cached_input_tokens:150,output_tokens:30,total_tokens:210};
  const meta={type:'session_meta',payload:{id:'thread',cwd:'C:\\demo\\project'}};
  const context=model=>({type:'turn_context',payload:{model}});
  const db=await T.read([jsonl(meta,context('first'),event(null),event({total_token_usage:first,last_token_usage:first}),
    context('second'),event({total_token_usage:first,last_token_usage:first}),event({total_token_usage:second}),
    event({total_token_usage:second}),event({last_token_usage:{input_tokens:4,cached_input_tokens:9}}))]);
  assert.deepEqual(db.data.map(r=>r.a),[[20,10,0,100],[10,20,0,50]]);
  assert.deepEqual(db.data.map(r=>r.model),['first','second']);
  assert.equal(T.compare(db,day,1).now.total,210);
  assert.equal(db.stats.invalid,1);
  assert.equal(db.data[0].project,'project');
});
test('Codex prefers a detailed response model over a matching snapshot regardless of order',async()=>{
  const lines=(await extra[0].text()).trim().split('\n').map(JSON.parse);
  lines[1].payload.model='fallback';
  for(const pair of [[2,3],[3,2]]){
    const db=await T.read([jsonl(lines[0],lines[1],...pair.map(i=>lines[i]))]);
    assert.deepEqual(db.models,['gpt-5.3-codex']);
    assert.deepEqual(db.data[0].a,[200,100,0,800]);
  }
});
test('Codex reconciles drifting counters without merging distinct response IDs or older calls',async()=>{
  const meta={type:'session_meta',payload:{id:'s'}};
  const u={input_tokens:120,cached_input_tokens:100,output_tokens:10};
  const detail=id=>({type:'token_usage_record',timestamp,payload:{thread_id:'s',response_id:id,usage:u,thread_token_usage:{total_tokens:980}}});
  const snap={...event({total_token_usage:{total_tokens:600},last_token_usage:u}),timestamp:'2026-12-22T09:01:40Z'};
  const early={...event({total_token_usage:{total_tokens:130},last_token_usage:u}),timestamp:'2026-12-22T05:00:00Z'};
  const a=jsonl(meta,detail('one'),detail('two'),detail('two')),b=jsonl(meta,early,snap,snap);
  for(const order of [[a,b],[b,a]]){
    const db=await T.read(order);
    const now=T.compare(db,day,1).now;
    assert.deepEqual([now.calls,now.total,now.raw,now.duplicates],[3,390,780,3]);
    assert.equal(JSON.stringify(db).includes('one'),false);
  }
});
test('Codex other subagents use the root session without treating ordinary forks as agents',async()=>{
  const meta=(id,source)=>({type:'session_meta',payload:{id,session_id:'root',source}});
  const call=n=>event({last_token_usage:{input_tokens:n}});
  const db=await T.read([jsonl(meta('root','cli'),call(1)),jsonl(meta('sub',{subagent:{other:'test'}}),call(2)),
    jsonl(meta('fork','cli'),call(4))]);
  const n=T.compare(db,day,1).now;
  assert.deepEqual([n.main,n.sub,n.sessions.length,n.agents,db.stats.orphan],[5,2,2,1,0]);
});
test('Gemini JSON and append-only JSONL merge message updates and account for cached, tool and thought tokens',async()=>{
  const {messages,...meta}=JSON.parse(await extra[2].text());
  const m=messages[0];
  const db=await T.read([extra[2],jsonl(meta,{...m,tokens:undefined},m,{...m,id:'bad',tokens:{input:1,cached:3}})]);
  assert.equal(db.data.length,1);
  assert.deepEqual(db.data[0].a,[210,90,0,300]);
  assert.equal(db.stats.invalid,1);
  assert.equal(db.stats.duplicates,1);
});
test('OpenCode reads nested and flat messages without counting session or part totals',async()=>{
  const legacy=JSON.parse(await extra[3].text());
  const msg=legacy.messages[0].info;
  const child={info:{id:'child',parentID:legacy.info.id,tokens:msg.tokens},messages:[
    {type:'user',tokens:msg.tokens},{type:'assistant',model:{modelID:'qwen'},id:'child-msg',time:msg.time,tokens:msg.tokens}]};
  const file=new File([Buffer.from('\ufeff'+JSON.stringify(child),'utf16le')],'session.json');
  const db=await T.read([extra[3],file]);
  assert.equal(T.compare(db,day,1).now.sub,350);
  assert.deepEqual(db.data[0].a,[200,50,20,80]);
  assert.equal(db.data[1].model,'qwen');
  assert.equal(db.stats.orphan,0);
});
test('Cursor parses quoted CSV, keeps distinct unkeyed events, ignores cost and rejects invalid counts',async()=>{
  const header=(await extra[4].text()).split('\n')[0].trim();
  const row='2026-12-23T00:00:00+08:00,"a ""name"", b",auto,Included,25,"1,000",30,5,1060,0.01';
  const db=await T.read([new File(['\ufeff'+[header,row,row,row.replace(',25,',',-1,')].join('\r\n')],'cursor.csv')]);
  assert.equal(db.stats.invalid,1);
  assert.equal(T.compare(db,day,1).now.total,2120);
  assert.equal(db.data[0].sid,'2026-12-22 · auto');
  assert.deepEqual(db.data[0].a,[1000,5,25,30]);
});
test('exports exclude arbitrary names, prompts and IDs',async()=>{
  const vm=require('node:vm');
  const ctx={Trace:T,document:{querySelector:()=>({addEventListener:()=>{}}),addEventListener:()=>{}},sample:await T.read([...files,...extra])};
  const src=readFileSync('src/app.js','utf8').trim();
  const result=vm.runInNewContext(src.slice(0,src.lastIndexOf('render();'))+`
    db=sample;({now,prev}=Trace.compare(db,db.last,14));[report(true),report(false)];`,ctx);
  assert.doesNotMatch(result.join(''),/Private|main-001|agent001|other-session|msg_|claude-opus|gpt-5|deepseek|gemini-2|\.jsonl/i);
  assert.match(result[0],/3200/);assert.match(result[1],/7000/);
});
