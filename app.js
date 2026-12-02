(function(){
'use strict';
const CARDS=[{k:'mada',n:'مدى',c:'var(--c-mada)'},{k:'visa',n:'فيزا',c:'var(--c-visa)'},{k:'master',n:'ماستركارد',c:'var(--c-master)'},{k:'amex',n:'أمريكان إكسبريس',c:'var(--c-amex)'}];
const DEFAULTS={rates:{mada:0.8,visa:2.3,master:2.3,amex:2.75},vat:true};
const XCATS=['إيجار','رواتب','كهرباء وماء','بضاعة ومشتريات','صيانة','تسويق','نثريات','أخرى'];

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const AR='٠١٢٣٤٥٦٧٨٩',FA='۰۱۲۳۴۵۶۷۸۹';
const toNum=v=>{let s=String(v??'').trim().replace(/[٠-٩]/g,d=>AR.indexOf(d)).replace(/[۰-۹]/g,d=>FA.indexOf(d)).replace(/٫/g,'.').replace(/[,،\s]/g,'');const n=parseFloat(s);return isFinite(n)?n:0};
const blank=v=>String(v??'').trim()==='';
const nf=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const fmt=n=>nf.format(Math.round((+n||0)*100)/100);
const money=n=>`<span class="num${n<0?' neg':''}">${fmt(n)}</span><span class="cur">ر.س</span>`;
const iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
const today=()=>iso(new Date());
const addDays=(s,n)=>{const d=new Date(s+'T00:00:00');d.setDate(d.getDate()+n);return iso(d)};
const dfmt=new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory',{weekday:'short',day:'numeric',month:'short'});
const dfmtY=new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory',{day:'numeric',month:'short',year:'numeric'});
const tfmt=new Intl.DateTimeFormat('ar-SA-u-nu-latn',{hour:'numeric',minute:'2-digit'});
const dshow=s=>dfmt.format(new Date(s+'T00:00:00'));
const dshowY=s=>dfmtY.format(new Date(s+'T00:00:00'));
const ls={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}},del:k=>{try{localStorage.removeItem(k)}catch(e){}}};

const S={stores:[],settings:JSON.parse(JSON.stringify(DEFAULTS)),entries:[],expenses:[],
  preset:'month',from:null,to:null,storeFilter:'all',windowStart:null,loaded:false,forceStore:null};
const storeName=id=>(S.stores.find(s=>s.id===id)||{}).name||'محل محذوف';
const isActive=s=>s.active!==false;

/* ---------- API (Google Apps Script) ---------- */
const CFG=window.MOWAZANAT_CONFIG||{};
let API=(CFG.API_URL||'').trim()||ls.get('mw-api')||'';
let PASS=ls.get('mw-pass')||'';
async function api(action,data){
  let r;try{r=await fetch(API,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,password:PASS,...(data||{})})})}
  catch(e){throw{code:'network'}}
  let j;try{j=await r.json()}catch(e){throw{code:'network'}}
  if(!j.ok){if(j.error==='auth')logout('كلمة المرور غير صحيحة');throw{code:j.error||'server',message:j.message}}
  return j.data}
const errMsg=e=>e&&e.code==='network'?'ما فيه اتصال بالخادم، تأكد من الإنترنت':e&&e.message?e.message:'صار خطأ، حاول مرة ثانية';

