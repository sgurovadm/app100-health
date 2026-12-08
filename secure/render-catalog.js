'use strict';
(() => {
 const el=id=>document.getElementById(id);
 const state={apps:[],entries:[],ready:false,override:null,token:''};
 const kindLabels={'known-route':'Page / tab','visual-template':'Visual source','view-source':'MVC source'};
 const url='https://api.github.com/repos/sgurovadm/app100_operations/contents/catalog/render-catalog.json?ref=main';
 const originalParse=parseRender;
 const norm=s=>String(s||'').toLowerCase().replace(/[_-]/g,' ').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
 const words=s=>norm(s).split(' ').filter(w=>w.length>2&&!['show','render','open','please','the','for','from','with','and','dashboard','application'].includes(w)).map(w=>w.length>4&&w.endsWith('s')?w.slice(0,-1):w);
 const status=s=>{el('renderCatalogStatus').textContent=s};
 const valid=e=>e&&e.kind==='known-route'&&/^[a-z][a-z0-9_]{0,63}$/.test(e.app)&&typeof e.route==='string'&&e.route.startsWith('/')&&!e.route.startsWith('//')&&e.route.length<=160&&!/[\x00-\x1f#]/.test(e.route);
 const request=(e,q)=>{if(!valid(e))throw Error('This source is not an independent render route. Choose a page or tab.');return {schema:1,action:'render',app:e.app,layout_id:0,query:q.slice(0,240),catalog_route:e.route};};
 function promptMatch(q) {
  const wanted=words(q);if(wanted.length<2)return null;
  const ranked=state.entries.filter(valid).map(e=>{const titles=words(e.title),hits=titles.filter(t=>wanted.includes(t)).length;
   return {e,hits,score:hits*12+words(e.app).filter(t=>wanted.includes(t)).length*3-titles.filter(t=>!wanted.includes(t)).length*3};
  }).filter(x=>x.hits>=2).sort((a,b)=>b.score-a.score);
  if(!ranked.length)return null;
  if(ranked[1]&&ranked[0].score===ranked[1].score&&ranked[0].e.route!==ranked[1].e.route)throw Error('Several reports match. Select the exact page or tab from the directory.');
  return ranked[0].e;
 }
 parseRender=function(q) {
  const text=String(q||'').trim();
  if(state.override&&state.override.query===text){const e=state.override.entry;state.override=null;return request(e,text);}
  if(state.ready){const match=promptMatch(text);if(match)return request(match,text);}
  return originalParse(text);
 };
 const picked=()=>{const v=el('renderCatalogPick').value;return /^\d+$/.test(v)?state.entries[Number(v)]:null;};
 function selectionChanged(){const e=picked(),b=el('renderCatalogUse');b.disabled=!e;b.textContent=e&&!valid(e)?'View source':'Render selection';if(e&&!valid(e))status('Source-only: '+e.title+' is not a standalone render route. You can inspect its source.');}
 function filter(){
  const app=el('renderCatalogApp').value,kind=el('renderCatalogKind').value,q=norm(el('renderCatalogSearch').value);
  const items=state.entries.filter(e=>(!app||e.app===app)&&(!kind||e.kind===kind)&&(!q||norm([e.title,e.app,e.source,e.route].join(' ')).includes(q)));
  const menu=el('renderCatalogPick'),selected=menu.value;
  menu.replaceChildren(new Option('Choose a verified page, tab or visual…',''));
  items.forEach(e=>menu.add(new Option(e.app+' · '+e.title+' ['+kindLabels[e.kind]+']',String(state.entries.indexOf(e)))));
  if([...menu.options].some(o=>o.value===selected))menu.value=selected;
  selectionChanged();
  status(items.length+' matching items · '+items.filter(valid).length+' renderable pages/tabs. Visual and view sources are not standalone routes.');
 }
 async function refresh(){
  if(!authToken){status('Unlock Health to load the private application directory.');return;}
  status('Loading verified application directory…');
  try{
   const r=await fetch(url,{cache:'no-store',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+authToken,'X-GitHub-Api-Version':'2022-11-28'}});
   if(!r.ok)throw Error('GitHub HTTP '+r.status);
   const file=await r.json();if(file.encoding!=='base64'||typeof file.content!=='string')throw Error('Unexpected catalog response.');
   const data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
   if(data.schema!==1||!Array.isArray(data.apps)||!Array.isArray(data.entries))throw Error('Invalid catalog format.');
   state.apps=data.apps.filter(a=>/^[a-z][a-z0-9_]{0,63}$/.test(a.key||''));
   state.entries=data.entries.filter(e=>e&&typeof e.app==='string'&&typeof e.title==='string'&&kindLabels[e.kind]);
   state.ready=true;
   const select=el('renderCatalogApp'),prior=select.value;select.replaceChildren(new Option('All registered apps',''));
   state.apps.forEach(a=>select.add(new Option(a.key,a.key)));if(state.apps.some(a=>a.key===prior))select.value=prior;
   filter();
  }catch(err){status('Catalog unavailable: '+err.message+'. Existing text rendering is still available.');}
 }
 ['renderCatalogApp','renderCatalogKind'].forEach(id=>el(id).addEventListener('change',filter));
 el('renderCatalogSearch').addEventListener('input',filter);
 el('renderCatalogPick').addEventListener('change',selectionChanged);
 el('renderCatalogRefresh').addEventListener('click',refresh);
 el('renderCatalogUse').addEventListener('click',()=>{
  const e=picked();if(!e)return;
  if(!valid(e)){
   if(!/^sgurovadm\/[A-Za-z0-9_.-]+$/.test(e.repository||'') || !/^[A-Za-z0-9_./-]+$/.test(e.source||'') || e.source.includes('..')){status('No verified source link available.');return;}
   window.open('https://github.com/'+e.repository+'/blob/main/'+e.source,'_blank','noopener,noreferrer');return;
  }
  const q='Show '+e.title+' in '+e.app;state.override={query:q,entry:e};el('renderQuestion').value=q;el('renderForm').requestSubmit();
 });
 function login(){if(authToken&&!state.token){state.token=authToken;refresh();}else if(!authToken&&state.token){state.token='';state.ready=false;state.entries=[];el('renderCatalogPick').replaceChildren(new Option('Unlock to load catalog',''));status('Unlock Health to load the private directory.');}}
 login();setInterval(login,1500);setInterval(()=>{if(authToken)refresh();},30*60*1000);
})();