'use strict';
function analysisPanel(host,choices){
  const I=Insights;
  let rules=[],source,agent='',from,to,before,until,tab='projects',scope=null,stack=[],compare='projects';
  let results,previous,callbacks=[];
  const title=()=>tab==='diagnose'?T('AI 用量建议','AI diagnostics'):T('项目与 Skill 分析','Projects & skills');
  const dash='—',fmt=x=>x==null?dash:num(Math.round(x));
  const avg=(x,n)=>n?fmt(x/n):dash;
  const signedChange=x=>x==null?dash:(x>0?'+':'')+fmt(x);
  const pctOf=(x,n)=>n?pct(x,n):dash;
  const projectName=k=>k.startsWith('alias:')?k.slice(6):k.startsWith('project:')?T('项目 ID ','Project ID ')+k.slice(8,18):
    k.split('/').at(-1)||k||T('未识别项目','Unassigned');
  const label=k=>`<strong>${esc(projectName(k))}</strong><small>${esc(k.startsWith('alias:')?T('已合并','Alias'):k)}</small>`;
  const button=(text,fn,cls='')=>`<button type="button" class="${cls}" data-insight="${callbacks.push(fn)-1}">${text}</button>`;
  const table=(headers,rows,id='')=>`<div class="scroll"><table class="insTable ${id}"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${!rows.length?`<div class="empty">${T('所选时段没有对应记录，请调整日期或 Agent。','No matching records. Try another date range or agent.')}</div>`:''}`;
  const dateTime=r=>r.day+' '+new Date(r.At).toTimeString().slice(0,8);
  const result=(from,to)=>I.analyze(source,{agent,from,to,rules,project:scope});
  const sort=(a,b)=>b.total-a.total||b.n-a.n;
  const countHeaders=()=>[T('未缓存输入','Uncached'),T('输出','Output'),T('步数','Steps'),T('缓存读','Cache reads'),T('其中推理','Reasoning'),T('加载','Loads')];
  const counts=r=>[fmt(r.input),fmt(r.output),fmt(r.n),fmt(r.cache),r.known?fmt(r.reason)+(r.known<r.n?' *':''):dash,fmt(r.loads)];
  const headers=()=>[...countHeaders(),T('会话','Sessions')];
  const stats=t=>`<div class="insTotals">${headers().map((s,i)=>`<span>${s}<b>${[...counts(t),fmt(t.sessions.length)][i]}</b></span>`).join('')}</div>`;
  const compareStats=(a,b)=>{const A=[...counts(a),fmt(a.sessions.length)],B=[...counts(b),fmt(b.sessions.length)];
    return `<div class="insTotals compareTotals">${headers().map((s,i)=>`<span>${s}<b><i>${A[i]}</i> → ${B[i]}</b></span>`).join('')}</div>`;};
  function resetRange(last,n=30){
    to=last;from=I.shift(last,1-n);before=I.shift(from,-n);until=I.shift(from,-1);
  }
  function show(page,child=false,focus=0){
    if(child)stack.push(page);
    callbacks=[];
    const html=page();
    openBox(title(),html,true);
    dialog.classList.add('insights');
    const body=dialog.querySelector('.body');
    body.onclick=e=>{
      const key=e.target.closest('[data-insight]')?.dataset.insight;
      if(key!=null)callbacks[+key]?.();
    };
    if(focus)body.querySelector('[data-step="'+focus+'"]')?.closest('tr')?.scrollIntoView({block:'center'});
  }
  function back(){
    stack.pop();
    if(stack.length)show(stack.at(-1));else draw();
  }
  const crumb=text=>`<div class="insCrumb">${button('‹ '+T('返回','Back'),back,'outline')}<h3>${text}</h3><small>${from} – ${to}</small></div>`;
  const child=(fn,n)=>show(fn,true,n);
  function projects(){
    const list=[...results.projects.values()].sort(sort);
    return table([T('项目','Project'),T('输入 + 输出','Input + output'),...countHeaders(),T('会话','Sessions')],list.map(p=>[
      button(label(p.key),()=>child(()=>sessions(p)),'insLink'),
      `<b>${fmt(p.total)}</b><div class="insBar"><i style="width:${pct(p.input,list[0].total||1)}"></i><i style="width:${pct(p.output,list[0].total||1)}"></i></div>`,
      ...counts(p),num(p.sessions.length)]))+
      para('按未缓存输入与输出之和排序。推理已含在输出中，* 表示仅部分步骤报告，— 表示未报告。点击项目进入会话。','Ranked by uncached input plus output. Reasoning is included in output. * means partial reporting and — means unavailable. Select a project to inspect sessions.');
  }
  function sessions(p){
    const list=(p||results.totals).sessions.slice().sort(sort);
    const heading=p?crumb(esc(projectName(p.key)))+stats(p):'';
    return heading+table([T('会话 / 最后一步','Session / Last step'),'Agent',T('输入 + 输出','Input + output'),...countHeaders(),T('压缩','Compactions')],list.map(s=>[
      button(`<b>${p?esc(s.source.ID):esc(projectName(s.key))}</b><small>${dateTime(s.rows.at(-1))}</small>`,()=>child(()=>steps(s)),'insLink'),
      s.source.Agent,fmt(s.total),...counts(s),fmt(s.compact)]));
  }
  function steps(s,focus=0){
    const rows=s.rows,max=rows.reduce((v,r)=>Math.max(v,I.work(r)),1);
    const x=i=>15+930*(rows.length===1?.5:i/(rows.length-1)),y=r=>144-I.work(r)/max*123;
    const path=rows.map((r,i)=>x(i)+','+y(r)).join(' ');
    const marks=rows.map((r,i)=>`${r.Compact?`<path d="M${x(i)} 10V147" stroke="#ad6309" stroke-dasharray="4 3"/>`:''}
      <circle cx="${x(i)}" cy="${y(r)}" r="${r.index===focus?6:r.Skills.length?4:r.Reads?2.6:1.4}" fill="${r.index===focus?'#d23b38':r.Skills.length?'#117968':r.Reads?'#6255dc':'#a096fb'}"><title>#${r.index} · ${num(I.work(r))}</title></circle>`).join('');
    return crumb(esc(projectName(s.key))+' / '+s.source.Agent+' / '+s.source.ID)+
      `<div class="insLegend"><b>${T('逐步未缓存输入 + 输出','Uncached input + output by step')}</b> ${T('峰值','Peak')} ${num(max)}　<span>● ${T('读文件','Read')}</span>　<em>● Skill</em>　<mark>┊ ${T('压缩','Compaction')}</mark></div>
      <svg class="insPlot" viewBox="0 0 960 160" role="img" aria-label="${T('逐步用量曲线','Usage by step')}"><path d="M10 144H950 M10 82H950 M10 21H950" stroke="#e4e7f5" fill="none"/>
      <polyline points="${path}" fill="none" stroke="#6657ed" stroke-width="1.7"/>${marks}</svg>`+
      table([T('步号','Step'),T('本地时间','Local time'),T('动作','Actions'),T('未缓存输入','Uncached'),T('输出','Output'),T('缓存读','Cache'),T('其中推理','Reasoning'),T('模型','Model')],
      rows.map(r=>[`<b data-step="${r.index}" class="${r.index===focus?'insFocus':''}">#${r.index}</b>`,dateTime(r),
        [r.Reads?T('读文件 ×','Read ×')+r.Reads:'',
        ...r.Skills.map(k=>button(esc(results.skills.get(k).name),()=>child(()=>health(results.skills.get(k))),'insSkill')),
        r.Compact?`<mark>${T('步后压缩','Compacted after')}</mark>`:''].filter(Boolean).join(' ')||dash,
        fmt(r.Input),fmt(r.Output),fmt(r.Cache),fmt(r.Reason),esc(r.Model)]),'steps');
  }
  const skillName=g=>`<b>${esc(g.name)}</b> ${esc(skillState(g))}<small title="${esc(g.key)}">${esc(g.key.split('/').slice(-5,-2).join('/'))}</small>`;
  const flags=g=>g.historyOnly?[]:I.flags(g,results.totals.sessions.length);
  function skills(){
    const list=I.skillView(source,results).skills.filter(g=>!g.historyOnly||(!scope&&!rules.some(r=>r.ignore))).sort((a,b)=>(b.size?.Updated||0)-(a.size?.Updated||0)||b.events.length-a.events.length||flags(b).length-flags(a).length||(b.size?.Description||0)-(a.size?.Description||0));
    return `<div class="insCrumb"><b>${T('有读取记录','Observed')} ${list.filter(g=>g.events.length).length} / ${list.length}</b>
      <input id="findSkill" placeholder="${T('按 Skill 名称筛选','Filter by skill name')}" aria-label="${T('筛选 Skill','Filter skills')}"></div>`+
      table(['Skill',T('加载','Loads'),T('会话触发率','Sessions %'),T('重复','Repeats'),T('平均输入增量','Mean input Δ'),T('加载后步均','After / step'),T('描述字符','Desc. chars'),T('正文估算','Body est.'),T('建议','Tips')],
        list.map(g=>[button(skillName(g),()=>child(()=>health(g)),'insLink'),num(g.events.length),pctOf(g.sessions.size,results.totals.sessions.length),fmt(g.repeats),
          avg(g.delta,g.samples),avg(g.after,g.afterN),fmt(g.size?.Description),fmt(g.size?.BodyEstimate),flags(g).length||dash]),'skillList')+
        para('点击 Skill 查看每次读取的证据。按安装路径区分同名副本。未匹配到当前安装目录时，体积显示为 —。','Select a skill to review the evidence. Copies at different paths are separate. Unknown size means no current manifest matched.');
  }
  function advice(g){
    if(g.historyOnly)return [];
    const n=g.events.length,m=g.size;
    const notes=flags(g).map(k=>({
      repeat:T(`${n} 次读取中有 ${g.repeats} 次是同一会话的重复读取。可检查重复提示或压缩后重新加载是否必要。`,`${g.repeats} of ${n} reads repeat within a session. Review repeated instructions or reloads after compaction.`),
      idle:T(`当前描述有 ${m?.Description} 字符，在 ${results.totals.sessions.length} 个会话未观察到读取。可核对是否启用，再考虑精简触发条件。`,`The description has ${m?.Description} characters with no reads observed in ${results.totals.sessions.length} sessions. Check availability and consider shortening the trigger.`),
      short:T(`正文估计 ${m?.BodyEstimate} Token，${n} 次中有 ${g.short} 次在 3 步内压缩或结束。可试着拆出低频示例。`,`About ${m?.BodyEstimate} body tokens. ${g.short} of ${n} reads ended or compacted within three steps. Try moving occasional examples to a reference.`),
      increase:T(`${g.samples} 次可比较的下步输入平均增加 ${avg(g.delta,g.samples)}。可复查返回内容是否过长，排除其他工具影响。`,`Mean input rose by ${avg(g.delta,g.samples)} over ${g.samples} comparable steps. Check return size and other tool output.`)
    })[k]);
    return notes;
  }
  function health(g){
    const n=g.events.length,m=g.size,notes=advice(g);
    return crumb(esc(g.name))+`<div class="insPath">${esc(g.key)}</div>`+
      (m?.EditID?button(m.State==='optimized'?T('已优化 · 查看效果','Optimized · View results'):T('优化这个 Skill','Improve this skill'),()=>actions.optimize(g.key,agent),'primary'):'')+
      kv([[T('当前 SKILL.md 字节','Current SKILL.md bytes'),fmt(m?.Bytes)],
        [T('描述字符 / 估算 Token','Description chars / est. tokens'),fmt(m?.Description)+' / '+fmt(m?.DescriptionEstimate)],
        [T('正文字符 / 估算 Token','Body chars / est. tokens'),fmt(m?.Body)+' / '+fmt(m?.BodyEstimate)],
        [T('加载 / 触发会话 / 同会话重复','Loads / sessions / repeats'),[n,g.sessions.size,g.repeats].join(' / ')],
        [T('平均首次加载步号','Mean first load step'),avg([...g.sessions].reduce((v,s)=>v+g.events.find(e=>e.session===s).r.index,0),g.sessions.size)],
        [T('下步未缓存输入平均变化 / 样本','Mean next input change / samples'),avg(g.delta,g.samples)+' / '+g.samples],
        [T('单独加载后下步输入正增量合计（估算）','Positive next-input changes on solo reads (est.)'),g.events.some(e=>e.delta!==null&&e.r.Skills.length===1)?fmt(g.positive):dash],
        [T('加载前 / 后步均输入加输出','Mean work before / after'),avg(g.before,g.beforeN)+' / '+avg(g.after,g.afterN)]])+
      `<div class="insNotes">${notes.map(note=>`<p>${note}</p>`).join('')||T('当前样本没有触发优化规则。','No suggestions triggered by this sample.')}</div>`+
      para('输入增量为下一步减本步，可能为负。同一步读取多个 Skill 时共用一次变化。后续区间可重叠，不能相加计费。点击步号查看原始曲线。','Input change is next minus current and can be negative. Concurrent reads share a change. Intervals may overlap. Select a step for its curve.')+
      (n?table([T('步号 / 所属项目','Step / Project'),T('时间','Time'),T('读取','Read'),T('输入增量','Input Δ'),T('后续步数','Steps after'),T('后续步均','Mean after'),T('截至','Until')],g.events.map(e=>[
        button('#'+e.r.index+' · '+esc(projectName(e.session.key)),()=>child(()=>steps(e.session,e.r.index),e.r.index),'insLink'),
        dateTime(e.r),(e.repeat?T('重复','Repeat'):T('首次','First'))+(e.r.Skills.length>1?T(' · 共享',' · Shared'):''),
        signedChange(e.delta),e.n,avg(e.after,e.n),e.compressed?T('压缩','Compaction'):e.clipped?T('窗口末','Window end'):T('记录末','Last record')])):'');
  }
  const datesInput=(start,end,prefix='ins',label='')=>{
    const a=label?esc(label)+' ':'';
    return `<input type="date" aria-label="${a}${T('开始日期','Start date')}" id="${prefix}From" value="${start}"><span class="insDateSep">${T('至','to')}</span><input type="date" aria-label="${a}${T('结束日期','End date')}" id="${prefix}To" value="${end}">`;
  };
  function methodNote(){
    const m=source.snapshot;
    return `<details class="insMethod"><summary>${T('估算口径与数据范围','Estimates and coverage')} · ${m.Files} ${T('个日志','logs')} · ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</summary>
      ${para('仅分析已连接的 Codex（含所选归档）和 Antigravity 两端。按本地日期逐步筛选。Codex 只用响应明细，Antigravity 只用轨迹中的 PLANNER_RESPONSE。压缩只作标记。旧总览按 UTC 读取数据库并包含压缩，数字可能不同。','Only connected Codex and Antigravity sources are analyzed. Local dates apply per step. Codex uses detailed records. Antigravity uses transcript PLANNER_RESPONSE rows. The UTC overview includes database checkpoints.')}
      ${para('读取为工具调用推断，无法证明读取成功。步号按会话内模型响应编号，重复仅看本窗口。步均只含未缓存输入和输出，加载前从上次压缩后到本步，加载后从下步到压缩、记录末或窗口末。','Read attempts are inferred from calls. Steps are numbered across the session. Repeats count within the window. Means use uncached input plus output, from the last boundary through the load, then until compaction, log end or window end.')}
      ${para('体积取当前安装目录。粗估每 4 个 ASCII 字符或每个其他字符为 1 Token。没有读取记录也可能是日志缺失、版本变化或未启用。关闭面板后重新打开可重读快照。','Sizes reflect current installations. Estimates count four ASCII characters or one other character per token. Missing reads may reflect version changes, coverage or disabled skills. Reopen to refresh.')}</details>`;
  }
  function comparison(notice){
    const bySkill=compare==='skills',a=previous[compare],b=results[compare];
    const keys=[...new Set([...b.keys(),...a.keys()])];
    const pair=(x,y)=>`${fmt(x)} → <b>${fmt(y)}</b>`;
    const mean=p=>p?.n?p.total/p.n:null;
    const rows=keys.filter(k=>!bySkill||a.get(k)?.events.length||b.get(k)?.events.length).map(k=>{
      const x=a.get(k),y=b.get(k);
      if(bySkill)return [skillName(y||x),pair(x?.events.length||0,y?.events.length||0),pair(x?.repeats||0,y?.repeats||0),
        pair(x?.samples?x.delta/x.samples:null,y?.samples?y.delta/y.samples:null),pair(x?.afterN?x.after/x.afterN:null,y?.afterN?y.after/y.afterN:null)];
      return [label(k),pair(x?.input||0,y?.input||0),pair(x?.output||0,y?.output||0),pair(x?.n||0,y?.n||0),pair(mean(x),mean(y)),signedChange((y?.total||0)-(x?.total||0))];
    });
    const x=previous.totals,y=results.totals;
    const range=`<section class="insCompareRange" aria-label="${T('对比范围','Comparison range')}">
      <div class="insCompareRangeTitle"><b>${T('对比范围','Comparison range')}</b><span>${T('先选两段日期，再点「更新对比」','Pick both date ranges, then update')}</span></div>
      <div class="insCompareRangeRow">
        <div class="insRangeItem before"><label class="insRangeTag" for="oldFrom">${T('改前','Before')}</label>${datesInput(before,until,'old',T('改前','Before'))}</div>
        <span class="insRangeArrow" aria-hidden="true">→</span>
        <div class="insRangeItem after"><label class="insRangeTag" for="insFrom">${T('改后','After')}</label>${datesInput(from,to,'ins',T('改后','After'))}</div>
        ${button(T('更新对比','Update comparison'),applyRange,'primary')}
      </div>
      <p class="insRangeHint">${T('两个时段相互独立，可以重叠。用量变化按改后减改前计算。','The two windows are independent and may overlap. Work change is after minus before.')}</p>
      ${notice}
    </section>`;
    return range+compareStats(x,y)+
      `<div class="insCrumb insCompareHead"><h3>${T('对比结果','Comparison result')}</h3><span class="insRangeTag">${T('改前 → 改后','Before → after')}</span><span class="insSpace"></span>
      ${button(T('按项目','By project'),()=>{compare='projects';draw();},bySkill?'outline':'primary')}
      ${button(T('按 Skill','By skill'),()=>{compare='skills';draw();},bySkill?'primary':'outline')}</div>`+
      kv([[T('改前 → 改后，步均未缓存输入加输出','Before → after, mean work per step'),pair(mean(x),mean(y))],
      [T('每会话平均用量','Mean work per session'),pair(x.sessions.length?x.total/x.sessions.length:null,y.sessions.length?y.total/y.sessions.length:null)],
      [T('每百步压缩次数','Compactions per 100 steps'),pctOf(x.compact,x.n)+' → '+pctOf(y.compact,y.n)],
      [T('重复读取率','Repeat rate'),[previous,results].map(z=>pctOf([...z.skills.values()].reduce((s,g)=>s+g.repeats,0),z.totals.loads)).join(' → ')]])+
      table(bySkill?['Skill',T('加载','Loads'),T('重复','Repeats'),T('平均输入增量','Mean input Δ'),T('后续步均','Mean after')]:
        [T('项目','Project'),T('未缓存输入','Uncached'),T('输出','Output'),T('步数','Steps'),T('步均','Mean'),T('用量变化','Work Δ')],rows)+
      para('两窗独立，可重叠。用量变化按未缓存输入加输出计算。任务难度、模型与缓存也会影响变化。','Windows can overlap. Work means uncached input plus output. Task mix, model and caching may also explain differences.')+
      methodNote();
  }
  function editRules(){
    const paths=[...new Set([...source.paths.filter(Boolean),...rules.map(r=>r.path)])];
    const applyRules=()=>{
      rules=paths.map((path,i)=>({path,alias:$('#alias'+i).value.trim(),ignore:$('#skip'+i).checked})).filter(r=>r.alias||r.ignore);
      const path=I.normalize($('#skipPath').value);
      if(path&&!path.includes('..')){
        rules=rules.filter(r=>r.path!==path);rules.push({path,alias:'',ignore:true});
      }
      scope=null;stack=[];draw();
    };
    return crumb(T('项目别名与忽略目录','Project aliases and exclusions'))+
      para('相同别名合并统计。忽略目录会排除该路径及子目录。规则仅在本次连接期间生效，不修改日志。','Use the same alias to merge projects. Exclusions include descendants. Rules last for this connection and never edit logs.')+
      table([T('项目路径','Project path'),T('别名','Alias'),T('忽略','Ignore')],paths.map((p,i)=>{
        const rule=rules.find(r=>r.path===p);
        return [esc(p),`<input id="alias${i}" aria-label="${T('别名','Alias')} ${i+1}" maxlength="90" value="${esc(rule?.alias||'')}">`,
          `<input type="checkbox" id="skip${i}" aria-label="${T('忽略','Ignore')} ${i+1}" ${rule?.ignore?'checked':''}>`];
      }))+
      `<div class="insRuleAdd"><label for="skipPath">${T('额外忽略的父目录（可选）','Also exclude a parent folder (optional)')}</label>
        <input id="skipPath" placeholder="${T('填入文件夹路径，该文件夹及子目录都会被忽略','Path to a folder; it and its subfolders are ignored')}"></div>`+
      `<div class="insActions">${button(T('应用规则','Apply rules'),applyRules,'primary')}</div>`;
  }
  function applyRange(){
    const cmp=tab==='compare',start=$('#insFrom').value,stop=$('#insTo').value;
    let a,b;
    if(cmp){
      a=$('#oldFrom')?.value;b=$('#oldTo')?.value;
      if(!a||!b||a>b){$('#insNotice').textContent=T('改前的日期不能为空，开始日期须早于或等于结束日期。','Enter valid before dates in chronological order.');return false;}
    }
    if(!start||!stop||start>stop){
      $('#insNotice').textContent=cmp?T('改后的日期不能为空，开始日期须早于或等于结束日期。','Enter valid after dates in chronological order.'):T('日期不能为空，开始日期须早于或等于结束日期。','Enter valid dates in chronological order.');return false;
    }
    if(cmp){before=a;until=b;}
    from=start;to=stop;draw();return true;
  }
  const center=diagnosisCenter({host,choices,button,advice,projectName,openSkill:g=>child(()=>health(g)),openProject:p=>child(()=>sessions(p)),optimizeSkill:g=>actions.optimize(g.key,agent),refresh:()=>{if(dialog.open&&tab==='diagnose'&&!stack.length&&source)draw();}});
  function draw(){
    stack=[];
    results=result(from,to);
    previous=tab==='compare'?result(before,until):null;
    const options=()=>[...I.analyze(source,{agent,from,to,rules}).projects.keys()];
    const paths=options();
    if(scope!==null&&!paths.includes(scope))paths.push(scope);
    const m=source.snapshot;
    const unknown=results.projects.get('')?.n||0;
    const notices=[];
    if(unknown)notices.push(T(`${unknown} 步未识别项目`,`${unknown} unassigned steps`));
    if(m.MissingTranscript)notices.push(T(`${m.MissingTranscript} 个数据库无对应轨迹`,`${m.MissingTranscript} databases without transcripts`));
    if(m.Failed||m.Invalid||m.MissingMap||m.CatalogErrors)notices.push(T(`文件失败 ${m.Failed}，无效记录 ${m.Invalid}，项目表缺失 ${m.MissingMap}，目录错误 ${m.CatalogErrors}`,`${m.Failed} read errors, ${m.Invalid} invalid rows, ${m.MissingMap} missing maps, ${m.CatalogErrors} catalog errors`));
    if(results.excluded)notices.push(T(`已忽略 ${results.excluded} 步`,`${results.excluded} excluded steps`));
    show(()=>{
      const notice=`<div id="insNotice" role="status">${notices.join(' · ')}</div>`;
      const tabs=`<div class="insTabs">${[['projects',T('按项目','Projects')],['sessions',T('看会话','Sessions')],['skills',T('按 Skill','Skill review')],['compare',T('对比用量','Before / after')],['diagnose',T('AI 用量建议','AI diagnostics')]].map(([id,name])=>button(name,()=>{tab=id;draw();},tab===id?'selected':'')).join('')}
      <span class="insSpace"></span>${button(T('合并或忽略','Folder rules')+(rules.length?' ('+rules.length+')':''),()=>child(editRules),'bare')}</div>`;
      const filters=`<div class="insCrumb">${choices.select('insAgent',agent)}
      <select id="insProject" aria-label="${T('项目','Project')}"><option value="-1">${T('全部项目','All projects')}</option>${paths.map((p,i)=>`<option value="${i}" ${scope===p?'selected':''}>${esc(projectName(p))} ${p.includes('/')?' · '+esc(p):''}</option>`).join('')}</select>
      ${tab==='compare'?'':`<span class="insDateLabel">${T('本地日期','Local dates')}</span>${datesInput(from,to)}${button(T('全部历史','All dates'),()=>{from=source.first;to=source.last;draw();},'bare')}`}</div>`;
      if(tab==='compare')return tabs+filters+comparison(notice);
      return tabs+filters+notice+stats(results.totals)+methodNote()+
        ({projects,sessions,skills,diagnose:()=>center.view(results,from,to,m)})[tab]();
    });
    $('#insAgent').onchange=e=>{
      open(tab,e.target.value,true);
    };
    $('#insProject').onchange=e=>{scope=paths[+e.target.value]??null;draw();};
    dialog.querySelectorAll('.insights input[type=date]').forEach(el=>{
      el.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applyRange();}};
      if(tab!=='compare')el.onchange=applyRange;
    });
    if($('#diagAgent'))$('#diagAgent').onchange=e=>{choices.cli.selected=e.target.value;draw();};
    if($('#diagModel'))choices.bindModel('diagModel',choices.cli.selected);
    const optional=$('#aiOptional');
    if(optional)optional.ontoggle=()=>center.setOptional(optional.open);
    if($('#findSkill'))$('#findSkill').oninput=e=>{
      const q=e.target.value.trim().toLowerCase();
      dialog.querySelectorAll('.skillList tbody tr').forEach(tr=>tr.hidden=!tr.cells[0].textContent.toLowerCase().includes(q));
    };
  }
  async function open(start="projects",wanted=choices.initial(),switching=false){
    const filter=switching?$('#findSkill')?.value:'';
    if(switching)center.cancel();
    tab=start;
    const keys=choices.keys(wanted);
    if(!keys.some(k=>['codex','archive','antigravity','agy'].includes(k))){
      openBox(title(),para('请先连接 Codex、Antigravity 或 Antigravity CLI 的本机日志。','Connect local Codex or Antigravity sources first.')+btn('sources',T('连接工具','Connect logs'),'folder','primary')+'<div id="externalStatus"></div>');
      const external=$('#externalStatus');
      const status=await host.DiagnosticStatus().catch(()=>null);
      if(external.isConnected&&status?.Expires*1000>Date.now()){
        external.innerHTML=para('本机有正在共享的 MCP 快照。','An MCP snapshot is shared on this computer.')+'<button type="button" class="outline">'+T('撤销共享','Revoke')+'</button>';
        external.querySelector('button').onclick=async()=>{
          try{await host.ShareDiagnosis('');external.textContent=T('共享已撤销。','Sharing revoked.');}
          catch{external.textContent=T('未能撤销，请重试。','Could not revoke. Please retry.');}
        };
      }
      return;
    }
    openBox(title(),`<p id="insLoad" role="status">${T('正在核对本机步骤和 Skill 目录…','Reading local steps and skill directories…')}</p>`);
    const load=$('#insLoad');
    try{
      const [data]=await Promise.all([host.Analyze(keys),choices.refresh()]);
      if(!load.isConnected||!dialog.open)return;
      if(!data.Sessions?.length){
        load.insertAdjacentHTML('beforebegin',choices.select('insAgent',wanted));
        $('#insAgent').onchange=e=>open(tab,e.target.value);
        load.textContent=T(`未发现有用量明细的会话。读取失败 ${data.Failed}，无效记录 ${data.Invalid}。`,`No detailed calls found. ${data.Failed} read errors, ${data.Invalid} invalid rows.`);return;}
      source=I.prepare(data);
      const days=data.Sessions.flatMap(s=>s.Steps.map(r=>r.day)).sort();
      source.first=days[0];source.last=days.at(-1);
      agent=wanted;scope=null;if(tab==='diagnose')await center.check();
      if(!load.isConnected||!dialog.open)return;
      if(!switching||!result(from,to).totals.n)resetRange(source.last);
      draw();
      if(filter&&$('#findSkill')){
        $('#findSkill').value=filter;
        $('#findSkill').oninput({target:$('#findSkill')});
      }
    }catch{if(dialog.open&&load.isConnected)openBox(title(),para('读取分析数据失败，请检查来源目录。','Analysis unavailable. Check source folders.'));}
  }
  dialog.addEventListener('close',()=>{if(!dialog.open){center.cancel();source=results=previous=null;stack=[];callbacks=[];}});
  return {open,diagnose:agent=>open('diagnose',agent),clear:()=>{rules=[];center.clear();}};
}