/* ---------- login ---------- */
function showLogin(msg){$('#login').hidden=false;$('#app').hidden=true;$('#lApiWrap').hidden=!!(CFG.API_URL||'').trim();$('#lApi').value=API;$('#lMsg').textContent=msg||'';$('#lMsg').hidden=!msg;setTimeout(()=>$('#lPass').focus(),50)}
function logout(msg){PASS='';ls.del('mw-pass');showLogin(msg)}
$('#loginForm').addEventListener('submit',async ev=>{ev.preventDefault();
  if(!(CFG.API_URL||'').trim()){API=$('#lApi').value.trim();if(!/^https:\/\/script\.google\.com\//.test(API)){$('#lMsg').hidden=false;$('#lMsg').textContent='الصق رابط الربط اللي يبدأ بـ https://script.google.com/';return}}
  PASS=$('#lPass').value;const b=$('#lBtn');b.disabled=true;b.textContent='جارٍ الدخول…';
  try{const r=await api('ping');ls.set('mw-pass',PASS);if(r&&r.created)setTimeout(()=>toast('تم ضبط كلمة المرور. احفظها عندك'),400);if(!(CFG.API_URL||'').trim())ls.set('mw-api',API);$('#lPass').value='';startApp()}
  catch(e){if(e.code!=='auth'){$('#lMsg').hidden=false;$('#lMsg').textContent=errMsg(e)}}
  finally{b.disabled=false;b.textContent='دخول'}});
$('#logoutBtn').addEventListener('click',()=>logout());

/* ---------- toast & confirm ---------- */
let tt;function toast(m){$('#toastMsg').textContent=m;$('#toast').hidden=false;clearTimeout(tt);tt=setTimeout(()=>$('#toast').hidden=true,2600)}
function armed(btn,label,fn){if(btn.classList.contains('armed')){btn.classList.remove('armed');btn.textContent=label;fn();return}
  btn.classList.add('armed');btn.textContent='اضغط مرة ثانية للتأكيد';setTimeout(()=>{if(btn.isConnected){btn.classList.remove('armed');btn.textContent=label}},4000)}
function setSync(t){$('#sync').textContent=t}

/* ---------- calculation ---------- */
function calc(e,useCurrent){const rates=(!useCurrent&&e.rates&&Object.keys(e.rates).length&&e.rates)||S.settings.rates;const vatOn=(!useCurrent&&typeof e.vat==='boolean')?e.vat:S.settings.vat;
  let total=0,fee=0;const by={};for(const c of CARDS){const a=+e[c.k]||0,f=a*(+rates[c.k]||0)/100;by[c.k]={a,f};total+=a;fee+=f}
  const vat=vatOn?fee*0.15:0,ded=fee+vat,net=total-ded;const rec=(e.received===null||e.received===undefined||e.received==='')?null:+e.received;
  return{total,fee,vat,ded,net,by,rec,diff:rec===null?null:rec-net}}
function status(c){if(c.rec===null)return'<span class="pill idle">بانتظار الإيداع</span>';
  if(Math.abs(c.diff)<1)return'<span class="pill good">مطابق</span>';
  return c.diff<0?`<span class="pill bad">ناقص ${fmt(-c.diff)}</span>`:`<span class="pill warn">زائد ${fmt(c.diff)}</span>`}

/* ---------- data ---------- */
const windowFor=()=>[S.from,addDays(today(),-120)].sort()[0];
let refreshing=null,firstLoad=true;
function refresh(){if(refreshing)return refreshing;const ws=windowFor();setSync('جارٍ التحديث…');
  refreshing=api('getAll',{from:ws}).then(d=>{S.windowStart=ws;S.stores=d.stores||[];S.settings={rates:{...DEFAULTS.rates,...((d.settings||{}).rates||{})},vat:(d.settings||{}).vat!==false};
    S.entries=d.entries||[];S.expenses=d.expenses||[];S.loaded=true;setSync('محفوظ أونلاين ✓ · '+tfmt.format(new Date()));
    renderRates();renderAll();
    if(firstLoad&&S.stores.length){firstLoad=false;const st=ls.get('mw-store');if(S.stores.some(s=>s.id===st&&isActive(s)))$('#eStore').value=st;loadEntry()}})
  .catch(e=>{if(e.code!=='auth'){setSync('تعذّر التحديث');toast(errMsg(e))}})
  .finally(()=>{refreshing=null});return refreshing}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&PASS&&S.loaded)refresh()});

