const test=require('node:test'), assert=require('node:assert/strict');
const I=require('./insights.js');
test('Windows drive and workspace aliases retain the newest verified edit in either scan order',()=>{
  const saved={Path:'E:/Work/.agents/skills/view/SKILL.md',Scope:'shared',EditID:'saved',Updated:7,State:'optimized'};
  const alias={Path:'file:///e%3A/Work/.agents/skills/view/SKILL.md',Scope:'shared',EditID:'alias',Updated:0};
  for(const Catalog of [[saved,alias],[alias,saved],[alias]]){
    const s=I.prepare({Sessions:[],Catalog,History:Catalog.length===1?[{File:saved}]:[]});
    const result=I.analyze(s,range);
    const {skills}=I.skillView(s,result);
    assert.equal(skills.length,1);
    assert.equal(skills[0].size.EditID,'saved');
    assert.equal(skills[0].size.State,'optimized');
    assert.equal(result.skills.size,1);
  }
});
test('edit history stays visible across agents without changing usage or merging copies',()=>{
  const original='C:/User/.codex/skills/view/SKILL.md';
  const installed={Path:original,Scope:'Codex',Updated:12,State:'optimized',EditID:'a'};
  const copy={Path:path,Scope:'Antigravity',EditID:'b'};
  const a=I.prepare({Sessions:[],Catalog:[copy],History:[{File:installed},{File:null,Name:'offline',At:10}]});
  const result=I.analyze(a,{...range,agent:'Antigravity'});
  const {skills,history}=I.skillView(a,result);
  assert.equal(history[0].Name,'offline');
  assert.equal(skills.length,2);
  assert.equal(skills.find(g=>g.key===I.normalize(original)).size.State,'optimized');
  assert.equal(skills.find(g=>g.key===path).otherCopy,true);
  assert.equal(result.skills.size,1);
  assert.equal(result.skills.get(path).size.State,undefined);
  assert.equal(result.totals.n,0);
  const mixed=I.prepare({Sessions:[],Catalog:[installed,copy]});
  const view=I.skillView(mixed,I.analyze(mixed,{...range,agent:'Antigravity'}));
  assert.equal(view.skills.filter(g=>g.size.State==='optimized').length,1);
});
test('skill comparison splits at the write, clips to now and stops at compaction',()=>{
  const at=Date.now(), week=7*86400000;
  const step=(ms,n,load=false,Compact=false)=>row(0,n,{At:at+ms,Skills:load?[skill]:[],Compact});
  const data=I.prepare({Sessions:[{Project:win,Agent:'Codex',Steps:[
    step(-week-1,500,true),step(-3,10,true),step(-1,90),step(0,20,true),step(1,40,false,true),
    step(2,1000),step(week,10,true)]}]});
  const early=I.effect(data,path,at,at+1);
  assert.deepEqual(early.before,{loads:1,repeats:0,steps:1,mean:100,delta:80});
  assert.equal(early.after.mean,null);
  assert.equal(early.partial,true);
  const weekLater=I.effect(data,path,at,at+week+123);
  assert.deepEqual(weekLater.after,{loads:1,repeats:0,steps:1,mean:50,delta:20});
  assert.equal(weekLater.partial,false);
});
test('effect verdict covers every state and sample boundary',()=>{
  const at=100*86400000;
  const week=7*86400000;
  const e=(loads,steps,mean,bloads=4,bmean=1000,bsteps=10)=>({
    before:{loads:bloads,repeats:0,steps:bsteps,mean:bmean,delta:10},
    after:{loads,repeats:0,steps,mean,delta:10},partial:true});
  // No reads after the edit: state after-empty/no-loads, still inside 7 days.
  let v=I.effectVerdict(e(0,0,null),at,at+2*3600000);
  assert.equal(v.state,'after-empty'); assert.equal(v.reason,'no-loads'); assert.equal(v.sample,'none');
  assert.equal(v.before.start,at-7*86400000); assert.equal(v.before.end,at);
  assert.equal(v.after.start,at); assert.equal(v.after.end,at+2*3600000); assert.equal(v.partial,true);
  // Read but no following step.
  v=I.effectVerdict(e(1,0,null),at,at+2*3600000);
  assert.equal(v.state,'after-empty'); assert.equal(v.reason,'no-steps');
  // No comparable reads before the edit.
  v=I.effectVerdict(e(3,20,900,0,null,0),at,at+week);
  assert.equal(v.state,'before-empty'); assert.equal(v.sample,'none');
  assert.equal(v.partial,false);
  // 1-2 reads after the edit: early signal with a small sample.
  v=I.effectVerdict(e(2,20,800),at,at+3*86400000);
  assert.equal(v.state,'compared'); assert.equal(v.sample,'few'); assert.equal(v.diff,-200); assert.equal(v.percent,-20); assert.equal(v.direction,'down');
  assert.equal(v.partial,true); assert.equal(v.after.end,at+3*86400000);
  // Both sides reach 3 reads: usable for a first reading; at exactly 7 days partial=false.
  v=I.effectVerdict(e(3,20,1200),at,at+week);
  assert.equal(v.sample,'ok'); assert.equal(v.diff,200); assert.equal(v.percent,20); assert.equal(v.direction,'up'); assert.equal(v.partial,false);
  // Only one side short of 3 reads stays in the small-sample tier.
  assert.equal(I.effectVerdict(e(3,20,900,2,1000),at,at+week).sample,'few');
  assert.equal(I.effectVerdict({...e(3,20,1000),after:{...e(3,20,1000).after,mean:1000}},at,at+week).direction,'same');
});
const uri='file:///e%3A/Gemini/vibecoding';
const win='E:\\Gemini\\vibecoding';
const skill='.agents/skills/view/SKILL.md';
const path='e:/gemini/vibecoding/.agents/skills/view/skill.md';
const row=(n,input,extra={})=>({
  At:new Date(2026,11,31,23,58+n).getTime(),Input:input,Cache:10000,Output:10,Reason:6,Compact:false,...extra
});
const sample=()=>I.prepare({Sessions:[
  {Project:win,Agent:'Codex',Steps:[
    row(0,10,{Skills:[skill]}),row(1,40,{Skills:[skill]}),
    row(2,15,{Compact:true}),row(3,800,{Skills:[skill]})]},
  {Project:uri,Agent:'Antigravity',Steps:[row(2,15,{Reason:null})]},
  {Project:'E:/Gemini/vibecoding-x',Agent:'Codex',Steps:[row(1,1)]}
],Catalog:[{Path:path,Scope:'shared',BodyEstimate:1600},{Path:'E:/skills/other/skill.md',Scope:'shared',Description:181}]});
const range={from:'2026-12-31',to:'2027-01-01'};
test('decode file URIs, case fold Windows only and preserve unrelated projects',()=>{
  assert.equal(I.normalize(uri),I.normalize(win));
  assert.equal(I.normalize('file:///Users/Me/A%20B'),'/Users/Me/A B');
  assert.notEqual(I.normalize('/Users/X'),I.normalize('/users/x'));
  const r=I.analyze(sample(),range);
  assert.equal(r.projects.size,2);
  const g=r.projects.get(I.normalize(uri));
  assert.equal(g.sessions.length,2);
  assert.equal(g.n,5);
  assert.equal(g.known,4);
  assert.equal(g.reason,24);
  assert.equal(g.total,930);
  assert.equal(g.cache,50000);
});
test('local midnight splits a session without renumbering or leaking future costs',()=>{
  const s=sample();
  const a=I.analyze(s,{...range,to:range.from,agent:'Codex'});
  const b=I.analyze(s,{...range,from:range.to,agent:'Codex'});
  assert.equal(a.totals.n,3);
  assert.equal(b.totals.n,2);
  assert.equal(b.totals.sessions[0].rows[0].index,3);
  assert.equal(a.skills.get(path).events[1].delta,null);
  assert.equal(a.skills.get(path).events[1].clipped,true);
  assert.equal(a.totals.total+b.totals.total,I.analyze(s,{...range,agent:'Codex'}).totals.total);
});
test('signed next-step changes, repeat reads and means stop at checkpoint',()=>{
  const r=I.analyze(sample(),range),g=r.skills.get(path);
  assert.deepEqual(g.events.map(e=>e.delta),[30,-25,null]);
  assert.deepEqual(g.events.map(e=>e.n),[2,1,0]);
  assert.deepEqual(g.events.map(e=>e.after),[75,25,0]);
  assert.equal(g.repeats,2);
  assert.deepEqual(I.flags(g,3),['repeat','short']);
  assert.deepEqual(I.flags(r.skills.get('e:/skills/other/skill.md'),3),['idle']);
});
test('aliases group exact paths and subtree exclusions respect boundaries',()=>{
  const s=sample();
  assert.equal(I.analyze(s,{...range,rules:s.paths.map(path=>({path,alias:'Merged'}))}).projects.size,1);
  const r=I.analyze(s,{...range,rules:[{path:I.normalize(win),ignore:true}]});
  assert.equal(r.excluded,5);
  assert.equal(r.totals.n,1);
  assert.equal(I.analyze(s,{...range,rules:[{path:'e:/gemini',ignore:true}]}).totals.n,0);
});
