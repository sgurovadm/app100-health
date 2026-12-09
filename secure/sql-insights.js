'use strict';
(() => {
 const el=id=>document.getElementById(id);
 const panel=el('sqlInsightsPanel'), tab=el('tab-render');
 if(!panel)return;
 const catalog={
  corporate:[
   {id:'layout-version-metadata',label:'Saved dashboard layout metadata',layout:true,params:'layout'},
   {id:'layout180-open-ticket-binding',label:'Verify open-ticket visual binding',layout:true,params:'layout'},
   {id:'sql-connectivity',label:'Read-only SQL connectivity check',params:'none'}
  ],
  its:[
   {id:'its-open-tickets-last-month',label:'Opened tickets — last month',params:'period'},
   {id:'sql-connectivity',label:'Read-only SQL connectivity check',params:'none'}
  ]
 };
 let busy=false,epoch=0;
 const encoder=new TextEncoder();
 function status(text,isError=false){el('sqlInsightsStatus').textContent=text;el('sqlInsightsStatus').style.color=isError?'#DC4B58':''}
 function showMode(sql){
  if(!sql)epoch++;
  tab.classList.toggle('sql-mode',sql);
  panel.hidden=!sql;
  const pill=el('sqlInsightsPill');
  if(pill)pill.setAttribute('aria-expanded',String(sql));
  if(sql){status('Select a reviewed SQL template. Only its pinned SQL is executed; the note field is not submitted.');el('sqlInsightsQuery').focus()}
 }
 window.openSqlInsights=()=>showMode(true);
 window.closeSqlInsights=()=>showMode(false);
 function populate(){
  const target=el('sqlInsightsTarget').value;
  const list=catalog[target];
  const select=el('sqlInsightsQuery'),previous=select.value;
  select.replaceChildren();
  for(const item of list){const opt=new Option(item.label,item.id);select.add(opt)}
  if(list.some(item=>item.id===previous))select.value=previous;
  queryChanged();
 }
 function queryChanged(){
  const entry=catalog[el('sqlInsightsTarget').value].find(x=>x.id===el('sqlInsightsQuery').value);
  el('sqlInsightsLayoutRow').hidden=!entry?.layout;
  el('sqlInsightsLayout').required=!!entry?.layout;
  const period=entry?.params==='period';
  el('sqlInsightsPeriod').hidden=!period;
  el('sqlInsightsStart').required=period;
  el('sqlInsightsEnd').required=period;
 }
 function paramsFor(entry){
  if(entry.params==='layout'){
   const raw=el('sqlInsightsLayout').value.trim(),id=Number(raw);
   if(!/^[1-9]\d{0,5}$/.test(raw)||!Number.isSafeInteger(id))throw Error('Enter a valid saved layout version (1–999999).');
   return {layout_version_id:id};
  }
  if(entry.params==='period'){
   const start=el('sqlInsightsStart').value,end=el('sqlInsightsEnd').value;
   if(!/^\d{4}-\d\d-\d\d$/.test(start)||!/^\d{4}-\d\d-\d\d$/.test(end)||start>=end)throw Error('Enter a valid start and exclusive end date.');
   return {month_start:start,month_end:end};
  }
  return {};
 }
 async function digest(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
 }
 function verifiedRows(payload){
  if(!payload||typeof payload!=='object'||payload.status!=='succeeded'||payload.executed!==true||
     !payload.result||!Array.isArray(payload.result.columns)||!Array.isArray(payload.result.rows))throw Error('APP100 returned an invalid SQL result receipt.');
  if(payload.result.columns.length>20||payload.result.rows.length>100)throw Error('SQL result exceeds verified limits.');
  if(payload.result.rows.some(row=>!Array.isArray(row)||row.length!==payload.result.columns.length))throw Error('SQL result column count mismatch.');
  const box=el('sqlInsightsOutput');box.replaceChildren();
  const caption=document.createElement('p');
  caption.textContent=payload.result.rows.length+' row(s) · '+payload.target+' · '+payload.query+(payload.result.truncated?' · truncated':'');
  box.append(caption);
  const table=document.createElement('table'),head=document.createElement('thead'),hr=document.createElement('tr');
  for(const name of payload.result.columns){const th=document.createElement('th');th.textContent=String(name);hr.append(th)}
  head.append(hr);table.append(head);
  const body=document.createElement('tbody');
  for(const row of payload.result.rows){const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=value===null?'—':String(value);tr.append(td)}body.append(tr)}
  table.append(body);box.append(table);
 }
 async function submit(e){
  e.preventDefault();
  if(busy)return;
  const target=el('sqlInsightsTarget').value;
  const entry=catalog[target]?.find(x=>x.id===el('sqlInsightsQuery').value);
  if(!entry){status('Choose an approved SQL query.',true);return}
  let params;
  try{params=paramsFor(entry)}catch(err){status(err.message,true);return}
  const provided=el('renderAccessToken').value.trim();
  if(provided)renderAccessToken=provided;
  if(!renderAccessToken){
   el('renderCredentials').hidden=false;
   status('Enter the private operations Issues: Read/write token under Change render access, then retry.',true);
   el('renderAccessToken').focus();return;
  }
  busy=true;el('sqlInsightsRun').disabled=true;
  const generation=++epoch;el('sqlInsightsOutput').replaceChildren();
  try{
   status('Verifying pinned SQL source and preparing approval…');
   const commitResult=await api('/commits/main','GET');
   const commit=commitResult.sha;
   if(!/^[0-9a-f]{40}$/.test(commit||''))throw Error('Could not verify the repository commit.');
   const file=await api('/contents/sql-queries/'+entry.id+'.sql?ref='+commit,'GET');
   if(file.type!=='file'||file.encoding!=='base64'||typeof file.content!=='string'||file.size>32768)throw Error('Reviewed SQL source not available.');
   const binary=atob(file.content.replace(/\s/g,''));
   const source=Uint8Array.from(binary,c=>c.charCodeAt(0));
   if(source.length!==file.size)throw Error('SQL source size did not match.');
   const sha=await digest(source);
   const canonical=JSON.stringify(Object.fromEntries(Object.entries(params).sort(([a],[b])=>a.localeCompare(b))));
   const paramHash=await digest(encoder.encode(canonical));
   const now=new Date();
   const request={
    schema:1,id:crypto.randomUUID(),action:'sql.select',
    expires_utc:new Date(now.getTime()+4*60*1000).toISOString(),
    target,query:entry.id,commit,sha256:sha,parameters:params,
    approval:['sql.select',target,entry.id,commit,sha,paramHash].join(':')
   };
   if(generation!==epoch)return;
   status('Submitting approved read-only SQL request to APP100…');
   const issue=await api('/issues','POST',{title:'APP100 SQL Insights: '+entry.id,body:JSON.stringify(request)});
   if(!Number.isSafeInteger(issue.number)||issue.number<=0)throw Error('APP100 request ID missing.');
   saveRenderToken();
   const pending=document.createElement('p');
   pending.textContent='Execution #'+issue.number+' submitted to APP100. Checking the private receipt here…';
   el('sqlInsightsOutput').replaceChildren(pending);
   for(let attempt=0;attempt<90;attempt++){
    if(generation!==epoch)return;
    const comments=await api('/issues/'+issue.number+'/comments?per_page=100','GET');
    const messages=comments.filter(c=>c.user?.login==='github-actions[bot]').map(c=>c.body||'');
    if(messages.some(x=>x.startsWith('APP100_SQL_INSIGHTS_FAILED')))throw Error('APP100 rejected or failed the approved SQL request before it could return database results.');
    const receipt=messages.find(x=>x.startsWith('APP100 SQL '));
    if(receipt){
     const pos=receipt.indexOf('\n'),data=JSON.parse(receipt.slice(pos+1));
     if(data.request!==request.id||data.target!==target||data.query!==entry.id||data.action!=='sql.select')throw Error('SQL result identity mismatch.');
     if(data.status!=='succeeded'){
      const error=data.result?.sql_error_number;
      throw Error('APP100 SQL gateway failed'+(Number.isInteger(error)?' (stage '+error+')':'')+'. No database results were returned.');
     }
     verifiedRows(data);
     status('Read-only SQL succeeded · execution #'+issue.number+' · results returned above');
     return;
    }
    status('APP100 SQL request #'+issue.number+' running…');
    await new Promise(resolve=>setTimeout(resolve,attempt<10?2500:4500));
   }
   throw Error('APP100 did not return a SQL execution receipt.');
  }catch(err){
   if(generation===epoch){
    const message='SQL unavailable: '+err.message;
    status(message,true);
    const result=el('sqlInsightsOutput');result.replaceChildren();
    const explanation=document.createElement('p');explanation.textContent=message;
    explanation.setAttribute('role','alert');result.append(explanation);
   }
  }
  finally{busy=false;el('sqlInsightsRun').disabled=false}
 }
 el('sqlInsightsTarget').addEventListener('change',populate);
 el('sqlInsightsQuery').addEventListener('change',queryChanged);
 el('sqlInsightsForm').addEventListener('submit',submit);
 el('sqlInsightsClear').addEventListener('click',()=>{el('sqlInsightsOutput').replaceChildren();status('Results cleared. Only approved SELECT queries are available.')});
 el('sqlBackToRenderer').addEventListener('click',()=>showMode(false));
 el('renderSqlQuickButton')?.addEventListener('click',()=>showMode(true));
 populate();
})();