/* ---------- ranges ---------- */
function setPreset(p){S.preset=p;const t=today();let f=t,to=t;
  if(p==='yesterday'){f=to=addDays(t,-1)}
  else if(p==='week'){f=addDays(t,-6)}
  else if(p==='month'){f=t.slice(0,8)+'01'}
  else if(p==='lastmonth'){const first=t.slice(0,8)+'01';to=addDays(first,-1);f=to.slice(0,8)+'01'}
  else if(p==='custom'){f=$('#rFrom').value||S.from||addDays(t,-30);to=$('#rTo').value||S.to||t}
  if(f>to)[f,to]=[to,f];S.from=f;S.to=to;$('#rFrom').value=f;$('#rTo').value=to;
  document.querySelectorAll('#presets button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.p===p));
  $('#customRange').hidden=p!=='custom';ls.set('mw-preset',p);
  if(S.loaded&&windowFor()<S.windowStart)refresh();renderAll()}
const inRange=r=>r.date>=S.from&&r.date<=S.to&&(S.storeFilter==='all'||r.storeId===S.storeFilter);

/* ---------- selects ---------- */
function fillStoreSelect(sel,withAll,activeOnly){const v=sel.value;
  const list=activeOnly?S.stores.filter(s=>isActive(s)||s.id===S.forceStore):S.stores;
  sel.innerHTML=(withAll?'<option value="all">كل المحلات</option>':'')+list.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}${isActive(s)?'':' (موقوف)'}</option>`).join('');
  if([...sel.options].some(o=>o.value===v))sel.value=v}

/* ---------- SUMMARY ---------- */
function renderSummary(){
  const noStores=S.loaded&&!S.stores.length;
  $('#sumEmpty').hidden=!noStores;['#sumBody','#sumMid','#storeCard'].forEach(s=>$(s).hidden=noStores);
  if(noStores){$('#sumEmpty').innerHTML=`<div class="card empty"><h2>ابدأ بإضافة محلاتك</h2><p>أضف المحلات ونسب خصم البنك مرة وحدة، بعدها سجّل موازنة كل يوم وراح يظهر هنا الملخص: كم بعت شبكة، كم خصم البنك، كم المصروفات، وكم المتبقي.</p><a class="btn primary" href="#setup" style="text-decoration:none">إضافة محل</a></div>`}
  const E=S.entries.filter(inRange),X=S.expenses.filter(inRange);
  let T={total:0,fee:0,vat:0,ded:0,net:0},by={};CARDS.forEach(c=>by[c.k]={a:0,f:0});
  let recExp=0,recSum=0,recN=0,pending=0;const perStore={};const rows=[];
  for(const e of E){const c=calc(e);rows.push({e,c});for(const k in T)T[k]+=c[k];CARDS.forEach(x=>{by[x.k].a+=c.by[x.k].a;by[x.k].f+=c.by[x.k].f});
    if(c.rec===null)pending++;else{recExp+=c.net;recSum+=c.rec;recN++}
    const p=perStore[e.storeId]||(perStore[e.storeId]={total:0,ded:0,net:0,x:0});p.total+=c.total;p.ded+=c.ded;p.net+=c.net}
  let xTotal=0;for(const x of X){xTotal+=+x.amount||0;const p=perStore[x.storeId]||(perStore[x.storeId]={total:0,ded:0,net:0,x:0});p.x+=+x.amount||0}
  const remain=T.net-xTotal;const days=new Set(E.map(e=>e.date)).size;
  const rangeTxt=S.from===S.to?dshowY(S.from):`${dshowY(S.from)} – ${dshowY(S.to)}`;
  $('#tiles').innerHTML=[
    ['إجمالي مبيعات الشبكة',money(T.total),`${days} يوم مسجّل · ${rangeTxt}`],
    ['خصم البنك',money(T.ded),S.settings.vat?`عمولة ${fmt(T.fee)} + ضريبة ${fmt(T.vat)}`:'عمولة البنك'],
    ['الصافي بعد الخصم',money(T.net),'المفروض ينزل في الحساب'],
    ['المصروفات',money(xTotal),`${X.length} مصروف`],
  ].map(([a,b,c])=>`<div class="tile"><span>${a}</span><b>${b}</b><em>${esc(c)}</em></div>`).join('')+
    `<div class="tile hero"><span>المتبقي</span><b>${fmt(remain)}<span class="cur">ر.س</span></b><em>الصافي − المصروفات</em></div>`;
  $('#effRate').textContent=T.total?`متوسط الخصم ${(T.ded/T.total*100).toFixed(2)}٪`:'';
  $('#bars').innerHTML=CARDS.map(c=>{const a=by[c.k].a,pct=T.total?a/T.total*100:0;
    return`<div class="bar-row"><div class="name"><i class="dot" style="background:${c.c}"></i>${c.n}</div><div class="track"><i style="width:${pct.toFixed(1)}%;background:${c.c}"></i></div><div class="val">${money(a)}<small>${pct.toFixed(0)}٪ · خصم ${fmt(by[c.k].f)}</small></div></div>`}).join('');
  const rd=recSum-recExp;
  $('#recon').innerHTML=`<div><span>المتوقع (${recN} موازنة)</span><b>${money(recExp)}</b></div><div><span>المودَع فعلياً</span><b>${money(recSum)}</b></div><div><span>الفرق</span><b class="${rd<-0.99?'neg':''}">${fmt(rd)}</b></div>`;
  $('#reconNote').textContent=pending?`${pending} موازنة ما سجّلت لها المبلغ المودَع بعد. افتحها من الجدول تحت وأضف المبلغ لما ينزل.`:(E.length?'كل الموازنات في هذه الفترة لها مبلغ مودَع.':'');
  const ids=Object.keys(perStore);$('#storeCard').hidden=noStores||S.storeFilter!=='all'||S.stores.length<2;
  $('#storeTbl').innerHTML=`<thead><tr><th>المحل</th><th class="n">الشبكة</th><th class="n">خصم البنك</th><th class="n">الصافي</th><th class="n">المصروفات</th><th class="n">المتبقي</th></tr></thead><tbody>`+
    (ids.length?ids.sort((a,b)=>perStore[b].total-perStore[a].total).map(id=>{const p=perStore[id];return`<tr><td>${esc(storeName(id))}</td><td class="n">${fmt(p.total)}</td><td class="n">${fmt(p.ded)}</td><td class="n">${fmt(p.net)}</td><td class="n">${fmt(p.x)}</td><td class="n${p.net-p.x<0?' neg':''}"><b>${fmt(p.net-p.x)}</b></td></tr>`}).join(''):`<tr><td colspan="6" class="muted">لا توجد بيانات في هذه الفترة</td></tr>`)+'</tbody>';
  ids.sort((a,b)=>perStore[b].total-perStore[a].total);
  rows.sort((a,b)=>a.e.date<b.e.date?1:a.e.date>b.e.date?-1:storeName(a.e.storeId).localeCompare(storeName(b.e.storeId),'ar'));
  const showStore=S.storeFilter==='all';
  $('#exportBtn').hidden=!rows.length;
  $('#dayTbl').innerHTML=`<thead><tr><th>التاريخ</th>${showStore?'<th>المحل</th>':''}${CARDS.map(c=>`<th class="n">${c.n}</th>`).join('')}<th class="n">الإجمالي</th><th class="n">الخصم</th><th class="n">الصافي</th><th class="n">المودَع</th><th>الحالة</th></tr></thead><tbody>`+
    (rows.length?rows.map(({e,c})=>`<tr class="click" data-s="${esc(e.storeId)}" data-d="${esc(e.date)}" tabindex="0"><td>${esc(dshow(e.date))}</td>${showStore?`<td>${esc(storeName(e.storeId))}</td>`:''}${CARDS.map(x=>`<td class="n">${c.by[x.k].a?fmt(c.by[x.k].a):'–'}</td>`).join('')}<td class="n"><b>${fmt(c.total)}</b></td><td class="n">${fmt(c.ded)}</td><td class="n">${fmt(c.net)}</td><td class="n">${c.rec===null?'–':fmt(c.rec)}</td><td>${status(c)}</td></tr>`).join('')
    :`<tr><td colspan="${(showStore?2:1)+CARDS.length+5}"><div class="empty"><p>${S.loaded?'ما فيه موازنات مسجّلة في هذه الفترة.':'جارٍ تحميل الموازنات…'}</p>${S.loaded&&S.stores.length?'<a class="btn primary" href="#entry" style="text-decoration:none">سجّل موازنة اليوم</a>':''}</div></td></tr>`)+'</tbody>'+
    (rows.length>1?`<tfoot><tr><td>المجموع</td>${showStore?'<td></td>':''}${CARDS.map(x=>`<td class="n">${fmt(by[x.k].a)}</td>`).join('')}<td class="n">${fmt(T.total)}</td><td class="n">${fmt(T.ded)}</td><td class="n">${fmt(T.net)}</td><td class="n">${recN?fmt(recSum):'–'}</td><td></td></tr></tfoot>`:'');
  renderCards(rows,perStore,ids,T,showStore);
}
function renderCards(rows,perStore,ids,T,showStore){
  $('#dayCards').innerHTML=rows.length?rows.map(({e,c})=>`<div class="mcard" role="button" tabindex="0" data-s="${esc(e.storeId)}" data-d="${esc(e.date)}">
    <div class="mh"><b>${esc(dshow(e.date))}${showStore?` · ${esc(storeName(e.storeId))}`:''}</b>${status(c)}</div>
    <div class="mg"><div><span>الإجمالي</span><strong>${fmt(c.total)}</strong></div><div><span>خصم البنك</span><strong>${fmt(c.ded)}</strong></div><div><span>الصافي</span><strong>${fmt(c.net)}</strong></div></div>
    <div class="chips">${CARDS.filter(x=>c.by[x.k].a).map(x=>`<span><i class="dot" style="background:${x.c}"></i>${x.n} ${fmt(c.by[x.k].a)}</span>`).join('')}${c.rec!==null?`<span>المودَع ${fmt(c.rec)}</span>`:''}</div>
    ${e.note?`<div class="note">${esc(e.note)}</div>`:''}</div>`).join('')+(rows.length>1?`<div class="mcards-foot"><span>المجموع (${rows.length})</span><span>${money(T.total)}</span></div>`:'')
    :`<div class="empty"><p>${S.loaded?'ما فيه موازنات مسجّلة في هذه الفترة.':'جارٍ تحميل الموازنات…'}</p>${S.loaded&&S.stores.length?'<a class="btn primary" href="#entry" style="text-decoration:none">سجّل موازنة اليوم</a>':''}</div>`;
  $('#storeCards').innerHTML=ids.length?ids.map(id=>{const p=perStore[id],r=p.net-p.x;return`<div class="mcard" style="cursor:default">
    <div class="mh"><b>${esc(storeName(id))}</b><span class="${r<0?'neg':''}" style="font-weight:600">${money(r)}</span></div>
    <div class="mg"><div><span>الشبكة</span><strong>${fmt(p.total)}</strong></div><div><span>خصم البنك</span><strong>${fmt(p.ded)}</strong></div><div><span>المصروفات</span><strong>${fmt(p.x)}</strong></div></div></div>`}).join(''):'<p class="muted small" style="margin:0">لا توجد بيانات في هذه الفترة</p>'}
function openEntry(s,d){S.forceStore=s;fillStoreSelect($('#eStore'),false,true);$('#eStore').value=s;$('#eDate').value=d;location.hash='#entry';loadEntry()}
$('#dayTbl').addEventListener('click',e=>{const tr=e.target.closest('tr.click');if(tr)openEntry(tr.dataset.s,tr.dataset.d)});
$('#dayCards').addEventListener('click',e=>{const c=e.target.closest('.mcard[data-d]');if(c)openEntry(c.dataset.s,c.dataset.d)});
$('#dayCards').addEventListener('keydown',e=>{const c=e.target.closest('.mcard[data-d]');if(c&&e.key==='Enter')openEntry(c.dataset.s,c.dataset.d)});
$('#dayTbl').addEventListener('keydown',e=>{const tr=e.target.closest('tr.click');if(tr&&e.key==='Enter')openEntry(tr.dataset.s,tr.dataset.d)});

/* ---------- export CSV ---------- */
$('#exportBtn').addEventListener('click',()=>{
  const E=S.entries.filter(inRange).sort((a,b)=>a.date<b.date?-1:1);
  const q=v=>`"${String(v).replace(/"/g,'""')}"`;
  const lines=[['التاريخ','المحل',...CARDS.map(c=>c.n),'الإجمالي','عمولة البنك','الضريبة','إجمالي الخصم','الصافي','المودع فعلياً','الفرق','ملاحظة'].map(q).join(',')];
  for(const e of E){const c=calc(e);lines.push([e.date,storeName(e.storeId),...CARDS.map(x=>c.by[x.k].a.toFixed(2)),c.total.toFixed(2),c.fee.toFixed(2),c.vat.toFixed(2),c.ded.toFixed(2),c.net.toFixed(2),c.rec===null?'':c.rec.toFixed(2),c.diff===null?'':c.diff.toFixed(2),e.note||''].map(q).join(','))}
  lines.push('');lines.push(q('المصروفات'));lines.push(['التاريخ','المحل','البند','المبلغ','ملاحظة'].map(q).join(','));
  for(const x of S.expenses.filter(inRange).sort((a,b)=>a.date<b.date?-1:1))lines.push([x.date,storeName(x.storeId),x.category,(+x.amount).toFixed(2),x.note||''].map(q).join(','));
  const url=URL.createObjectURL(new Blob(['﻿'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=`mowazanat_${S.from}_${S.to}.csv`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)});

