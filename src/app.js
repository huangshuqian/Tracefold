'use strict';
const $=s=>document.querySelector(s);
const dbSample=Trace.demo();
let db=dbSample, en=!/^zh/i.test(globalThis.navigator?.language || 'en'), end=db.last, span=14, metric=0, tool='', model='', query='', sort='total', page=0, now,prev;
const main=$('#app'), dialog=$('#modal');
let desktopClient;
const T=(zh,eng)=> en?eng:zh;
const esc=s=>String(s).replace(/[&<>'"]/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[k]));
const shorten=(s,n=10)=>s.length>n?s.slice(0,n)+'…':s;
const num=v=>v.toLocaleString('en-US');
const compact=v=>{
  if(Math.abs(v)<1000) return num(v);
  const j=Math.min(4,Math.floor(Math.log10(Math.abs(v))/3));
  return +(v/1000**j).toFixed(1)+' KMBT'[j];
};
const pct=(a,b)=> b?(a*100/b).toFixed(1)+'%':'—';
const signed=v=>(v>0?'+':v<0?'−':'')+compact(Math.abs(v));
const iso=Trace.date;
const formatDate=d=>iso(d).slice(5).replace('-','/');
const dates=t=>iso(t.start)+' – '+iso(t.end);
const keyNames=()=>[T('全部 Token','All tokens'),T('普通输入','Uncached input'),T('输出','Output'),T('缓存写入','Cache writes'),T('缓存读取','Cache reads')];
const parent=()=>T('主会话','Main'), sub=()=>T('子代理','Subagents');
const pretty=m=>m.replace(/^claude-(sonnet|haiku|opus|fable)-(\d+)-(\d+)(-\d{8})?$/i,(_,n,a,b)=>n[0].toUpperCase()+n.slice(1)+' '+a+'.'+b);
const icons={
 shield:'M12 2 4 5v6q0 7 8 11 8-4 8-11V5L12 2Zm-3.5 10 2.3 2.3 4.8-5',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3h.01',
 down:'m6 9 6 6 6-6', right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',
 upload:'M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5',
 download:'M12 3v12l5-5m-5 5-5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
 calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm2-3v5m10-5v5M3 10h18',
 box:'m12 2 9 5v10l-9 5-9-5V7Zm0 20V12L3 7m9 5 9-5M7.5 4.5l9 5',
 layers:'m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0m-10 5v-6m0-4h.01',
 check:'M21 12a9 9 0 1 1-9-9q2 0 4 1M8 11l4 4 9-10',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
 close:'m6 6 12 12M6 18 18 6',
 folder:'M2 7q0-2 2-2h5l2 2h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM2 10h20',
 file:'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6m-6 4h6',
 tip:'M9 18c0-3-4-3-4-9a7 7 0 1 1 14 0c0 6-4 6-4 9ZM10 21h4',
 sort:'M7 4v16m-4-4 4 4 4-4m6-12v16m-4-12 4-4 4 4',
 up:'m6 16 11-11M7 5h10v10',fall:'m6 6 11 11M7 17h10V7',
 flask:'M9 3h6m-5 0v7L4 19q-1 2 1 2h14q2 0 1-2l-6-9V3M8 14h8',
 globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c-6 4-6 16 0 20 6-4 6-16 0-20'
};
const icon=(i,size=17)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[i]}"/></svg>`;
const btn=(act,label,i='',cls='',hint='')=>`<button type="button" class="${cls}" data-act="${act}" ${hint?`aria-label="${esc(hint)}" title="${esc(hint)}"`:''}>${i?icon(i):''}${label}</button>`;
const sel=(key,i,vals,current,title)=>`<label class="select">${icon(i)}<span>${esc(vals.find(v=>v[0]===current)?.[1])}</span>${icon('down',14)}<select id="${key}" aria-label="${title}">${vals.map(([v,t])=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
const dot=type=>`<i class="dot ${type}"></i>`;
const delta=(a,b)=>b?`<span class="delta ${a>b?'up':a<b?'fall':''}">${a===b?'':icon(a>b?'up':'fall',14)}${pct(Math.abs(a-b),b)}</span>`:'<span>—</span>';
const countSessions=()=>now.sessions.length;
const warnings=()=>['invalid','missing','weak','conflicts','orphan','failed'].some(k=>db.stats[k]);
function chart(){
  const n=now.days.length;
  const maximum=Math.max(1,...[...now.days,...prev.days].map(t=>t.main+t.sub));
  const factor=10**Math.floor(Math.log10(maximum/4));
  const step=Math.max(1,Math.ceil(maximum/4/factor)*factor),max=step*4;
  const byY=v=>100-100*v/max;
  const line=prev.days.map((d,i)=>`${(i+.5)*100/n},${byY(d.main+d.sub)}`).join(' ');
  return `<div class="plot" style="--n:${n}">
    ${[0,1,2,3,4].map(i=>`<div class="gridline" style="bottom:${25*i}%"><span>${compact(step*i)}</span></div>`).join('')}
    ${now.days.map((d,i)=>{
      const b=prev.days[i],v=d.main+d.sub;
      return `<button class="bar" data-day="${i}" aria-label="${iso(d.d)} · ${num(v)}" style="left:${100*i/n}%">
      <span class="stack" style="height:${100*v/max}%"><i style="height:${v?d.sub*100/v:0}%"></i></span>
      <span class="axis ${n>14&&i%3?'skip':''} ${n>7&&i%2?'odd':''}">${formatDate(d.d)}</span>
      <span class="tip" style="--tip:${i<n*.28?'0%':i>=n*.72?'-100%':'-50%'}"><b>${iso(d.d)} · ${num(v)}</b><span>${sub()}　${num(d.sub)}</span><span>${parent()}　${num(d.main)}</span><span>${formatDate(b.d)}　${num(b.main+b.sub)}</span></span>
      </button>`;
    }).join('')}
    ${prev.calls?`<svg class="compare" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${n===1?'0,'+byY(prev.total)+' 100,'+byY(prev.total):line}" vector-effect="non-scaling-stroke"/></svg>`:''}
  </div>`;
}
function sourceRow(type){
  const v=now[type],label=type==='main'?parent():sub();
  return `<div class="sourceRow">${dot(type)}<span>${label}</span><b title="${num(v)}">${compact(v)}</b>${delta(v,prev[type])}</div>`;
}
function insight(){
  if(!now.calls) return T('这段时间没有匹配记录。请调整日期或模型。','No matching calls. Change the dates or model.');
  if(!now.total) return T('所选指标为零，可切换到全部 Token 检查。','This metric is zero. Try all tokens.');
  const first=now.sessions[0], top=pct(first.total,now.total);
  const focus=T(`会话 <strong>${esc(shorten(first.project,32))}</strong> 占本期用量的 ${top}。`,`<strong>${esc(shorten(first.project,32))}</strong> accounts for ${top} of this period.`);
  if(!prev.calls) return focus+T(' 上期没有匹配记录，暂不计算变化。',' No matching records in the prior period.');
  const a=now.sub-prev.sub,b=now.main-prev.main;
  const diff=T(`子代理 ${signed(a)}，主会话 ${signed(b)}。`,`Subagents ${signed(a)}, main ${signed(b)}. `);
  return diff+focus;
}
function render(){
  ({now,prev}=Trace.compare(db,end,span,metric,model,tool));
  document.documentElement.lang=en?'en':'zh-CN';
  $('#nav').innerHTML=`<span class="privacy">${icon('shield')}${T('仅在本地处理','Local only')}</span>${btn('help',T('使用指南','Guide'),'help','bare')}${btn('lang',T('EN','中文'),'globe','bare')}`;
  const demo=db===dbSample;
  const pc=now.total?now.sub/now.total*100:0;
  main.innerHTML=`
    <div class="line headline"><div class="line"><h1>${T('用量复盘','Usage review')}</h1>${demo?`<span class="sample">${icon('flask',14)}${T('示例数据','Demo')}</span>`:btn('reset',T('清除数据','Clear data'),'close','bare')}</div>
    <div class="line actions">${btn('models',T('模型用量','Model usage'),'layers','outline')}${btn('export',T('导出报告','Export'),'download','outline')}${btn('import',T('导入日志','Import logs'),'upload','primary')}</div></div>
    <div class="line tools"><div class="line filters">
      ${btn('range',`${formatDate(now.start)} – ${formatDate(now.end)} ${icon('down',14)}`,'calendar','outline',dates(now)+' UTC')}
      ${sel('tool','folder',[['',T('全部工具','All tools')],...db.tools.map(t=>[t,t])],tool,T('工具','Tool'))}
      ${sel('model','box',[['',demo?T('示例模型','Demo models'):T('全部模型','All models')],...(tool?db.modelsByTool[tool]:db.models).map(m=>[m,pretty(m)])],model,T('模型','Model'))}
      ${sel('metric','layers',keyNames().map((v,i)=>[i,v]),metric,T('指标','Metric'))}
    </div>${btn('quality',T(`${num(now.calls)} 次调用，合并 ${num(now.duplicates)} 条重复记录`,`${num(now.calls)} calls, ${num(now.duplicates)} duplicate rows merged`)+icon('info',15),warnings()?'info':'check','bare quality '+(warnings()?'warn':''))}</div>
    <div class="panels">
      <section class="panel trend">
        <div class="line"><h2>${T('用量趋势','Usage trend')}</h2><div class="line legend">${dot('sub')}${sub()}${dot('main')}${parent()}${prev.calls?`<i class="dash"></i>${T('上期','Prior')}`:''}</div></div>
        <div class="number" title="${num(now.total)}"><strong>${compact(now.total)}</strong>${prev.total?delta(now.total,prev.total)+`<span>${T('较上期','vs prior')}</span>`:`<span>${T('上期无可比用量','No prior usage')}</span>`}</div>
        ${chart()}
      </section>
      <section class="panel share">
        <div class="line"><h2>${T('用量构成','Breakdown')}</h2>${btn('quality','','info','bare',T('统计口径','Counting rules'))}</div>
        <div class="donut"><svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="51" stroke="${now.total?'var(--mint)':'#e5e8ef'}"/>
        ${pc?`<circle cx="60" cy="60" r="51" stroke="var(--violet)" pathLength="100" stroke-dasharray="${pc} 100" transform="rotate(-90 60 60)"/>`:''}
        ${pc>1&&pc<99?`<path d="M60 0v22M60 0v22" stroke="white" stroke-width="2"/><path d="M60 0v22" stroke="white" stroke-width="2" transform="rotate(${pc*3.6} 60 60)"/>`:''}</svg>
        <strong>${pct(now.sub,now.total)}</strong><span>${T('子代理占比','Subagent share')}</span></div>
        <div class="sources">${sourceRow('sub')}${sourceRow('main')}</div>
      </section>
    </div>
    <aside>${icon('tip',19)}<span>${insight()}</span>${now.calls?btn('top',T('查看会话','Inspect')+icon('right',15),'','bare'):''}</aside>
    <section class="panel table"><div class="line tableTools"><div class="line"><h2>${T('会话明细','Sessions')}</h2><span class="count">${countSessions()}</span></div>
      <div class="line"><label class="search">${icon('search',16)}<input id="search" type="search" placeholder="${T('搜索项目或会话 ID','Search project or ID')}" aria-label="${T('搜索项目或会话','Search sessions')}" value="${esc(query)}"></label>
      ${sel('sort','sort',[['total',T('用量最高','Most tokens')],['sub',T('子代理用量','Subagent use')],['growth',T('子代理增量','Subagent growth')],['count',T('子代理数量','Most agents')],['calls',T('调用最多','Most calls')],['last',T('最近活跃','Most recent')]],sort,T('排序','Sort'))}</div>
    </div><div id="rows"></div></section>
    <footer>${T('日期按 UTC 统计。本地 Token 计数无法还原订阅额度或账单。','UTC dates. Local token counts cannot establish quota or charges.')} ${btn('range',dates(now),'','bare')}</footer>`;
  rows();
  desktopClient?.update();
}
function rows(){
  const list=now.sessions.map((s,i)=>({...s,index:i})).filter(s=>(s.tool+' '+s.project+' '+s.id).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>b[sort]-a[sort]);
  const size=8;
  $('#rows').innerHTML=`<div class="scroll"><table><thead><tr>${[T('项目 / 会话','Project / Session'),T('模型','Model'),T('调用次数','Calls'),T('子代理数','Agents'),sort==='growth'?T('子代理增量','Subagent change'):T('子代理占比','Subagent share'),T('用量','Tokens'),''].map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>${list.slice(size*page,size*(page+1)).map(s=>`<tr data-act="session-${s.index}">
    <td><button data-act="session-${s.index}" class="project"><span class="folder">${icon('folder',19)}</span><span><b title="${esc(s.project)}">${esc(s.project)}</b><small>${s.tool} · ${s.tool==='Cursor'?T('按日分组','Daily'):esc(shorten(s.id,12))} · ${formatDate(s.last)}</small></span></button></td>
    <td><span class="model">${esc(pretty([...s.models][0]))}${s.models.size>1?' +'+(s.models.size-1):''}</span></td>
    <td>${num(s.calls)}</td><td>${s.count}</td><td>${sort==='growth'?signed(s.growth):`<div class="line ratio"><div class="meter"><i style="width:${s.total?100*s.sub/s.total:0}%"></i></div>${pct(s.sub,s.total)}</div>`}</td>
    <td title="${num(s.total)}"><b>${compact(s.total)}</b></td><td>${icon('right',15)}</td>
  </tr>`).join('')}</tbody></table></div>${list.length?'':`<div class="empty">${T('没有匹配的会话，请调整筛选条件。','No sessions match these filters.')}</div>`}
  ${list.length>size?`<div class="pages">${page?btn('back','','left','outline',T('上一页','Previous page')):''}${page+1} / ${Math.ceil(list.length/size)}${(page+1)*size<list.length?btn('next','','right','outline',T('下一页','Next page')):''}</div>`:''}`;
}
const para=(zh,eng)=>`<p>${T(zh,eng)}</p>`;
const kv=arr=>`<dl>${arr.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
function openBox(title,body,wide=false){
  dialog.className=wide?'wide':'';
  dialog.innerHTML=`<div class="line modalhead"><h2 id="modalTitle">${title}</h2>${btn('close','','close','bare',T('关闭','Close'))}</div><div class="body">${body}</div>`;
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
}
function inspect(i){
  const s=now.sessions[i];
  if(!s)return;
  const top=s.list.find(a=>a.id);
  openBox(esc(s.project),`<div class="identifier">${s.tool} · ${esc(s.id)} · ${dates(now)} UTC</div>
   ${kv([[keyNames()[metric],num(s.total)],[T('子代理占比','Subagent share'),pct(s.sub,s.total)],[T('模型调用','Calls'),num(s.calls)],[T('本期子代理用量','Current agent tokens'),num(s.sub)],[T('上期同一会话的子代理用量','Prior agents in this session'),s.seen?num(s.prior):T('无匹配记录','No matching rows')],[T('子代理增量（上期缺失按 0）','Agent change (missing = 0)'),signed(s.growth)]])}
   ${top&&s.total?para(`用量最大的子代理 <b>${esc(shorten(top.id,16))}</b> 占会话的 ${pct(top.total,s.total)}。可先复查它的任务范围与重复调用。`,`The largest subagent <b>${esc(shorten(top.id,16))}</b> accounts for ${pct(top.total,s.total)} of this session. Check its scope and repeated calls.`):''}
   <div class="scroll"><table class="breakdown"><thead><tr>${[T('代理 / 模型','Agent / Model'),T('调用','Calls'),...keyNames().slice(1),T('总计','Total')].map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>
   ${s.list.map(a=>`<tr><td>${dot(a.id?'sub':'main')}${esc(a.id||parent())}<small>${esc([...a.models].map(pretty).join(', '))}</small></td><td>${num(a.calls)}</td>${[...a.a,a.a.reduce((x,y)=>x+y)].map(v=>`<td title="${num(v)}">${compact(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
   ${para('表格列出所有 Token 类型，按当前指标排序。悬停数字可看精确值。','All token types are shown, sorted by the chosen metric. Hover a number for the exact value.')}`,true);
}
function quality(){
  const s=db.stats;
  openBox(T('数据核对','Data checks'),`
  <h3>${keyNames()[metric]} · UTC</h3>${kv([
    [T('本期','Current'),dates(now)],[T('上期','Prior'),dates(prev)],
    [T('有记录的天数，本期 / 上期','Days with data, current / prior'),`${now.active} / ${prev.active}`],
    [T('本期逐行求和','Raw sum'),num(now.raw)],[T('去重后','After merging'),num(now.total)],
    [T('本期重复多计','Current duplicate excess'),num(now.raw-now.total)], [T('上期重复多计','Prior duplicate excess'),num(prev.raw-prev.total)], [T('逐行求和的变化','Raw change'),prev.calls&&now.calls?num(now.raw-prev.raw):'—'], [T('去重后的变化','Change after merging'),prev.calls&&now.calls?num(now.total-prev.total):'—']
  ])}
  <h3>${T('全部导入文件','Entire import')}</h3>
  ${kv([[T('日志文件','Files'),s.files],[T('读取失败或中断','Read errors'),s.failed],[T('损坏、超长或字段异常','Invalid rows'),s.invalid],[T('缺少用量的回复','Missing usage'),s.missing],[T('缺少消息 ID 的行','Missing message ID'),s.weak],[T('重复行数值不一致','Conflicting duplicates'),s.conflicts],[T('找不到主记录的会话组','Unlinked groups'),s.orphan]])}
  ${para('Codex 优先按线程和响应 ID 统计。单次用量相同且累计值一致或相隔不超过 5 分钟的快照并入明细。无 ID 的 Cursor 行逐条计算。','Codex prefers response IDs within each thread. A snapshot with identical usage matches a response if counters agree or timestamps are within five minutes. Cursor rows without IDs count individually.')}
  ${para('Cursor 按 UTC 日期和模型分组。未标注子代理的用量计入主会话。不同工具的调用记录粒度可能不同。','Cursor groups usage by UTC day and model. Usage without a subagent marker counts as main. Tools may report calls at different granularities.')}
  ${para('全部 Token 为普通输入、输出、缓存写入和读取之和，各项价格不同。缺失日期在图中按零显示。仅导入主文件会漏掉子代理。','Total tokens sum uncached input, output, cache writes and reads. Rates differ. Missing days plot as zero. Main files alone may omit agents.')}`);
}
function modelUsage(){
  const groups=Trace.byModel(db,end,span,metric);
  openBox(T('模型用量','Model usage'),`
    <div class="identifier">${dates(now)} UTC · ${keyNames()[metric]}</div>
    ${para('显示这两期的全部工具和模型。点击模型查看对应会话。','All tools and models in both periods. Select a model to inspect its sessions.')}
    <div class="scroll"><table class="models"><thead><tr>${[T('模型 / 工具','Model / Tool'),T('本期调用','Calls'),T('本期','Current'),T('上期','Prior'),T('变化','Change')].map(v=>`<th>${v}</th>`).join('')}</tr></thead>
    <tbody>${groups.map((g,i)=>`<tr><td>${btn('pick-'+i,esc(g.model),'','bare')}<small>${g.tool}</small></td>
      <td>${num(g.calls)}</td><td><b>${num(g.total)}</b></td><td>${num(g.prior)}</td><td>${delta(g.total,g.prior)}</td></tr>`).join('')}</tbody></table></div>
    ${groups.length?'':para('两期均无用量记录。','No usage in either period.')}`,true);
}
function importBox(error='',append=false){
  openBox(T('导入用量记录','Import usage'),`
  ${error?`<p class="error" role="alert">${error}</p>`:''}
  ${para('自动识别以下格式。点开工具名查看文件位置。','Formats are detected automatically. Expand a tool to find its files.')}
  <div class="locations">
  <details><summary>Codex <small>JSONL</small></summary>
  <code>Windows　%USERPROFILE%\\.codex\\sessions<br>macOS / Linux　~/.codex/sessions</code>
  ${para('也可选择 CODEX_HOME 下的 sessions 或 archived_sessions。','You can also select sessions or archived_sessions inside CODEX_HOME.')}</details>
  <details><summary>Claude Code <small>JSONL</small></summary>
  <code>Windows　%USERPROFILE%\\.claude\\projects<br>macOS / Linux　~/.claude/projects</code>
  ${para('建议保留 subagents 子目录。部分 Windows 桌面版可尝试以下目录。','Keep the subagents folder. Some Windows desktop versions use the following location.')}
  <code>%LOCALAPPDATA%\\Claude-3p\\local-agent-mode-sessions</code></details>
  <details><summary>Gemini CLI <small>JSON · JSONL</small></summary>
  <code>Windows　%USERPROFILE%\\.gemini\\tmp<br>macOS / Linux　~/.gemini/tmp</code>
  ${para('打开对应项目的 chats 文件夹，选择 session 文件。','Open the project’s chats folder and choose the session files.')}</details>
  <details><summary>Cursor <small>CSV</small></summary>
  ${para('从 Cursor 控制台的 Usage 页面导出带 Token 明细的 CSV。按 UTC 日期和模型分组，避免导入日期重叠的报表。','Export a CSV with token details from Cursor’s Usage dashboard. Rows are grouped by UTC day and model. Avoid overlapping exports.')}</details>
  <details><summary>OpenCode <small>JSON</small></summary>
  ${para('导入会话导出的 JSON 文件。请将命令中的 ID 换成实际会话 ID。','Import a session export. Replace ID with your session ID.')}
  <code>opencode session export ID &gt; session.json</code>
  ${para('旧版命令为 opencode export ID。请选择 JSON 文件。','Older versions use opencode export ID. Select the JSON file.')}</details>
  </div>
  ${db===dbSample?'':`<label class="append"><input id="append" type="checkbox" ${append?'checked':''}>${T('保留当前结果，追加其他工具','Keep current results and add other tools')}</label>`}
  <div class="drop" id="drop">${icon('upload',26)}<b>${T('拖入日志目录或文件','Drop log folders or files here')}</b><div class="line">${btn('folder',T('选择目录','Choose folder'),'folder','primary')}${btn('files',T('选择文件','Choose files'),'file','outline')}</div></div>
  ${para('仅在本机解析。默认替换当前结果，可同时拖入多个目录和文件。请只选择日志或导出文件。','Local only. Imports replace results by default. You can drop multiple folders and files together. Select only logs or exports.')}
  <div id="progress" role="status"></div>`);
}
let job;
async function ingest(source){
  job?.abort();
  job=new AbortController();
  const {signal}=job;
  const progress=$('#progress'),append=$('#append')?.checked;
  const fail=error=>importBox(error,append);
  const buttons=dialog.querySelectorAll('.drop button');
  buttons.forEach(b=>b.disabled=false);
  progress.textContent=T('正在查找日志… 若浏览器限制拖放，可改用「选择目录」。','Looking for logs… If your browser restricts drops, try Choose folder.');
  let next;
  try {
    const files=source.items ? await Trace.droppedFiles(source,signal) : source;
    signal.throwIfAborted();
    buttons.forEach(b=>b.disabled=true);
    progress.textContent=T('正在解析…','Parsing…');
    next=await Trace.read(files,(i,n)=>{progress.textContent=`${i} / ${n}`;},signal);
  } catch {
    if(!signal.aborted && dialog.open)fail(T('无法读取所选内容。请检查读取权限，或用「选择目录」重试。','Could not read the selection. Check permissions or try Choose folder.'));
    return;
  }
  if(signal.aborted || !dialog.open)return;
  if(!next.stats.files)return fail(T('未找到支持的日志。请选择 JSONL、会话 JSON 或 Cursor 用量 CSV。','No supported logs found. Choose JSONL, a session JSON file or a Cursor usage CSV.'));
  if(next.stats.failed===next.stats.files)return fail(T('所有日志均读取失败。请检查文件权限后重试。','Could not read any log files. Check file permissions and try again.'));
  if(!next.data.length)return fail(T('未找到带日期和 Token 明细的用量记录。请点开上方工具名核对文件格式。','No dated token usage found. Expand the tool name above to check the format.'));
  if(append){
    next=Trace.combine(db,next);
    if(!next)return fail(T('当前结果已含相同工具。请一次选择该工具的所有文件，或取消勾选后替换。','That tool is already loaded. Select its files together or uncheck the box to replace the results.'));
  }
  reset(next);
  if(warnings())quality();
}
function reset(next){
  desktopClient?.disconnect();
  db=next; end=db.last; tool=model=query='';sort='total';page=metric=0;span=14;
  dialog.close();render();
}
function rangeBox(){
  openBox(T('时间范围','Date range'),`
    <label class="date">${T('截止日期（UTC，含当天）','End date (UTC, inclusive)')}<input type="date" id="until" value="${iso(end)}" min="0002-01-01" max="9999-12-31" required></label>
    <div class="options">${[1,7,14,30].map(d=>`<label><input type="radio" name="span" value="${d}" ${span===d?'checked':''}><span>${d}${T(' 天',d===1?' day':' days')}</span></label>`).join('')}</div>
    ${para(`日志覆盖 ${iso(db.first)} 至 ${iso(db.last)}。与紧邻的上一等长周期对比。`,`Logs span ${iso(db.first)} to ${iso(db.last)}. Compare with the preceding period of equal length.`)}
    ${btn('apply',T('应用','Apply'),'check','primary')}`);
}
function guide(){
  openBox(T('使用指南','Guide'),`
  <h3>${T('1. 选取日志','1. Select logs')}</h3>
  ${para('支持 Codex、Claude Code、Gemini CLI、Cursor 和 OpenCode。导入后按日志中的模型名筛选。打开「模型用量」比较各工具和模型。请勿分享原始日志。','Import Codex, Claude Code, Gemini CLI, Cursor or OpenCode usage. Filter by the models in your records. Open Model usage to compare tools and models. Keep raw logs private.')}
  <h3>${T('2. 定位变化','2. Locate changes')}</h3>
  ${para('默认从最新记录回看 14 天。虚线是上期相对同一天的用量。先按模型筛选，再切换缓存读取，按子代理增量排序，打开会话核查代理。上期未出现的会话按零基线排序，未活跃的旧会话不在本期列表中。','The window ends on the latest log day. Dashes show the equivalent day in the preceding period. Filter by model, select cache reads and sort by subagent growth. New sessions use a zero baseline. Only sessions active in the current period appear.')}
  <h3>${T('3. 核对并分享','3. Review and share')}</h3>
  ${para('点开重复记录核对逐行求和、缺失和去重。报告不包含提示词、路径或原始 ID。其他设备、网页版和已删除日志可能缺失，用量变化无法证明官方限额变化。','Open data checks to review duplicates and gaps. Reports omit prompts, paths and raw IDs. Other devices and deleted logs may be absent. This cannot prove a quota change.')}
  ${btn('import',T('导入日志','Import logs'),'upload','primary')}`);
}
function report(csv){
  const demo=db===dbSample;
  const group=(tool?T('单一工具','One tool'):T('全部工具','All tools'))+' · '+(model?T('单一模型','One model'):T('全部模型','All models'));
  const tag=demo?T('示例','Demo'):T('本地','Local');
  const s=db.stats;
  // No free-form log strings in either format, even in model names.
  if(csv){
    const lines=['source,period,start_utc,end_utc,model_scope,metric,session,agent,calls,input,output,cache_write,cache_read,selected_tokens,tool_scope'];
    for(const t of [now,prev]) t.sessions.forEach((ss,i)=>ss.list.forEach((a,j)=>{
      lines.push([demo?'demo':'local',t===now?'current':'prior',iso(t.start),iso(t.end),model?'single':'all',['total','input','output','write','read'][metric],'S'+(i+1),a.id?'A'+(j+1):'main',a.calls,...a.a,a.total,tool?'single':'all'].join(','));
    }));
    return lines.join('\r\n');
  }
  const lines=[`# Tracefold · ${tag} · ${keyNames()[metric]} · ${group}`,`UTC · ${T('仅基于本地日志，不代表账单或额度。','Local logs only. These are not charges or quota.')}`];
  for(const t of [now,prev]){
    lines.push(`## ${t===now?T('本期','Current'):T('上期','Prior')} ${dates(t)}`,
    `${T('有数据的天数','Active days')} ${t.active}/${span} · ${T('总量','Total')} ${t.total} · ${T('调用','Calls')} ${t.calls}`,
    `${parent()} ${t.main} · ${sub()} ${t.sub} (${pct(t.sub,t.total)})`,
    `${T('逐行求和','Raw sum')} ${t.raw} · ${T('重复多计','Duplicate excess')} ${t.raw-t.total} · ${T('合并行数','Merged rows')} ${t.duplicates}`,
    `| ${T('会话排名','Session rank')} | ${parent()} | ${sub()} | ${T('子代理数','Agents')} | ${T('最大子代理','Largest agent')} | ${T('本期子代理增量','Current agent delta')} |\n|---|---:|---:|---:|---:|---:|\n`+
    t.sessions.map((x,i)=>`| S${i+1} | ${x.main} | ${x.sub} | ${x.count} | ${x.list.find(a=>a.id)?.total||0} | ${t===now&&prev.calls?x.growth:'—'} |`).join('\n'));
  }
  if(prev.calls&&now.calls)lines.push(`${T('变化','Delta')} · ${parent()} ${now.main-prev.main} · ${sub()} ${now.sub-prev.sub}`);
  lines.push(`${T('文件读取失败 / 异常行 / 缺用量 / 缺消息 ID / 数值冲突 / 未关联组','Read errors / invalid / missing usage / missing ID / conflicts / unlinked')} · ${[s.failed,s.invalid,s.missing,s.weak,s.conflicts,s.orphan].join(' / ')}`,
  T('会话按各期独立排序。子代理增量按同一会话计算，上期缺失按零。各工具独立去重。无子代理标识的用量计入主会话。请结合日志覆盖情况解读。','Ranks reset per period. Agent delta matches session IDs with zero for absent sessions. Duplicates are merged within each tool. Unattributed usage counts as main. Coverage may differ.'));
  return lines.join('\n\n');
}
function download(csv){
  if(desktopClient)return desktopClient.save(csv,report(csv));
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([report(csv)],{type:csv?'text/csv;charset=utf-8':'text/markdown;charset=utf-8'}));
  a.href=url;a.download=`Tracefold-${db===dbSample?'demo-':''}${iso(end)}.${csv?'csv':'md'}`;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
const actions={
  import:()=>importBox(),export:()=>openBox(T('导出脱敏报告','Export redacted report'),`
    ${para('包含当前筛选的两期全部会话，忽略搜索与分页。移除项目名、路径、模型名、原始 ID 和对话内容。会话编号按各期用量独立排序。','Includes both filtered periods regardless of search or pagination. No project names, paths, model names, original IDs or conversations. Ranks reset per period.')}
    ${para('报告保留日期和用量，分享前请自行检查。','Review dates and usage before sharing.')}
    <div class="choices">${btn('md',T('复盘报告 · Markdown','Summary · Markdown'),'download','primary')}${btn('csv',T('代理明细 · CSV','Agent details · CSV'),'download','outline')}</div>`),
  md:()=>download(false),csv:()=>download(true),files:()=>$('#files').click(),folder:()=>$('#folder').click(),
  models:modelUsage,quality,help:guide,range:rangeBox,top:()=>inspect(0),reset:()=>reset(dbSample),
  close:()=>dialog.close(),lang:()=>{en=!en;render();},
  next:()=>{page++;rows();},back:()=>{page--;rows();},
  apply:()=>{const u=$('#until');if(!u.reportValidity())return;end=Trace.day(u.value);span=+dialog.querySelector(':checked').value;page=0;dialog.close();render();}
};
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');
  if(!el)return;
  const a=el.dataset.act;
  if(a.startsWith('pick-')){
    const g=Trace.byModel(db,end,span,metric)[+a.slice(5)];
    tool=g.tool;model=g.model;query='';page=0;dialog.close();render();return;
  }
  if(a.startsWith('session-'))inspect(+a.slice(8));else actions[a]?.();
});
dialog.addEventListener('close',()=>{if(!dialog.open){job?.abort();dialog.innerHTML='';}});
document.addEventListener('change',e=>{
  const {id,value}=e.target;
  if(id==='files'||id==='folder'){ingest(e.target.files);e.target.value='';return;}
  if(id==='tool'){tool=value;model='';}else if(id==='metric')metric=+value;else if(id==='model')model=value;else if(id==='sort')sort=value;else return;
  page=0;render();
});
document.addEventListener('input',e=>{if(e.target.id==='search'){query=e.target.value.trim();page=0;rows();}});
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>{
  e.preventDefault();
  if(!dialog.open || !$('#drop'))importBox();
  ingest(e.dataTransfer);
});
render();
