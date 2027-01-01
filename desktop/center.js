'use strict';
function diagnosisCenter({host,choices,button,advice,projectName,openSkill,openProject,optimizeSkill,refresh}){
  let status=null,running=null,error='',reports=new Map(),sharing=false,showSetup=false,optionalOpen=false;
  const name=key=>key==='codex'?'Codex':key==='claude'?'Claude Code':'Antigravity';
  const check=async()=>{
    try{status=await host.DiagnosticStatus();}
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
  async function run(key,raw,identities,range,prompt){
    if(running)return;
    const model=choices.modelValue(key);
    const job={key,raw,model};
    error='';running=job;refresh();
    try{
      const response=await host.Diagnose(key,raw,en,prompt,model);
      if(job!==running)return;
      reports.set(key,{raw,response,identities,range,model});
    }catch(e){
      if(job!==running)return;
      optionalOpen=true;
      error=/antigravity_not_running/.test(String(e))?T('未找到正在运行的 Antigravity。请先打开并登录 Antigravity 客户端，再重试。','Antigravity is not running. Open and sign in to Antigravity, then try again.'):
        /antigravity_too_long/.test(String(e))?T('这次的数据太长，Antigravity 一次放不下，请缩小日期范围或改用其他 AI。','This snapshot is too long for one Antigravity message. Narrow the date range or choose another AI.'):
        /agent_model/.test(String(e))?T('所选模型不可用，请换一个模型或选择「跟随默认」。','That model is not available. Choose another model or Use default.'):
        /quota|rate_limit|rate limit|credit balance/.test(String(e))?T('账号额度不足或被限流。','Quota or rate limit reached.'):
        /login|auth|401|sign in/.test(String(e))?T('所选 Agent 未登录或登录已过期。请先登录它，或换一个已登录的 Agent。','The selected agent is not signed in or its session expired. Sign in first or choose another agent.'):
        /no_mcp|agent_mcp|untrusted/.test(String(e))?T('未确认 MCP 读取。请检查 Agent 的工作区信任与 MCP 权限。','No MCP read confirmed. Check workspace trust and tool permissions.'):
        /timed_out|timeout/.test(String(e))?T('已停止或超时。','Cancelled or timed out.'):
        T('未获得可用报告，请检查 Agent 的登录状态、版本与网络。','No usable report. Check the agent sign-in, version and network.');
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
    const improveRow=text=>{
      if(!optimizeSkill)return '';
      const seen=new Set(),items=[];
      for(const id of text.match(/\bS\d{2,5}\b/g)||[]){
        if(seen.has(id))continue;
        seen.add(id);
        const index=Number(id.slice(1))-1;
        const item=skills[index];
        if(item&&data.Skills[index]?.ID===id)items.push(item);
      }
      if(!items.length)return '';
      return `<div class="aiOptimize">${items.map(item=>button(`${T('去优化这个 Skill','Improve this skill')} · ${esc(item.name)}`,()=>optimizeSkill(item),'outline')).join('')}</div>`;
    };
    const agents=[['codex',status.Codex],['claude',status.Claude],['antigravity',status.Antigravity]];
    const anyCLI=agents.some(a=>a[1]);
    const active=status.Expires*1000>Date.now();
    const path=status.Executable||'';
    const quoted="'"+path.replaceAll("'","''")+"'";
    const configuration=JSON.stringify({mcpServers:{tracefold:{command:path,args:['mcp']}}},null,2);
    const hasData=data.Totals.Steps>0;
    const options=choices.cliOptions(status)||`<option disabled>${T('未检测到可用 AI','No AI detected')}</option>`;
    const reportsHTML=[...reports].map(([key,r])=>{
      const usedModel=r.model?choices.modelLabel(key,r.model):'';
      if(r.raw!==raw||JSON.stringify(r.identities)!==JSON.stringify(identities)){
        const prior=r.response.replace(/\b[SP]\d{2,5}\b/g,id=>r.identities[id]?id+' '+r.identities[id]:id);
        return `<details class="aiReport"><summary>${T('AI 建议','AI advice')} · ${name(key)}${usedModel?' · '+esc(usedModel):''} · ${T('上次快照','Previous snapshot')} · ${esc(r.range)}</summary><div>${esc(prior)}</div></details>`;
      }
      const via=key==='antigravity'?T('已通过 Antigravity 完成对话','Answered in Antigravity'):T('已读取匿名快照','Read anonymous snapshot');
      return `<section class="aiReport"><h3>${T('AI 建议','AI advice')} · ${name(key)}${usedModel?' · '+esc(usedModel):''}<small>${via}${T(' · 点击编号核对本地依据',' · Click IDs to verify locally')}</small></h3><div>${cite(r.response)}</div>${improveRow(r.response)}</section>`;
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
      </section><section class="diagRun aiOptionalWrap">
      <details id="aiOptional" class="aiOptional" ${optionalOpen?'open':''}>
        <summary><b>${T('可选：让 AI 再复核一遍（会消耗账号额度）','Optional: ask an AI for a second review (uses quota)')}</b>
          <span>${T('不是必做。展开可选 Codex、Claude Code 或 Antigravity，生成 2–3 条带编号和数字的 AI 建议。','Not required. Expand to use Codex, Claude Code or Antigravity for 2–3 AI suggestions citing IDs and numbers.')}</span></summary>
        <div class="aiBody">
          <div class="aiExplain">
            <p><b>${T('和左边的区别','How it differs from the left')}</b>：${T('左边是本地规则，只检查固定的几类问题：重复读取、闲置 Skill、正文过长、加载后输入变多。','The left side is rule-based and checks fixed patterns: repeated reads, idle skills, oversized bodies and input increases after loads.')}</p>
            <p>${T('这里让 AI 结合同一份匿名统计，给出 2–3 条带编号、具体数字和复测指标的建议。只生成文字建议，不改任何文件，也不发送名称、路径、对话或 Skill 原文。','This asks an AI to review the same anonymous metrics and return 2–3 suggestions with IDs, actual numbers and a validation metric. It only writes text advice, never edits files, and never sends names, paths, conversations or skill text.')}</p>
            <p class="aiSupport">${T('Codex 和 Claude Code 通过已登录的 CLI 运行；Antigravity 通过本机 Antigravity 发起一次对话，使用 Antigravity 的额度（不是 Antigravity CLI 的额度），并可能留在 Antigravity 历史记录中。','Codex and Claude Code run through their signed-in CLIs; Antigravity starts a conversation in your local Antigravity app, uses Antigravity quota (not Antigravity CLI quota), and may appear in its history.')}</p>
            <p class="aiSupport">${T('当前支持：Codex CLI、Claude Code、Antigravity。其他 AI 请用下面的「复制给其他 AI」。','Currently supports Codex CLI, Claude Code and Antigravity. For any other AI, use “Copy for another AI” below.')}</p>
          </div>
          ${running?`<div class="aiRunning" role="status">${esc(name(running.key))}${running.model?' · '+esc(choices.modelLabel(running.key,running.model)):''} ${running.key==='antigravity'?T('正在分析，关闭窗口会停止等待（Antigravity 对话可能继续）。','is analyzing. Closing stops waiting (the Antigravity conversation may continue).'):T('正在分析，关闭窗口会取消…','is analyzing. Closing cancels…')}</div>${button(T('取消分析','Cancel'),()=>{cancel();refresh();},'outline')}`:
          `<div class="runLine"><select id="diagAgent" aria-label="${T('用哪个 AI 分析','Which AI to use')}">${options}</select></div>
          ${anyCLI?`<div class="runLine modelRow">${choices.modelPicker('diagModel',choices.cli.selected)}<small class="modelHint">${T('不选则跟随各工具当前默认模型；只影响这次分析。','Leave on default to use each tool’s current model; applies to this review only.')}</small></div>`:''}
          ${hasData&&anyCLI?`<div class="runLine">${button(T('生成 AI 建议','Generate AI advice'),()=>{choices.cli.selected=$('#diagAgent').value;run(choices.cli.selected,raw,identities,from+' – '+to,prompt);},'primary')}</div>`:''}
          ${!anyCLI?`<p class="aiSupport">${T('未检测到 Codex、Claude Code 或 Antigravity。可以改用下面的「复制给其他 AI」。','No Codex, Claude Code or Antigravity found. Use “Copy for another AI” below instead.')}</p>`:''}`}
          ${hasData?button(T('复制给其他 AI','Copy for another AI'),()=>copy(prompt),'outline copyDiag')+`<p class="aiFine">${T('复制脱敏提示词和匿名统计，可粘贴给任何 AI；不会调用本机 Agent。','Copies the redacted prompt and anonymous metrics for any AI. Does not run a local agent.')}</p>`:para('没有可分析的调用，请调整筛选。','Adjust filters to include calls.')}
          <div id="diagStatus" role="status">${esc(error)}</div><textarea id="copyFallback" hidden readonly></textarea>
          <details class="aiPreview"><summary>${T('先看要发送的匿名数据','Preview anonymous data to be sent')}</summary><pre>${esc(prompt)}</pre></details>
          <details class="aiExternal" ${showSetup?'open':''}><summary>${T('高级：让其他 MCP 客户端读取（1 小时）','Advanced: share with another MCP client (1 hour)')}${active?T(' · 共享中',' · Shared'):''}</summary>
          ${para('内置 AI 复核不需要这一步。外部 MCP 客户端使用独立快照，可在 1 小时内查询全部匿名行，筛选变化后需重新共享。','Not needed for the built-in AI review. External MCP clients use a separate snapshot covering all anonymous rows for one hour; re-share after changing filters.')}
          ${active?`<p>${T('当前快照截止','Available until')} ${new Date(status.Expires*1000).toLocaleTimeString()}</p>`:''}
          <div class="runLine">${hasData?button(active?T('更新快照','Update'):T('共享一小时','Share for 1 h'),()=>share(raw),'outline'):''}
          ${active?button(T('撤销共享','Revoke'),()=>share(''),'bare'):''}</div>
          ${path?cli('Codex',`codex mcp add tracefold -- ${quoted} mcp`)+cli('Claude Code',`claude mcp add tracefold -- ${quoted} mcp`)+cli('Antigravity CLI',`agy mcp add tracefold ${quoted} mcp`)+cli('MCP JSON',configuration):''}
          ${para('按需在 PowerShell 运行上面的注册命令，或将 JSON 合并到客户端配置。调用 tracefold_diagnose 获取摘要。撤销后新请求无法再读取快照。','Use the PowerShell registration commands or merge the JSON into client settings. Call tracefold_diagnose. Revocation blocks future reads.')}
          </details>
        </div>
      </details>
      </section></div>`;
  }
  return {view,check,cancel,setOptional:open=>{optionalOpen=!!open;},clear:()=>{cancel();reports.clear();showSetup=false;optionalOpen=false;status=null;error='';}};
}