/* ---------- ENTRY ---------- */
function buildCardInputs(){$('#cardInputs').innerHTML=CARDS.map(c=>`<div class="card-in"><label for="e_${c.k}"><i class="dot" style="background:${c.c}"></i>${c.n}<span class="rate" id="er_${c.k}"></span></label><input type="text" inputmode="decimal" class="amt" id="e_${c.k}" placeholder="0.00"></div>`).join('')}
function formEntry(){const o={received:blank($('#eReceived').value)?null:toNum($('#eReceived').value)};CARDS.forEach(c=>o[c.k]=toNum($('#e_'+c.k).value));return o}
let loadedEntry=null,loadSeq=0;
const entryRates=()=>(loadedEntry&&loadedEntry.rates&&Object.keys(loadedEntry.rates).length)?loadedEntry.rates:S.settings.rates;
const entryVat=()=>loadedEntry&&typeof loadedEntry.vat==='boolean'?loadedEntry.vat:S.settings.vat;
function renderCalc(){const c=calc({...formEntry(),rates:entryRates(),vat:entryVat()});const rates=entryRates();
  CARDS.forEach(x=>{const el=$('#er_'+x.k);if(el)el.textContent=`${rates[x.k]}٪`});
  $('#calcRates').textContent=loadedEntry?'بنسب يوم التسجيل':'بالنسب الحالية';
  $('#calc').innerHTML=CARDS.filter(x=>c.by[x.k].a).map(x=>`<div class="row"><span>خصم ${x.n} (${rates[x.k]}٪ من ${fmt(c.by[x.k].a)})</span><span>${fmt(c.by[x.k].f)}</span></div>`).join('')+
    `<div class="row"><span>إجمالي الشبكة</span><span>${money(c.total)}</span></div>`+
    (entryVat()?`<div class="row"><span>ضريبة ١٥٪ على العمولة</span><span>${fmt(c.vat)}</span></div>`:'')+
    `<div class="row"><span>إجمالي خصم البنك</span><span class="neg">${fmt(c.ded)}</span></div>`+
    `<div class="row total"><span>الصافي المتوقع في الحساب</span><span>${money(c.net)}</span></div>`+
    (c.rec!==null?`<div class="row"><span>المودَع فعلياً</span><span>${money(c.rec)}</span></div><div class="row"><span>الحالة</span><span>${status(c)}</span></div>`:'')}
