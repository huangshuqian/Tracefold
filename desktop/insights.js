'use strict';
// Analysis works on the native projection only. No raw tool commands or bodies.
const Insights=(()=>{
  function normalize(path){
    let p=(path||'').trim().replaceAll('\\','/');
    if(/^file:\/\//i.test(p)){
      p=p.slice(7).replace(/^localhost\//i,'/');
      if(!p.startsWith('/')&&!/^[a-z](?::|%3a)/i.test(p))p='//'+p;
      try{p=decodeURIComponent(p);}catch{}
    }
    p=p.replace(/^\/\/\?\//,'').replace(/^\/([a-z]:)/i,'$1');
    if(/^([a-z]:|\/\/)/i.test(p))p=p.toLowerCase();
    if(p.startsWith('project:'))return p;
    const prefix=p.startsWith('//')?'//':p.startsWith('/')?'/':'';
    const parts=[];
    for(const x of p.split('/')){
      if(!x||x==='.')continue;
      if(x==='..'&&parts.length&&!parts.at(-1).endsWith(':'))parts.pop();
      else parts.push(x);
    }
    return prefix+parts.join('/');
  }
  function localDay(ms){
    const t=new Date(ms);
    return [t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');
  }
  const shift=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  const work=r=>r.Input+r.Output;
  const fresh=()=>({n:0,input:0,output:0,cache:0,reason:0,known:0,compact:0,total:0,loads:0,sessions:[]});
  function accumulate(a,r){
    a.n++;a.input+=r.Input;a.output+=r.Output;a.cache+=r.Cache;
    if(r.Reason!=null){a.known++;a.reason+=r.Reason;}
    a.total+=work(r);a.loads+=r.Skills.length;a.compact+=Number(r.Compact);
  }
  function prepare(snapshot){
    // The same Windows file can arrive through a drive path and a workspace
    // URI in either order. Keep the edit ID that owns the latest backup.
    const catalog=new Map();
    for(const c of snapshot.Catalog||[]){
      const key=normalize(c.Path),old=catalog.get(key);
      if(!old||(c.Updated||0)>(old.Updated||0))catalog.set(key,c);
    }
    for(const h of snapshot.History||[]){
      if(!h.File)continue;
      const key=normalize(h.File.Path),old=catalog.get(key);
      if(old&&h.File.Updated>(old.Updated||0))catalog.set(key,{...old,...h.File,Project:old.Project,Scope:old.Scope});
    }
    const agents=new Map(),paths=new Set();
    for(const s of snapshot.Sessions||[]){
      s.path=normalize(s.Project);
      paths.add(s.path);
      s.Steps.forEach((r,index)=>{
        r.index=index+1;
        r.day=localDay(r.At);
        r.Skills=(r.Skills||[]).map(x=>{
          const k=normalize(x);
          if(s.path&&!s.path.startsWith('project:')&&/^(?:\.agents?|\.codex|skills)\//i.test(k))return normalize(s.path+'/'+k);
          return k;
        });
        if(!agents.has(s.Agent)||agents.get(s.Agent)<r.day)agents.set(s.Agent,r.day);
      });
    }
    return {snapshot,agents,paths:[...paths].sort(),catalog};
  }
  function projectFor(path,rules){
    // Ignore whole subtrees. Alias names never collide with unmapped paths.
    if(path&&rules.some(r=>r.ignore&&(path===r.path||path.startsWith(r.path.endsWith('/')?r.path:r.path+'/'))))return null;
    const alias=rules.find(r=>r.path===path)?.alias;
    return alias?'alias:'+alias:path;
  }
  // Display editing history separately from usage. Extra files must never
  // contribute to ranking, metrics, exports or anonymous MCP snapshots.
  function skillView(source,results){
    const rows=new Map(results.skills);
    const history=[];
    const remember=m=>{
      const key=normalize(m.Path),g=rows.get(key);
      if(g){
        if(!g.size?.Updated||m.Updated>g.size.Updated)rows.set(key,{...g,size:m});
      }
      else rows.set(key,{key,name:key.split('/').at(-2),size:m,events:[],sessions:new Set(),
        repeats:0,samples:0,afterN:0,short:0,historyOnly:true});
    };
    for(const m of source.catalog.values())if(m.Updated)remember(m);
    for(const item of source.snapshot.History||[]){
      if(item.File)remember(item.File);
      else history.push(item);
    }
    const optimized=new Set([...rows.values()].filter(g=>g.size?.State==='optimized').map(g=>g.name));
    const skills=[...rows.values()].map(g=>!g.size?.State&&optimized.has(g.name)?{...g,otherCopy:true}:g);
    return {skills,history:history.sort((a,b)=>b.At-a.At)};
  }
  function analyze(source,{agent='',from,to,rules=[],project=null,startMs=-Infinity,stopMs=Infinity}){
    const projects=new Map(),skills=new Map(),totals=fresh();
    let excluded=0;
    function skill(key){
      if(!skills.has(key))skills.set(key,{key,name:key.split('/').at(-2),size:source.catalog.get(key),events:[],
        repeats:0,sessions:new Set(),delta:0,samples:0,positive:0,after:0,afterN:0,before:0,beforeN:0,short:0});
      return skills.get(key);
    }
    for(const [key,m] of source.catalog){
      if(m.Project){
        const group=projectFor(normalize(m.Project),rules);
        if(group===null||project!==null&&project!==group)continue;
      }
      if(!agent||m.Scope==='shared'||m.Scope===agent||(agent.startsWith('Antigravity')&&m.Scope==='Gemini'))skill(key);
    }
    for(const s of source.snapshot.Sessions||[]){
      if(agent&&s.Agent!==agent)continue;
      const key=projectFor(s.path,rules);
      if(project!==null&&project!==key)continue;
      const rows=s.Steps.filter(r=>from<=r.day&&r.day<=to&&r.At>=startMs&&r.At<stopMs);
      if(!rows.length)continue;
      if(key===null){excluded+=rows.length;continue;}
      if(!projects.has(key))projects.set(key,{...fresh(),key});
      const group=projects.get(key);
      const session={...fresh(),rows,source:s,key};
      totals.sessions.push(session);group.sessions.push(session);
      const seen=new Set();
      // Segment prefixes keep overlapping post-load intervals independent.
      const prefix=[0],ends=[];
      for(let i=rows.length-1;i>=0;i--){
        ends[i]=rows[i].Compact||rows[i+1]?.index!==rows[i].index+1?i:ends[i+1];
      }
      rows.forEach(r=>prefix.push(prefix.at(-1)+work(r)));
      let start=0;
      rows.forEach((r,i)=>{
        if(i&&rows[i-1].index+1!==r.index)start=i;
        for(const g of [totals,group,session])accumulate(g,r);
        const stop=ends[i],n=stop-i;
        for(const path of r.Skills){
          const g=skill(path),repeat=seen.has(path);
          seen.add(path);g.sessions.add(session);
          const delta=n?rows[i+1].Input-r.Input:null;
          const after=prefix[stop+1]-prefix[i+1],before=prefix[i+1]-prefix[start];
          const compressed=rows[stop].Compact;
          const clipped=!compressed&&rows[stop].index<s.Steps.length;
          g.events.push({session,r,repeat,delta,n,after,before,beforeN:i-start+1,compressed,clipped});
          if(repeat)g.repeats++;
          if(delta!==null){
            g.delta+=delta;g.samples++;
            if(r.Skills.length===1)g.positive+=Math.max(0,delta);
          }
          if(!clipped&&n<=3)g.short++;
          g.after+=after;g.afterN+=n;g.before+=before;g.beforeN+=i-start+1;
        }
        if(r.Compact)start=i+1;
      });
    }
    return {totals,projects,skills,excluded};
  }
  function flags(g,sessionCount){
    const reasons=[];
    if(g.repeats)reasons.push('repeat');
    if(g.size?.Description>=180&&!g.events.length&&sessionCount)reasons.push('idle');
    if(g.size?.BodyEstimate>=1500&&g.short>=2&&g.short*2>=g.events.length)reasons.push('short');
    if(g.samples>=3&&g.delta/g.samples>=1000)reasons.push('increase');
    return reasons;
  }
  // Split by the actual write time, including when it falls inside a session.
  function effect(source,key,at,now=Date.now()){
    const week=7*86400000;
    function windowStats(startMs,stopMs){
      const g=analyze(source,{from:'0001-01-01',to:'9999-12-31',startMs,stopMs}).skills.get(key);
      return {loads:g?.events.length||0,repeats:g?.repeats||0,steps:g?.afterN||0,
        mean:g?.afterN?Math.round(g.after/g.afterN):null,delta:g?.samples?Math.round(g.delta/g.samples):null};
    }
    return {before:windowStats(at-week,at),after:windowStats(at,Math.min(now,at+week)),partial:now<at+week};
  }
  const verdictRules={week:7*86400000,minLoads:3};
  // Plain-language state for a skill's before/after comparison. One rule set
  // is shared by the desktop copy and its tests.
  function effectVerdict(e,at,now=Date.now()){
    const week=verdictRules.week,stop=Math.min(now,at+week);
    const before={start:at-week,end:at,days:7,loads:e.before.loads,steps:e.before.steps,mean:e.before.mean,delta:e.before.delta};
    const after={start:at,end:stop,days:Math.max(0,(stop-at)/86400000),loads:e.after.loads,steps:e.after.steps,mean:e.after.mean,delta:e.after.delta};
    const base={before,after,partial:now<at+week,weekEnd:at+week};
    if(!after.loads)return {...base,state:'after-empty',reason:'no-loads',sample:'none'};
    if(!after.steps||after.mean==null)return {...base,state:'after-empty',reason:'no-steps',sample:'none'};
    if(before.mean==null||!before.steps)return {...base,state:'before-empty',reason:'no-before',sample:'none'};
    const diff=after.mean-before.mean;
    const percent=before.mean?Math.round(diff/before.mean*1000)/10:null;
    const sample=before.loads>=verdictRules.minLoads&&after.loads>=verdictRules.minLoads?'ok':'few';
    return {...base,state:'compared',sample,diff,percent,direction:diff<0?'down':diff>0?'up':'same'};
  }
  return {normalize,localDay,shift,prepare,analyze,work,flags,effect,effectVerdict,verdictRules,skillView};
})();
if(typeof module!=='undefined')module.exports=Insights;
