const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const T=require('./src/core.js');
const day=T.day('2026-12-22');
const example=path=>new File([readFileSync('examples/demo-project/'+path)],path);
const files=[example('main-001.jsonl'),example('main-001/subagents/agent-agent001.jsonl')];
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
test('read failure is reported, non-jsonl ignored',async()=>{
  const db=await T.read([{name:'fail.jsonl',stream(){throw Error()}},{name:'ignore.csv'},files[0]]);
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
test('exports exclude arbitrary names, prompts and IDs',async()=>{
  const vm=require('node:vm');
  const ctx={Trace:T,document:{querySelector:()=>({addEventListener:()=>{}}),addEventListener:()=>{}},sample:await T.read(files)};
  const src=readFileSync('src/app.js','utf8').trim();
  const result=vm.runInNewContext(src.slice(0,src.lastIndexOf('render();'))+`
    db=sample;({now,prev}=Trace.compare(db,db.last,14));[report(true),report(false)];`,ctx);
  assert.doesNotMatch(result.join(''),/Private|main-001|agent001|other-session|msg_|claude-opus/);
  assert.match(result[0],/3200/);assert.match(result[1],/4000/);
});