async function loadEntry(){const s=$('#eStore').value,d=$('#eDate').value,seq=++loadSeq;loadedEntry=null;
  CARDS.forEach(c=>$('#e_'+c.k).value='');$('#eReceived').value='';$('#eNote').value='';$('#editChip').hidden=true;$('#eDelete').hidden=true;$('#eSave').textContent='حفظ الموازنة';
  renderRecent();
  if(!s||!d){renderCalc();return}
  let e=S.entries.find(x=>x.storeId===s&&x.date===d);
  if(!e&&S.windowStart&&d<S.windowStart){try{e=await api('getEntry',{storeId:s,date:d})}catch(err){}}
  if(seq!==loadSeq)return;
  if(e){loadedEntry=e;CARDS.forEach(c=>$('#e_'+c.k).value=e[c.k]?e[c.k]:'');$('#eReceived').value=e.received===null||e.received===undefined?'':e.received;$('#eNote').value=e.note||'';
    $('#editChip').hidden=false;$('#eDelete').hidden=false;$('#eSave').textContent='حفظ التعديل'}
  renderCalc()}
function renderRecent(){const s=$('#eStore').value;const R=S.entries.filter(e=>e.storeId===s).sort((a,b)=>a.date<b.date?1:-1).slice(0,10);
  $('#recent').innerHTML=R.length?R.map(e=>{const c=calc(e);return`<div class="li" style="cursor:pointer" data-d="${esc(e.date)}" tabindex="0"><div class="grow">${esc(dshow(e.date))}<div class="small muted">صافي ${fmt(c.net)}</div></div><span class="amt-v">${money(c.total)}</span>${status(c)}</div>`}).join('')
    :`<p class="muted small" style="margin:0">${s?'ما فيه موازنات مسجّلة لهذا المحل بعد.':'اختر المحل.'}</p>`}
