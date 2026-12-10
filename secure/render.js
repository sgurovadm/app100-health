'use strict';
const aliases={
corporate:'corporate dashboard|corporate dashboards|corporate',aging_desk_app:'aging desk|aging dashboard|aging',aiworkdesk:'ai work desk|aiworkdesk|work desk',
budget_dashboard:'budget dashboard|budget',generative_ns_query:'generative ns query|ns query',grid_dashboard_kpi:'grid dashboard kpi|grid kpi',
grid:'grid reliability|grid dashboard',metadata_discovery_app:'metadata discovery',powerconnectapi:'power connect api|powerconnectapi',
scc_log:'scc log',service_layout_app:'service layout app',service_layout:'service layout studio|service_layout_studio|service layout',
studio:'dashboard ai studio|ai studio|studio',transformer_bank:'transformer bank',transformers_app:'transformers app|transformer lifecycle|transformers',
universal_constructor:'universal constructor',universal_discovery_app:'universal discovery',uwpc:'uwpc'};
function parseRender(q){
 const low=q.toLowerCase().replace(/[_-]/g,' ').replace(/\s+/g,' ');
 const found=[];
 for(const [app,phrase] of Object.entries(aliases)){
  const match=phrase.split('|').find(p=>new RegExp('(^|[^a-z0-9])'+p+'(?=$|[^a-z0-9])').test(low));
  if(match)found.push({app,length:match.length});
 }
 found.sort((a,b)=>b.length-a.length);
 if(found.length>1&&found[0].length===found[1].length)throw Error('Name one application unambiguously.');
 const match=low.match(/\b(?:layout|version|v)\s*#?\s*(\d{1,6})\b/);
 const layout=match?Number(match[1]):0,app=found[0]?.app||(layout?'corporate':null);
 if(!app)throw Error('Name the application, for example: Show AI Work Desk.');
 if(layout&&!['corporate','studio'].includes(app))throw Error('Saved version PNG is available for corporate and studio only; select a registered application page.');
 return {schema:1,action:'render',app,layout_id:layout,query:q};
}
// Conversation is intentionally ephemeral; never persist screenshots or prompts.
const renderImageUrls=new Set();
let renderGeneration=0;
// In-memory request IDs only; no screenshot, prompt, or token is newly persisted.
const activeRenderRequests=new Map();
const renderRequestKey=r=>JSON.stringify([r.app,r.layout_id,r.catalog_route||'',r.layout_id||r.catalog_route?'':r.query.toLowerCase().trim()]);
const RENDER_POLL_WINDOW=90000;
const renderDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function resetRenderConversation(){
 window.closeSqlInsights?.();
 renderGeneration++;
 const chat=document.getElementById('renderChat');
 for(const url of renderImageUrls)URL.revokeObjectURL(url);
 renderImageUrls.clear();
 document.getElementById('renderFullscreen')?.remove();
 document.body.classList.remove('render-modal-open');
 chat.replaceChildren();
 const empty=document.createElement('div');empty.id='renderEmpty';empty.className='render-empty';
 const title=document.createElement('p');title.textContent='What would you like to render?';
 const options=document.createElement('div');options.className='render-suggestions';options.setAttribute('aria-label','Suggested requests');
 for(const [label,prompt] of [['Corporate v180','Show corporate dashboard version 180'],['AI Work Desk','Show AI Work Desk'],['Grid dashboard','Show grid dashboard']]){
  const b=document.createElement('button');b.type='button';b.className='render-suggestion';b.textContent=label;b.dataset.prompt=prompt;options.append(b);
 }
 const sql=document.createElement('button');sql.type='button';sql.className='render-suggestion';sql.textContent='SQL Insights';sql.dataset.sqlMode='1';sql.id='sqlInsightsPill';sql.setAttribute('aria-controls','sqlInsightsPanel');sql.setAttribute('aria-expanded','false');options.append(sql);
 const hint=document.createElement('span');hint.textContent='Live image previews appear in this conversation.';
 empty.append(title,options,hint);chat.append(empty);
 document.getElementById('renderQuestion').value='';
 document.getElementById('renderSend').disabled=false;
 rendering=false;
}
function trimRenderConversation(){
 const chat=document.getElementById('renderChat');
 // Preserve a compact number of turns to avoid mobile memory exhaustion.
 while(chat.querySelectorAll('.render-bubble').length>24){
  const first=chat.querySelector('.render-bubble');
  if(!first)break;
  first.querySelectorAll('img').forEach(img=>{
   if(img.src.startsWith('blob:')){URL.revokeObjectURL(img.src);renderImageUrls.delete(img.src)}
  });
  first.remove();
 }
}
function bubble(text,cls='assistant'){
 const chat=document.getElementById('renderChat');
 chat.querySelector('#renderEmpty')?.remove();
 const x=document.createElement('div');x.className='render-bubble '+cls;x.textContent=text;
 chat.append(x);trimRenderConversation();x.scrollIntoView({block:'nearest'});return x;
}
const RENDER_TOKEN_STORAGE_KEY='app100-private-render:github-issue-token:v1';
let renderAccessToken='';
try{
 const remembered=localStorage.getItem(RENDER_TOKEN_STORAGE_KEY);
 if(remembered){renderAccessToken=remembered;document.getElementById('renderRemember').checked=true;}
}catch(_){}
function saveRenderToken(){
 try{
  if(document.getElementById('renderRemember').checked && renderAccessToken){
   localStorage.setItem(RENDER_TOKEN_STORAGE_KEY,renderAccessToken);
   if(localStorage.getItem(RENDER_TOKEN_STORAGE_KEY)!==renderAccessToken)
    throw Error('Browser did not retain the render token');
  }else{
   localStorage.removeItem(RENDER_TOKEN_STORAGE_KEY);
  }
 }catch(_){
  document.getElementById('renderRemember').checked=false;
  const note=document.getElementById('renderHelpText');
  if(note)note.textContent='Browser storage is blocked. Your render token remains session-only.';
 }
}
function clearRenderToken(){
 renderAccessToken='';
 document.getElementById('renderAccessToken').value='';
 document.getElementById('renderRemember').checked=false;
 try{localStorage.removeItem(RENDER_TOKEN_STORAGE_KEY)}catch(_){}
}
async function api(route,method,body){
 const token=(renderAccessToken||authToken);
 const r=await fetch('https://api.github.com/repos/sgurovadm/app100_operations'+route,{
  method,cache:'no-store',signal:AbortSignal.timeout(12000),headers:{Accept:'application/vnd.github+json','Authorization':'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})});
 if(!r.ok){
  if((r.status===403||r.status===401)&&method==='POST'){
    document.getElementById('renderCredentials').hidden=false;
    clearRenderToken();
    throw Error('This token is not authorized to create render requests. Use an Issues: Read/write token scoped to sgurovadm/app100_operations.');
  }
  throw Error('GitHub HTTP '+r.status);
 }
 return r.json();
}
async function imageResult(n,request,x,generation){
 const started=Date.now(),key=renderRequestKey(request);
 let transientErrors=0,attempt=0,lastStage='',partialSince=0;
 const terminal=message=>{activeRenderRequests.delete(key);throw Error(message)};
 const elapsed=()=>Math.floor((Date.now()-started)/1000);
 while(Date.now()-started<RENDER_POLL_WINDOW){
   attempt++;
  if(generation!==renderGeneration)return;
  if(document.body.classList.contains('locked'))throw Error('Authentication ended.');
  let all;
  try{all=await api('/issues/'+n+'/comments?per_page=100','GET');transientErrors=0;}
  catch(err){if(generation!==renderGeneration)return;if(/GitHub HTTP (401|403|404)/.test(err.message))throw err;
    transientErrors++;x.textContent='Request #'+n+' · reconnecting to GitHub ('+elapsed()+'s)';
    await renderDelay(Math.min(8000,2000*transientErrors));continue;
  }
  const msgs=all.filter(c=>c.user?.login==='github-actions[bot]').map(c=>c.body||'');
  if(msgs.some(t=>t==='APP100_RENDER_GATEWAY_TIMEOUT corporate '+request.layout_id))throw Error('The corporate dashboard renderer exceeded the IIS gateway timeout. APP100 is configured to prefer a verified local IIS route; retry after server validation.');
  if(msgs.some(t=>t==='APP100_RENDER_ROUTE_NOT_INSTALLED service_layout'))terminal('Service Layout Studio read-only render endpoint is not installed on IIS yet. The existing application is unchanged.');
  if(msgs.some(t=>t==='APP100_RENDER_AUTH_STATUS aiworkdesk 401'))throw Error('AI Work Desk returned HTTP 401: Windows/IIS authentication did not succeed. Adding the account to Access:Admins cannot fix a Windows authentication challenge; verify the actual APP100 runner identity and IIS Negotiate credentials.');
  if(msgs.some(t=>t==='APP100_RENDER_AUTH_STATUS aiworkdesk 403'))terminal('AI Work Desk returned HTTP 403: authentication reached an authorization gate. Check the active IIS deployment appsettings.json Access:Admins and EmployeeWorkspace:Enabled against the exact APP100 renderer identity.');
  if(msgs.some(t=>t.startsWith('APP100_RENDER_AUTH_REQUIRED aiworkdesk ')))terminal('AI Work Desk returned 401 or 403 to the APP100 renderer. The exact status was not recorded by the earlier worker. Check Windows authentication and active deployed access rules.');
  if(msgs.some(t=>t==='APP100_RENDER_AUTH_REQUIRED service_layout'))throw Error('Service Layout Studio denied the APP100 renderer identity. Its Windows-cookie access policy must authorize a dedicated read-only rendering route; the app was not changed.');
  if(msgs.some(t=>t.startsWith('APP100_RENDER_AUTH_REQUIRED grid ')))terminal('Grid IIS returned HTTP 403 to the APP100 renderer Windows identity. The Grid page was not captured. An IIS administrator must verify effective Windows authentication and authorize the rendering identity or provide an approved domain render account.');
  const ready=msgs.map(t=>/^APP100_RENDER_READY ([a-z0-9_]+) (\d+) ([a-f0-9]{64}) (\d+)$/.exec(t)).filter(Boolean).at(-1);
  // Prefer an integrity-verified completed result over earlier transient failures.
  if(!ready&&msgs.some(t=>t.startsWith('APP100_RENDER_FAILED')))terminal('APP100 renderer failed. Request #'+n+'; inspect its diagnostic receipt before retrying.');
  if(generation!==renderGeneration)return;
  if(ready){
   const [,app,id,hash,count]=ready,num=Number(count);
   if(app!==request.app||Number(id)!==request.layout_id||num<1||num>34)throw Error('Render response mismatch.');
   const parts=new Map(),pattern=new RegExp('^APP100_RENDER_PART '+hash+' (\\d+)/(\\d+)\\n([A-Za-z0-9+/=]+)$');
   for(const msg of msgs){const m=pattern.exec(msg);if(!m)continue;
    const index=Number(m[1]);
    if(Number(m[2])!==num||index<1||index>num)throw Error('Invalid PNG segment.');
    if(parts.has(index)&&parts.get(index)!==m[3])throw Error('Conflicting PNG segment.');
    parts.set(index,m[3]);
   }
   if(parts.size!==num){
    if(!partialSince)partialSince=Date.now();
    x.textContent='Request #'+n+' · transferring '+parts.size+'/'+num+' screenshot parts';
    await renderDelay(1500);continue;
   }
   const bytes=Array.from({length:num},(_,i)=>atob(parts.get(i+1))).join('');
   if(bytes.length<1024||bytes.length>1572864||bytes.slice(0,8)!=='\x89PNG\r\n\x1a\n')throw Error('Invalid PNG header or size.');
   const data=Uint8Array.from(bytes,c=>c.charCodeAt(0));
   const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).map(i=>i.toString(16).padStart(2,'0')).join('');
   if(sha!==hash)throw Error('PNG hash verification failed.');
   if(generation!==renderGeneration)return;
   activeRenderRequests.delete(key);
   const url=URL.createObjectURL(new Blob([data],{type:'image/png'}));
   renderImageUrls.add(url);
   x.textContent='Rendered '+app+(request.layout_id?' · version '+request.layout_id:'');
   const img=document.createElement('img');img.className='render-preview';img.alt='APP100 live '+app+' screenshot';img.src=url;
   const expand=document.createElement('button');expand.type='button';expand.className='render-expand';expand.textContent='⛶';expand.title='Maximize render';expand.setAttribute('aria-label','Maximize render');
   const actions=document.createElement('div');actions.className='render-image-actions';actions.append(expand);
   const frame=document.createElement('div');frame.className='render-image-frame';frame.append(actions,img);x.append(frame);
   function closeFull(){
    const modal=document.getElementById('renderFullscreen');
    if(modal){modal.remove();document.body.classList.remove('render-modal-open');expand.focus()}
   }
   function openFull(){
    if(document.getElementById('renderFullscreen'))return;
    const modal=document.createElement('div');modal.id='renderFullscreen';modal.className='render-fullscreen';
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label','Maximized dashboard image');
    const bar=document.createElement('div');bar.className='render-fullscreen-bar';
    const label=document.createElement('span');label.textContent='Rendered '+app+(request.layout_id?' · version '+request.layout_id:'');
    const close=document.createElement('button');close.type='button';close.className='button';close.textContent='↙ Restore';close.setAttribute('aria-label','Restore render');
    close.addEventListener('click',closeFull);bar.append(label,close);
    const image=document.createElement('img');image.src=url;image.alt=img.alt;image.className='render-fullscreen-image';
    modal.append(bar,image);document.body.append(modal);document.body.classList.add('render-modal-open');
    modal.addEventListener('click',ev=>{if(ev.target===modal)closeFull()});
    close.focus();
   }
   expand.addEventListener('click',openFull);img.addEventListener('click',openFull);
   x.scrollIntoView({block:'nearest'});
   return;
  }
  if(generation!==renderGeneration)return;
  const progress=msgs.filter(t=>/^APP100_RENDER_PROGRESS (starting|loading|capturing|transferring)$/.test(t)).at(-1);
  const parts=msgs.filter(t=>t.startsWith('APP100_RENDER_PART ')).length;
  const stage=parts?'Transferring screenshot ('+parts+' parts)':progress?({starting:'Runner started',loading:'Loading dashboard',capturing:'Capturing viewport',transferring:'Transferring screenshot'})[progress.split(' ')[1]]:'Queued / awaiting APP100';
  if(stage!==lastStage||attempt%2===0){x.textContent='Request #'+n+' · '+stage+' · '+elapsed()+'s';lastStage=stage;}
  await renderDelay(document.hidden?8000:progress||parts?1500:3000);
 }
 if(generation!==renderGeneration)return;
 // A local polling deadline is not a failed server job. Reuse the same issue.
 x.textContent='Request #'+n+' is still pending. No duplicate render is needed.';
 const resume=document.createElement('button');resume.type='button';resume.className='button';resume.textContent='Check existing render';
 resume.addEventListener('click',async()=>{
   if(rendering||generation!==renderGeneration)return;
   rendering=true;document.getElementById('renderSend').disabled=true;resume.disabled=true;
   try{await imageResult(n,request,x,generation);}
   catch(err){if(generation===renderGeneration){x.textContent='Render unavailable: '+err.message;x.classList.add('error');}}
   finally{if(generation===renderGeneration){rendering=false;document.getElementById('renderSend').disabled=false;}}
 });
 x.append(document.createTextNode(' '),resume);
 return;

}
document.addEventListener('keydown',ev=>{
 if(ev.key==='Escape'){
  const modal=document.getElementById('renderFullscreen');
  if(modal){ev.preventDefault();const b=modal.querySelector('button');b?.click()}
 }
});
let rendering=false;
document.getElementById('renderForm').addEventListener('submit',async e=>{
 e.preventDefault();
 if(rendering||!authToken)return;
 const input=document.getElementById('renderQuestion'),q=input.value.trim();if(!q)return;
 const generation=renderGeneration;
 const provided=document.getElementById('renderAccessToken').value.trim();
 if(provided)renderAccessToken=provided;
 if(!renderAccessToken){
  const entry=document.getElementById('renderCredentials');
  entry.hidden=false;
  document.getElementById('renderAccessToken').focus();
  const note=document.getElementById('renderHelpText');
  if(note)note.textContent='Enable rendering once: create a fine-grained GitHub token for sgurovadm/app100_operations with Issues: Read/write, paste it below, then press Send. The existing health token is read-only.';
  return;
 }
 let request;try{request=parseRender(q)}catch(err){bubble(err.message,'assistant error');return}
 bubble(q,'user');input.value='';const reply=bubble('Submitting private render request…');
 rendering=true;document.getElementById('renderSend').disabled=true;
 try{
  const key=renderRequestKey(request);
  let number=activeRenderRequests.get(key);
  if(!number){
   const issue=await api('/issues','POST',{title:'APP100 render: '+request.app,body:JSON.stringify(request)});
   if(!Number.isSafeInteger(issue.number)||issue.number<=0)throw Error('Missing request ID.');
   number=issue.number;activeRenderRequests.set(key,number);
  }
  if(generation!==renderGeneration)return;
  saveRenderToken();
  await imageResult(number,request,reply,generation);
 }catch(err){
  if(generation!==renderGeneration)return;
  reply.textContent='Render unavailable: '+err.message;
  reply.classList.add('error');
  if(/403|401|access denied|Read\/write/.test(err.message)){
   input.value=q;
   document.getElementById('renderCredentials').hidden=false;
   document.getElementById('renderAccessToken').focus();
  }
 }
 finally{if(generation===renderGeneration){rendering=false;document.getElementById('renderSend').disabled=false}}
});
document.getElementById('renderShowAccess').addEventListener('click',()=>{
 document.getElementById('renderCredentials').hidden=false;
 document.getElementById('renderAccessToken').focus();
});
document.getElementById('renderTokenReplace').addEventListener('click',()=>{
 clearRenderToken();
 document.getElementById('renderCredentials').hidden=false;
 document.getElementById('renderAccessToken').focus();
});
document.getElementById('renderRemember').addEventListener('change',()=>{
 if(!document.getElementById('renderRemember').checked){
  try{localStorage.removeItem(RENDER_TOKEN_STORAGE_KEY)}catch(_){}
 }else if(renderAccessToken){
  saveRenderToken();
 }
});
document.getElementById('renderNewChat').addEventListener('click',resetRenderConversation);
document.getElementById('renderChat').addEventListener('click',e=>{
 const suggestion=e.target.closest('.render-suggestion');
 if(!suggestion)return;
 if(suggestion.dataset.sqlMode==='1'){window.openSqlInsights?.();return;}
 document.getElementById('renderQuestion').value=suggestion.dataset.prompt||'';
 document.getElementById('renderQuestion').focus();
});
document.getElementById('renderQuestion').addEventListener('keydown',e=>{
 if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();document.getElementById('renderForm').requestSubmit()}
});
