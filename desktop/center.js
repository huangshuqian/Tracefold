'use strict';
function diagnosisCenter({host,button,advice,projectName,openSkill,openProject,refresh}){
  let status=null,running=null,error='',reports=new Map(),selected='codex',sharing=false,showSetup=false;
  const name=key=>key==='codex'?'Codex':'Antigravity CLI';
  const check=async()=>{
    try{status=await host.DiagnosticStatus();if(!status.Codex&&status.Antigravity)selected='agy';}
    catch{status={};}
  };
  async function copy(text){
    const note=$('#diagStatus');
    try{
      await navigator.clipboard.writeText(text);
      if(note)note.textContent=T('已复制。','Copied.');
    }catch{
      const field=$('#copyFallback');
      if(field){field.hidden=false;field.value=text;field.focus();field.select();}
      if(note)note.textContent=T('请复制下方选中的文本。','Copy the selected text below.');
    }
  }
  function cancel(){
    if(running)host.CancelDiagnosis().catch(()=>{});
    running=null;error='';
  }
  async function run(key,raw,identities,range){
    if(running)return;
    const job={key,raw};
    error='';running=job;refresh();
    try{
      const response=await host.Diagnose(key,raw,en);
      if(job!==running)return;
      reports.set(key,{raw,response,identities,range});
    }catch(e){
      if(job!==running)return;
      error=/quota|rate limit/.test(String(e))?T('账号额度不足或被限流。','Quota or rate limit reached.'):
        /no_mcp|agent_mcp|untrusted/.test(String(e))?T('未确认 MCP 读取。请检查 Agent 的工作区信任与 MCP 权限。','No MCP read confirmed. Check workspace trust and tool permissions.'):
        /timed_out|timeout/.test(String(e))?T('已停止或超时。','Cancelled or timed out.'):
        T('未获得可用报告，请检查 CLI 版本、登录与网络。','No usable report. Check your CLI version, sign-in and network.');
    }finally{if(running===job){running=null;refresh();}}
  }
  async function share(raw){
    if(sharing)return;
    sharing=true;error='';
    try{await host.ShareDiagnosis(raw);await check();}
    catch{error=T('未能更新本机共享状态。','Could not update local sharing.');}
    finally{sharing=false;showSetup=true;refresh();}
  }
  function view(results,from,to,meta){
    if(!status){check().then(refresh);return T('正在检测本机 Agent…','Looking for local agents…');}
    const {skills,projects,data,compact}=Diagnostics.prepare(results,from,to,meta);
    const raw=JSON.stringify(data),prompt=Diagnostics.prompt(compact,en);
    const identities=Object.fromEntries([
      ...data.Skills.map((s,i)=>[s.ID,skills[i].name]),
      ...data.Projects.map((p,i)=>[p.ID,projectName(projects[i].key)])
    ]);
    const evidence=(id,withName=true)=>{
      const index=Number(id.slice(1))-1;
      const skill=id[0]==='S';
      const item=(skill?skills:projects)[index];
      if(!item||(skill?data.Skills:data.Projects)[index].ID!==id)return esc(id);
      const label=skill?item.name:projectName(item.key);
      return button(`<b>${id}</b>${withName?' '+esc(label):''}`,()=>skill?openSkill(item):openProject(item),'refLink');
    };
    function cite(text){
      return text.split(/(\b[SP]\d{2,5}\b)/).map(x=>/^[SP]\d{2,5}$/.test(x)?evidence(x):esc(x)).join('');
    }
    const agents=[['codex',status.Codex],['agy',status.Antigravity]];
    const active=status.Expires*1000>Date.now();
    const path=status.Executable||'';
    const quoted="'"+path.replaceAll("'","''")+"'";
    const configuration=JSON.stringify({mcpServers:{tracefold:{command:path,args:['mcp']}}},null,2);
    const hasData=data.Totals.Steps>0;
    const options=agents.map(([key,available])=>`<option value="${key}" ${key===selected?'selected':''} ${available?'':'disabled'}>${name(key)}${available?'':T(' · 未检测到',' · Not found')}</option>`).join('');
    const reportsHTML=[...reports].map(([key,r])=>{
      if(r.raw!==raw||JSON.stringify(r.identities)!==JSON.stringify(identities)){
        const prior=r.response.replace(/\b[SP]\d{2,5}\b/g,id=>r.identities[id]?id+' '+r.identities[id]:id);
        return `<details class="aiReport"><summary>${name(key)} · ${T('上次快照','Previous snapshot')} · ${esc(r.range)}</summary><div>${esc(prior)}</div></details>`;
      }
      return `<section class="aiReport"><h3>${name(key)}<small>${T('MCP 已读取 · 点击编号核对','MCP read confirmed · Click IDs to verify')}</small></h3><div>${cite(r.response)}</div></section>`;
    }).join('');
    const tips=skills.map((g,i)=>({i,notes:advice(g)})).filter(x=>x.notes.length);
    const entry=({i,notes})=>`<li>${evidence(data.Skills[i].ID)}<div>${notes.map(esc).join(' ')}</div></li>`;
    const cli=(label,value)=>`<div class="setupLine"><span>${label}</span><code>${esc(value)}</code>${button(T('复制','Copy'),()=>copy(value),'bare')}</div>`;
    return `<div class="diagLayout"><section class="diagAdvice">
      ${reportsHTML}
      <h3>${T('本地优化建议','Local suggestions')}<small>${T('基于规则，点击名称查看依据','Rule-based · Choose a name for evidence')}</small></h3>
      ${tips.length?`<ol>${tips.slice(0,5).map(entry).join('')}</ol>${tips.length>5?`<details><summary>${T('其余建议','More suggestions')} (${tips.length-5})</summary><ol>${tips.slice(5).map(entry).join('')}</ol></details>`:''}`:
        para('这个范围内没有触发规则的 Skill。可以扩大日期范围。','No skills triggered these rules. Try a broader date range.')}
      <details><summary>${T('本机编号对照表','Local ID map')} · ${skills.length} Skills · ${projects.length} ${T('个项目','projects')}</summary>
        <div class="refList">${[...data.Projects,...data.Skills].map(x=>evidence(x.ID)).join('')}</div></details>
      </section><section class="diagRun">
      <h3>${T('用自己的 Agent 分析','Ask your agent')}</h3>
      ${para('使用已登录的 CLI 联网，会消耗账号额度。Tracefold 只提供匿名统计，不提供名称、路径、对话或 Skill 原文。','Uses the signed-in CLI online and consumes account quota. Tracefold shares anonymous metrics only, excluding names, paths, conversations and skill text.')}
      ${running?`<div role="status">${name(running.key)} ${T('正在分析，关闭窗口会取消…','is analyzing. Closing cancels…')}</div>${button(T('取消诊断','Cancel'),()=>{cancel();refresh();},'outline')}`:
      `<div class="runLine"><select id="diagAgent" aria-label="${T('诊断 Agent','Diagnosis agent')}">${options}</select>
      ${hasData&&agents.some(a=>a[1])?button(T('生成建议','Generate'),()=>{selected=$('#diagAgent').value;run(selected,raw,identities,from+' – '+to);},'primary'):''}</div>`}
      ${hasData?button(T('复制脱敏提示词和数据','Copy prompt and summary'),()=>copy(prompt),'outline copyDiag'):para('没有可分析的调用，请调整筛选。','Adjust filters to include calls.')}
      <div id="diagStatus" role="status">${esc(error)}</div><textarea id="copyFallback" hidden readonly></textarea>
      <details><summary>${T('预览匿名摘要','Preview anonymous summary')}</summary><pre>${esc(prompt)}</pre></details>
      <details ${showSetup?'open':''}><summary>${T('连接外部 MCP 客户端','Connect an external MCP client')}${active?T(' · 共享中',' · Shared'):''}</summary>
      ${para('内置诊断无需配置。外部 Agent 使用独立快照，可在 1 小时内查询全部匿名行，筛选变化后需重新共享。','Built-in runs need no setup. External clients can query every anonymous row for one hour. Share again to update filters.')}
      ${active?`<p>${T('当前快照截止','Available until')} ${new Date(status.Expires*1000).toLocaleTimeString()}</p>`:''}
      <div class="runLine">${hasData?button(active?T('更新快照','Update'):T('共享一小时','Share for 1 h'),()=>share(raw),'outline'):''}
      ${active?button(T('撤销共享','Revoke'),()=>share(''),'bare'):''}</div>
      ${path?cli('Codex',`codex mcp add tracefold -- ${quoted} mcp`)+cli('Antigravity CLI',`agy mcp add tracefold ${quoted} mcp`)+cli('MCP JSON',configuration):''}
      ${para('按需在 PowerShell 运行上面的注册命令，或将 JSON 合并到客户端配置。调用 tracefold_diagnose 获取摘要。撤销后新请求无法再读取快照。','Use the PowerShell registration commands or merge the JSON into client settings. Call tracefold_diagnose. Revocation blocks future reads.')}
      </details></section></div>`;
  }
  return {view,check,cancel,clear:()=>{cancel();reports.clear();showSetup=false;status=null;}};
}
