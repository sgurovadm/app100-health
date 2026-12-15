'use strict';
(() => {
 const el=id=>document.getElementById(id);
 const panel=el('sqlInsightsPanel'),tab=el('tab-render');
 if(!panel)return;
 let busy=false,epoch=0;
 const enc=new TextEncoder();

 const catalogs=new Map();
 let catalogEpoch=0;
 function catalogState(message){el('sqlObjectState').textContent=message}
 function catalogLoadedMessage(rows,target){return rows+' table/view'+(rows===1?'':'s')+' accessible to APP100 SQL worker · '+target+(rows<=1?' · other objects may be hidden by SQL permissions':'')}
 function activeCatalog(){return catalogs.get(el('sqlInsightsTarget').value)}
 function quoteIdentifier(name){return '['+name.replace(/\]/g,']]')+']'}
 function renderMatches(){
  const box=el('sqlObjectMatches');
  box.replaceChildren();
  const current=activeCatalog(),term=el('sqlObjectSearch').value.trim().toLocaleLowerCase();
  if(!current||!Array.isArray(current.rows)||current.rows.length===0){
   box.hidden=true;
   el('sqlObjectMatchCount').textContent=current?.done?'No queryable objects available.':'';
   return;
  }
  const matched=current.rows.filter(row=>(String(row[0])+'.'+String(row[1])).toLocaleLowerCase().includes(term));
  el('sqlObjectMatchCount').textContent=matched.length+' matching object'+(matched.length===1?'':'s')+
    (matched.length>40?' · showing first 40':'')+
    (current.done?'':' · catalog still loading');
  box.hidden=false;
  if(!matched.length){
   const hint=document.createElement('p');
   hint.className='sql-object-empty';
   hint.textContent='No object names match "'+el('sqlObjectSearch').value.trim()+'".';
   box.append(hint);
   return;
  }
  for(const row of matched.slice(0,40)){
   const schema=String(row[0]),object=String(row[1]),kind=String(row[2]);
   const qualified=quoteIdentifier(schema)+'.'+quoteIdentifier(object);
   const button=document.createElement('button');
   button.type='button';
   button.className='sql-object-match';
   button.setAttribute('aria-label','Insert '+qualified+' into SQL editor');
   const name=document.createElement('strong');name.className='sql-object-name';name.textContent=schema+'.'+object;
   const detail=document.createElement('span');detail.className='sql-object-type';detail.textContent=kind;
   const action=document.createElement('span');action.className='sql-object-action';action.textContent='Insert ↗';
   button.append(name,detail,action);
   button.addEventListener('click',()=>{
    const editor=el('sqlInsightsQuestion');
    const existing=editor.value;
    if(!existing.trim())editor.value='SELECT TOP (100) * FROM '+qualified;
    else{
     const start=editor.selectionStart,end=editor.selectionEnd;
     editor.value=existing.slice(0,start)+qualified+existing.slice(end);
     editor.setSelectionRange(start+qualified.length,start+qualified.length);
    }
    editor.focus();
    status('Inserted '+qualified+' into SQL editor. Review the statement before running.');
   });
   box.append(button);
  }
 }

 async function requestCatalogPage(target,offset,generation){
  const token=el('renderAccessToken').value.trim();
  if(token)renderAccessToken=token;
  if(!renderAccessToken)throw Error('Private operations access token required. Use Change render access to provide an Issues: Read/write token.');
  const request={schema:1,id:crypto.randomUUID(),action:'sql.catalog',expires_utc:new Date(Date.now()+240000).toISOString(),target,offset};
  const issue=await api('/issues','POST',{title:'APP100 SQL Catalog: '+target,body:JSON.stringify(request)});
  if(!Number.isSafeInteger(issue.number)||issue.number<1)throw Error('Catalog request ID missing.');
  saveRenderToken();
  for(let i=0;i<72;i++){
   if(generation!==catalogEpoch)return null;
   const comments=await api('/issues/'+issue.number+'/comments?per_page=100','GET');
   const receipts=comments.filter(c=>c.user?.login==='github-actions[bot]').map(c=>c.body||'');
   if(receipts.some(x=>x.startsWith('APP100_CATALOG_FAILED')))throw Error('APP100 could not initialize the catalog operation.');
   const receipt=receipts.find(x=>x.startsWith('APP100_CATALOG '));
   if(receipt){
    const n=receipt.indexOf('\n');if(n<0)throw Error('Malformed catalog receipt.');
    const data=JSON.parse(receipt.slice(n+1));
    if(data.request!==request.id||data.action!=='sql.catalog'||data.target!==target||data.offset!==offset)
     throw Error('Catalog receipt identity mismatch.');
    if(data.status!=='succeeded'){
     const code=data.sql_error;
     if(code===18452)throw Error('Northstar login denied (SQL 18452): APP100 operations must use an authorized domain identity.');
     throw Error('Catalog access denied'+(Number.isInteger(code)?' (SQL '+code+')':'')+'.');
    }
    if(!Array.isArray(data.objects)||data.objects.length>100||
       data.objects.some(row=>!Array.isArray(row)||row.length!==3||row.some(v=>typeof v!=='string')))
     throw Error('Invalid catalog object receipt.');
    return data;
   }
   await new Promise(resolve=>setTimeout(resolve,i<10?2500:4500));
  }
  throw Error('No catalog reply from APP100.');
 }
 async function loadCatalog(force=false){
  const target=el('sqlInsightsTarget').value;
  const generation=++catalogEpoch;
  const previous=catalogs.get(target);
  if(previous?.done&&!force){renderMatches();catalogState(catalogLoadedMessage(previous.rows.length,target));return}
  const data={rows:[],done:false};
  catalogs.set(target,data);renderMatches();
  catalogState('Loading queryable objects from '+target+'…');
  try{
   let offset=0,pages=0;
   while(generation===catalogEpoch&&pages<50){
    const page=await requestCatalogPage(target,offset,generation);
    if(!page)return;
    data.rows.push(...page.objects);
    pages++;
    renderMatches();
    catalogState('Loaded '+data.rows.length+' of '+page.total+' permission-filtered objects · '+target);
    if(page.next_offset===null||page.next_offset===undefined){data.done=true;break}
    if(!Number.isInteger(page.next_offset)||page.next_offset<=offset||page.next_offset>20000)
     throw Error('Invalid catalog pagination.');
    offset=page.next_offset;
   }
   if(generation!==catalogEpoch)return;
   catalogState(data.done?catalogLoadedMessage(data.rows.length,target):
    'Loaded first '+data.rows.length+' objects · catalog exceeds background page limit.');
  }catch(error){
   if(generation!==catalogEpoch)return;
   catalogState('Catalog unavailable: '+error.message);
  }
 }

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
  if(sql){status('Enter a read-only SQL SELECT statement to execute against the chosen database.');loadCatalog();el('sqlObjectSearch').focus()}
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
  const info=receipt.result;
  const shown=columns.length;
  const total=Number.isInteger(info.total_columns)?info.total_columns:shown;
  const notices=[];
  if(info.columns_truncated)notices.push('showing first '+shown+' of '+total+' columns');
  if(info.truncated)notices.push('rows capped by read-only preview limit');
  if(info.values_truncated)notices.push('long cell values shortened to 256 characters');
  label.textContent=rows.length+' row(s) · '+receipt.target+(notices.length?' · '+notices.join(' · '):'');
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
  if(!['northstar','corporate','its'].includes(target)){status('Choose an enrolled database.',true);return}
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
      throw Error(code===18452?'Northstar_live login denied (SQL 18452). APP100 operations needs a trusted domain identity authorized to connect to cis111.':code===916?'SQL Server denied database access (error 916). The SQL was submitted exactly as entered, but this identity is not authorized for that database.':'APP100 SQL execution failed'+(Number.isInteger(code)?' (SQL error/stage '+code+')':'')+'. The SQL did not return results.');
     }
     renderResult(data);
     window.healthIntelligence?.attachSqlReceipt(el('sqlInsightsOutput'),issue.number);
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
 el('sqlInsightsTarget').addEventListener('change',()=>{el('sqlObjectSearch').value='';loadCatalog();});
 el('sqlObjectSearch').addEventListener('input',renderMatches);
 el('sqlInsightsForm').addEventListener('submit',submit);
 el('sqlInsightsClear').addEventListener('click',()=>{
  el('sqlInsightsOutput').replaceChildren();status('Results cleared.');
 });
 el('sqlBackToRenderer').addEventListener('click',()=>showMode(false));
 el('renderSqlQuickButton')?.addEventListener('click',()=>showMode(true));
})();