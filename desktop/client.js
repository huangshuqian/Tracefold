'use strict';
window.addEventListener('load',async()=>{
  const host=window.go?.main?.Desktop;
  const bar=$('#native');
  if(!host){
    bar.textContent=T('本机连接不可用，仍可手动导入日志。','Local connection unavailable. You can still import files.');
    return;
  }
  // A WebView may report a different locale than the OS display language.
  if(host.SystemLanguage){
    let language='';
    try{language=await host.SystemLanguage();}catch{}
    en=!/^zh(?:[-_]|$)/i.test(language);
    render();
  }
  const labels={codex:'Codex',archive:'Codex',claude:'Claude Code',desktop:'Claude Desktop',gemini:'Gemini CLI',antigravity:'Antigravity',agy:'Antigravity CLI'};
  let active=[],cache=new Map(),last=null,problem='',busy=false,epoch=0,custom=null;
  const choices=agentChoices(host,()=>active);
  const analysis=analysisPanel(host,choices);
  const optimizer=skillOptimizer(host,choices);
  const welcome=firstRunGuide(host,{labels,onConnect:keys=>sync(keys,null,true),onImport:()=>actions.import()});
  bar.hidden=true;
  const banner=document.createElement('div');
  banner.id='demoBanner';banner.className='demoBanner';banner.hidden=true;
  bar.after(banner);
  const showTime=()=>last?.toLocaleTimeString(en?'en-US':'zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
  function update(){
    const connected=active.length>0;
    const state=problem||(connected?T(`已连接 · ${showTime()} 更新`,`Connected · ${showTime()}`):
      busy?T('读取中…','Reading…'):T('本机统计','Local usage'));
    const switcher=connected?btn('sources',T('切换工具','Switch tools'),'','bare'):'';
    $('#nav').innerHTML=switcher+`<span role="status" class="liveState ${problem?'error':connected?'online':''}">${esc(state)}</span>`+
      btn('more',T('更多','More'),'','outline');
    $('.headline h1').textContent=db===dbSample?T('用量预览','Preview'):T('我的用量','My usage');
    const mainButtons=$('.headline .actions');
    const supportsAnalysis=active.some(k=>['codex','archive','antigravity','agy'].includes(k));
    mainButtons.innerHTML=(supportsAnalysis?btn('analyze',T('查看项目','Projects'),'layers','outline'):
      db!==dbSample?btn('models',T('查看模型','Models'),'layers','outline'):'')+
      (supportsAnalysis?btn('optimize',T('优化 Skill','Improve skill'),'','primary'):
        btn('sources',connected?T('管理工具','Manage tools'):T('连接工具','Connect tools'),'folder','primary'));
    const demo=!connected&&db===dbSample;
    banner.hidden=!demo;
    if(demo)banner.innerHTML=`<div><b>${T('这是示例数据，不是你的用量','Demo data, not your usage')}</b><span>${T('这些数字只用来展示界面。连接本机工具后，这里会换成你自己的统计。','These numbers only show the layout. Connect local tools to see your own usage.')}</span></div>`+
      btn('sources',T('连接本机工具','Connect local tools'),'folder','primary');
  }
  function more(){
    const link=(id,zh,english)=>btn(id,T(zh,english),'','bare');
    const group=(title,links)=>`<h3>${title}</h3><div class="quickLinks">${links}</div>`;
    openBox(T('更多','More'),
      group(T('用量','Usage'),link('models','各模型用量','Model usage')+link('diagnose','AI 用量建议','AI advice')+
        (active.length?link('history','累计用量和额度','All-time usage & quota'):'')+link('quality','核对数据','Data checks'))+
      group(T('数据','Data'),link('sources','管理工具','Manage tools')+link('import','导入日志','Import logs')+
        link('export','导出报告','Export report')+(active.length?link('refreshLogs','立即更新','Refresh now')+link('pauseLogs','停止更新','Stop syncing'):'')+
        (db!==dbSample?link('clearView','清空当前统计','Clear view'):''))+
      group(T('帮助','Help'),link('desktopHelp','使用指南','User guide')+link('switchLanguage','English','中文')));
  }
  function desktopHelp(){
    openBox(T('使用指南','User guide'),
      `<h3>${T('第一次用，跟着三步走','First time? Three steps')}</h3>
      <ol class="helpSteps">
        <li>${T('点「连接工具」，勾选这台电脑上已经用过的工具，再点「开始统计」。只读本机日志，不上传。','Choose Connect tools, tick tools you have used on this PC and start tracking. Logs stay local and are never uploaded.')}</li>
        <li>${T('首页就是总览。点「查看项目」可以看每个项目、每个会话每一步用了多少。','The home page is your overview. Projects shows usage by project, session and step.')}</li>
        <li>${T('点「优化 Skill」选一个 Skill：先看要发的原文和改法，确认后才会备份并修改文件。','Choose Improve skill and pick a skill. Review the text and proposed edits; nothing is backed up or saved until you confirm.')}</li>
      </ol>
      <h3>${T('改完 Skill 之后','After an edit')}</h3>
      ${para('结果页会写出上一版备份保存在哪里，可以复制路径或打开所在文件夹；想撤销就点「查看并恢复上一版」。','The result page shows where the previous version was backed up, with copy and show-in-folder buttons. Review previous version undoes the edit.')}
      ${para('效果对比只看本机日志：按修改时间往前 7 天和往后 7 天统计。改后还没用过时会直接写「还没有改后记录」；前后各达到 3 次读取才会给「可初步参考」，否则只给初步观察。它不是账单或额度。','The comparison uses local logs: 7 days before and 7 days after the edit. Right after editing it says there are no post-edit records yet. Both sides need at least 3 loads for an early signal; otherwise it is a hint only. It is not a bill or quota.')}
      <h3>${T('没找到日志或想手动导入','No logs or manual import')}</h3>
      ${para('先在对应工具里实际用一次，再回「连接工具」重试。Cursor CSV 和 OpenCode JSON 请从「更多 → 导入日志」导入。','Use the tool once, then try Connect tools again. For Cursor CSV and OpenCode JSON use More → Import logs.')}
      ${btn('showWelcome',T('再看一遍新手引导','Show the welcome guide again'),'','outline')}
      ${btn('help',T('了解图表和报告','About charts and reports'),'','outline')}`);
  }
  function disconnect(){
    optimizer.clear();
    analysis.clear();
    epoch++;active=[];cache.clear();last=null;problem='';busy=false;update();
  }
  const selected=()=>[...dialog.querySelectorAll('[name=source]:checked')].map(el=>el.value);
  async function sources(){
    let found;
    try{found=await host.Sources();}catch{problem=T('无法检查日志目录','Could not check log folders');update();return;}
    const options=Object.entries(labels).filter(([key])=>key in found);
    const choice=(key,name,exists,checked)=>`<label><input type="checkbox" name="source" value="${esc(key)}" ${exists?'':'disabled'} ${checked?'checked':''}>
      <b>${esc(name)}</b><span>${exists?T('可连接','Available'):T('未找到','Not found')}</span></label>`;
    openBox(T('连接工具','Connect tools'),`
      ${para('选择要读取的来源。连接后将替换当前结果，每 15 秒检查一次变化。关闭应用后停止读取。','Choose sources to replace this view. Tracefold checks for changes every 15 seconds until you stop syncing or quit.')}
      <div class="sourceList">${options.map(([k,v])=>choice(k,k==='archive'?'Codex · '+T('归档','Archive'):v,found[k],found[k]&&active.includes(k))).join('')}
      <div id="custom">${custom?choice(custom.key,custom.name,true,active.includes(custom.key)):''}</div></div>
      ${btn('customFolder',T('选择其他日志目录','Choose another log folder'),'folder','bare')}
      ${para('Antigravity 两端分别读取本机数据库。Cursor CSV 和 OpenCode JSON 请使用「导入日志」。','Antigravity sources use local databases. Use Import logs for Cursor CSV and OpenCode JSON.')}
      <div id="connection" role="status"></div>
      <div class="line">${btn('close',T('取消','Cancel'),'','outline')}${btn('connectLogs',T('开始统计','Start tracking'),'check','primary')}</div>`);
    const panel=$('#connection');
    actions.customFolder=async()=>{
      try{
        const selection=await host.ChooseFolder();
        if(!selection || !panel.isConnected)return;
        custom=selection;
        $('#custom').innerHTML=choice(custom.key,custom.name,true,true);
      }catch{panel.textContent=T('无法选择目录，请重试。','Could not open the folder picker.');}
    };
  }
  async function sync(keys,panel=null,force=false){
    if(busy)return {ok:false,message:T('正在更新，请稍候再试。','An update is running; try again shortly.')};
    if(!keys.length){const msg=T('请至少选择一个来源。','Select at least one source.');if(panel)panel.textContent=msg;return {ok:false,message:msg};}
    const current=++epoch;
    busy=true;problem='';update();
    const cancelled=()=>epoch!==current || (panel?(!dialog.open || !panel.isConnected):dialog.open);
    const cancelResult=()=>({ok:false,cancelled:true,message:T('已取消。','Cancelled.')});
    const lock=state=>dialog.querySelectorAll('[name=source],[data-act=connectLogs],[data-act=customFolder]').forEach(b=>b.disabled=state);
    if(panel){lock(true);panel.textContent=T('正在查找日志…','Looking for logs…');}
    try{
      const scan=await host.Scan(keys);
      if(cancelled())return cancelResult();
      const files=scan.Files;
      if(!files.length)throw Error('empty');
      if(!panel && !force && !scan.Failed && !db.stats.failed && files.length===cache.size && files.every(f=>cache.get(f.Path)?.version===f.Version)){
        last=new Date();return {ok:true,unchanged:true,tools:active.length};
      }
      const pending=new Map();
      let failed=scan.Failed;
      for(const [i,f] of files.entries()){
        if(cancelled())return cancelResult();
        const hit=cache.get(f.Path);
        if(!panel && !force && hit?.version===f.Version)pending.set(f.Path,hit);
        else {
          if(panel)panel.textContent=T(`读取 ${i+1} / ${files.length}`,`Reading ${i+1} / ${files.length}`);
          try{pending.set(f.Path,{version:f.Version,text:await host.Usage(f.Token)});}
          catch{failed++;}
        }
      }
      if(cancelled())return cancelResult();
      const collector=Trace.collector();
      let n=0;
      for(const [path,file] of pending){
        // The native reader projects Gemini JSON documents into one usage row per line.
        const feed=collector.file(path.replace(/\.json$/i,'.jsonl'));
        for(const line of file.text.split('\n')){
          feed(line);
          if(++n%3000===0){
            await new Promise(resolve=>setTimeout(resolve,0));
            if(cancelled())return cancelResult();
          }
        }
      }
      if(cancelled())return cancelResult();
      const next=collector.finish();
      if(!next.data.length)throw Error('empty');
      if(failed && !panel)throw Error('partial');
      next.stats.failed=failed;
      next.stats.files+=failed;
      if(panel){
        if(keys.join()!==active.join())analysis.clear();
        tool=model=query='';sort='total';span=14;metric=0;end=next.last;
        dialog.close();
      }else{
        if(end===db.last)end=next.last;
        if(!next.tools.includes(tool))tool='';
        if(!(tool?next.modelsByTool[tool]:next.models).includes(model))model='';
      }
      page=0;db=next;cache=pending;active=keys;last=new Date();
      if(failed)problem=T('部分文件未读入，请检查数据核对。','Partial import. Review Data checks.');
      render();
      return {ok:true,tools:keys.length,partial:!!failed};
    }catch(e){
      if(cancelled())return cancelResult();
      const msg=e.message==='empty'?T('未找到可统计的记录，已保留原结果。','No usable logs. Previous results kept.'):
        e.message==='partial'?T('部分文件未读入，请检查数据核对。','Partial import. Review Data checks.'):
        T('读取未完成，已保留原结果。请检查目录权限。','Read incomplete. Previous results kept. Check permissions.');
      if(panel)panel.textContent=msg;else problem=msg;
      return {ok:false,message:msg};
    }finally{
      if(epoch===current){busy=false;if(panel?.isConnected)lock(false);update();}
    }
  }
  function history(){
    const groups=db.tools.map(name=>{
      const rows=db.data.filter(r=>r.tool===name);
      let first=Infinity,last=-Infinity,total=0,duplicates=0,compressed=0,checks=0;
      for(const r of rows){
        first=Math.min(first,r.d);last=Math.max(last,r.d);
        total+=Trace.value(r.a,0);duplicates+=r.copies-1;
        if(r.checkpoint){compressed+=Trace.value(r.a,0);checks++;}
      }
      return {name,first,last,total,duplicates,compressed,checks,calls:rows.length};
    });
    const agy=active.some(k=>k==='agy'||k==='antigravity');
    const headers=[T('工具 / 日期 (UTC)','Tool / Dates (UTC)'),T('调用','Calls'),T('已去重行数','Rows merged'),T('其中压缩 Token','Checkpoint tokens'),T('累计 Token','Total tokens')];
    openBox(T('累计用量','All-time usage'),`
      ${para('按已读入的全部记录统计，包含缓存。点击工具名查看它最后有记录的 14 天。','Includes all loaded records and cache tokens. Select a tool to see the 14 days ending on its last record.')}
      ${db.stats.failed?para('部分文件读取失败，合计可能偏低。','Some files could not be read. Totals may be low.'):''}
      <div class="scroll"><table class="models"><thead><tr>${headers.map(s=>`<th>${s}</th>`).join('')}</tr></thead>
      <tbody>${groups.map((g,i)=>`<tr><td><button type="button" class="bare" data-history="${i}">${esc(g.name)}</button>
        <small>${Trace.date(g.first)} – ${Trace.date(g.last)}</small></td>
        <td>${num(g.calls)}</td><td>${num(g.duplicates)}</td><td>${g.checks?num(g.compressed)+`<small>${num(g.checks)} ${T('次','calls')}</small>`:'—'}</td><td><b>${num(g.total)}</b></td></tr>`).join('')}</tbody></table></div>
      ${agy?para('Antigravity 桌面版和 CLI 各自按响应 ID 去重。上下文压缩计入合计，思考 Token 已包含在输出中。用量不能直接换算成账号额度。','Antigravity and its CLI deduplicate by response ID within each source. Totals include checkpoints. Output includes thinking. Token counts do not measure account quota.')+
        btn('limits',T('联网查 Antigravity 额度','Check Antigravity quota online'),'','outline')+
        `<div id="limits" role="status">${para('点击后调用本机已登录的 agy usage --json 查询当前 CLI 账号，不发送日志。','Uses the signed-in CLI account via agy usage --json on request. No logs are sent.')}</div>`:''}`,true);
    dialog.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>{
      const g=groups[+b.dataset.history];
      tool=g.name;end=g.last;span=14;metric=page=0;model=query='';dialog.close();render();
    });
  }
  async function limits(){
    const box=$('#limits'),button=dialog.querySelector('[data-act=limits]');
    button.disabled=true;
    box.textContent=T('正在查询当前 CLI 账号…','Checking current CLI account…');
    try{
      const rows=await host.AntigravityLimits();
      const windowLabel=w=>w==='weekly'?T('每周','Weekly'):w==='5h'?T('5 小时','5 hours'):esc(w);
      box.innerHTML=kv(rows.map(r=>{
        const date=Date.parse(r.Reset);
        const when=Number.isFinite(date)?T(' · 重置于 ',' · Resets ')+new Date(date).toLocaleString(en?'en-US':'zh-CN'):'';
        return [esc(r.Group)+' · '+windowLabel(r.Window),r.Disabled?T('未启用','Disabled'):T('剩余 ','Remaining ')+pct(r.Remaining,1)+when];
      }))+para('当前 CLI 账号的额度，重置时间按本机时区显示。','Current CLI account. Reset times use your local time zone.');
    }catch{box.textContent=T('查询失败，请检查网络、agy 安装位置和登录状态。','Could not check quota. Verify your connection, agy installation and sign-in.');}
    finally{button.disabled=false;}
  }
  async function save(csv,body){
    const box=dialog.querySelector('.body');
    try{
      if(!await host.SaveReport(csv,body))return;
      if(box.isConnected)dialog.close();
    }catch{
      if(box.isConnected&&!box.querySelector('.error'))box.insertAdjacentHTML('beforeend',`<p role="alert" class="error">${T('请检查保存位置和文件扩展名后重试。','Check the location and extension, then try saving again.')}</p>`);
    }
  }
  Object.assign(actions,{sources,more,desktopHelp,optimize:optimizer.open,history,limits,analyze:analysis.open,diagnose:analysis.diagnose,connectLogs:()=>sync(selected(),$('#connection')),
    switchLanguage:()=>{dialog.close();actions.lang();},clearView:()=>{dialog.close();actions.reset();},
    refreshLogs:()=>{dialog.close();sync(active,null,true);},pauseLogs:()=>{dialog.close();disconnect();},
    showWelcome:()=>{dialog.close();welcome.start(true);}});
  desktopClient={update,disconnect,save};
  update();
  welcome.start();
  setInterval(()=>{if(active.length && !dialog.open && !document.querySelector('dialog[open]') && document.activeElement?.id!=='search')sync(active);},15000);
});
