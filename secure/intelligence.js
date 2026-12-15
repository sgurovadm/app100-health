/* Owner-authorized read-only inference. Provider credentials stay in private Actions. */
(function(){
'use strict';
const $=id=>document.getElementById(id), REPO='https://api.github.com/repos/sgurovadm/app100_operations';
const TITLE='APP100 Intelligence: analyze',PREFIX='APP100_INTELLIGENCE_RESULT ',OWNER=151190750;
const pointers=new Map();
let epoch=0,busy=false;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
function status(out,text){out.replaceChildren(node('span',text))}
function isUnlocked(){return !document.body.classList.contains('locked')&&Boolean(authToken)}
function canUse(){if(!isUnlocked())throw Error('Unlock Health first.')}
function requestAccess(){activateTab('render');$('renderCredentials').hidden=false;$('renderAccessToken').focus()}
async function github(path,method='GET',body){
 canUse();
 const token=(typeof renderAccessToken==='string'&&renderAccessToken)||authToken;
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),15000);
 try{
  const r=await fetch(REPO+path,{method,cache:'no-store',signal:ac.signal,
   headers:{Accept:'application/vnd.github+json','Authorization':'Bearer '+token,
   'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error('GitHub HTTP '+r.status+(r.status===401||r.status===403?' · check private Issues access':''));
  return await r.json();
 }finally{clearTimeout(timer)}
}
function issueLink(n){
 const a=node('a','Private intelligence request #'+n);
 a.href='https://github.com/sgurovadm/app100_operations/issues/'+n;
 a.target='_blank';a.rel='noopener noreferrer';return a;
}
function renderReceipt(out,n,req,r){
 if(r.schema!==1||r.id!==req.id||r.mode!==req.mode||r.provider!=='groq'||
    !['succeeded','error'].includes(r.status)||typeof r.answer!=='string'||r.answer.length>2400)
  throw Error('Invalid intelligence receipt.');
 if(r.status==='succeeded'){
  const src=r.source;
  if(!src||typeof r.model!=='string'||
     ((req.mode==='overview'||req.mode==='failure')&&(src.kind!=='health_snapshot'||src.blob!==req.source_blob))||
     (req.mode==='repository'&&(src.kind!=='repository'||src.repo!==req.repository))||
     (req.mode==='sql_receipt'&&(src.kind!=='sql_receipt'||src.issue!==req.sql_issue))||
     (req.mode==='smoke'&&src.kind!=='synthetic'))
    throw Error('Response does not match the selected evidence.');
 }
 out.replaceChildren(node('strong',r.status==='succeeded'?'Groq analysis · advisory, verify against evidence':'Analysis unavailable'),node('span',r.answer));
 if(r.status==='succeeded'){
  out.append(node('span','Model: '+r.model+' · '+r.generated_utc,'ai-evidence'));
  out.append(node('span','Evidence: '+JSON.stringify(r.source),'ai-evidence'));
 }
 out.append(issueLink(n));
}
function makeRequest(mode,question,opts={}){
 const q=question.trim();
 if(!q||q.length>1200)throw Error('Enter a question of 1–1200 characters.');
 return {schema:1,id:crypto.randomUUID(),action:'intelligence.analyze',
   expires_utc:new Date(Date.now()+15*60000).toISOString(),mode,question:q,
   source_blob:opts.blob??null,subject:opts.subject??null,repository:opts.repo??null,
   source_path:opts.path??null,sql_issue:opts.sqlIssue??null};
}
async function readIssue(n){
 if(!Number.isSafeInteger(n)||n<1||n>2147483647)throw Error('Invalid intelligence issue number.');
 const issue=await github('/issues/'+n);
 if(issue.title!==TITLE||issue.user?.id!==OWNER)throw Error('Not an owner-authorized intelligence request.');
 const req=JSON.parse(issue.body);
 if(req.schema!==1||req.action!=='intelligence.analyze'||typeof req.id!=='string')throw Error('Invalid intelligence request.');
 return req;
}
async function poll(n,req,out,valid,attempts=1){
 for(let i=0;i<attempts;i++){
  if(!valid()||!isUnlocked())return false;
  const comments=await github('/issues/'+n+'/comments?per_page=100');
  if(!valid()||!isUnlocked())return false;
  const found=comments.filter(c=>c.user?.login==='github-actions[bot]'&&typeof c.body==='string'&&c.body.startsWith(PREFIX));
  if(found.length>1)throw Error('Ambiguous intelligence receipts.');
  if(found.length===1){renderReceipt(out,n,req,JSON.parse(found[0].body.slice(PREFIX.length)));return true}
  status(out,'Request #'+n+' is awaiting a verified result. No answer has been generated yet.');
  out.append(issueLink(n));
  if(i+1<attempts)await sleep(4000);
 }
 return false;
}
async function submitRequest(req,out,valid,onIssue){
 canUse();
 if(!window.confirm(req.mode==='smoke'?'Send a fixed synthetic test prompt to Groq Cloud? No operational evidence is included.':'Send this question and its approved screened evidence to Groq Cloud for read-only analysis? Do not send sensitive or customer data.'))return false;
 status(out,'Submitting authorized intelligence request…');
 const issue=await github('/issues','POST',{title:TITLE,body:JSON.stringify(req)});
 if(!Number.isSafeInteger(issue.number)||issue.number<1||issue.user?.id!==OWNER)
  throw Error('The request was not confirmed as owner-authored.');
 if(!valid()||!isUnlocked())return false;
 onIssue(issue.number);
 return await poll(issue.number,req,out,valid,40);
}
function error(out,e){status(out,'Intelligence unavailable: '+(e?.message||String(e)))}
function fields(){
 const mode=$('intelligenceMode').value;
 $('intelligenceRepoFields').hidden=mode!=='repository';
 $('intelligenceSqlFields').hidden=mode!=='sql_receipt';
}
function generalRequest(){
 const mode=$('intelligenceMode').value,q=$('intelligenceQuestion').value;
 if(mode==='overview'){
  if(!currentHealthBlob)throw Error('No verified Health snapshot is loaded.');
  return makeRequest(mode,q,{blob:currentHealthBlob});
 }
 if(mode==='repository'){
  const repo=$('intelligenceRepo').value.trim(),path=$('intelligencePath').value.trim();
  if(!/^sgurovadm\/[A-Za-z0-9_.-]{1,100}$/.test(repo))throw Error('Enter an approved sgurovadm repository.');
  return makeRequest(mode,q,{repo,path:path||null});
 }
 const sqlIssue=Number($('intelligenceSqlIssue').value);
 if(!Number.isSafeInteger(sqlIssue)||sqlIssue<1||sqlIssue>2147483647)throw Error('Enter the completed SQL issue number.');
 return makeRequest('sql_receipt',q,{sqlIssue});
}
async function generalSubmit(e){
 e.preventDefault();if(busy)return;
 const out=$('intelligenceOutput'),generation=++epoch;
 try{
  const req=generalRequest();busy=true;$('intelligenceSend').disabled=true;$('intelligenceCheck').disabled=true;$('intelligenceSmoke').disabled=true;
  await submitRequest(req,out,()=>epoch===generation,n=>$('intelligenceLookup').value=String(n));
 }catch(e){if(epoch===generation)error(out,e)}
 finally{if(epoch===generation){busy=false;$('intelligenceSend').disabled=false;$('intelligenceCheck').disabled=false;$('intelligenceSmoke').disabled=false}}
}
async function smoke(){
 if(busy)return;
 const out=$('intelligenceOutput'),generation=++epoch;
 try{
  const req=makeRequest('smoke','Test Groq connection with synthetic data only.');
  busy=true;$('intelligenceSend').disabled=true;$('intelligenceCheck').disabled=true;$('intelligenceSmoke').disabled=true;
  await submitRequest(req,out,()=>epoch===generation,n=>$('intelligenceLookup').value=String(n));
 }catch(e){if(epoch===generation)error(out,e)}
 finally{if(epoch===generation){busy=false;$('intelligenceSend').disabled=false;$('intelligenceCheck').disabled=false;$('intelligenceSmoke').disabled=false}}
}
async function lookup(){
 if(busy)return;
 const n=Number($('intelligenceLookup').value),out=$('intelligenceOutput'),generation=++epoch;
 try{
  busy=true;$('intelligenceSend').disabled=true;$('intelligenceCheck').disabled=true;$('intelligenceSmoke').disabled=true;
  const req=await readIssue(n);
  await poll(n,req,out,()=>epoch===generation,1);
 }catch(e){if(epoch===generation)error(out,e)}
 finally{if(epoch===generation){busy=false;$('intelligenceSend').disabled=false;$('intelligenceCheck').disabled=false;$('intelligenceSmoke').disabled=false}}
}
function failurePanel(job,run,stepIndex,blob){
 const wrap=node('div',undefined,'ai-failure-panel'),out=node('div',undefined,'intelligence-output');
 const btn=node('button',stepIndex===null?'Analyze failed execution':'Analyze failed step','button');
 btn.type='button';wrap.append(btn,out);
 if(!blob||typeof run.started_local!=='string'||!Number.isSafeInteger(run.duration_seconds)){
  btn.disabled=true;status(out,'Exact retained execution evidence unavailable.');return wrap;
 }
 const subject={job:job.name,started_local:run.started_local,duration_seconds:run.duration_seconds,step_index:stepIndex};
 const key=JSON.stringify([blob,subject]);
 status(out,'Analyze retained messages and execution history. Unrestricted full logs are not included.');
 let working=false;
 const valid=()=>wrap.isConnected&&isUnlocked();
 async function checkOrSubmit(auto){
  if(working||!valid())return;
  let p=pointers.get(key);
  if(auto&&!p)return;
  working=true;btn.disabled=true;
  try{
   if(p){
    await poll(p.number,p.req,out,valid,auto?1:40);
    if(valid())btn.textContent='Check saved analysis';
   }else{
    const req=makeRequest('failure',stepIndex===null?'Explain the selected failed execution in a few sentences. Distinguish confirmed evidence from hypotheses.':'Explain the selected failed SQL Agent step in a few sentences. Distinguish confirmed evidence from hypotheses.',{blob,subject});
    await submitRequest(req,out,valid,n=>{p={number:n,req};pointers.set(key,p);$('intelligenceLookup').value=String(n)});
    if(p&&valid())btn.textContent='Check saved analysis';
   }
  }catch(e){if(valid())error(out,e)}
  finally{working=false;btn.disabled=false}
 }
 btn.addEventListener('click',()=>checkOrSubmit(false));
 if(pointers.has(key)){btn.textContent='Check saved analysis';queueMicrotask(()=>checkOrSubmit(true))}
 return wrap;
}
function attachSqlReceipt(out,n){
 if(!Number.isSafeInteger(n)||n<1)return;
 const b=node('button','Analyze this SQL result','button');b.type='button';
 b.addEventListener('click',()=>{
  activateTab('intelligence');$('intelligenceMode').value='sql_receipt';fields();
  $('intelligenceSqlIssue').value=String(n);$('intelligenceQuestion').focus();
 });
 out.append(b);
}
function clear(){
 epoch++;busy=false;pointers.clear();
 $('intelligenceSend').disabled=false;$('intelligenceCheck').disabled=false;$('intelligenceSmoke').disabled=false;
 for(const id of ['intelligenceQuestion','intelligenceLookup','intelligenceRepo','intelligencePath','intelligenceSqlIssue'])$(id).value='';
 status($('intelligenceOutput'),'Unlock Health to analyze approved evidence.');
 if($('sqlRunDialog').open)$('sqlRunDialog').close();
}
$('intelligenceMode').addEventListener('change',fields);
$('intelligenceForm').addEventListener('submit',generalSubmit);
$('intelligenceCheck').addEventListener('click',lookup);
$('intelligenceSmoke').addEventListener('click',smoke);
$('intelligenceAccess').addEventListener('click',requestAccess);
$('intelligenceOpenSql').addEventListener('click',()=>{activateTab('render');$('renderSqlQuickButton').click()});
window.healthIntelligence={failurePanel,attachSqlReceipt,clear};
fields();
})();
