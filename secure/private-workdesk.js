'use strict';
/* Private owner-only APP100 work queue metadata. Never uses the public health-data
   branch. Receipts contain only ID, priority, stage, category and timestamp. */
(() => {
 const byId=id=>document.getElementById(id);
 const gh='https://api.github.com/repos/sgurovadm/app100_operations';
 let cached=null, fetchedAt=0, inFlight=false, requestEpoch=0;
 // Default to the attention-first queue. Clicking a header switches to that
 // column; clicking it again reverses its order.
 let sortColumn=null, sortDirection='asc';
 const sortColumns=['priority','id','stage','category','updated_utc'];
 const stateRank={Blocked:0,InProgress:1,Open:2};
 const priorityRank={high:0,normal:1,low:2};
 function compareItems(a,b,column){
  if(column==='id')return a.id-b.id;
  if(column==='updated_utc')return String(a.updated_utc).localeCompare(String(b.updated_utc));
  if(column==='priority')return (priorityRank[a.priority?.toLowerCase()]??3)-
    (priorityRank[b.priority?.toLowerCase()]??3) ||
    String(a.priority).localeCompare(String(b.priority),undefined,{sensitivity:'base'});
  if(column==='stage')return (stateRank[a.stage]??3)-(stateRank[b.stage]??3) ||
    String(a.stage).localeCompare(String(b.stage),undefined,{sensitivity:'base'});
  return String(a.category).localeCompare(String(b.category),undefined,{sensitivity:'base',numeric:true});
 }
 function sortItems(items){
  return [...items].sort((a,b)=>{
   if(sortColumn){
    const delta=compareItems(a,b,sortColumn);
    return (sortDirection==='asc'?delta:-delta) || b.id-a.id;
   }
   return compareItems(a,b,'stage') || compareItems(a,b,'priority') ||
     compareItems(b,a,'updated_utc') || b.id-a.id;
  });
 }
 function initSorting(){
  const headings=[...byId('workTable').querySelectorAll('thead th')];
  headings.forEach((head,index)=>{
   const key=sortColumns[index];
   if(!key)return;
   const caption=head.textContent.trim();
   const button=document.createElement('button');
   button.type='button';button.className='work-sort-button';
   button.textContent=caption;
   button.title='Sort by '+caption;
   button.setAttribute('aria-label','Sort by '+caption);
   head.replaceChildren(button);
   head.setAttribute('aria-sort','none');
   button.addEventListener('click',()=>{
    if(sortColumn===key)sortDirection=sortDirection==='asc'?'desc':'asc';
    else {sortColumn=key;sortDirection=key==='updated_utc'?'desc':'asc';}
    updateSortHeaders();
    renderPrivate();
   });
  });
  updateSortHeaders();
 }
 function updateSortHeaders(){
  const heads=[...byId('workTable').querySelectorAll('thead th')];
  heads.forEach((head,index)=>{
   const chosen=sortColumns[index]===sortColumn;
   head.setAttribute('aria-sort',chosen?(sortDirection==='asc'?'ascending':'descending'):'none');
   const button=head.querySelector('button');
   if(button){
    const name=['Priority','Request','Stage','Category','Updated UTC'][index];
    const next=chosen?(sortDirection==='asc'?'descending':'ascending'):
      (index===4?'descending':'ascending');
    button.setAttribute('aria-label','Sort '+name+' '+next);
    button.textContent=name+(chosen?(sortDirection==='asc'?' ▲':' ▼'):' ↕');
   }
  });
 }
 const headers=token=>({Accept:'application/vnd.github+json',
  Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',
  'Content-Type':'application/json'});
 const fmtTime=value=>{
  if(typeof value!=='string')return '—';
  const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString():'—';
 };
 function token(){
  const supplied=byId('renderAccessToken')?.value.trim();
  if(supplied)renderAccessToken=supplied;
  return renderAccessToken||'';
 }
 function status(msg,bad=false){
  byId('workStatus').textContent=msg;
  byId('workStatus').style.color=bad?'#DC4B58':'';
 }
 function renderPrivate(){
  if(!cached||cached.status!=='available')return false;
  const body=byId('workRows'),table=byId('workTable');
  body.replaceChildren();
  byId('workMessage').classList.add('hide');
  table.classList.remove('hide');
  byId('pending').textContent=Number(cached.pending_count).toLocaleString();
  byId('pendingFoot').textContent='Open My Work assignments · APP100';
  status('Private · '+cached.pending_count+' open assignments'+(cached.limited?' · first 100 shown':''));
  // Current attention first: blocked, in progress, then open; high priority
  // before normal/low within each group, most recently updated first.
  const sorted=sortItems(cached.items);
  for(const item of sorted){
   const tr=document.createElement('tr');
   for(const value of [item.priority,'Assignment #'+item.id,item.stage,item.category,fmtTime(item.updated_utc)]){
    const td=document.createElement('td');td.textContent=String(value||'—');tr.append(td);
   }
   // The title/subject/email are deliberately not transported to GitHub.
   const request=tr.children[1];
   const link=document.createElement('a');
   link.href='https://analytics.camhydro.com/ai_devforge/My/Details/'+item.id;
   link.target='_blank';link.rel='noopener noreferrer';
   link.textContent='Assignment #'+item.id;
   request.replaceChildren(link);
   body.append(tr);
  }
  if(!cached.items.length){
   const row=document.createElement('tr'),cell=document.createElement('td');
   cell.colSpan=5;cell.textContent='No open, in-progress or blocked assignments requiring your attention.';
   row.append(cell);body.append(row);
  }
  return true;
 }
 window.renderPrivatePending=renderPrivate;
 async function fetchJson(url,options){
  const response=await fetch(url,{cache:'no-store',...options});
  if(!response.ok)throw Error('GitHub HTTP '+response.status);
  return response.json();
 }
 function validReceipt(info,id){
  if(!info||info.schema!==1||info.action!=='workdesk.pending'||info.request!==id)return false;
  if(info.status==='unavailable')return typeof info.error==='string';
  if(info.status!=='available'||!Number.isSafeInteger(info.pending_count)||info.pending_count<0||
     !Array.isArray(info.items)||info.items.length>100||typeof info.limited!=='boolean')return false;
  return info.items.every(item=>item&&Number.isSafeInteger(item.id)&&item.id>0&&
   ['priority','stage','category'].every(k=>typeof item[k]==='string'&&item[k].length<=32)&&
   typeof item.updated_utc==='string'&&Object.keys(item).sort().join(',')===
    'category,id,priority,stage,updated_utc');
 }
 async function load(force=false){
  if(inFlight||document.body.classList.contains('locked'))return;
  if(!force&&cached&&Date.now()-fetchedAt<120000){renderPrivate();return;}
  const access=token();
  if(!access){
   cached=null;
   status('Private access token needed',true);
   byId('workMessage').classList.remove('hide');
   byId('workTable').classList.add('hide');
   byId('workMessage').textContent='Live Work Desk queue is private. Open Render → Change render access and supply the existing Issues: Read/write token, then use Refresh private queue.';
   return;
  }
  const epoch=++requestEpoch;
  inFlight=true;byId('workReload').disabled=true;
  status('Checking private APP100 queue…');
  try{
   const id=crypto.randomUUID();
   const issue=await fetchJson(gh+'/issues',{method:'POST',headers:headers(access),
    body:JSON.stringify({title:'APP100 Work Desk Pending: private',
      body:JSON.stringify({schema:1,action:'workdesk.pending',id})})});
   if(!Number.isSafeInteger(issue.number)||issue.number<1)throw Error('Missing queue request ID');
   saveRenderToken();
   let receipt=null;
   for(let attempt=0;attempt<50;attempt++){
    if(epoch!==requestEpoch)return;
    const replies=await fetchJson(gh+'/issues/'+issue.number+'/comments?per_page=100',
      {headers:headers(access)});
    for(const comment of replies){
     if(comment.user?.login!=='github-actions[bot]'||typeof comment.body!=='string'||
        !comment.body.startsWith('APP100_WORKDESK_PENDING\n'))continue;
     const parsed=JSON.parse(comment.body.slice('APP100_WORKDESK_PENDING\n'.length));
     if(!validReceipt(parsed,id))throw Error('Invalid private pending receipt');
     receipt=parsed;break;
    }
    if(receipt)break;
    await new Promise(r=>setTimeout(r,attempt<12?2500:4500));
   }
   if(!receipt)throw Error('APP100 pending queue did not respond');
   if(receipt.status!=='available'){
    const message=receipt.error==='pending_view_not_authorized'?
     'APP100 SQL worker lacks SELECT on dbo.vw_App100PendingWork. Run the one-time read-only-view SQL setup.' :
     'APP100 cannot read dbo.vw_App100PendingWork yet. Run the one-time SQL view setup on APP100.';
    throw Error(message);
   }
   // Reject the legacy WorkItem/NeedsReview feed: it is not the user's
   // completion-aware assignment queue and must never be shown as pending.
   if(receipt.items.some(item=>!['Open','InProgress','Blocked'].includes(item.stage)||
       item.category!=='assignment'))
    throw Error('The APP100 SQL view is still using historical WorkItem stages. Apply the updated My Work pending-view SQL setup.');
   cached=receipt;fetchedAt=Date.now();
   renderPrivate();
  }catch(err){
   status('Private queue unavailable',true);
   byId('workMessage').classList.remove('hide');
   byId('workTable').classList.add('hide');
   byId('workMessage').textContent='Private APP100 queue: '+err.message+'. No empty-queue count was assumed.';
  }finally{
   inFlight=false;byId('workReload').disabled=false;
  }
 }
 window.refreshPrivateWorkDesk=load;
 initSorting();
 byId('workReload').addEventListener('click',()=>load(true));
 document.addEventListener('app100:tab',event=>{if(event.detail==='workdesk')load()});
})();