$('#recent').addEventListener('click',e=>{const li=e.target.closest('[data-d]');if(li){$('#eDate').value=li.dataset.d;loadEntry()}});
$('#recent').addEventListener('keydown',e=>{const li=e.target.closest('[data-d]');if(li&&e.key==='Enter'){$('#eDate').value=li.dataset.d;loadEntry()}});
$('#eStore').addEventListener('change',()=>{S.forceStore=null;ls.set('mw-store',$('#eStore').value);loadEntry()});
$('#eDate').addEventListener('change',loadEntry);
$('#entryForm').addEventListener('input',renderCalc);
$('#eClear').addEventListener('click',()=>{$('#eDate').value=today();loadEntry()});
$('#entryForm').addEventListener('submit',async ev=>{ev.preventDefault();
  const s=$('#eStore').value,d=$('#eDate').value;if(!s){toast('أضف محل أولاً من صفحة المحلات');return}if(!d)return;
  const f=formEntry();if(!CARDS.some(c=>f[c.k])&&f.received===null){toast('اكتب مبلغ واحد على الأقل');return}
  const rates={...entryRates()},vat=entryVat();const c=calc({...f,rates,vat});
  const entry={storeId:s,storeName:storeName(s),date:d,...f,note:$('#eNote').value.trim(),rates,vat,
    total:+c.total.toFixed(2),ded:+c.ded.toFixed(2),net:+c.net.toFixed(2),diff:c.diff===null?'':+c.diff.toFixed(2)};
  const b=$('#eSave');b.disabled=true;b.textContent='جارٍ الحفظ…';
  try{await api('saveEntry',{entry});loadedEntry={id:`${s}_${d}`,...entry};$('#editChip').hidden=false;$('#eDelete').hidden=false;toast(`تم حفظ موازنة ${storeName(s)} · ${dshow(d)}`);renderCalc();refresh()}
  catch(err){toast(errMsg(err))}finally{b.disabled=false;b.textContent=loadedEntry?'حفظ التعديل':'حفظ الموازنة'}});
$('#eDelete').addEventListener('click',()=>armed($('#eDelete'),'حذف',async()=>{const s=$('#eStore').value,d=$('#eDate').value;
  try{await api('deleteEntry',{id:`${s}_${d}`});S.entries=S.entries.filter(e=>!(e.storeId===s&&e.date===d));toast('تم حذف الموازنة');loadEntry();refresh()}catch(e){toast(errMsg(e))}}));

