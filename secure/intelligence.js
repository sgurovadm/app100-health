/* Private, owner-authorized inference. Chat shows answers, never transport receipts. */
(function(){
'use strict';
const $=id=>document.getElementById(id), REPO='https://api.github.com/repos/sgurovadm/app100_operations';
const TITLE='APP100 Intelligence: analyze',PREFIX='APP100_INTELLIGENCE_RESULT ',OWNER=151190750;
const STATUS_ISSUE=1066,STATUS_TITLE='APP100 AI availability (private status)',FRESH_MS=15*60*1000;
const pointers=new Map();
let epoch=0,authEpoch=0,busy=false,smokeBusy=false,history=[],historyContext='',selectedSqlIssue=null;
let aiStatus=null,statusReadError='',statusPending=false,lastAutoProbeAttempt=0;
const LOG_MODE_KEY='app100-private-health:log-mode:v1';
let preferredLogMode='deterministic';
try{if(localStorage.getItem(LOG_MODE_KEY)==='fast')preferredLogMode='fast'}catch(_){}
function setLogMode(value){preferredLogMode=value==='fast'?'fast':'deterministic';$('intelligenceLogMode').value=preferredLogMode;try{localStorage.setItem(LOG_MODE_KEY,preferredLogMode)}catch(_){}}
function logModeSelect(){const select=node('select');select.setAttribute('aria-label','Failure log analysis mode');for(const [value,label] of [['deterministic','Local scan'],['fast','Fast excerpt']]){const option=node('option',label);option.value=value;select.append(option)}select.value=preferredLogMode;return select;}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
function isUnlocked(){return !document.body.classList.contains('locked')&&Boolean(authToken)}
function canUse(){if(!isUnlocked())throw Error('Unlock Health first.')}
function requestAccess(){if($('aiStatusDialog').open)$('aiStatusDialog').close();activateTab('render');$('renderCredentials').hidden=false;$('renderAccessToken').focus()}
async function github(path,method='GET',body){
 canUse();
 const token=(typeof renderAccessToken==='string'&&renderAccessToken)||authToken;
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),15000);
 try{
  const r=await fetch(REPO+path,{method,cache:'no-store',signal:ac.signal,
   headers:{Accept:'application/vnd.github+json','Authorization':'Bearer '+token,
   'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error(r.status===401||r.status===403?'AI access is not authorized. Configure request access.':'Unable to reach the private AI service (HTTP '+r.status+').');
  return await r.json();
 }finally{clearTimeout(timer)}
}
function scrollChat(force=false){
 const chat=$('intelligenceChat');
 if(force||chat.scrollHeight-chat.clientHeight-chat.scrollTop<100)chat.scrollTop=chat.scrollHeight;
}
function inline(parent,text){
 // Only text nodes and fixed formatting elements. Never interpret model HTML.
 const re=/(\*\*([^*\n]+)\*\*|\x60([^\x60\n]+)\x60|\*([^*\n]+)\*)/g;
 let last=0;
 for(const m of String(text).matchAll(re)){
  parent.append(document.createTextNode(text.slice(last,m.index)));
  parent.append(node(m[2]!==undefined?'strong':m[3]!==undefined?'code':'em',m[2]??m[3]??m[4]));
  last=m.index+m[0].length;
 }
 parent.append(document.createTextNode(text.slice(last)));
}
function formatAnswer(out,text){
 out.replaceChildren();
 const lines=String(text).replace(/\r\n?/g,'\n').split('\n');
 let list=null,paragraph=[],code=null;
 const flush=()=>{if(paragraph.length){const p=node('p');inline(p,paragraph.join(' '));out.append(p);paragraph=[]}list=null};
 for(const line of lines){
  if(/^\s*\x60{3}/.test(line)){
   if(code!==null){const pre=node('pre');pre.append(node('code',code.join('\n')));out.append(pre);code=null}
   else{flush();code=[]}continue;
  }
  if(code!==null){code.push(line);continue}
  if(!line.trim()){flush();continue}
  const heading=/^\s*#{1,6}\s+(.+)$/.exec(line);
  if(heading){flush();const h=node('h3');inline(h,heading[1]);out.append(h);continue}
  const item=/^\s*(?:([-*•])\s+|(\d+)[.)]\s+)(.+)$/.exec(line);
  if(item){
   if(paragraph.length)flush();
   const tag=item[2]?'OL':'UL';
   if(!list||list.tagName!==tag){list=node(tag.toLowerCase());out.append(list)}
   const li=node('li');inline(li,item[3]);list.append(li);continue;
  }
  if(list)list=null;
  paragraph.push(line.trim());
 }
 flush();if(code!==null){const pre=node('pre');pre.append(node('code',code.join('\n')));out.append(pre)}
}
function status(out,text){out.replaceChildren(node('span',text))}
function pending(out,label='Waiting for APP100…'){
 const p=node('div',undefined,'intelligence-pending');
 for(let i=0;i<3;i++)p.append(node('span',undefined,'ai-thinking'));
 p.append(node('span',label));out.replaceChildren(p);
}
function bubble(role,message){
 $('intelligenceEmpty')?.remove();
 const wrap=node('div',undefined,'intelligence-turn '+role),body=node('div',undefined,'intelligence-bubble');
 wrap.append(node('div',role==='user'?'You':'Groq','intelligence-author'),body);
 if(role==='user')body.textContent=message;
 else if(message)formatAnswer(body,message);else pending(body);
 $('intelligenceChat').append(wrap);scrollChat(true);return body;
}
function welcome(){
 const wrap=node('div',undefined,'intelligence-empty');wrap.id='intelligenceEmpty';
 wrap.append(node('strong','How can I help?'),node('span','Ask a question about your SQL jobs, applications or infrastructure.'));
 const row=node('div',undefined,'intelligence-suggestions');
 for(const [label,q] of [['Failing jobs','Which scheduled jobs are failing?'],['IIS performance','Are there any IIS performance problems?'],['Health overview','Summarize the current operational health.']]){
  const b=node('button',label,'button');b.type='button';b.dataset.aiPrompt=q;row.append(b)
 }wrap.append(row);$('intelligenceChat').replaceChildren(wrap)
}
function friendlyError(e){
 const m=String(e?.message||'');
 if(/not authorized|Configure request access/i.test(m))return 'AI access needs to be configured.';
 if(/No verified Health|Choose a completed|approved sgurovadm|question of 1|Unlock Health/i.test(m))return m;
 return 'The AI service could not complete this request. Please try again.';
}
function showError(out,e){
 status(out,friendlyError(e));if(/not authorized|Configure request access/i.test(String(e?.message))){const b=node('button','Configure access','button');b.type='button';b.addEventListener('click',requestAccess);out.append(b)}
}
function validateReceipt(req,r){
 if(r.schema!==1||r.id!==req.id||r.mode!==req.mode||r.provider!=='groq'||
    !['succeeded','error'].includes(r.status)||typeof r.answer!=='string'||r.answer.length>2400)
  throw Error('Invalid intelligence result.');
 if(r.status==='succeeded'){
  const src=r.source;
  if(!src||typeof r.model!=='string'||
    ((req.mode==='overview'||req.mode==='failure')&&(src.kind!=='health_snapshot'||src.blob!==req.source_blob))||
    (req.mode==='repository'&&(src.kind!=='repository'||src.repo!==req.repository))||
    (req.mode==='sql_receipt'&&(src.kind!=='sql_receipt'||src.issue!==req.sql_issue))||
    (req.mode==='smoke'&&src.kind!=='synthetic'))
   throw Error('Response does not match the selected evidence.');
 }
 if(r.local_answer!==undefined&&(
    r.status!=='error'||typeof r.local_answer!=='string'||r.local_answer.length>2200||
    !['overview','failure'].includes(req.mode)||!r.source||
    r.source.kind!=='health_snapshot'||r.source.blob!==req.source_blob||
    r.source.diagnostic_mode!=='deterministic'))
  throw Error('Invalid local diagnostic result.');
 return r;
}
function displayReceipt(out,r){
 if(r.status==='succeeded'){
  formatAnswer(out,r.answer);
  const src=r.source||{};
  let note='';
  if(src.diagnostic_mode==='fast')note='Fast excerpt · retained SQL Agent messages only';
  else if(src.diagnostic_mode==='fast_fallback'){
   const reasons={no_mapped_execution:'No enrolled log for the selected execution',runner_timeout:'Local scan did not return in time',receipt_unavailable:'Local evidence unavailable',invalid_receipt:'Local result could not be verified',evidence_budget:'Local evidence exceeds the size limit'};
   note=(reasons[src.local_scan_status]||'Local evidence unavailable')+' · Fast excerpt used';
  }else if(src.diagnostic_mode==='deterministic'){
   const count=Number.isInteger(src.local_scan_count)&&src.local_scan_count>=0&&src.local_scan_count<=6?src.local_scan_count:0;
   const matches=Number.isInteger(src.local_scan_matches)&&src.local_scan_matches>=0&&src.local_scan_matches<=count?src.local_scan_matches:0;
   note='Local scan · '+matches+' of '+count+' mapped execution steps with culprit signatures · Gemma off';
  }
  if(note)out.append(node('div',note,'intelligence-provenance'));
 }
 else{
  const a=r.answer;
  if(r.local_answer){
   formatAnswer(out,r.local_answer);
   out.append(node('div','Groq unavailable: '+a+' · local findings only · Gemma off','intelligence-provenance'));
   scrollChat();refreshStatus();return;
  }
  const readable=/^(Operational evidence export is disabled|Repository is not enrolled|Approved source|Source file is not enrolled|External SQL summary|SQL export requires|Question may contain|Groq returned HTTP|Groq did not return|GROQ_API_KEY|Groq model|No unique verified SQL|Selected failed|Failed execution|Job missing|This snapshot|Source excerpt withheld)/.test(a);
  status(out,readable?a:'AI could not complete the analysis. Please check the selected context or AI availability.');
 }
 scrollChat();refreshStatus();
}
function makeRequest(mode,question,opts={}){
 const q=question.trim();
 if(!q||q.length>1200)throw Error('Enter a question of 1–1200 characters.');
 return {schema:1,id:crypto.randomUUID(),action:'intelligence.analyze',
   expires_utc:new Date(Date.now()+15*60000).toISOString(),mode,question:q,
   source_blob:opts.blob??null,subject:opts.subject??null,repository:opts.repo??null,
   source_path:opts.path??null,sql_issue:opts.sqlIssue??null,...(opts.history?.length?{history:opts.history}:{}),...((mode==='overview'||mode==='failure')?{log_mode:opts.logMode??preferredLogMode}:{})};
}
async function poll(n,req,valid,attempts=240,onProgress){
 const expires=Date.parse(req.expires_utc);
 const deadline=Number.isFinite(expires)?expires+45000:Date.now()+180000;
 let previous='';
 for(let i=0;i<attempts;i++){
  if(!valid()||!isUnlocked())return null;
  const comments=await github('/issues/'+n+'/comments?per_page=100');
  if(!valid()||!isUnlocked())return null;
  const trusted=comments.filter(c=>c.user?.login==='github-actions[bot]'&&typeof c.body==='string');
  const found=trusted.filter(c=>c.body.startsWith(PREFIX));
  if(found.length>1)throw Error('Ambiguous intelligence result.');
  if(found.length===1)return validateReceipt(req,JSON.parse(found[0].body.slice(PREFIX.length)));
  const label=trusted.some(c=>c.body==='APP100_INTELLIGENCE_STARTED '+req.id)?'Groq is writing…':
   trusted.some(c=>c.body.startsWith('APP100_LOCAL_CULPRITS '))?'Local evidence ready · preparing Groq…':'Waiting for APP100…';
  if(label!==previous){onProgress?.(label);previous=label}
  if(Date.now()>=deadline)break;
  if(i+1<attempts)await sleep(4000);
 }
 return null;
}
async function submit(req,valid,onIssue,onProgress){
 canUse();
 const issue=await github('/issues','POST',{title:TITLE,body:JSON.stringify(req)});
 if(!Number.isSafeInteger(issue.number)||issue.number<1||issue.user?.id!==OWNER)
  throw Error('AI request authorization was not verified.');
 if(!isUnlocked())return null;
 onIssue(issue.number);
 return valid()?poll(issue.number,req,valid,undefined,onProgress):null;
}
function resumeButton(out,n,req,valid,complete){
 status(out,'Still waiting for the answer.');
 const b=node('button','Check again','button');b.type='button';out.append(b);
 b.addEventListener('click',async()=>{
  if(!valid())return;b.disabled=true;pending(out);
  try{const r=await poll(n,req,valid,30);if(!valid())return;if(r){displayReceipt(out,r);complete?.(r)}else resumeButton(out,n,req,valid,complete)}
  catch(e){if(valid()){showError(out,e);out.append(b);b.disabled=false}}
 });
}
function fields(){
 const mode=$('intelligenceMode').value;
 $('intelligenceRepoFields').hidden=mode!=='repository';
 $('intelligenceSqlFields').hidden=mode!=='sql_receipt';
 $('intelligenceContextLabel').textContent=mode==='repository'?'Repository':mode==='sql_receipt'?'SQL result':'Health';
 $('intelligenceSqlSelection').textContent=selectedSqlIssue?'Completed SQL result selected.':'Choose a completed result in SQL Insights.';
}
function generalRequest(){
 const mode=$('intelligenceMode').value,q=$('intelligenceQuestion').value;
 let opts={},key=mode;
 if(mode==='overview'){
  if(!currentHealthBlob)throw Error('No verified Health snapshot is loaded.');
  opts.blob=currentHealthBlob;opts.logMode=preferredLogMode;key=JSON.stringify([mode,preferredLogMode]);
 }else if(mode==='repository'){
  const repo=$('intelligenceRepo').value.trim(),path=$('intelligencePath').value.trim();
  if(!/^sgurovadm\/[A-Za-z0-9_.-]{1,100}$/.test(repo))throw Error('Enter an approved sgurovadm repository.');
  opts.repo=repo;opts.path=path||null;key=JSON.stringify([mode,repo,path]);
 }else{
  if(!Number.isSafeInteger(selectedSqlIssue)||selectedSqlIssue<1)throw Error('Choose a completed SQL result in SQL Insights.');
  opts.sqlIssue=selectedSqlIssue;key=JSON.stringify([mode,selectedSqlIssue]);
 }
 if(key!==historyContext){history=[];historyContext=key}
 opts.history=history.slice(-2);
 return {req:makeRequest(mode,q,opts),key};
}
function setBusy(on){busy=on;$('intelligenceSend').disabled=on;$('intelligenceNew').disabled=on;$('intelligenceLogMode').disabled=on}
async function generalSubmit(e){
 e.preventDefault();if(busy)return;
 let req,key,out,n=null,generation=epoch;
 try{
  canUse();({req,key}=generalRequest());
  generation=++epoch;setBusy(true);
  bubble('user',req.question);out=bubble('assistant');$('intelligenceQuestion').value='';$('intelligenceContext').open=false;
  const valid=()=>epoch===generation&&out.isConnected&&isUnlocked();
  const complete=r=>{
   if(r.status==='succeeded'&&historyContext===key&&epoch===generation)
    history.push({question:req.question.slice(0,800),answer:r.answer.slice(0,1200)});
   history=history.slice(-2)
  };
  const result=await submit(req,valid,id=>{n=id},label=>pending(out,label));
  if(!valid())return;
  if(result){displayReceipt(out,result);complete(result)}
  else if(n)resumeButton(out,n,req,()=>out.isConnected&&isUnlocked(),complete);
 }catch(e){if(epoch===generation){if(!out)out=bubble('assistant');showError(out,e)}}
 finally{if(epoch===generation){setBusy(false);scrollChat(true)}}
}
function failurePanel(job,run,stepIndex,blob){
 const wrap=node('div',undefined,'ai-failure-panel'),out=node('div',undefined,'intelligence-output');
 const btn=node('button',stepIndex===null?'Analyze failed execution':'Analyze failed step','button');
 btn.type='button';const controls=node('div',undefined,'ai-failure-controls'),select=logModeSelect();controls.append(btn,select);wrap.append(controls,out);
 if(!blob||typeof run.started_local!=='string'||!Number.isSafeInteger(run.duration_seconds)){
  btn.disabled=true;status(out,'Exact retained execution evidence unavailable.');return wrap;
 }
 const subject={job:job.name,started_local:run.started_local,duration_seconds:run.duration_seconds,step_index:stepIndex};
 const cacheKey=()=>JSON.stringify([blob,subject,select.value]);
 const initial=()=>status(out,select.value==='deterministic'?'Scan enrolled local logs for culprit signatures, then analyze with Groq. Gemma is off.':'Analyze the retained 900-character excerpts with Groq.');
 initial();
 let working=false;
 const session=authEpoch,valid=()=>wrap.isConnected&&isUnlocked()&&authEpoch===session;
 async function checkOrSubmit(auto){
  if(working||!valid())return;
  const key=cacheKey();let p=pointers.get(key);if(auto&&!p)return;
  working=true;btn.disabled=true;select.disabled=true;
  try{
   let r;
   if(p){pending(out);r=await poll(p.number,p.req,valid,auto?1:undefined,label=>pending(out,label))}
   else{
    const req=makeRequest('failure',stepIndex===null?'Explain the selected failed execution in a few sentences. Distinguish confirmed evidence from hypotheses.':'Explain the selected failed SQL Agent step in a few sentences. Distinguish confirmed evidence from hypotheses.',{blob,subject,logMode:select.value});
    pending(out);
    r=await submit(req,valid,n=>{if(authEpoch===session){p={number:n,req};pointers.set(key,p)}},label=>pending(out,label));
   }
   if(!valid())return;
   if(r){displayReceipt(out,r);btn.textContent='Show saved analysis'}
   else if(p){status(out,'Still waiting for the analysis.');btn.textContent='Check again'}
  }catch(e){if(valid())showError(out,e)}
  finally{working=false;btn.disabled=false;select.disabled=false}
 }
 btn.addEventListener('click',()=>checkOrSubmit(false));
 select.addEventListener('change',()=>{setLogMode(select.value);btn.textContent=stepIndex===null?'Analyze failed execution':'Analyze failed step';initial();if(pointers.has(cacheKey())){btn.textContent='Show saved analysis';void checkOrSubmit(true)}});
 if(pointers.has(cacheKey())){btn.textContent='Show saved analysis';queueMicrotask(()=>checkOrSubmit(true))}
 return wrap;
}
function attachSqlReceipt(out,n){
 if(!Number.isSafeInteger(n)||n<1)return;
 const b=node('button','Analyze this SQL result','button');b.type='button';
 b.addEventListener('click',()=>{
  selectedSqlIssue=n;activateTab('intelligence');$('intelligenceMode').value='sql_receipt';fields();
  $('intelligenceQuestion').focus();
 });out.append(b);
}
function drawStatus(){
 const pill=$('liveAi');if(!pill)return;
 const at=aiStatus?Date.parse(aiStatus.checked_utc):NaN,age=Date.now()-at;
 const fresh=Number.isFinite(at)&&age>=-5000&&age<=FRESH_MS;
 const state=!fresh||statusReadError||!isUnlocked()||!aiStatus?'unknown':aiStatus.state==='degraded'?'slow':['healthy','error'].includes(aiStatus.state)?aiStatus.state:'unknown';
 pill.dataset.state=state;
 const time=Number.isFinite(at)?' · '+Math.max(0,Math.floor(age/60000))+' min ago':'';
 let text=aiStatus?aiStatus.reason+time:'Awaiting a verified Groq check.';
 if(aiStatus?.model)text+=' · '+aiStatus.model;
 if(!fresh&&aiStatus?.checked_utc)text='Last check is stale. '+text;
 if(statusReadError)text='Availability could not be refreshed. '+text;
 pill.title='AI: '+text;pill.setAttribute('aria-label','AI: '+text);
 if(!smokeBusy)$('aiStatusDetail').textContent=text;
}
async function refreshStatus(probeIfStale=false){
 if(!isUnlocked()||document.hidden||statusPending){drawStatus();return}
 statusPending=true;const generation=authEpoch;
 try{
  const issue=await github('/issues/'+STATUS_ISSUE);
  if(generation!==authEpoch||!isUnlocked())return;
  if(issue.title!==STATUS_TITLE||issue.user?.id!==OWNER||issue.state!=='open'||typeof issue.body!=='string'||issue.body.length>1200)throw Error('Invalid AI status');
  const m=/^\s*\x60\x60\x60json\s*\n([\s\S]*?)\n\x60\x60\x60\s*$/.exec(issue.body);
  if(!m)throw Error('Invalid AI status');
  const data=JSON.parse(m[1]);
  if(data.schema!==1||!['unknown','healthy','error','degraded'].includes(data.state)||typeof data.reason!=='string'||data.reason.length>160||
     (data.state!=='unknown'&&(!Number.isFinite(Date.parse(data.checked_utc))))||
     (data.model!==null&&(typeof data.model!=='string'||!/^[A-Za-z0-9_./-]{1,120}$/.test(data.model))))throw Error('Invalid AI status');
  aiStatus=data;statusReadError='';
 }catch(_){if(generation===authEpoch)statusReadError='unavailable'}
 finally{
  statusPending=false;
  if(generation===authEpoch){
   drawStatus();
   const at=aiStatus?Date.parse(aiStatus.checked_utc):NaN;
   const stale=!Number.isFinite(at)||Date.now()-at>FRESH_MS||Date.now()-at< -5000;
   // An authenticated visible page may renew an expired reading automatically.
   // One synthetic request at most per freshness window; no hidden-page requests.
   if(probeIfStale&&stale&&!statusReadError&&!busy&&!smokeBusy&&isUnlocked()&&!document.hidden&&
      typeof renderAccessToken==='string'&&renderAccessToken&&Date.now()-lastAutoProbeAttempt>=FRESH_MS){
    lastAutoProbeAttempt=Date.now();void smoke();
   }
  }
 }
}
async function smoke(){
 if(smokeBusy||!isUnlocked())return;
 smokeBusy=true;lastAutoProbeAttempt=Date.now();const generation=authEpoch,btn=$('aiStatusTest');btn.disabled=true;
 const valid=()=>generation===authEpoch&&isUnlocked();
 try{
  $('aiStatusDetail').textContent='Testing Groq connection…';
  const req=makeRequest('smoke','Test Groq connection with synthetic data only.');
  const r=await submit(req,valid,()=>{});
  if(!valid())return;
  if(r){await refreshStatus();if(r.status!=='succeeded')$('aiStatusDetail').textContent=r.answer;else $('aiStatusDetail').textContent='Groq connection verified.'}
  else $('aiStatusDetail').textContent='No verified response yet. Check AI availability again.';
 }catch(e){if(valid())$('aiStatusDetail').textContent=friendlyError(e)}
 finally{smokeBusy=false;btn.disabled=false;if(valid()&&aiStatus?.state==='healthy')drawStatus()}
}
function newChat(){epoch++;history=[];historyContext='';setBusy(false);$('intelligenceQuestion').value='';welcome()}
function clear(){
 authEpoch++;newChat();pointers.clear();selectedSqlIssue=null;
 $('intelligenceMode').value='overview';$('intelligenceRepo').value='';$('intelligencePath').value='';$('intelligenceContext').open=false;fields();
 aiStatus=null;statusReadError='';drawStatus();if($('sqlRunDialog').open)$('sqlRunDialog').close();if($('aiStatusDialog').open)$('aiStatusDialog').close();
}
$('intelligenceMode').addEventListener('change',fields);
$('intelligenceLogMode').value=preferredLogMode;
$('intelligenceLogMode').addEventListener('change',()=>setLogMode($('intelligenceLogMode').value));
$('intelligenceForm').addEventListener('submit',generalSubmit);
$('intelligenceNew').addEventListener('click',newChat);
$('intelligenceAccess').addEventListener('click',requestAccess);
$('intelligenceOpenSql').addEventListener('click',()=>{activateTab('render');$('renderSqlQuickButton').click()});
$('intelligenceChat').addEventListener('click',e=>{const b=e.target.closest('[data-ai-prompt]');if(b){$('intelligenceQuestion').value=b.dataset.aiPrompt;$('intelligenceQuestion').focus()}});
$('intelligenceQuestion').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.pointerType!=='touch'){e.preventDefault();if(!busy)$('intelligenceForm').requestSubmit()}});
$('liveAi').addEventListener('click',()=>{drawStatus();if(!$('aiStatusDialog').open)$('aiStatusDialog').showModal();refreshStatus()});
$('aiStatusClose').addEventListener('click',()=>$('aiStatusDialog').close());
$('aiStatusTest').addEventListener('click',smoke);
$('aiStatusAccess').addEventListener('click',requestAccess);
document.addEventListener('app100:tab',e=>{if(e.detail==='intelligence')refreshStatus(true)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshStatus(true)});
window.addEventListener('pageshow',()=>refreshStatus(true));
setInterval(()=>refreshStatus(true),30000);setInterval(drawStatus,5000);
window.healthIntelligence={failurePanel,attachSqlReceipt,clear,refreshStatus};
fields();drawStatus();refreshStatus(true);
})();
