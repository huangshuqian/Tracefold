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
        const path=esc(g.size.Path),n=g.events.length,r=g.repeats;
        return `<button type="button" data-opt="pick" data-index="${i}"><span><b>${esc(g.name)}</b><small title="${path}">${path}</small></span>
          <span>${skillState(g)||T(`读取 ${n} 次 · 重复 ${r} 次`,`${n} loads · ${r} repeats`)} ›</span></button>`;
      }).join('')+history.filter(h=>h.Name.toLowerCase().includes(q)).map(h=>
        `<div class="oldSkill"><b>${esc(h.Name||T('未命名 Skill','Unnamed skill'))}</b> · ${h.Restored?T('曾恢复','Restored previously'):T('曾优化','Previously optimized')}
        <small>${I.localDay(h.At)} · ${T('当前目录中未匹配到原文件','File unavailable in this catalog')}</small></div>`).join('')||para('没有找到可修改的 Skill。系统、插件和链接目录仅供统计。','No editable skills found. System, plugin and linked folders are read-only.');
    };
    $('#optFind').oninput=filter;filter();
  }
  const heading=(g,v)=>`<h3>${esc(g.name)}</h3><small>${esc(v.Path)}</small>`;
  const size=(a,b)=>`<strong>${num(a)} → ${num(b)} Token</strong> · ${T('文件估算','Est. file size')}`;
  const full=(label,text)=>`<details><summary>${label}</summary><pre dir="auto">${esc(text)}</pre></details>`;
  function comparison(g,rev){
    if(!rev.Current)return para('文件已在其他地方修改，无法确认当前版本。','The file has been edited elsewhere. Version comparison unavailable.');
    if(rev.Restored)return para('已恢复上一版。','Previous version restored.');
    const {before:a,after:b,partial}=I.effect(source,g.key,rev.At);
    const fmt=x=>x==null?'—':num(x);
    const row=(label,x,y)=>`<tr><td>${label}</td><td>${fmt(x)}</td><td>${fmt(y)}</td></tr>`;
    const when=new Date(rev.At).toLocaleString(en?'en-US':'zh-CN');
    const diff=b.mean-a.mean;
    const change=a.mean==null||b.mean==null?'':`<p><strong>${diff===0?T('平均每步用量持平','No change per step'):T(`改后平均每步${diff>0?'多':'少'}用 ${num(Math.abs(diff))} Token`,`${num(Math.abs(diff))} ${diff>0?'more':'fewer'} tokens per step`)}</strong></p>`;
    return `<section class="optResult"><h3>${T('已备份并修改','Backed up and saved')} · ${when}</h3>
      <p>${size(rev.OldTokens,rev.NewTokens)}</p>
      ${change}
      <table><thead><tr><th>${T('日志记录','Observed')}</th><th>${T('改前 7 天','Prior 7 days')}</th><th>${partial?T('改后至今','Since edit'):T('改后 7 天','Next 7 days')}</th></tr></thead>
      <tbody>${row(T('加载后每步 Token','Tokens per step after load'),a.mean,b.mean)}
      ${row(T('统计步数（含重叠）','Steps incl. overlap'),a.steps,b.steps)}
      ${row(T('读取次数','Loads'),a.loads,b.loads)}${row(T('同会话重复','Repeats'),a.repeats,b.repeats)}
      ${row(T('下步输入变化均值','Mean next input change'),a.delta,b.delta)}</tbody></table>
      ${b.mean==null?para('改后没有可比较的记录。使用后重新打开这里查看。','No comparable post-edit logs. Reopen after using this skill.'):a.mean==null?para('改前样本不足，暂时无法判断变化。','Too few earlier samples to compare.'):''}
      <small>${T('按修改时间前后各 7 天统计。步均只算未缓存输入和输出，重复读取的区间可能重叠。任务不同也会影响结果。','Up to 7 days each side. Means include uncached input and output. Load intervals may overlap. Task mix matters.')}</small>
      ${button('restore',T('查看并恢复上一版','Review previous version'),'bare')}</section>`;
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
      (v.Last?comparison(g,v.Last):g.otherCopy?para('另一个同名副本已优化，本文件未修改。','A different copy was optimized. This file is unchanged.'):'')+
      (fold?`<details><summary>${T('再次优化','Improve again')}</summary>`:'')+
      `<p>${T(`约 ${num(v.Tokens)} Token · 近 30 天读取 ${stats.Loads} 次，重复 ${stats.Repeats} 次`,`About ${num(v.Tokens)} tokens · ${stats.Loads} loads, ${stats.Repeats} repeats in 30 days`)}</p>`+
      full(T('检查将发送的原文','Review text to send'),v.Text)+
      (options?para('所选 Agent 会联网处理这份 SKILL.md 原文和用量数字，消耗账号额度，可能保留记录。请先检查敏感信息。生成方案不会改文件。','The agent sends this SKILL.md and usage counts to its service, uses quota and may retain history. Check for secrets first. Proposals do not edit files.')+
      `<div class="optActions"><label>${T('生成方案','Reviewer')} <select id="optAgent">${options}</select></label>${button('plan',T('发送原文，生成方案','Send text for review'),'primary')}</div>`:
      para('请先安装并登录 Codex CLI 或 Antigravity CLI。','Install and sign in to Codex CLI or Antigravity CLI.'))+(fold?'</details>':''),
      {list,back:previous,restore:()=>plan(g,v),plan:()=>plan(g,v,$('#optAgent').value,stats)});
    bindUsage(g);bindCli();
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