/* ---------- EXPENSES ---------- */
$('#xCat').innerHTML=XCATS.map(c=>`<option>${c}</option>`).join('');
function renderExpenses(){const X=S.expenses.filter(inRange).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:String(b.createdAt).localeCompare(String(a.createdAt)));
  $('#xRangeLbl').textContent=(S.from===S.to?dshowY(S.from):`${dshowY(S.from)} – ${dshowY(S.to)}`)+(S.storeFilter==='all'?'':` · ${storeName(S.storeFilter)}`);
  const tot=X.reduce((s,x)=>s+(+x.amount||0),0);const by={};X.forEach(x=>by[x.category]=(by[x.category]||0)+(+x.amount||0));
  const cats=Object.keys(by).sort((a,b)=>by[b]-by[a]);
  $('#xBars').innerHTML=cats.length?cats.map(k=>{const p=tot?by[k]/tot*100:0;return`<div class="bar-row"><div class="name">${esc(k)}</div><div class="track"><i style="width:${p.toFixed(1)}%;background:var(--accent)"></i></div><div class="val">${money(by[k])}<small>${p.toFixed(0)}٪</small></div></div>`}).join('')+`<div class="bar-row" style="border-top:1px solid var(--line);padding-top:10px"><div class="name">المجموع</div><div></div><div class="val"><b>${money(tot)}</b></div></div>`
    :'<p class="muted small" style="margin:0">ما فيه مصروفات في هذه الفترة.</p>';
  $('#xList').innerHTML=X.length?X.map(x=>`<div class="li"><div class="grow"><b>${esc(x.category)}</b>${x.note?` · <span class="muted">${esc(x.note)}</span>`:''}<div class="small muted">${esc(dshow(x.date))} · ${esc(storeName(x.storeId))}</div></div><span class="amt-v">${money(+x.amount||0)}</span><button type="button" class="btn danger sm" data-del="${esc(x.id)}">حذف</button></div>`).join('')
    :`<p class="muted small" style="margin:0">${S.loaded?'ما فيه مصروفات مسجّلة في هذه الفترة. أضف أول مصروف من النموذج فوق.':'جارٍ التحميل…'}</p>`}
$('#xList').addEventListener('click',e=>{const b=e.target.closest('[data-del]');if(!b)return;armed(b,'حذف',async()=>{b.disabled=true;try{await api('deleteExpense',{id:b.dataset.del});S.expenses=S.expenses.filter(x=>x.id!==b.dataset.del);renderAll();toast('تم حذف المصروف')}catch(err){b.disabled=false;toast(errMsg(err))}})});
$('#xForm').addEventListener('submit',async ev=>{ev.preventDefault();
  const s=$('#xStore').value,amt=toNum($('#xAmt').value);if(!s){toast('أضف محل أولاً');return}if(!(amt>0)){toast('اكتب مبلغ المصروف');return}
  const b=$('#xSave');b.disabled=true;b.textContent='جارٍ الإضافة…';
  try{await api('addExpense',{expense:{storeId:s,storeName:storeName(s),date:$('#xDate').value||today(),category:$('#xCat').value,amount:amt,note:$('#xNote').value.trim()}});
    $('#xAmt').value='';$('#xNote').value='';toast(`تمت إضافة ${fmt(amt)} ر.س`);refresh()}catch(err){toast(errMsg(err))}finally{b.disabled=false;b.textContent='إضافة المصروف'}});

/* ---------- SETUP: stores ---------- */
let busyStore=null;
function renderStores(){if(busyStore)return;
  $('#sList').innerHTML=S.stores.length?S.stores.map(s=>{const on=isActive(s);return`<div class="li store-row" data-id="${esc(s.id)}">
    <div class="store-name"><input type="text" value="${esc(s.name)}" aria-label="اسم المحل" id="sn_${esc(s.id)}">${on?'<span class="pill good">شغّال</span>':'<span class="pill warn">موقوف</span>'}</div>
    <div class="actions"><button type="button" class="btn sm" data-save>حفظ الاسم</button>
    <button type="button" class="btn sm" data-toggle>${on?'إيقاف':'إعادة تشغيل'}</button>
    <button type="button" class="btn danger sm" data-rm>حذف نهائي</button></div>
    <div class="confirm" hidden></div></div>`}).join('')
  :`<p class="muted small" style="margin:0">${S.loaded?'ما فيه محلات بعد. اكتب اسم أول محل وأضفه.':'جارٍ التحميل…'}</p>`}
