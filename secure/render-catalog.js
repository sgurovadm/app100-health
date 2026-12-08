'use strict';
(() => {
 const el=id=>document.getElementById(id);
 const state={apps:[],entries:[],ready:false,override:null,token:''};
 const catalogUrl='https://api.github.com/repos/sgurovadm/app100_operations/contents/catalog/render-catalog.json?ref=main';
 const originalParse=parseRender;
 const saved=e=>e&&e.kind==='saved-layout'&&e.app==='studio'&&Number.isSafeInteger(e.layout_id)&&e.layout_id>0&&e.layout_id<=999999;
 const valid=e=>e&&e.kind==='known-route'&&/^[a-z][a-z0-9_]{0,63}$/.test(e.app)&&typeof e.route==='string'&&e.route.startsWith('/')&&!e.route.startsWith('//')&&e.route.length<=160&&!/[\x00-\x1f#]/.test(e.route);
 const status=s=>{el('renderCatalogStatus').textContent=s};
 const app=()=>el('renderCatalogApp').value;
 const picked=()=>{const v=el('renderCatalogPick').value;return /^\d+$/.test(v)?state.entries[Number(v)]:null};
 const visual=()=>{const v=el('renderCatalogVisual').value;return /^\d+$/.test(v)?state.entries[Number(v)]:null};
 const version=()=>{const v=el('renderCatalogLayout').value.trim();return /^[1-9]\d{0,5}$/.test(v)?Number(v):0};
 const option=(s,v)=>new Option(s,v);
 function source(e){
  if(!e||!/^sgurovadm\/[A-Za-z0-9_.-]+$/.test(e.repository||'')||!/^[A-Za-z0-9_./-]+$/.test(e.source||'')||e.source.includes('..')){status('No verified source link available.');return}
  window.open('https://github.com/'+e.repository+'/blob/main/'+e.source,'_blank','noopener,noreferrer');
 }
 function request(e,q){
  if(saved(e))return {schema:1,action:'render',app:'studio',layout_id:e.layout_id,query:q.slice(0,240)};
  if(!valid(e))throw Error('The selected item is not a verified page route.');
  return {schema:1,action:'render',app:e.app,layout_id:0,query:q.slice(0,240),catalog_route:e.route};
 }
 parseRender=function(q){
  const t=String(q||'').trim();
  if(state.override&&state.override.query===t){
   const o=state.override;state.override=null;
   if(o.version)return {schema:1,action:'render',app:'corporate',layout_id:o.version,query:t.slice(0,240)};
   return request(o.entry,t);
  }
  return originalParse(t);
 };
 function refreshSelection(){
  const e=picked(),v=visual(),a=app(),btn=el('renderCatalogUse');
  const isCorporate=a==='corporate';
  const isVersion=isCorporate&&version()>0&&!e;
  el('renderLayoutBox').hidden=!isCorporate;
  el('renderCatalogVisual').disabled=!e;
  btn.disabled=(!valid(e)&&!saved(e)&&!isVersion)&&!v;
  if(v){btn.textContent='View visual source';status('Individual visual is source-only until a verified standalone render route exists. Full-page rendering remains available.');}
  else if(e){btn.textContent='Render full viewport';status('Ready: '+e.title+' · '+(saved(e)?'SQL-backed saved Studio layout':'complete page/tab')+', captured from APP100.');}
  else if(isVersion){btn.textContent='Render full viewport';status('Ready: corporate saved dashboard version '+version()+' · complete viewport.');}
  else{btn.textContent='Render full viewport';status(a?'Select a verified page or enter a saved corporate version.':'Select an application first.');}
 }
 function populateVisuals(){
  const e=picked(),sel=el('renderCatalogVisual');
  sel.replaceChildren(option('Entire page / layout (default)',''));
  if(!e){sel.disabled=true;refreshSelection();return;}
  const a=app();
  if(!saved(e))state.entries.forEach((v,i)=>{if(v.app===a&&(v.kind==='visual-template'||v.kind==='view-source'))sel.add(option(v.title+' · source',String(i)))});
  sel.disabled=sel.options.length===1;
  refreshSelection();
 }
 function populatePages(){
  const a=app(),sel=el('renderCatalogPick'),prev=sel.value;
  sel.replaceChildren(option(a?'Select full page / tab…':'Select an application first',''));
  if(a)state.entries.forEach((e,i)=>{if(e.app===a&&(valid(e)||saved(e)))sel.add(option(e.title,String(i)))});
  sel.disabled=!a||sel.options.length===1;
  if([...sel.options].some(o=>o.value===prev))sel.value=prev;
  else sel.value='';
  populateVisuals();
 }
 function populateApps(){
  const sel=el('renderCatalogApp'),prev=sel.value;
  sel.replaceChildren(option('Select application…',''));
  state.apps.forEach(a=>sel.add(option(a.key,a.key)));
  if(state.apps.some(a=>a.key===prev))sel.value=prev;
  populatePages();
 }
 async function refresh(){
  if(!authToken){status('Unlock Health to load the verified application directory.');return}
  status('Loading verified application directory…');
  try{
   const r=await fetch(catalogUrl,{cache:'no-store',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+authToken,'X-GitHub-Api-Version':'2022-11-28'}});
   if(!r.ok)throw Error('GitHub HTTP '+r.status);
   const f=await r.json();
   if(f.encoding!=='base64'||typeof f.content!=='string')throw Error('Unexpected catalog response');
   const data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(f.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
   if(data.schema!==1||!Array.isArray(data.apps)||!Array.isArray(data.entries))throw Error('Invalid catalog format');
   state.apps=data.apps.filter(a=>/^[a-z][a-z0-9_]{0,63}$/.test(a.key||''));
   state.entries=data.entries.filter(e=>e&&typeof e.app==='string'&&typeof e.title==='string'&&['known-route','saved-layout','visual-template','view-source'].includes(e.kind));
   state.ready=true;
   populateApps();
  }catch(err){status('Catalog unavailable: '+err.message+'. Text renderer remains available.')}
 }
 el('renderCatalogApp').addEventListener('change',()=>{el('renderCatalogLayout').value='';populatePages()});
 el('renderCatalogPick').addEventListener('change',()=>{el('renderCatalogLayout').value='';populateVisuals()});
 el('renderCatalogVisual').addEventListener('change',refreshSelection);
 el('renderCatalogLayout').addEventListener('input',()=>{if(version()){el('renderCatalogPick').value='';populateVisuals()}refreshSelection()});
 el('renderCatalogRefresh').addEventListener('click',refresh);
 el('renderCatalogUse').addEventListener('click',()=>{
  const v=visual(),e=picked(),n=version();
  if(v){source(v);return}
  if(!e&&!(app()==='corporate'&&n))return;
  const q=e?'Show '+e.title+' in '+e.app:'Show corporate dashboard version '+n;
  state.override={query:q,entry:e,version:e?0:n};
  el('renderQuestion').value=q;
  el('renderForm').requestSubmit();
 });
 function login(){
  if(authToken&&!state.token){state.token=authToken;refresh()}
  else if(!authToken&&state.token){
   state.token='';state.ready=false;state.entries=[];state.apps=[];
   el('renderCatalogApp').replaceChildren(option('Unlock to load directory',''));
   el('renderCatalogPick').replaceChildren(option('Select an application first',''));
   el('renderCatalogVisual').replaceChildren(option('Entire page / layout',''));
   el('renderCatalogUse').disabled=true;status('Unlock Health to load the private directory.');
  }
 }
 login();setInterval(login,1500);setInterval(()=>{if(authToken)refresh()},30*60*1000);
})();
