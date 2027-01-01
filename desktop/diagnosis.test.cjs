const test=require('node:test');
const assert=require('node:assert/strict');
global.Insights=require('./insights.js');
const Diagnostics=require('./diagnosis.js');

test('diagnostic summaries exclude names, source text and paths and preserve signed evidence',()=>{
 const skill='C:/private-name/.agents/skills/private-name/SKILL.md';
 const meta={MissingTranscript:2,Sessions:[{ID:'private-name',Project:'C:/private-name',Agent:'Codex',
 Steps:[100,80,60].map((Input,i)=>({Input,Output:10,Cache:500,Model:'private-name',At:Date.now(),Reads:1,
   Skills:i<2?[skill]:[],Compact:i===1}))}],Catalog:[{Path:skill,BodyEstimate:900,Description:80,Scope:'shared'}]};
 const s=Insights.prepare(meta),today=Insights.localDay(Date.now());
 const r=Insights.analyze(s,{from:today,to:today});
 const {skills,compact,data}=Diagnostics.prepare(r,today,today,meta);
 assert.equal(skills[0].name,'private-name');
 for(const serialized of [JSON.stringify(data),Diagnostics.prompt(compact,false),Diagnostics.prompt(compact,true)]){
   assert.doesNotMatch(serialized,/private-name|C:\/|SKILL\.md/);
 }
 assert.equal(data.Totals.Repeats,1);
 assert.equal(data.Totals.Input,240);
 assert.equal(data.Totals.Cache,1500);
 assert.equal(data.Skills[0].MeanDelta,-20);
 assert.equal(data.Skills[0].Samples,1);
 assert.equal(data.Skills[0].MeanAfter,90);
 assert.equal(data.Skills[0].ID,'S01');
 assert.equal(data.Projects[0].ID,'P01');
 assert.equal(data.MissingTranscripts,2);
});
test('agent prompt is bounded and excludes ignored projects',()=>{
 const meta={Sessions:['private','public'].map(key=>({Project:key,Agent:'Codex',Steps:[{At:Date.now(),Input:5,Output:10,Cache:20}]})),
 Catalog:Array.from({length:30},(_,i)=>({Path:'C:/skills/skill'+i+'/SKILL.md',Description:200+i}))};
 const s=Insights.prepare(meta),today=Insights.localDay(Date.now());
 const r=Insights.analyze(s,{from:today,to:today,rules:[{ignore:true,path:'private'}]});
 const {compact,data}=Diagnostics.prepare(r,today,today,meta);
 assert.equal(data.Projects.length,1);
 assert.equal(data.Totals.Steps,1);
 assert.equal(data.Skills.length,30);
 assert.equal(compact.Skills.length,8);
 assert.equal(compact.Skills[0].DescriptionChars,229);
});