$('#sList').addEventListener('click',async e=>{const li=e.target.closest('[data-id]');if(!li)return;const id=li.dataset.id;const st=S.stores.find(s=>s.id===id);if(!st)return;
  const sv=e.target.closest('[data-save]');if(sv){const n=li.querySelector('input').value.trim();if(!n)return;sv.disabled=true;try{await api('updateStore',{id,name:n});toast('تم تعديل الاسم');refresh()}catch(err){toast(errMsg(err))}finally{sv.disabled=false}}
  const tg=e.target.closest('[data-toggle]');if(tg){const on=isActive(st);tg.disabled=true;try{await api('updateStore',{id,active:!on});st.active=!on;renderAll();toast(on?`تم إيقاف ${st.name}`:`تم تشغيل ${st.name}`)}catch(err){tg.disabled=false;toast(errMsg(err))}}
  if(e.target.closest('[data-rm]')){const box=li.querySelector('.confirm');box.hidden=false;box.innerHTML='<span class="muted small">جارٍ حساب البيانات المرتبطة…</span>';busyStore=id;
    let c;try{c=await api('storeCounts',{id})}catch(err){busyStore=null;box.innerHTML=`<span class="small neg">${esc(errMsg(err))}</span>`;return}
    box.innerHTML=`<p class="small" style="margin:0 0 8px"><b>حذف "${esc(st.name)}" نهائياً</b> مع ${c.entries} موازنة و${c.expenses} مصروف. ما تقدر ترجعها بعد الحذف.${isActive(st)?'<br><span class="muted">إذا المحل تقفل وتبي تحتفظ بأرقامه، استخدم "إيقاف" بدل الحذف.</span>':''}</p>
      <div class="actions"><button type="button" class="btn sm" data-cancel>إلغاء</button><button type="button" class="btn danger armed sm" data-confirm>نعم، احذف المحل وكل بياناته</button></div>`}
  if(e.target.closest('[data-cancel]')){busyStore=null;renderStores()}
  const cf=e.target.closest('[data-confirm]');if(cf){cf.disabled=true;cf.textContent='جارٍ الحذف…';li.querySelector('[data-cancel]').disabled=true;
    try{await api('deleteStore',{id});busyStore=null;if(S.storeFilter===id)S.storeFilter='all';S.stores=S.stores.filter(s=>s.id!==id);S.entries=S.entries.filter(x=>x.storeId!==id);S.expenses=S.expenses.filter(x=>x.storeId!==id);
      toast(`تم حذف ${st.name} وكل بياناته`);renderAll();refresh()}
    catch(err){busyStore=null;toast(errMsg(err));renderStores()}}});
$('#sForm').addEventListener('submit',async ev=>{ev.preventDefault();const n=$('#sName').value.trim();if(!n)return;const b=ev.target.querySelector('button');b.disabled=true;
  try{const s=await api('addStore',{name:n});$('#sName').value='';toast(`تمت إضافة ${n}`);await refresh();if(s&&s.id&&!$('#eStore').value){$('#eStore').value=s.id;loadEntry()}}catch(e){toast(errMsg(e))}finally{b.disabled=false}});

/* ---------- SETUP: rates ---------- */
function buildRateInputs(){$('#rateInputs').innerHTML=CARDS.map(c=>`<div class="card-in"><label for="r_${c.k}"><i class="dot" style="background:${c.c}"></i>${c.n} (٪)</label><input type="text" inputmode="decimal" class="amt" id="r_${c.k}"></div>`).join('')}
function renderRates(){CARDS.forEach(c=>{const el=$('#r_'+c.k);if(document.activeElement!==el)el.value=S.settings.rates[c.k]});$('#rVat').checked=!!S.settings.vat}
$('#rForm').addEventListener('submit',async ev=>{ev.preventDefault();const rates={};CARDS.forEach(c=>rates[c.k]=toNum($('#r_'+c.k).value));const b=ev.target.querySelector('button[type=submit]');b.disabled=true;
  try{await api('saveSettings',{settings:{rates,vat:$('#rVat').checked}});S.settings={rates,vat:$('#rVat').checked};toast('تم حفظ النسب');renderAll()}catch(e){toast(errMsg(e))}finally{b.disabled=false}});

/* ---------- views ---------- */
const VIEWS=['summary','entry','expenses','setup'];
function route(){const v=VIEWS.includes(location.hash.slice(1))?location.hash.slice(1):'summary';
  VIEWS.forEach(x=>$('#v-'+x).hidden=x!==v);
  document.querySelectorAll('#nav a').forEach(a=>{if(a.dataset.v===v)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});window.scrollTo(0,0)}
window.addEventListener('hashchange',route);

function renderAll(){fillStoreSelect($('#fStore'),true);fillStoreSelect($('#eStore'),false,true);fillStoreSelect($('#xStore'),false,true);
  if(S.storeFilter!=='all'&&!S.stores.some(s=>s.id===S.storeFilter))S.storeFilter='all';$('#fStore').value=S.storeFilter;
  if(S.storeFilter!=='all'&&[...$('#xStore').options].some(o=>o.value===S.storeFilter))$('#xStore').value=S.storeFilter;
  $('#noActive').hidden=!S.loaded||!S.stores.length||S.stores.some(isActive);
  renderSummary();renderExpenses();renderStores();renderRecent();if(!loadedEntry)renderCalc()}

/* ---------- boot ---------- */
buildCardInputs();buildRateInputs();renderRates();
$('#eDate').value=today();$('#xDate').value=today();
document.querySelectorAll('#presets button').forEach(b=>b.addEventListener('click',()=>setPreset(b.dataset.p)));
['#rFrom','#rTo'].forEach(s=>$(s).addEventListener('change',()=>setPreset('custom')));
$('#fStore').addEventListener('change',()=>{S.storeFilter=$('#fStore').value;renderAll()});
route();setPreset(ls.get('mw-preset')||'month');

function startApp(){$('#login').hidden=true;$('#app').hidden=false;firstLoad=true;refresh()}
if(API&&PASS)startApp();else showLogin();
})();
