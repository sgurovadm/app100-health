'use strict';
(() => {
 const el=id=>document.getElementById(id);
 const panel=el('sqlInsightsPanel'),tab=el('tab-render');
 if(!panel)return;
 let busy=false,epoch=0;
 const enc=new TextEncoder();
 function status(message,error=false){
  const target=el('sqlInsightsStatus');
  target.textContent=message;
  target.style.color=error?'#DC4B58':'';
 }
 function showMode(sql){
  if(!sql)epoch++;
  tab.classList.toggle('sql-mode',sql);
  panel.hidden=!sql;
  el('sqlInsightsPill')?.setAttribute('aria-expanded',String(sql));
  if(sql){status('Enter a read-only SQL SELECT statement to execute against the chosen database.');el('sqlInsightsQuestion').focus()}
 }
 window.openSqlInsights=()=>showMode(true);
 window.closeSqlInsights=()=>showMode(false);
 function validate(sql){
  if(typeof sql!=='string'||sql.length<8||sql.length>2048)throw Error('SQL must be between 8 and 2048 characters.');
  const text=sql.trim();
  if(!/^(SELECT|WITH)\s/i.test(text))throw Error('Only read-only SELECT / WITH statements are accepted.');
  if(/;|--|\/\*|\*\/|\x00/i.test(text))throw Error('Only one statement is accepted; remove semicolons and SQL comments.');
  if(/\b(INTO|INSERT|UPDATE|DELETE|MERGE|UPSERT|CREATE|DROP|ALTER|TRUNCATE|EXEC(?:UTE)?|CALL|GRANT|REVOKE|DENY|BACKUP|RESTORE|DBCC|USE|DECLARE|WAITFOR|OPENROWSET|OPENDATASOURCE|OPENQUERY|BULK|KILL|SHUTDOWN|RECONFIGURE|ENABLE|DISABLE|sp_[a-z0-9_]+|xp_[a-z0-9_]+)\b/i.test(text))
   throw Error('The SQL includes an operation not permitted by the read-only gateway.');
  return text;
 }
 async function sha(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 }
 function renderResult(receipt){
  if(receipt.status!=='succeeded'||receipt.executed!==true||!receipt.result||
     !Array.isArray(receipt.result.columns)||!Array.isArray(receipt.result.rows))throw Error('Invalid APP100 SQL result.');
  const {columns,rows}=receipt.result;
  if(columns.length>20||rows.length>100||rows.some(row=>!Array.isArray(row)||row.length!==columns.length))
   throw Error('APP100 SQL result exceeded its verified bounds.');
  const area=el('sqlInsightsOutput');
  area.replaceChildren();
  const label=document.createElement('p');
  label.textContent=rows.length+' row(s) · '+receipt.target+(receipt.result.truncated?' · truncated':'');
  area.append(label);
  if(!columns.length)return;
  const table=document.createElement('table'),thead=document.createElement('thead'),tr=document.createElement('tr');
  for(const col of columns){const th=document.createElement('th');th.textContent=String(col);tr.append(th)}
  thead.append(tr);table.append(thead);
  const body=document.createElement('tbody');
  for(const row of rows){
   const tr=document.createElement('tr');
   for(const item of row){const td=document.createElement('td');td.textContent=item===null?'NULL':String(item);tr.append(td)}
   body.append(tr);
  }
  table.append(body);area.append(table);
 }
 async function submit(e){
  e.preventDefault();
  if(busy)return;
  let sql;
  try{sql=validate(el('sqlInsightsQuestion').value)}catch(error){status(error.message,true);return}
  const target=el('sqlInsightsTarget').value;
  if(!['corporate','its'].includes(target)){status('Choose an enrolled database.',true);return}
  const supplied=el('renderAccessToken').value.trim();
  if(supplied)renderAccessToken=supplied;
  if(!renderAccessToken){
   el('renderCredentials').hidden=false;
   status('Enter the GitHub Issues read/write token under Change render access, then run SQL again.',true);
   el('renderAccessToken').focus();return;
  }
  busy=true;el('sqlInsightsRun').disabled=true;
  const generation=++epoch;
  el('sqlInsightsOutput').replaceChildren();
  try{
   const checksum=await sha(enc.encode(sql));
   const req={
    schema:1,id:crypto.randomUUID(),action:'sql.text',
    expires_utc:new Date(Date.now()+240000).toISOString(),
    target,query:'ad-hoc',sql,sha256:checksum,
    approval:'sql.text:'+target+':'+checksum
   };
   if(generation!==epoch)return;
   status('Submitting the entered SQL to APP100…');
   const issue=await api('/issues','POST',{title:'APP100 SQL Text: ad-hoc',body:JSON.stringify(req)});
   if(!Number.isSafeInteger(issue.number)||issue.number<=0)throw Error('SQL execution request ID missing.');
   saveRenderToken();
   status('Executing SQL on APP100 · request #'+issue.number);
   for(let attempt=0;attempt<85;attempt++){
    if(generation!==epoch)return;
    const comments=await api('/issues/'+issue.number+'/comments?per_page=100','GET');
    const messages=comments.filter(c=>c.user?.login==='github-actions[bot]').map(c=>c.body||'');
    if(messages.some(x=>x.startsWith('APP100_SQL_INSIGHTS_FAILED')))
     throw Error('APP100 rejected the SQL request before executing it.');
    const receipt=messages.find(x=>x.startsWith('APP100 SQL '));
    if(receipt){
     const start=receipt.indexOf('\n');
     if(start<0)throw Error('Malformed SQL execution receipt.');
     const data=JSON.parse(receipt.slice(start+1));
     if(data.request!==req.id||data.action!=='sql.text'||data.query!=='ad-hoc'||data.target!==target)
      throw Error('SQL execution receipt did not match the submitted statement.');
     if(data.status!=='succeeded'){
      const code=data.result?.sql_error_number;
      throw Error(code===916?'SQL Server denied this account access to the referenced database (error 916). The SQL was submitted exactly as entered, but APP100 requires authorized database access.':'APP100 SQL execution failed'+(Number.isInteger(code)?' (SQL error/stage '+code+')':'')+'. The SQL did not return results.');
     }
     renderResult(data);
     status('SQL executed successfully · request #'+issue.number);
     return;
    }
    await new Promise(done=>setTimeout(done,attempt<12?2500:4500));
   }
   throw Error('No verified SQL execution receipt was returned.');
  }catch(error){
   if(generation===epoch){
    const message='SQL unavailable: '+error.message;
    status(message,true);
    const box=el('sqlInsightsOutput');box.replaceChildren();
    const p=document.createElement('p');p.textContent=message;p.setAttribute('role','alert');box.append(p);
  }
  }finally{busy=false;el('sqlInsightsRun').disabled=false}
 }
 el('sqlInsightsForm').addEventListener('submit',submit);
 el('sqlInsightsClear').addEventListener('click',()=>{
  el('sqlInsightsOutput').replaceChildren();status('Results cleared.');
 });
 el('sqlBackToRenderer').addEventListener('click',()=>showMode(false));
 el('renderSqlQuickButton')?.addEventListener('click',()=>showMode(true));
})();