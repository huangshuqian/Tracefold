'use strict';
// First-run welcome guide. It lives in its own dialog so the regular modal
// stays free for connect/import dialogs. Completion is stored by the host.
function firstRunGuide(host,options){
  let dialog=document.getElementById('welcome');
  if(!dialog){
    dialog=document.createElement('dialog');
    dialog.id='welcome';
    dialog.className='welcome';
    document.body.append(dialog);
  }
  let step=0,found=null,picked=new Set(),result=null,busy=false,error='';
  const esc2=esc;
  dialog.addEventListener('cancel',e=>{e.preventDefault();closeGuide();});
  async function closeGuide(){
    if(busy)return;
    if(dialog.open)dialog.close();
    try{await host.CompleteOnboarding();}catch{}
  }
  async function scan(){
    try{found=await host.Sources()||{};}catch{found={};}
    picked=new Set(Object.entries(options.labels).filter(([key])=>found[key]).map(([key])=>key));
  }
  async function start(force=false){
    let state={Done:false};
    try{state=await host.Onboarding()||state;}catch{}
    if(state.Done&&!force)return;
    step=0;result=null;error='';busy=false;
    await scan();
    paint();
    if(!dialog.open)dialog.showModal();
    focusPrimary();
  }
  function focusPrimary(){
    const first=dialog.querySelector('[data-welcome=connect],[data-welcome=next],[data-welcome=finish]');
    if(first)first.focus();
  }
  function dots(){
    return `<div class="welcomeDots" aria-hidden="true">${[0,1,2].map(i=>`<i class="${i<=step?'on':''}"></i>`).join('')}</div>`;
  }
  function welcome(){
    return `${dots()}<div class="welcomeStep">${T('第 1 / 3 步','Step 1 of 3')}</div>
      <h2>${T('欢迎使用 Tracefold','Welcome to Tracefold')}</h2>
      <p>${T('它读取这台电脑上 AI 编程工具留下的日志，帮你看清 Token 花在哪、哪些 Skill 被反复读取、哪些改动能省用量。','Tracefold reads local logs from your AI coding tools to show where tokens go, which skills get read repeatedly and which edits may help.')}</p>
      <ul class="welcomeList">
        <li>${T('全部在本机处理，不上传日志','Everything stays on this PC; logs are not uploaded')}</li>
        <li>${T('不用注册，也不用填写 API Key','No account or API key needed')}</li>
        <li>${T('修改 Skill 前一定先备份，随时可以恢复','A skill is always backed up before an edit and can be restored')}</li>
      </ul>
      <p class="welcomeNote">${T('接下来用 30 秒把本机日志接进来，就能看到你自己的数据。','Next, spend about 30 seconds connecting your local logs to see your own data.')}</p>
      <div class="welcomeNav"><span class="spacer"></span><button type="button" class="bare" data-welcome="skip">${T('跳过，我自己看看','Skip for now')}</button><button type="button" class="primary" data-welcome="next">${T('下一步','Next')}</button></div>`;
  }
  function sources(){
    const entries=Object.entries(options.labels).filter(([key])=>found&&found[key]);
    if(!entries.length){
      return `${dots()}<div class="welcomeStep">${T('第 2 / 3 步','Step 2 of 3')}</div>
        <h2>${T('还没有找到本机日志','No local logs found yet')}</h2>
        <p>${T('先用一次 Codex、Claude Code、Gemini CLI 或 Antigravity，再回来连接；也可以直接导入日志文件。','Use Codex, Claude Code, Gemini CLI or Antigravity once, then come back to connect. You can also import log files directly.')}</p>
        <div class="welcomeNav"><button type="button" class="outline" data-welcome="prev">${T('上一步','Back')}</button><span class="spacer"></span><button type="button" class="bare" data-welcome="import">${T('手动导入日志','Import logs')}</button><button type="button" class="primary" data-welcome="finish">${T('完成','Done')}</button></div>`;
    }
    return `${dots()}<div class="welcomeStep">${T('第 2 / 3 步','Step 2 of 3')}</div>
      <h2>${T('先把本机日志接进来','Connect your local logs')}</h2>
      <p>${T('找到了下面的工具。勾选想读取的，Tracefold 只在本机分析它们的日志，不会上传。','These tools were found. Tick the ones to read; their logs are analysed on this PC and never uploaded.')}</p>
      <div class="welcomeSources">${entries.map(([key,name])=>`<label class="welcomeSource"><input type="checkbox" name="ws" value="${esc2(key)}" ${picked.has(key)?'checked':''}><b>${esc2(key==='archive'?name+' · '+T('归档','Archive'):name)}</b><span>${T('已找到','Found')}</span></label>`).join('')}</div>
      <p class="welcomeNote">${T('连接后会显示你自己的用量，并每 15 秒更新。以后可在顶部「切换工具」里修改。','Your own usage appears after connecting and refreshes every 15 seconds. You can change sources later from Switch tools.')}</p>
      ${error?`<p class="welcomeError" role="alert">${esc2(error)}</p>`:''}
      ${busy?`<p class="welcomeNote" role="status">${T('正在读取本机日志…','Reading local logs…')}</p>`:''}
      <div class="welcomeNav"><button type="button" class="outline" data-welcome="prev" ${busy?'disabled':''}>${T('上一步','Back')}</button><span class="spacer"></span><button type="button" class="primary" data-welcome="connect" ${busy||!picked.size?'disabled':''}>${T('开始统计','Start tracking')}</button></div>`;
  }
  function done(){
    return `${dots()}<div class="welcomeStep">${T('第 3 / 3 步','Step 3 of 3')}</div>
      <h2>${T('可以开始用了','You are all set')}</h2>
      <p>${T('已经连上本机日志，首页现在显示的就是你自己的真实用量。接下来可以：','Your local logs are connected. The home page now shows your real usage. From here you can:')}</p>
      <div class="welcomeCards">
        <div class="welcomeCard"><b>${T('查看项目','Projects')}</b><span>${T('看每个项目、每个会话、每一步分别用了多少。','See usage for each project, session and step.')}</span></div>
        <div class="welcomeCard"><b>${T('优化 Skill','Improve skill')}</b><span>${T('找出被重复读取的 Skill，审阅后备份并修改，再对比改前改后。','Find repeatedly loaded skills, review edits, and compare before and after.')}</span></div>
        <div class="welcomeCard"><b>${T('不知道选哪个','Not sure where to start')}</b><span>${T('打开「更多 → AI 用量建议」，让本机规则或你选择的 Agent 给建议。','Open More → AI advice for suggestions.')}</span></div>
      </div>
      <div class="welcomeNav"><span class="spacer"></span><button type="button" class="primary" data-welcome="finish">${T('开始使用','Get started')}</button></div>`;
  }
  function paint(){
    dialog.innerHTML=`<div class="welcomeBox">${step===0?welcome():step===1?sources():done()}</div>`;
    dialog.querySelectorAll('[data-welcome]').forEach(b=>b.onclick=()=>event(b.dataset.welcome));
    dialog.querySelectorAll('[name=ws]').forEach(c=>c.onchange=()=>{
      if(c.checked)picked.add(c.value);else picked.delete(c.value);
      const go=dialog.querySelector('[data-welcome=connect]');
      if(go)go.disabled=!picked.size;
    });
  }
  async function event(action){
    if(busy)return;
    if(action==='skip'){await closeGuide();return;}
    if(action==='next'){step=1;error='';paint();focusPrimary();return;}
    if(action==='prev'){step=Math.max(0,step-1);error='';paint();focusPrimary();return;}
    if(action==='finish'||action==='import'){
      await closeGuide();
      if(action==='import')options.onImport();
      return;
    }
    if(action==='connect'){
      busy=true;error='';paint();
      let res;
      try{res=await options.onConnect([...picked]);}catch{res={ok:false};}
      busy=false;
      if(res&&res.ok){result=res;step=2;paint();focusPrimary();}
      else{error=(res&&res.message)||T('没有读入记录。请确认对应工具已经用过，或稍后重试。','Nothing was read. Make sure the tool has been used, or try again.');paint();focusPrimary();}
    }
  }
  return {start};
}
