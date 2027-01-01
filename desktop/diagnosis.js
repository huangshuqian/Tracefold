'use strict';
// Keep the identity map in this webview. Only numeric evidence, dates and
// positional references cross the boundary to an agent.
const Diagnostics=(()=>{
  function prepare(results,from,to,metadata){
    const id=(prefix,i)=>prefix+String(i+1).padStart(2,'0');
    const mean=(sum,n)=>n?Math.round(sum/n):null;
    const projects=[...results.projects.values()].sort((a,b)=>b.total-a.total||a.key.localeCompare(b.key));
    const flags=g=>Insights.flags(g,results.totals.sessions.length);
    const ranked=[...results.skills.values()].sort((a,b)=>b.repeats-a.repeats||
      flags(b).length-flags(a).length||b.events.length-a.events.length||
      (b.size?.Description||0)-(a.size?.Description||0)||a.key.localeCompare(b.key));
    const skills=[...new Set([...['repeat','increase','short','idle'].map(k=>ranked.find(g=>flags(g).includes(k))).filter(Boolean),...ranked])];
    function summary(t){
      let reads=0,repeats=0;
      for(const s of t.sessions){
        const seen=new Set();
        for(const r of s.rows){
          reads+=r.Reads||0;
          for(const key of r.Skills){
            if(seen.has(key))repeats++;
            seen.add(key);
          }
        }
      }
      return {Steps:t.n,Sessions:t.sessions.length,Input:t.input,Output:t.output,Cache:t.cache,
        Compactions:t.compact,Reads:reads,Loads:t.loads,Repeats:repeats};
    }
    const data={
      From:from,To:to,Totals:summary(results.totals),
      Unassigned:results.projects.get('')?.n||0,MissingTranscripts:metadata.MissingTranscript||0,
      ReadErrors:(metadata.Failed||0)+(metadata.Invalid||0)+(metadata.MissingMap||0)+(metadata.CatalogErrors||0),
      Projects:projects.map((p,i)=>({ID:id('P',i),...summary(p)})),
      Skills:skills.map((g,i)=>({ID:id('S',i),Loads:g.events.length,Sessions:g.sessions.size,
        Repeats:g.repeats,Samples:g.samples,Shared:g.events.filter(e=>e.r.Skills.length>1).length,
        Short:g.short,AfterSteps:g.afterN,MeanDelta:mean(g.delta,g.samples),MeanAfter:mean(g.after,g.afterN),
        DescriptionChars:g.size?.Description??null,BodyEstimate:g.size?.BodyEstimate??null}))
    };
    const compact={...data,Skills:data.Skills.slice(0,8),Projects:data.Projects.slice(0,4)};
    return {skills,projects,data,compact};
  }
  function prompt(compact,en){
    const instructions=en?'Review the anonymized snapshot. Give 2–3 small reversible improvements. Cite each ID, observed numbers and a metric to compare. Input excludes cache. Loads are inferred read attempts. MeanDelta is the next step’s uncached input minus the current step’s. MeanAfter is work per subsequent step until compaction or window end. Do not infer causation or billing.':
    '请分析这份匿名快照，给出 2–3 条可逆的优化建议。每条引用编号、具体数值、改动和复测指标。Input 不含缓存，Loads 是推断的读取尝试，MeanDelta 是下步未缓存输入减本步，MeanAfter 是压缩、结束或窗口截止前后续步骤的平均未缓存输入加输出。不要推断因果或实际账单。';
    return instructions+'\n'+JSON.stringify(compact,null,2);
  }
  return {prepare,prompt};
})();
if(typeof module!=='undefined')module.exports=Diagnostics;
