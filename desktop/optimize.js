'use strict';
function skillOptimizer(host,choices){
  const I=Insights;
  let source,status,skills,history,usage,search='',active=false,running=null;
  const title=()=>T('优化 Skill','Improve skill');
  const button=(id,label,cls='outline')=>`<button type="button" class="${cls}" data-opt="${id}">${label}</button>`;
  const live=node=>node.isConnected&&dialog.open;
  function clear(){
    if(!active)return;
    if(running)host.CancelDiagnosis();
    host.DiscardSkillPlan();
    source=status=skills=history=null;
    active=false;running=null;
  }
  dialog.addEventListener('close',()=>{if(!dialog.open)clear();});
  function show(body,handlers={},wide=false){
    openBox(title(),`<div class="opt">${body}</div>`,wide);
    const root=dialog.querySelector('.opt');
    root.onclick=e=>{
      const b=e.target.closest('[data-opt]');
      if(b)handlers[b.dataset.opt]?.(b);
    };
    return root;
  }
  function error(e,retry=()=>open(undefined,usage,search)){
    const msg={
      skill_changed:T('文件已经变了，请重新查看原文。','The file changed. Review it again.'),
      invalid_proposal:T('没有能安全匹配原文的改动。可以换一个 Agent 试试。','No edits could be matched safely. Try a different agent.'),
      backup_failed:T('备份失败，已停止修改。请检查可用空间。','Backup failed. Check free space.'),
      skill_unavailable:T('无法读写这个文件，请检查路径和权限。','Check the file path and permissions.'),
      cancelled_or_timed_out:T('已取消或超时。','Cancelled or timed out.'),
      busy:T('请等上一次分析结束。','Wait for the previous analysis to finish.')
    }[String(e.message||e)]||T('未能完成，请检查本机日志、Agent 登录状态或网络。','Check your logs, CLI sign-in and connection.');
    show(`<p role="alert">${msg}</p>`+button('again',T('重新查看','Reload')),{again:retry});
  }
  async function open(key,agent=choices.initial(),query=''){
    clear();
    usage=agent;search=query;
    const keys=choices.keys(agent);
    if(!keys.length){
      openBox(title(),para('请先连接 Codex 或 Antigravity。','Connect Codex or Antigravity first.')+btn('sources',T('连接工具','Connect tools'),'folder','primary'));
      return;
    }
    active=true;
    const root=show(para('正在读取本机用量和 Skill 目录…','Reading local usage and skills…'));
    try{
      const [data,available]=await Promise.all([host.Analyze(keys),host.DiagnosticStatus(),choices.refresh()]);
      if(!live(root))return;
      source=I.prepare(data);status=available;
      const to=I.localDay(Date.now()),from=I.shift(to,-29);
      const view=I.skillView(source,I.analyze(source,{from,to}));
      history=view.history;
      skills=view.skills.filter(g=>g.size?.EditID)
        .sort((a,b)=>b.size.Updated-a.size.Updated||b.repeats-a.repeats||b.events.length-a.events.length||a.name.localeCompare(b.name));
      const g=key&&skills.find(g=>g.key===key);
      if(g)select(g);else list();
    }catch(e){if(live(root))error(e);}
  }
  const usageSelect=()=>choices.select('optUsage',usage);
  function bindUsage(g){
    $('#optUsage').onchange=e=>open(g?.key,e.target.value,search);
  }
  function bindCli(){
    if($('#optAgent'))$('#optAgent').onchange=e=>{choices.cli.selected=e.target.value;};
  }
  function list(){
    const root=show(`<h3>${T('想优化哪个 Skill？','Choose a skill')}</h3>`+
      usageSelect()+para('优化记录跨工具保留。读取次数只算所选工具最近 30 天。','Edit history follows each file. Counts cover 30 days for the selected tools.')+
      `<input type="search" id="optFind" aria-label="Skill" placeholder="${T('搜索名称或目录','Search name or folder')}"><div class="optList"></div>`+
      button('advice',T('不知道选哪个？先看 AI 用量建议','Get AI advice on usage first'),'bare'),
      {pick:b=>select(skills[+b.dataset.index]),advice:()=>{clear();actions.diagnose(usage);}});
    bindUsage();
    $('#optFind').value=search;
    const filter=()=>{
      search=$('#optFind').value;
      const q=search.trim().toLowerCase();
      root.querySelector('.optList').innerHTML=skills.map((g,i)=>{
        if(!g.key.toLowerCase().includes(q))return '';
        const path=esc(g.size.Path);
        return `<button type="button" data-opt="pick" data-index="${i}"><span><b>${esc(g.name)}</b><small title="${path}">${path}</small></span>
          <span>${skillStatusText(g)} ›</span></button>`;
      }).join('')+history.filter(h=>h.Name.toLowerCase().includes(q)).map(h=>
        `<div class="oldSkill"><b>${esc(h.Name||T('未命名 Skill','Unnamed skill'))}</b> · ${h.Restored?T('曾恢复','Restored previously'):T('曾优化','Previously optimized')}
        <small>${I.localDay(h.At)} · ${T('当前目录中未匹配到原文件','File unavailable in this catalog')}</small></div>`).join('')||para('没有找到可修改的 Skill。系统、插件和链接目录仅供统计。','No editable skills found. System, plugin and linked folders are read-only.');
    };
    $('#optFind').oninput=filter;filter();
  }
  const heading=(g,v)=>`<h3>${esc(g.name)}</h3><small>${esc(v.Path)}</small>`;
  const size=(a,b)=>`<strong>${num(a)} → ${num(b)} Token</strong> · ${T('文件估算','Est. file size')}`;
  const full=(label,text)=>`<details><summary>${label}</summary><pre dir="auto">${esc(text)}</pre></details>`;
  const dt=ms=>{const t=new Date(ms),p=n=>String(n).padStart(2,'0');return `${t.getFullYear()}-${p(t.getMonth()+1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;};
  function span(ms){
    const m=Math.max(0,Math.floor(ms/60000)),d=Math.floor(m/1440),h=Math.floor(m%1440/60),r=m%60;
    if(d)return h||r?T(`${d} 天 ${h} 小时`,`${d}d ${h}h`):T(`${d} 天`,`${d}d`);
    if(h)return r?T(`${h} 小时 ${r} 分`,`${h}h ${r}m`):T(`${h} 小时`,`${h}h`);
    return T(`${r} 分钟`,`${r}m`);
  }
  const pctText=p=>{const v=Math.abs(p);return (v%1?v.toFixed(1):String(v))+'%';};
  const signed=v=>v==null?'—':(v>0?'+':v<0?'−':'')+num(Math.abs(v));
  const shortTime=ms=>{const t=new Date(ms);const p=n=>String(n).padStart(2,'0');return `${p(t.getMonth()+1)}/${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;};
  function backupBlock(v,showRestore=true){
    if(!v.Backup)return '';
    const older=v.Backups>1?`<small>${T(`同一文件夹里还有更早的备份，共 ${v.Backups} 份。`,`${v.Backups} backups in this folder, including earlier ones.`)}</small>`:'';
    const hint=showRestore
      ?T('备份是未加密的 SKILL.md 原文，请不要分享这个文件夹。要撤销不用自己找文件，点下方「查看并恢复上一版」。','Backups are unencrypted SKILL.md text; do not share this folder. To undo, use Review previous version below instead of looking for the file yourself.')
      :T('备份是未加密的 SKILL.md 原文，请不要分享这个文件夹。','Backups are unencrypted SKILL.md text; do not share this folder.');
    return `<section class="optBackup" aria-label="${T('上一版备份','Previous version backup')}">
      <b>${T('上一版备份保存在这里','Previous version is saved at')}</b>
      <code class="optBackupPath" tabindex="0">${esc(v.Backup)}</code>
      ${older}
      <div class="optBackupRow">${button('copyBackup',T('复制路径','Copy path'))}${button('openBackup',T('打开所在文件夹','Show in folder'))}<span id="optCopyState" role="status"></span></div>
      <small>${hint}</small>
    </section>`;
  }
  function comparison(g,view){
    const rev=view.Last;
    const fmt=x=>x==null?'—':num(x);
    const row=(label,x,y)=>`<tr><td>${label}</td><td>${fmt(x)}</td><td>${fmt(y)}</td></tr>`;
    if(!rev.Current){
      return `<section class="optResult"><h3>${T('文件已在其他地方修改','File edited elsewhere')}</h3><p>${T('当前文件与这份备份对不上，暂时无法对比。修改前的备份仍保存在下面。','The current file differs from this backup, so comparison is unavailable. The earlier copy is still saved below.')}</p></section>`+backupBlock(view,false);
    }
    if(rev.Restored){
      return `<section class="optResult"><h3>${T('已恢复上一版','Previous version restored')}</h3><p>${T('文件已还原为修改前的备份内容。如果还想再改，可以从下面的原文重新开始。','The file is back to the pre-edit backup. You can start again from the text below if you still want edits.')}</p></section>`+backupBlock(view,false);
    }
    const e=I.effect(source,g.key,rev.At);
    const v=I.effectVerdict(e,rev.At);
    const {before:a,after:b}=e;
    let tag,headline,basis='';
    if(v.state==='after-empty'){
      tag=T('还没有改后记录','No post-edit record yet');
      headline=v.reason==='no-loads'
        ?T('改完之后，本机日志里还没有再次读取这个 Skill 的记录，所以暂时没法比较改前改后。等你用上它几次，再回来看这里。','The new version has not been read in local logs yet, so before and after cannot be compared. Use it a few times, then come back.')
        :T(`改后读取了 ${b.loads} 次，但读取之后没有可比较的步骤。过一会儿或再用一次再来看。`,'The new version was read, but there are no following steps to compare yet.');
    }else if(v.state==='before-empty'){
      tag=T('改前没有可比记录','Nothing to compare before');
      headline=T(`改前 7 天没有可比较的读取记录（只算未缓存的输入和输出）。改后平均每步 ${fmt(b.mean)} Token，暂时只能单独看改后。`,`No comparable reads in the 7 days before the edit (uncached input and output only). After the edit: ${fmt(b.mean)} tokens per step; this is an after-only snapshot.`);
    }else{
      tag=v.sample==='ok'?T('可初步参考','Early signal'):T('样本很少','Small sample');
      const p=pctText(v.percent);
      basis=T(`依据：改前 ${a.loads} 次读取 / ${num(a.steps)} 步，改后 ${b.loads} 次读取 / ${num(b.steps)} 步。`,`Based on ${a.loads} loads / ${num(a.steps)} steps before and ${b.loads} loads / ${num(b.steps)} steps after.`);
      if(v.direction==='same')headline=T('改后平均每步用量与改前持平。','Mean usage per step is unchanged.');
      else if(v.direction==='down')headline=v.sample==='few'
        ?T(`初步看，改后每次加载后平均每步少用约 ${p}（${fmt(a.mean)} → ${fmt(b.mean)} Token）。样本少，先作参考。`,`Early view: each step after a load uses about ${p} fewer tokens (${fmt(a.mean)} → ${fmt(b.mean)}). Small sample; treat it as a hint.`)
        :T(`改后每次加载后平均每步少用约 ${p}（${fmt(a.mean)} → ${fmt(b.mean)} Token）。`,`Each step after a load uses about ${p} fewer tokens (${fmt(a.mean)} → ${fmt(b.mean)}).`);
      else headline=v.sample==='few'
        ?T(`初步看，改后每次加载后平均每步多用约 ${p}（${fmt(a.mean)} → ${fmt(b.mean)} Token）。样本少，先作参考。`,`Early view: each step after a load uses about ${p} more tokens (${fmt(a.mean)} → ${fmt(b.mean)}). Small sample; treat it as a hint.`)
        :T(`改后每次加载后平均每步多用约 ${p}（${fmt(a.mean)} → ${fmt(b.mean)} Token）。`,`Each step after a load uses about ${p} more tokens (${fmt(a.mean)} → ${fmt(b.mean)}).`);
    }
    const afterSpan=span(v.after.end-v.after.start);
    const afterLabel=v.partial?T(`改后至今 ${afterSpan}（未满 7 天）`,`After, ${afterSpan} so far (under 7 days)`):T('改后 7 天（已满）','7 days after (complete)');
    const obs=v.state==='compared'
      ?T(`平均每步 ${fmt(a.mean)} → ${fmt(b.mean)} Token`,`Mean per step ${fmt(a.mean)} → ${fmt(b.mean)} tokens`)
      :v.state==='after-empty'
        ?T(`改前平均每步 ${fmt(a.mean)} Token；改后暂无`,'After: none yet')
        :T(`改后平均每步 ${fmt(b.mean)} Token`,'After only');
    const caveat=v.state==='compared'
      ?(v.sample==='few'
        ?T('这是本机日志里的观察，不是账单或额度。样本只有 1–2 次读取时，任务难度、模型和缓存都会明显影响结果，建议多用几次再判断。','Observed in local logs, not a bill or quota. With only 1-2 loads, task mix, model and caching can dominate the result; use the skill a few more times first.')
        :T('这是本机日志里的观察，不是账单或额度。任务难度、模型、缓存都会影响每步用量，这里只说明改前改后的差别，不代表一定是改动造成的。','Observed in local logs, not a bill or quota. Task mix, model and caching also affect per-step usage; this shows a difference, not proof the edit caused it.'))
      :T('这里只按本机日志统计，不是账单或额度。','Counted from local logs only; not a bill or quota.');
    const fileDelta=rev.NewTokens-rev.OldTokens;
    const events=g.events.filter(ev=>ev.r.At>=rev.At-7*86400000&&ev.r.At<v.after.end).sort((x,y)=>y.r.At-x.r.At);
    const evRow=ev=>{
      const marks=[ev.repeat?T('重复','repeat'):'',ev.r.Skills.length>1?T('同一步读多个','shared step'):'',ev.compressed?T('压缩结束','compaction'):ev.clipped?T('记录末','end of log'):''].filter(Boolean).join(T('，',', '))||'—';
      const afterText=ev.n?`${ev.n}${T(' 步',' steps')} · ${num(Math.round(ev.after/ev.n))}`:'—';
      return `<tr><td title="${dt(ev.r.At)}">${shortTime(ev.r.At)}</td><td>${ev.r.At<rev.At?T('改前','Before'):T('改后','After')} #${ev.r.index}</td><td>${afterText}</td><td>${signed(ev.delta)}</td><td>${marks}</td></tr>`;
    };
    return backupBlock(view)+`<section class="optResult" aria-live="polite">
      <div class="optResultHead"><h3>${T('改前改后对比','Before and after')}</h3><span class="optTag ${v.state==='compared'?(v.sample==='ok'?'tag-ready':'tag-early'):'tag-wait'}">${tag}</span></div>
      <p class="optVerdict">${headline}</p>
      ${basis?`<p class="optBasis">${basis}</p>`:''}
      <div class="optFacts">
        <div><b>${T('改前 7 天','7 days before')}</b><span>${dt(v.before.start)} 至 ${dt(v.before.end)}</span></div>
        <div><b>${T('改后','After')}</b><span>${dt(v.after.start)} 至 ${dt(v.after.end)} · ${afterLabel}</span></div>
      </div>
      <div class="optSplit">
        <div><b>${T('文件大小估算','File size estimate')}</b><span>${num(rev.OldTokens)} → ${num(rev.NewTokens)} Token（${fileDelta>0?'+':fileDelta<0?'−':''}${num(Math.abs(fileDelta))}）</span><small>${T('只反映 SKILL.md 正文体积的变化，不代表实际用量或花费。','Text volume of SKILL.md only. Not actual usage or cost.')}</small></div>
        <div><b>${T('日志实测','Observed in logs')}</b><span>${obs}</span><small>${T('来自本机所选工具的日志，按修改时间前后各 7 天统计。','From local logs of the selected tool, 7 days before and after the edit time.')}</small></div>
      </div>
      <p class="optCaveat">${caveat}</p>
      <details class="optAdvanced"><summary>${T('怎么看出来的（明细与口径）','How this is calculated (details)')}</summary>
        <h4>${T('改前改后明细','Numbers')}</h4>
        <table><thead><tr><th>${T('日志记录','Observed')}</th><th>${T('改前 7 天','Prior 7 days')}</th><th>${T('改后','After')}</th></tr></thead>
        <tbody>${row(T('加载后每步 Token','Tokens per step after load'),a.mean,b.mean)}
        ${row(T('统计步数（含重叠）','Steps incl. overlap'),a.steps,b.steps)}
        ${row(T('读取次数','Loads'),a.loads,b.loads)}${row(T('同会话重复','Repeats'),a.repeats,b.repeats)}
        ${row(T('下步输入变化均值','Mean next input change'),a.delta,b.delta)}</tbody></table>
        <h4>${T('怎么算的','Plain-language rules')}</h4>
        <ul class="optRules">
          <li>${T('一步 = 一次模型响应。只统计未缓存的输入和输出 Token，不含缓存命中的部分。','One step = one model response. Only uncached input and output tokens are counted, not cache hits.')}</li>
          <li>${T('一次加载后，统计到下一次压缩、日志结束或统计窗口末尾为止的步骤；同一会话里重复加载 Skill，统计区间可能重叠。','After a load, steps are counted until the next compaction, the end of the log, or the end of the window; repeated loads in one session can overlap.')}</li>
          <li>${T('改前取修改时间往前 7 天，改后从修改时间起往后 7 天。前后各达到 3 次读取才算「可初步参考」，否则标「样本很少」。','Before covers 7 days up to the edit time; after covers 7 days from the edit. Both sides need at least 3 loads to be labelled an early signal; otherwise it says small sample.')}</li>
          <li>${T('只读本机日志，不上传，也不会因为对比去改文件。','Reads local logs only; nothing is uploaded and comparison never edits files.')}</li>
        </ul>
        <h4>${T('读取记录','Loads counted')}</h4>
        ${events.length?`<div class="optScroll"><table class="optEvidence"><thead><tr><th>${T('时间','Time')}</th><th>${T('位置','Where')}</th><th>${T('后续步数 / 步均','Steps / mean')}</th><th>${T('下步变化','Next change')}</th><th>${T('备注','Note')}</th></tr></thead><tbody>${events.map(evRow).join('')}</tbody></table></div>`:para('这个统计窗口里没有读取记录。','No loads in this window.')}
      </details>
      ${button('restore',T('查看并恢复上一版','Review previous version'),'bare')}
    </section>`;
  }
  async function select(g){
    const root=show(para('正在打开原文…','Opening skill…'));
    try{
      const v=await host.PreviewSkill(g.size.EditID);
      if(live(root))review(g,v);
    }catch(e){if(live(root))error(e);}
  }
  function review(g,v,expand=false,previous=null){
    const options=choices.cliOptions(status);
    if(v.Last){
      g.size.State=!v.Last.Current?'changed':v.Last.Restored?'restored':'optimized';
      g.size.Updated=v.Last.At;
    }
    const stats={Loads:g.events.length,Repeats:g.repeats,Sessions:g.sessions.size,Samples:g.samples,
      MeanDelta:g.samples?Math.round(g.delta/g.samples):null,MeanAfter:g.afterN?Math.round(g.after/g.afterN):null};
    const fold=!expand&&v.Last?.Current&&!v.Last.Restored;
    show((previous?button('back',T('‹ 返回原方案','‹ Previous proposal'),'bare'):button('list',T('‹ 换一个 Skill','‹ Change skill'),'bare'))+heading(g,v)+usageSelect()+
      (v.Last?comparison(g,v):g.otherCopy?para('另一个同名副本已优化，本文件未修改。','A different copy was optimized. This file is unchanged.'):'')+
      (fold?`<details><summary>${T('再次优化','Improve again')}</summary>`:'')+
      `<p>${T(`约 ${num(v.Tokens)} Token · 近 30 天读取 ${stats.Loads} 次，重复 ${stats.Repeats} 次`,`About ${num(v.Tokens)} tokens · ${stats.Loads} loads, ${stats.Repeats} repeats in 30 days`)}</p>`+
      full(T('检查将发送的原文','Review text to send'),v.Text)+
      (options?para('所选 Agent 会联网处理这份 SKILL.md 原文和用量数字，消耗账号额度，可能保留记录。请先检查敏感信息。生成方案不会改文件。','The agent sends this SKILL.md and usage counts to its service, uses quota and may retain history. Check for secrets first. Proposals do not edit files.')+
      `<div class="optActions"><label>${T('生成方案','Reviewer')} <select id="optAgent">${options}</select></label>${button('plan',T('发送原文，生成方案','Send text for review'),'primary')}</div>`:
      para('请先安装并登录 Codex CLI 或 Antigravity CLI。','Install and sign in to Codex CLI or Antigravity CLI.'))+(fold?'</details>':''),
      {list,back:previous,restore:()=>plan(g,v),plan:()=>plan(g,v,$('#optAgent').value,stats),
        copyBackup:()=>copyBackup(v.Backup||''),
        openBackup:async()=>{
          const note=$('#optCopyState');
          if(!host.OpenBackupFolder){if(note)note.textContent=T('当前版本不支持打开文件夹，请复制路径后手动打开。','This build cannot open folders. Copy the path and open it manually.');return;}
          try{await host.OpenBackupFolder(g.size.EditID);if(note)note.textContent=T('已打开所在文件夹。','Opened the folder.');}
          catch{if(note)note.textContent=T('打不开备份文件夹，可以复制路径后手动打开。','Could not open the folder. Copy the path instead.');}
        }});
    bindUsage(g);bindCli();
  }
  async function copyBackup(text){
    const note=$('#optCopyState');
    const done=msg=>{if(note)note.textContent=msg;};
    if(!text){done(T('没有可复制的路径。','No path to copy.'));return;}
    try{
      if(!navigator.clipboard)throw new Error('clipboard');
      await navigator.clipboard.writeText(text);
      done(T('已复制路径。','Path copied.'));
    }catch{
      const el=$('.optBackupPath');
      if(el){
        const range=document.createRange();range.selectNodeContents(el);
        const sel=getSelection();if(sel){sel.removeAllRanges();sel.addRange(range);}
      }
      done(T('已选中路径，请按 Ctrl+C 复制。','Path selected. Press Ctrl+C to copy.'));
    }
  }
  async function plan(g,v,agent,stats){
    const root=show(para('正在准备方案，原文件未变…','Preparing a proposal. File unchanged…')+
      (agent?button('cancel',T('取消并重选','Cancel and reselect')):''),{cancel:()=>{host.CancelDiagnosis();running=null;review(g,v,true);}});
    if(agent)running=root;
    try{
      const draft=agent?await host.PlanSkill(g.size.EditID,v.Stamp,agent,JSON.stringify(stats),en):
        await host.PrepareRestore(g.size.EditID,v.Stamp);
      if(live(root))preview(g,v,draft,agent);
    }catch(e){if(live(root))error(e,()=>select(g));}
    finally{if(running===root)running=null;}
  }
  function preview(g,v,d,agent){
    const changeAgent=agent&&status.Codex&&status.Antigravity?
      `<label class="usageChoice">${T('方案来自','Proposed by')}<select id="draftAgent">${choices.cliOptions(status)}</select></label>`:'';
    const confirm=button('apply',d.Restore?T('确认恢复','Confirm restore'):T('确认修改并备份','Back up and apply'),'primary');
    const changes=d.Changes.map((c,i)=>`<div class="optChange"><b>${i+1}. ${esc(c.Why||T('核对修改','Review change'))}</b>
      <div><section>${T('现在','Current')}<pre>${esc(c.Before)}</pre></section><section>${T('改为','Proposed')}<pre>${esc(c.After||T('（删除）','(Remove)'))}</pre></section></div></div>`).join('');
    show(heading(g,v)+changeAgent+`<p>${size(v.Tokens,d.Tokens)}</p><p>${esc(d.Summary||'')}</p>`+changes+
      (d.Restore?'':full(T('查看修改后的全文','Read full proposal'),d.Result))+
      para('确认后先备份，再替换上面的文件。请核对指令和权限。','Check instructions and permissions. Confirm to back up and replace the file above.')+
      `<div class="optActions">${button('discard',T('放弃','Discard'))}${confirm}</div>`,
      {discard:()=>{host.DiscardSkillPlan();review(g,v,true);},apply:async()=>{
        const root=show(para('正在备份并保存…','Backing up and saving…'));
        try{
          const rev=await host.ApplySkill(d.Token);
          if(!live(root))return;
          g.size.Updated=rev.At;skills.splice(skills.indexOf(g),1);skills.unshift(g);
          select(g);
        }catch(e){if(live(root))error(e);}
      }},true);
    if($('#draftAgent'))$('#draftAgent').onchange=e=>{
      choices.cli.selected=e.target.value;
      review(g,v,true,()=>{
        choices.cli.selected=agent;
        preview(g,v,d,agent);
      });
    };
  }
  return {open,clear};
}
