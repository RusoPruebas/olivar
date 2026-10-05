/* Olivar · Cuaderno de campaña de la aceituna */
(function(){
"use strict";

/* ---------- utilidades ---------- */
const $ = s => document.querySelector(s);
const h = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const nf0 = new Intl.NumberFormat("es-ES",{maximumFractionDigits:0,useGrouping:"always"});
const nf1 = new Intl.NumberFormat("es-ES",{minimumFractionDigits:1,maximumFractionDigits:1,useGrouping:"always"});
const nf2 = new Intl.NumberFormat("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:"always"});
const kg = n => nf0.format(Math.round(n||0));
const pct = n => nf1.format(n)+" %";
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);
const parseNum = v => { if (v==null) return NaN; const s=String(v).trim().replace(/\s/g,"").replace(/\./g,"").replace(",","."); return s===""?NaN:Number(s); };
const parseDec = v => { if (v==null) return NaN; const s=String(v).trim().replace(",","."); return s===""?NaN:Number(s); };
const decTxt = n => isFinite(n) ? String(n).replace(".",",") : "";
const fin = n => typeof n==="number" && isFinite(n);
function todayStr(){ const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function dParts(s){ return s.split("-").map(Number); }
function fmtDay(s,opt){ const [y,m,d]=dParts(s); return new Date(y,m-1,d).toLocaleDateString("es-ES",opt||{weekday:"long",day:"numeric",month:"long"}); }
const shortDay = s => fmtDay(s,{weekday:"short",day:"numeric",month:"short"});
const campOf = s => { const [y,m]=dParts(s); return m>=10 ? y : y-1; };
const campLabel = c => c + "/" + String(c+1).slice(2);
const utc = (y,m,d) => Date.UTC(y,m-1,d);
const DAY = 86400000;
const dayIdx = (s, camp) => { const [y,m,d]=dParts(s); return Math.round((utc(y,m,d)-utc(camp,10,1))/DAY); };
const strFromUtc = t => { const d=new Date(t); return d.getUTCFullYear()+"-"+String(d.getUTCMonth()+1).padStart(2,"0")+"-"+String(d.getUTCDate()).padStart(2,"0"); };
const PALETTE = ["#6E7D2C","#9A7208","#6A3F5B","#2F6E6A","#A3512E","#4C5A1E","#7A6A9E","#3D5C8A"];
function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function lsSet(k,v){ try{ localStorage.setItem(k,v); }catch(e){} }

/* ---------- datos (Supabase + cola sin conexión) ---------- */
const CFG = window.OLIVAR_CONFIG || {};
const CONFIG_OK = !!(CFG.supabaseUrl && CFG.supabaseKey) && !/TU-PROYECTO|PEGA_AQUI/.test(CFG.supabaseUrl + CFG.supabaseKey);
const SB = (CONFIG_OK && window.supabase) ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "olivar.auth" }
}) : null;

const S = { user:null, explos:[], exp:null, rol:null, fincas:[], recogidas:[], cfg:{}, queue:[], syncing:false, lastSync:null, chan:null };
const UI = { tab: lsGet("olivar.tab") || "inicio", camp: null, fFinca: "", flash: null };
const descuento = () => fin(S.cfg.descuento) ? S.cfg.descuento : 0;

/* Una recogida = un día en una finca, con uno o varios vales de báscula.
   Cada vale lleva sus kilos y, cuando llega, su análisis. */
function valesOf(r){
  if (Array.isArray(r.vales) && r.vales.length) return r.vales;
  return [{ albaran:r.albaran, kilos:r.kilos||0, neto: fin(r.rend)? r.rend : undefined }];
}
const hasAna = v => fin(v.mg) || fin(v.neto);
const rendUso = v => fin(v.neto) ? v.neto : fin(v.mg) ? Math.max(0, v.mg - descuento()) : NaN;
const mgSeco = v => fin(v.mg) && fin(v.hum) && v.hum<100 ? v.mg/(1-v.hum/100) : NaN;

function cleanObj(o){
  if (Array.isArray(o)) return o.map(cleanObj);
  if (o && typeof o==="object"){ const r={}; for (const k in o){ const v=o[k]; if (v!==undefined && !(typeof v==="number" && !isFinite(v))) r[k]=cleanObj(v); } return r; }
  return o;
}

/* caché local por explotación: datos + cambios pendientes de enviar */
const cacheKey = e => "olivar.c." + e;
function loadCache(e){
  let j={}; try{ j=JSON.parse(lsGet(cacheKey(e))||"null")||{}; }catch(x){}
  S.fincas=j.fincas||[]; S.recogidas=j.recogidas||[]; S.cfg=j.cfg||{}; S.queue=j.queue||[]; S.lastSync=j.lastSync||null;
}
function saveCache(){
  if (!S.exp) return;
  try{ localStorage.setItem(cacheKey(S.exp), JSON.stringify({fincas:S.fincas, recogidas:S.recogidas, cfg:S.cfg, queue:S.queue, lastSync:S.lastSync})); }
  catch(e){ toast("El móvil no tiene espacio para guardar más datos sin conexión. Conéctate para enviarlos."); }
}
function enqueue(op){
  S.queue = S.queue.filter(q=>!(q.k===op.k && q.id===op.id && q.e===op.e));
  S.queue.push(op); saveCache();
}

async function putItem(kind, obj){
  obj = cleanObj(obj);
  const arr=S[kind]; const i=arr.findIndex(x=>x.id===obj.id);
  if (i>=0) arr[i]=obj; else arr.push(obj);
  enqueue({ k:kind, op:"up", id:obj.id, row:obj, e:S.exp });
  render(); flush();
}
async function delItem(kind, id){
  S[kind]=S[kind].filter(x=>x.id!==id);
  enqueue({ k:kind, op:"del", id, e:S.exp });
  render(); flush();
}
async function saveCfg(patch){
  S.cfg = Object.assign({}, S.cfg, patch);
  enqueue({ k:"cfg", op:"up", id:"cfg", row:S.cfg, e:S.exp });
  render(); flush();
}

const isNetErr = err => !navigator.onLine || /fetch|network|load failed|timeout|abort/i.test(String(err && (err.message||err)));
function rowFor(o){ const r={ explotacion_id:o.e, id:o.id, datos:o.row }; if (o.k==="recogidas") r.fecha=o.row.fecha; return r; }

async function flush(){
  if (!SB || S.syncing || !S.exp || !S.user || !navigator.onLine){ setSync(); return; }
  S.syncing=true; setSync();
  let sent=0, dropped=0;
  try{
    while (S.queue.length){
      const q=S.queue[0];
      const batch=[q];
      if (q.op==="up" && q.k!=="cfg"){
        for (let i=1; i<S.queue.length && batch.length<200; i++){ const o=S.queue[i]; if (o.k===q.k && o.op==="up" && o.e===q.e) batch.push(o); else break; }
      }
      let res;
      try{
        if (q.k==="cfg") res = await SB.from("explotaciones").update({ ajustes:q.row }).eq("id", q.e);
        else if (q.op==="up") res = await SB.from(q.k).upsert(batch.map(rowFor), { onConflict:"explotacion_id,id" });
        else res = await SB.from(q.k).delete().eq("explotacion_id", q.e).eq("id", q.id);
      }catch(err){ res={ error:err }; }
      if (res.error){
        if (isNetErr(res.error)) break;
        if (res.status===401 || /jwt/i.test(res.error.message||"")){ try{ await SB.auth.refreshSession(); }catch(e){} break; }
        dropped += batch.length;
        toast(res.error.code==="42501" ? "No tienes permiso para ese cambio y se ha descartado." : "Un cambio no se ha podido guardar en el servidor y se ha descartado.");
      } else sent += batch.length;
      S.queue.splice(0, batch.length); saveCache();
    }
    if (!S.queue.length) S.lastSync=Date.now();
  } finally {
    S.syncing=false; saveCache(); setSync();
  }
  if (dropped) pull();
}

async function fetchAll(table, exp){
  const out=[];
  for (let from=0;; from+=1000){
    let res;
    try{ res = await SB.from(table).select("id,datos").eq("explotacion_id", exp).order("id").range(from, from+999); }
    catch(e){ return null; }
    if (res.error) return null;
    out.push(...res.data);
    if (res.data.length<1000) break;
  }
  return out;
}
async function pull(){
  if (!SB || !S.exp || !S.user || !navigator.onLine) return;
  const exp=S.exp;
  const [f, r, e] = await Promise.all([
    fetchAll("fincas", exp), fetchAll("recogidas", exp),
    SB.from("explotaciones").select("nombre,ajustes").eq("id", exp).maybeSingle().then(x=>x, err=>({error:err}))
  ]);
  if (exp!==S.exp || f===null || r===null) return;
  let fincas=f.map(x=>Object.assign({}, x.datos, {id:x.id}));
  let recs=r.map(x=>Object.assign({}, x.datos, {id:x.id}));
  let cfg = (e && !e.error && e.data) ? (e.data.ajustes||{}) : S.cfg;
  if (e && e.data){ const ex=S.explos.find(x=>x.id===exp); if (ex && ex.nombre!==e.data.nombre){ ex.nombre=e.data.nombre; saveExplos(); } }
  // lo que aún no se ha enviado manda sobre lo del servidor
  for (const q of S.queue){
    if (q.e!==exp) continue;
    if (q.k==="cfg"){ cfg=q.row; continue; }
    let arr=(q.k==="fincas"?fincas:recs).filter(x=>x.id!==q.id);
    if (q.op==="up") arr.push(q.row);
    if (q.k==="fincas") fincas=arr; else recs=arr;
  }
  S.fincas=fincas; S.recogidas=recs; S.cfg=cfg; S.lastSync=Date.now();
  saveCache(); render(); refreshPendSheet(); setSync();
}
let syncAt=0;
async function sync(force){
  if (!force && Date.now()-syncAt<15000) return;
  syncAt=Date.now();
  await flush(); await pull();
}

function subscribe(){
  if (!SB) return;
  if (S.chan){ SB.removeChannel(S.chan); S.chan=null; }
  const exp=S.exp; let t=null;
  const kick=()=>{ clearTimeout(t); t=setTimeout(()=>{ if (S.syncing) kick(); else pull(); }, 900); };
  S.chan = SB.channel("olivar-"+exp)
    .on("postgres_changes", { event:"INSERT", schema:"public", table:"recogidas", filter:"explotacion_id=eq."+exp }, kick)
    .on("postgres_changes", { event:"UPDATE", schema:"public", table:"recogidas", filter:"explotacion_id=eq."+exp }, kick)
    .on("postgres_changes", { event:"DELETE", schema:"public", table:"recogidas" }, kick)
    .on("postgres_changes", { event:"INSERT", schema:"public", table:"fincas", filter:"explotacion_id=eq."+exp }, kick)
    .on("postgres_changes", { event:"UPDATE", schema:"public", table:"fincas", filter:"explotacion_id=eq."+exp }, kick)
    .on("postgres_changes", { event:"DELETE", schema:"public", table:"fincas" }, kick)
    .subscribe();
}

function setSync(){
  const el=$("#sync"); if (!el) return;
  const n=S.queue.length, off=!navigator.onLine;
  el.classList.toggle("offline", off);
  el.classList.toggle("pending", !off && (n>0 || S.syncing));
  $("#sync-n").textContent = n ? String(n) : "";
  el.title = off ? `Sin conexión${n?`: ${n} cambios esperando`:""}` : n ? `Enviando ${n} cambios…` : "Todo guardado en el servidor";
  el.setAttribute("aria-label", el.title);
}
function syncInfo(){
  const n=S.queue.length;
  if (!navigator.onLine) toast(n ? `Sin conexión. ${n} ${n===1?"cambio guardado":"cambios guardados"} en el móvil; se enviarán al volver la cobertura.` : "Sin conexión. Lo que anotes se guarda en el móvil y se enviará después.");
  else { toast(n ? `Enviando ${n} ${n===1?"cambio":"cambios"}…` : "Todo guardado en el servidor."); sync(true); }
}

/* ---------- cálculos ---------- */
const fincaById = id => S.fincas.find(f=>f.id===id);
const fincaName = id => (fincaById(id)||{}).nombre || "Finca borrada";
function fincaColor(id){ const f=fincaById(id); if (f && f.color) return f.color; const i=S.fincas.findIndex(x=>x.id===id); return PALETTE[(i<0?0:i)%PALETTE.length]; }
const sortFincas = () => [...S.fincas].sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
function campaigns(){
  const set=new Set([campOf(todayStr())]); S.recogidas.forEach(r=>set.add(campOf(r.fecha)));
  return [...set].sort((a,b)=>b-a);
}
function recsOf(camp, fincaId){ return S.recogidas.filter(r=>campOf(r.fecha)===camp && (!fincaId || r.fincaId===fincaId)); }
function stats(recs){
  let total=0, euros=0, nVales=0;
  const w = () => ({k:0,s:0});
  const MG=w(), HUM=w(), AC=w(), NETO=w(), USO=w();
  let pendKg=0, pendN=0, aceite=0, usaMG=false;
  const days=new Map();
  for (const r of recs){
    for (const v of valesOf(r)){
      const k=v.kilos||0; total+=k; nVales++;
      if (fin(v.mg)){ MG.k+=k; MG.s+=k*v.mg; }
      if (fin(v.hum)){ HUM.k+=k; HUM.s+=k*v.hum; }
      if (fin(v.acidez)){ AC.k+=k; AC.s+=k*v.acidez; }
      if (fin(v.neto)){ NETO.k+=k; NETO.s+=k*v.neto; }
      const u=rendUso(v); if (fin(u)){ USO.k+=k; USO.s+=k*u; aceite+=k*u/100; if (!fin(v.neto)) usaMG=true; }
      if (!hasAna(v)){ pendKg+=k; pendN++; }
    }
    if (fin(r.precio)) euros+=(r.kilos||0)*r.precio;
    days.set(r.fecha,(days.get(r.fecha)||0)+(r.kilos||0));
  }
  const avg = o => o.k ? o.s/o.k : NaN;
  let best=null; for (const [d,k] of days) if (!best || k>best.k) best={d,k};
  return { total, nVales, nDays:days.size, days, mg:avg(MG), hum:avg(HUM), acidez:avg(AC), neto:avg(NETO), uso:avg(USO), kgUso:USO.k, aceite, usaMG, pendKg, pendN, euros, best, avg: days.size? total/days.size : 0 };
}
function rendTxt(st){
  const p=[]; if (fin(st.mg)) p.push("MG "+pct(st.mg)); if (fin(st.neto)) p.push("rend. neto "+pct(st.neto)); return p.join(", ");
}
function pendientes(){
  const out=[];
  for (const r of S.recogidas) valesOf(r).forEach((v,i)=>{ if (!hasAna(v)) out.push({r,v,i}); });
  return out.sort((a,b)=>a.r.fecha.localeCompare(b.r.fecha));
}

/* ---------- render ---------- */
function render(){
  const camps=campaigns();
  if (UI.camp==null || !camps.includes(UI.camp)) UI.camp = camps[0];
  $("#camp").innerHTML = camps.map(c=>`<option value="${c}" ${c===UI.camp?"selected":""}>Campaña ${campLabel(c)}</option>`).join("");
  const ex=S.explos.find(x=>x.id===S.exp); $("#exp-name").textContent = ex ? ex.nombre : "";
  document.querySelectorAll(".tab[data-tab]").forEach(b=>b.setAttribute("aria-current", b.dataset.tab===UI.tab?"page":"false"));
  const m=$("#main");
  if (UI.tab==="diario") m.innerHTML=viewDiario();
  else if (UI.tab==="fincas") m.innerHTML=viewFincas();
  else if (UI.tab==="datos") m.innerHTML=viewDatos();
  else m.innerHTML=viewInicio();
  if (UI.flash){ const el=document.getElementById("d-"+UI.flash); if (el){ el.scrollIntoView({block:"start"}); el.classList.add("flash"); } UI.flash=null; }
}

function emptyFincas(){
  return `<div class="empty"><h3>Da de alta tu primera finca</h3><p>Con el nombre basta para empezar. Superficie y número de olivos permiten calcular kilos por hectárea y por árbol.</p><button class="btn primary" data-action="nueva-finca">Añadir finca</button></div>`;
}
function pendCard(){
  const p=pendientes(); if (!p.length) return "";
  const k=p.reduce((a,x)=>a+(x.v.kilos||0),0);
  return `<div class="card pend-card"><div class="txt"><b>${p.length} ${p.length===1?"vale":"vales"} sin análisis</b><div class="small">${kg(k)} kg esperando la materia grasa de la cooperativa</div></div><button class="btn primary" data-action="pendientes">Anotar análisis</button></div>`;
}

function viewInicio(){
  if (!S.fincas.length) return `<h1 class="view-title">Tu campaña de aceituna</h1>`+emptyFincas();
  const recs=recsOf(UI.camp); const st=stats(recs);
  let out = `<section class="hero"><div class="kg">${kg(st.total)}<small>kg</small></div>
    <div class="sub">${st.nDays? `En <b>${st.nDays}</b> ${st.nDays===1?"día":"días"} de recogida y <b>${st.nVales}</b> ${st.nVales===1?"vale":"vales"}${fin(st.mg)?`, con una materia grasa media de <b>${pct(st.mg)}</b>`:""}.` : `Todavía no hay recogidas en la campaña ${campLabel(UI.camp)}.`}</div></section>`;
  out += pendCard();
  if (!recs.length){
    return out + `<div class="empty"><h3>Anota tu primera recogida</h3><p>Fecha, finca y los kilos de cada vale. El análisis lo añades cuando te lo den.</p><button class="btn primary" data-action="nueva-recogida">Anotar recogida</button></div>`;
  }
  out += `<div class="card strip"><h3>Días de recogida<span class="aside">Toca un día para verlo</span></h3><div class="strip-wrap">${stripSvg(UI.camp, st.days)}</div>
    <div class="legend">Menos kg <i style="background:var(--s1)"></i><i style="background:var(--s2)"></i><i style="background:var(--s3)"></i><i style="background:var(--s4)"></i> Más kg</div></div>`;
  const sorted=[...recs].sort((a,b)=>b.fecha.localeCompare(a.fecha));
  const last=sorted[0]; const lastK=st.days.get(last.fecha);
  const t=todayStr(); const [ty,tm,td]=dParts(t); const tU=utc(ty,tm,td);
  const wd=(new Date(tU).getUTCDay()+6)%7; const monday=strFromUtc(tU-wd*DAY);
  const wk=recs.filter(r=>r.fecha>=monday && r.fecha<=t).reduce((a,r)=>a+(r.kilos||0),0);
  out += `<div class="figs">
    <div class="fig"><div class="v">${kg(lastK)}<small>kg</small></div><div class="l">Última recogida, ${h(fmtDay(last.fecha,{day:"numeric",month:"short"}))}</div></div>
    <div class="fig"><div class="v">${kg(wk)}<small>kg</small></div><div class="l">Esta semana</div></div>
    <div class="fig"><div class="v">${kg(st.avg)}<small>kg</small></div><div class="l">Media por día</div></div>
    <div class="fig"><div class="v">${st.aceite? kg(st.aceite):"—"}<small>${st.aceite?"kg":""}</small></div><div class="l">Aceite estimado</div></div>
  </div>`;
  out += `<div class="card"><h3>Por finca<span class="aside">${campLabel(UI.camp)}</span></h3>${fincaBars(recs, st.total)}</div>`;
  return out;
}

function fincaBars(recs, total){
  const by=new Map(); recs.forEach(r=>by.set(r.fincaId,(by.get(r.fincaId)||[]).concat(r)));
  const rows=[...by.entries()].map(([id,rs])=>({id, st:stats(rs), f:fincaById(id)})).sort((a,b)=>b.st.total-a.st.total);
  const max=rows.length? rows[0].st.total||1 : 1;
  return `<div class="bars">`+rows.map(r=>{
    const meta=[nf1.format(total? r.st.total/total*100:0)+" % del total"];
    if (r.f && r.f.ha>0) meta.push(kg(r.st.total/r.f.ha)+" kg/ha");
    if (r.f && r.f.olivos>0) meta.push(nf1.format(r.st.total/r.f.olivos)+" kg/olivo");
    const rt=rendTxt(r.st); if (rt) meta.push(rt);
    return `<div class="bar-row link" data-action="ver-finca" data-id="${h(r.id)}" role="button" tabindex="0"><span class="n"><span class="dot" style="background:${fincaColor(r.id)}"></span>${h(fincaName(r.id))}</span><span class="k">${kg(r.st.total)} kg</span><div class="track"><div class="fill" style="width:${(r.st.total/max*100).toFixed(1)}%;background:${fincaColor(r.id)}"></div></div><div class="meta">${h(meta.join(", "))}</div></div>`;
  }).join("")+`</div>`;
}

function stripSvg(camp, days){
  const start=utc(camp,10,1);
  let endT=utc(camp+1,3,31);
  for (const d of days.keys()){ const [y,m,dd]=dParts(d); endT=Math.max(endT, utc(y,m,dd)); }
  const n=Math.round((endT-start)/DAY)+1;
  const off=(new Date(start).getUTCDay()+6)%7;
  const cols=Math.ceil((n+off)/7);
  const C=13, G=3, L=16, T=16;
  let max=0; for (const v of days.values()) max=Math.max(max,v);
  const W=L+cols*(C+G), H=T+7*(C+G);
  let s=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calendario de la campaña con los kilos de cada día">`;
  ["L","","X","","V","",""].forEach((t,i)=>{ if(t) s+=`<text x="0" y="${T+i*(C+G)+C-2}" font-size="10" fill="var(--ink-2)" font-family="Barlow,sans-serif">${t}</text>`; });
  const months=["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  let lastM=-1;
  for (let i=0;i<n;i++){
    const t=start+i*DAY, ds=strFromUtc(t), idx=i+off, col=Math.floor(idx/7), row=idx%7;
    const mo=new Date(t).getUTCMonth();
    if (mo!==lastM){ s+=`<text x="${L+(row===0?col:col+1)*(C+G)}" y="11" font-size="10.5" fill="var(--ink-2)" font-family="Barlow,sans-serif">${months[mo]}</text>`; lastM=mo; }
    const v=days.get(ds)||0; let fill="var(--s0)";
    if (v>0){ const q=v/max; fill = q<=.25?"var(--s1)":q<=.5?"var(--s2)":q<=.75?"var(--s3)":"var(--s4)"; }
    const lbl=shortDay(ds)+(v?": "+kg(v)+" kg":": sin recogida");
    s+=`<rect x="${L+col*(C+G)}" y="${T+row*(C+G)}" width="${C}" height="${C}" rx="3" fill="${fill}" ${v?`data-action="ir-dia" data-date="${ds}" tabindex="0"`:""}><title>${h(lbl)}</title></rect>`;
  }
  return s+`</svg>`;
}

function viewDiario(){
  if (!S.fincas.length) return `<h1 class="view-title">Diario de recogida</h1>`+emptyFincas();
  const recs=recsOf(UI.camp, UI.fFinca).sort((a,b)=> b.fecha.localeCompare(a.fecha) || (b.creado||0)-(a.creado||0));
  let out=`<h1 class="view-title">Diario de recogida</h1>
  <div class="toolbar"><select id="f-filter" aria-label="Filtrar por finca"><option value="">Todas las fincas</option>${sortFincas().map(f=>`<option value="${h(f.id)}" ${UI.fFinca===f.id?"selected":""}>${h(f.nombre)}</option>`).join("")}</select></div>`;
  if (!recs.length) return out+`<div class="empty"><h3>Sin recogidas</h3><p>No hay recogidas ${UI.fFinca?"de esta finca ":""}en la campaña ${campLabel(UI.camp)}.</p><button class="btn primary" data-action="nueva-recogida">Anotar recogida</button></div>`;
  const groups=new Map(); recs.forEach(r=>{ if(!groups.has(r.fecha)) groups.set(r.fecha,[]); groups.get(r.fecha).push(r); });
  for (const [d,rs] of groups){
    const tot=rs.reduce((a,r)=>a+(r.kilos||0),0);
    out+=`<section class="day" id="d-${d}"><div class="day-h"><span class="d">${h(fmtDay(d))}</span><span class="t">${kg(tot)} kg</span></div>`;
    for (const r of rs){
      const vs=valesOf(r), st=stats([r]), meta=[];
      const nums=vs.map(v=>v.albaran).filter(Boolean);
      meta.push(vs.length===1 ? (nums.length?"Vale "+nums[0]:"1 vale") : vs.length+" vales"+(nums.length?" ("+nums.join(", ")+")":""));
      const rt=rendTxt(st); if (rt) meta.push(rt);
      if (fin(st.hum)) meta.push("humedad "+pct(st.hum));
      if (fin(st.acidez)) meta.push("acidez "+nf2.format(st.acidez)+"º");
      if (r.tipo) meta.push(r.tipo);
      if (r.destino) meta.push(r.destino);
      if (r.notas) meta.push(r.notas);
      const pend = st.pendN ? `<span class="pend">${st.pendN===vs.length?"sin análisis":st.pendN+" sin análisis"}</span>` : "";
      out+=`<button class="entry" data-action="editar-recogida" data-id="${h(r.id)}"><span class="f"><span class="dot" style="background:${fincaColor(r.fincaId)}"></span>${h(fincaName(r.fincaId))}${pend}</span><span class="k">${kg(r.kilos)} kg</span><span class="m">${h(meta.join(", "))}</span></button>`;
    }
    out+=`</section>`;
  }
  return out;
}

function viewFincas(){
  let out=`<h1 class="view-title">Fincas</h1>`;
  if (!S.fincas.length) return out+emptyFincas();
  for (const f of sortFincas()){
    const st=stats(recsOf(UI.camp,f.id));
    const desc=[f.municipio, f.poligono].filter(Boolean).join(", ");
    const chips=[];
    if (f.ha>0) chips.push(nf2.format(f.ha)+" ha");
    if (f.olivos>0) chips.push(kg(f.olivos)+" olivos");
    if (f.variedad) chips.push(f.variedad);
    if (f.riego) chips.push(f.riego);
    if (f.ha>0 && st.total) chips.push(kg(st.total/f.ha)+" kg/ha");
    if (fin(st.mg)) chips.push("MG "+pct(st.mg));
    out+=`<button class="finca" data-action="ver-finca" data-id="${h(f.id)}"><div class="top-row"><span class="dot" style="background:${fincaColor(f.id)}"></span><span class="name">${h(f.nombre)}</span><span class="kg">${kg(st.total)} kg</span>${silSvg(f.lindes,40)}</div>${desc?`<div class="desc">${h(desc)}</div>`:""}${chips.length?`<div class="chips">${chips.map(c=>`<span class="chip">${h(c)}</span>`).join("")}</div>`:""}</button>`;
  }
  return out+`<button class="btn block" data-action="nueva-finca">Añadir finca</button>`;
}

function viewDatos(){
  let out=`<h1 class="view-title">Estadísticas ${campLabel(UI.camp)}</h1>`;
  const recs=recsOf(UI.camp); const st=stats(recs);
  if (!S.recogidas.length){
    return out+`<div class="empty"><h3>Aún no hay datos</h3><p>Las estadísticas aparecen en cuanto anotes recogidas.</p>${S.fincas.length?`<button class="btn primary" data-action="nueva-recogida">Anotar recogida</button>`:`<button class="btn primary" data-action="nueva-finca">Añadir finca</button>`}</div>`+cfgCard()+backupCard();
  }
  const ha=S.fincas.reduce((a,f)=>a+(f.ha>0 && recs.some(r=>r.fincaId===f.id)?f.ha:0),0);
  const F=(v,u,l)=>`<div class="fig"><div class="v">${v}${u?`<small>${u}</small>`:""}</div><div class="l">${l}</div></div>`;
  out+=`<div class="figs">
    ${F(kg(st.total),"kg","Aceituna recogida")}
    ${F(st.nDays,"",`Días de recogida, ${st.nVales} vales`)}
    ${F(kg(st.avg),"kg","Media por día")}
    ${F(st.best?kg(st.best.k):"—",st.best?"kg":"","Mejor día"+(st.best?", "+h(fmtDay(st.best.d,{day:"numeric",month:"short"})):""))}
    ${F(fin(st.mg)?nf1.format(st.mg):"—",fin(st.mg)?"%":"","Materia grasa media")}
    ${F(fin(st.hum)?nf1.format(st.hum):"—",fin(st.hum)?"%":"","Humedad media")}
    ${F(fin(st.acidez)?nf2.format(st.acidez):"—",fin(st.acidez)?"º":"","Acidez media")}
    ${F(fin(st.neto)?nf1.format(st.neto):"—",fin(st.neto)?"%":"","Rendimiento neto")}
    ${F(st.aceite?kg(st.aceite):"—",st.aceite?"kg":"","Aceite estimado")}
    ${F(ha?kg(st.total/ha):"—",ha?"kg/ha":"","Producción media")}
    ${F(st.pendN?kg(st.pendKg):"0",st.pendN?"kg":"","Pendiente de análisis")}
    ${F(st.euros?nf0.format(st.euros):"—",st.euros?"€":"","Importe estimado")}
  </div>`;
  const notes=[];
  if (st.kgUso && st.kgUso<st.total) notes.push(`El aceite estimado se calcula con los ${kg(st.kgUso)} kg que ya tienen análisis.`);
  if (st.usaMG) notes.push(descuento()? `Donde no hay rendimiento neto, se usa la materia grasa menos ${nf1.format(descuento())} puntos.` : "Donde no hay rendimiento neto, se usa la materia grasa tal cual; puedes ajustar un descuento más abajo.");
  if (notes.length) out+=`<p class="small" style="margin:-6px 0 14px">${notes.join(" ")}</p>`;
  if (recs.length){
    out+=`<div class="grid2"><div class="card"><h3>Kilos por finca</h3>${fincaBars(recs, st.total)}</div>
      <div class="card chart"><h3>Acumulado de la campaña</h3>${cumChart(UI.camp)}</div></div>`;
    out+=`<div class="grid2"><div class="card"><h3>Por destino</h3>${breakdown(recs,"destino","Sin indicar")}</div><div class="card"><h3>Por tipo de recogida</h3>${breakdown(recs,"tipo","Sin indicar")}</div></div>`;
  }
  out+=campCompare();
  out+=cfgCard();
  out+=backupCard();
  return out;
}

function breakdown(recs, field, none){
  const m=new Map(); recs.forEach(r=>{ const k=r[field]||none; m.set(k,(m.get(k)||[]).concat(r)); });
  const rows=[...m.entries()].map(([k,rs])=>({k, st:stats(rs)})).sort((a,b)=>b.st.total-a.st.total);
  const max=rows[0]?rows[0].st.total||1:1, total=recs.reduce((a,r)=>a+(r.kilos||0),0)||1;
  return `<div class="bars">`+rows.map(r=>{ const rt=rendTxt(r.st); return `<div class="bar-row"><span class="n">${h(r.k)}</span><span class="k">${kg(r.st.total)} kg</span><div class="track"><div class="fill" style="width:${(r.st.total/max*100).toFixed(1)}%"></div></div><div class="meta">${nf1.format(r.st.total/total*100)} %${rt?", "+h(rt):""}</div></div>`; }).join("")+`</div>`;
}

function cumSeries(camp){
  const recs=recsOf(camp); if (!recs.length) return null;
  const per=new Map(); let last=0;
  recs.forEach(r=>{ const i=dayIdx(r.fecha,camp); per.set(i,(per.get(i)||0)+(r.kilos||0)); last=Math.max(last,i); });
  const pts=[]; let acc=0; for (let i=0;i<=last;i++){ acc+=per.get(i)||0; pts.push(acc); }
  return pts;
}
function cumChart(camp){
  const cur=cumSeries(camp), prev=cumSeries(camp-1);
  const W=600,H=240,P={l:56,r:12,t:12,b:26};
  const lastIdx=Math.max(181,(cur||[]).length-1,(prev||[]).length-1);
  const maxY=Math.max(1,...(cur||[0]),...(prev||[0]));
  const x=i=>P.l+(i/lastIdx)*(W-P.l-P.r), y=v=>H-P.b-(v/maxY)*(H-P.t-P.b);
  const path=pts=>pts.map((v,i)=>(i?"L":"M")+x(i).toFixed(1)+" "+y(v).toFixed(1)).join(" ");
  let s=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kilos acumulados por día de campaña">`;
  [0,.5,1].forEach(f=>{ const yy=y(maxY*f); s+=`<line x1="${P.l}" x2="${W-P.r}" y1="${yy}" y2="${yy}" stroke="var(--line)"/><text x="${P.l-6}" y="${yy+4}" text-anchor="end" font-size="12" fill="var(--ink-2)" font-family="Barlow,sans-serif">${kg(maxY*f)}</text>`; });
  const ms=[["oct",10,camp],["nov",11,camp],["dic",12,camp],["ene",1,camp+1],["feb",2,camp+1],["mar",3,camp+1],["abr",4,camp+1],["may",5,camp+1]];
  ms.forEach(([n,m,yr])=>{ const i=Math.round((utc(yr,m,1)-utc(camp,10,1))/DAY); if (i<=lastIdx) s+=`<text x="${x(i)}" y="${H-8}" font-size="12" fill="var(--ink-2)" font-family="Barlow,sans-serif">${n}</text>`; });
  if (prev) s+=`<path d="${path(prev)}" fill="none" stroke="var(--ink-2)" stroke-width="2" stroke-dasharray="5 4"/>`;
  if (cur) s+=`<path d="${path(cur)}" fill="none" stroke="var(--olive)" stroke-width="3" stroke-linejoin="round"/>`;
  s+=`</svg><div class="line-key"><span><i style="background:var(--olive)"></i>${campLabel(camp)}</span>${prev?`<span><i style="background:var(--ink-2)"></i>${campLabel(camp-1)} (${kg(prev[prev.length-1])} kg)</span>`:""}</div>`;
  if (prev && cur){
    const i=cur.length-1, p=prev[Math.min(i,prev.length-1)], c=cur[i];
    if (p>0){ const d=(c-p)/p*100; s+=`<p class="small" style="margin:8px 0 0">A estas alturas de la campaña anterior llevabas ${kg(p)} kg: vas ${d>=0?"un "+nf0.format(d)+" % por encima":"un "+nf0.format(-d)+" % por debajo"}.</p>`; }
  }
  return s;
}

function campCompare(){
  const camps=campaigns().filter(c=>recsOf(c).length);
  if (!camps.length) return "";
  const rows=camps.map(c=>({c, st:stats(recsOf(c))}));
  const max=Math.max(1,...rows.map(r=>r.st.total));
  return `<div class="card"><h3>Comparativa de campañas</h3><div class="bars">`+rows.map(r=>{ const rt=rendTxt(r.st); return `<div class="bar-row"><span class="n">${campLabel(r.c)}</span><span class="k">${kg(r.st.total)} kg</span><div class="track"><div class="fill" style="width:${(r.st.total/max*100).toFixed(1)}%;${r.c===UI.camp?"":"opacity:.55"}"></div></div><div class="meta">${r.st.nDays} días${rt?", "+h(rt):""}${r.st.aceite?", "+kg(r.st.aceite)+" kg de aceite":""}</div></div>`; }).join("")+`</div>`+
  (camps.length>1? `<div class="tscroll" style="margin-top:16px"><table class="t"><thead><tr><th>Finca</th>${camps.map(c=>`<th class="r">${campLabel(c)}</th>`).join("")}</tr></thead><tbody>${sortFincas().map(f=>`<tr><td>${h(f.nombre)}</td>${camps.map(c=>{const t=stats(recsOf(c,f.id)); return `<td class="r">${t.total?kg(t.total)+(fin(t.mg)?`<div class="small">MG ${pct(t.mg)}</div>`:""):"—"}</td>`;}).join("")}</tr>`).join("")}</tbody></table></div>`:"")+`</div>`;
}

function cfgCard(){
  return `<div class="card"><h3>Cálculo del aceite</h3>
  <p class="small" style="margin:0 0 12px">Si la cooperativa te da el rendimiento neto (o industrial), se usa ese. Si solo te da la materia grasa, puedes restarle unos puntos para acercarte a lo que te liquidan.</p>
  <div class="cfg-row"><div class="field"><label for="cfg-desc">Puntos a descontar de la materia grasa</label><input id="cfg-desc" type="text" inputmode="decimal" placeholder="0" value="${descuento()?decTxt(descuento()):""}"></div><button class="btn" data-action="guardar-cfg">Guardar</button></div></div>`;
}
function backupCard(){
  return `<div class="card"><h3>Copias y exportación</h3><p class="small" style="margin:0 0 12px">Los datos se guardan en el servidor y los ven todas las personas de esta explotación. Sin cobertura se quedan en el móvil y se envían al volver la señal. También puedes restaurar aquí la copia que descargaste de la versión anterior.</p>
  <div class="stack"><button class="btn" data-action="csv">Exportar vales a Excel (CSV)</button><button class="btn" data-action="backup">Descargar copia de seguridad</button><button class="btn" data-action="importar">Restaurar copia de seguridad</button></div></div>`;
}

/* ---------- formularios ---------- */
const sheet=$("#sheet"), sheetIn=$("#sheet-in");
let sheetKind=null;
function openSheet(title, body, kind){
  sheetKind=kind||null;
  sheetIn.innerHTML=`<div class="sheet-h"><h2>${h(title)}</h2><button class="x" data-action="cerrar" aria-label="Cerrar">×</button></div>`+body;
  if (!sheet.open) sheet.showModal();
}
function closeSheet(){ sheetKind=null; if (sheet.open) sheet.close(); }
sheet.addEventListener("close",()=>{ sheetKind=null; });
sheet.addEventListener("click",e=>{ if (e.target===sheet) closeSheet(); });

function anaFields(v){
  return `<div class="ana">
    <div><label>Materia grasa %</label><input class="v-mg" type="text" inputmode="decimal" placeholder="Ej. 21,4" value="${decTxt(v.mg)}"></div>
    <div><label>Humedad %</label><input class="v-hum" type="text" inputmode="decimal" placeholder="Ej. 48" value="${decTxt(v.hum)}"></div>
    <div><label>Acidez º</label><input class="v-ac" type="text" inputmode="decimal" placeholder="Ej. 0,2" value="${decTxt(v.acidez)}"></div>
    <div><label>Rend. neto %</label><input class="v-neto" type="text" inputmode="decimal" placeholder="Opcional" value="${decTxt(v.neto)}"></div>
  </div>`;
}
function readAna(root){
  const n=sel=>{ const x=parseDec(root.querySelector(sel).value); return fin(x)&&x>=0&&x<100?x:undefined; };
  return { mg:n(".v-mg"), hum:n(".v-hum"), acidez:n(".v-ac"), neto:n(".v-neto") };
}
function valeRow(v, isNew){
  return `<div class="vale">
    <div class="vale-top"><input class="v-alb" placeholder="Nº de vale" aria-label="Número de vale" value="${h(v.albaran||"")}"><input class="v-kg" type="text" inputmode="decimal" placeholder="Kilos" aria-label="Kilos del vale" value="${v.kilos?nf0.format(v.kilos):""}"><button type="button" class="rm" data-action="quitar-vale" aria-label="Quitar este vale">×</button></div>
    <details ${hasAna(v)||fin(v.hum)?"open":""}><summary>${isNew?"Análisis (añádelo cuando te lo den)":"Análisis"}</summary>${anaFields(v)}</details>
  </div>`;
}

function formRecogida(r){
  if (!S.fincas.length){ openSheet("Antes de anotar", `<p>Necesitas al menos una finca para anotar recogidas.</p><button class="btn primary block" data-action="nueva-finca">Añadir finca</button>`); return; }
  const last=[...S.recogidas].sort((a,b)=>(b.creado||0)-(a.creado||0))[0]||{};
  const isNew=!r; r=r||{ fecha:todayStr(), fincaId:last.fincaId||S.fincas[0].id, destino:last.destino||"", tipo:last.tipo||"" };
  const vales = isNew ? [{}] : valesOf(r);
  const destinos=[...new Set(S.recogidas.map(x=>x.destino).filter(Boolean))];
  const tipos=["Vuelo","Suelo","Mixta"];
  openSheet(isNew?"Anotar recogida":"Editar recogida", `<form id="frm-r" novalidate>
    <div class="row2"><div class="field"><label for="r-fecha">Fecha</label><input id="r-fecha" type="date" value="${h(r.fecha)}" required></div>
    <div class="field"><label for="r-finca">Finca</label><select id="r-finca">${sortFincas().map(f=>`<option value="${h(f.id)}" ${f.id===r.fincaId?"selected":""}>${h(f.nombre)}</option>`).join("")}</select></div></div>
    <div class="field"><label>Vales de báscula</label><div class="vales" id="vales">${vales.map(v=>valeRow(v,isNew)).join("")}</div>
      <button type="button" class="btn block" style="margin-top:10px" data-action="mas-vale">Añadir otro vale</button>
      <div class="total-line"><span>Total del día</span><span class="num" id="r-total">0 kg</span></div>
      <div class="err" id="r-err" hidden></div></div>
    <div class="row2"><div class="field"><label for="r-dest">Destino</label><input id="r-dest" list="dl-dest" placeholder="Almazara o cooperativa" value="${h(r.destino||"")}"><datalist id="dl-dest">${destinos.map(d=>`<option value="${h(d)}">`).join("")}</datalist></div>
    <div class="field"><label for="r-jorn">Jornaleros</label><input id="r-jorn" type="number" inputmode="numeric" min="0" value="${fin(r.jornaleros)?r.jornaleros:""}"></div></div>
    <div class="field"><label>Tipo de recogida</label><div class="seg">${tipos.map(t=>`<label><input type="radio" name="r-tipo" value="${t}" ${r.tipo===t?"checked":""}><span>${t}</span></label>`).join("")}</div></div>
    <details class="more" ${(fin(r.precio)||r.notas)?"open":""}><summary>Más datos</summary>
      <div class="field"><label for="r-precio">Precio (€/kg aceituna)</label><input id="r-precio" type="text" inputmode="decimal" placeholder="Opcional" value="${decTxt(r.precio)}"></div>
      <div class="field"><label for="r-notas">Notas</label><textarea id="r-notas" placeholder="Lluvia, avería del vibrador, tolva llena…">${h(r.notas||"")}</textarea></div>
    </details>
    <div class="actions">${isNew?"":`<button type="button" class="btn danger" data-action="borrar-recogida" data-id="${h(r.id)}">Eliminar</button>`}<span class="grow"></span><button type="submit" class="btn primary">${isNew?"Guardar recogida":"Guardar cambios"}</button></div>
  </form>`);
  const box=$("#vales");
  const upd=()=>{ let t=0; box.querySelectorAll(".v-kg").forEach(i=>{ const n=parseNum(i.value); if (fin(n)) t+=n; }); $("#r-total").textContent=kg(t)+" kg"; box.querySelectorAll(".rm").forEach(b=>b.hidden = box.children.length<2); };
  box.addEventListener("input",upd); upd();
  sheetIn._updVales=upd; sheetIn._isNew=isNew;
  if (isNew) setTimeout(()=>{ const a=box.querySelector(".v-kg"); a&&a.focus(); },60);
  $("#frm-r").addEventListener("submit", async e=>{
    e.preventDefault();
    const err=$("#r-err"); err.hidden=true;
    const out=[]; let bad=null;
    box.querySelectorAll(".vale").forEach(row=>{
      const kTxt=row.querySelector(".v-kg").value.trim(), alb=row.querySelector(".v-alb").value.trim();
      const ana=readAna(row);
      if (!kTxt && !alb && !fin(ana.mg) && !fin(ana.neto)) return;
      const k=parseNum(kTxt);
      if (!fin(k)||k<=0){ bad=bad||row.querySelector(".v-kg"); return; }
      out.push(Object.assign({ albaran: alb||undefined, kilos:k }, ana));
    });
    if (bad || !out.length){ err.textContent = bad ? "Revisa los kilos: escríbelos solo con números, por ejemplo 3250." : "Anota los kilos de al menos un vale."; err.hidden=false; (bad||box.querySelector(".v-kg")).focus(); return; }
    const fecha=$("#r-fecha").value; if (!fecha){ $("#r-fecha").focus(); return; }
    const tipoEl=document.querySelector('input[name="r-tipo"]:checked');
    const precio=parseDec($("#r-precio").value), jorn=parseInt($("#r-jorn").value,10);
    const total=out.reduce((a,v)=>a+v.kilos,0);
    const obj={ id:r.id||uid(), fecha, fincaId:$("#r-finca").value, kilos:total, vales:out,
      destino:$("#r-dest").value.trim()||undefined, tipo: tipoEl?tipoEl.value:undefined,
      precio: fin(precio)&&precio>0?precio:undefined, jornaleros: fin(jorn)?jorn:undefined,
      notas:$("#r-notas").value.trim()||undefined, creado:r.creado||Date.now() };
    try{ await putItem("recogidas", obj); closeSheet(); UI.camp=campOf(fecha); render();
      toast(isNew ? `Guardado: ${kg(total)} kg. Añade el análisis cuando te lo den.` : "Cambios guardados"); }catch(e){}
  });
}

/* ---------- análisis pendientes ---------- */
function formPendientes(){
  openSheet("Análisis pendientes", `<div class="field"><input id="p-q" type="search" placeholder="Buscar por nº de vale o finca" aria-label="Buscar vale"></div><div id="p-list"></div>`, "pend");
  $("#p-q").addEventListener("input", drawPend);
  drawPend();
}
function drawPend(){
  const list=$("#p-list"); if (!list) return;
  const q=($("#p-q").value||"").trim().toLowerCase();
  const items=pendientes().filter(x=>!q || String(x.v.albaran||"").toLowerCase().includes(q) || fincaName(x.r.fincaId).toLowerCase().includes(q));
  if (!items.length){ list.innerHTML = `<div class="empty"><h3>${q?"Ningún vale coincide":"Todo al día"}</h3><p>${q?"Prueba con otro número.":"Todos los vales tienen su análisis."}</p></div>`; return; }
  list.innerHTML = items.map(x=>`<div class="pitem" data-rid="${h(x.r.id)}" data-i="${x.i}">
    <div class="ph"><b>${x.v.albaran?"Vale "+h(x.v.albaran):"Vale sin número"}</b><span class="small">${h(shortDay(x.r.fecha))}, ${h(fincaName(x.r.fincaId))}</span><span class="k">${kg(x.v.kilos)} kg</span></div>
    ${anaFields(x.v)}
    <button class="btn primary" data-action="guardar-ana">Guardar análisis</button></div>`).join("");
}
function refreshPendSheet(){ if (sheetKind==="pend" && sheet.open) drawPend(); }
async function guardarAna(btn){
  const item=btn.closest(".pitem"); const r=S.recogidas.find(x=>x.id===item.dataset.rid); if (!r) return;
  const ana=readAna(item);
  if (!fin(ana.mg) && !fin(ana.neto)){ toast("Escribe al menos la materia grasa o el rendimiento neto."); item.querySelector(".v-mg").focus(); return; }
  const vales=valesOf(r).map(v=>Object.assign({},v));
  Object.assign(vales[Number(item.dataset.i)], ana);
  const obj=Object.assign({}, r, { vales, kilos: vales.reduce((a,v)=>a+(v.kilos||0),0) }); delete obj.rend; delete obj.albaran;
  try{ await putItem("recogidas", obj); toast("Análisis guardado"); drawPend(); }catch(e){}
}

function formFinca(f){
  const isNew=!f; f=f||{};
  const vars=["Hojiblanca","Picual","Arbequina","Lechín","Picudo","Cornicabra","Manzanilla","Empeltre","Royal"];
  openSheet(isNew?"Nueva finca":"Editar finca", `<form id="frm-f" novalidate>
    <div class="field"><label for="f-nom">Nombre</label><input id="f-nom" value="${h(f.nombre||"")}" placeholder="Ej. Los Llanos" required><div class="err" id="f-err" hidden></div></div>
    <div class="row2"><div class="field"><label for="f-mun">Municipio o paraje</label><input id="f-mun" value="${h(f.municipio||"")}"></div>
    <div class="field"><label for="f-pol">Polígono y parcela</label><input id="f-pol" value="${h(f.poligono||"")}" placeholder="Pol. 12, parc. 45"></div></div>
    <div class="row2"><div class="field"><label for="f-ha">Superficie (ha)</label><div class="ha-row"><input id="f-ha" type="text" inputmode="decimal" value="${f.ha>0?decTxt(Math.round(f.ha*100)/100):""}"><button type="button" class="btn" data-action="medir-form">Medir</button></div><div class="hint" id="f-ha-hint">${f.lindes&&f.lindes.length>2?"Medida en el mapa":"¿No la sabes? Márcala en el mapa"}</div></div>
    <div class="field"><label for="f-ol">Nº de olivos</label><input id="f-ol" type="number" inputmode="numeric" min="0" value="${f.olivos>0?f.olivos:""}"></div></div>
    <div class="row2"><div class="field"><label for="f-var">Variedad</label><input id="f-var" list="dl-var" value="${h(f.variedad||"")}"><datalist id="dl-var">${vars.map(v=>`<option value="${v}">`).join("")}</datalist></div>
    <div class="field"><label for="f-riego">Riego</label><select id="f-riego"><option value="">Sin indicar</option>${["Secano","Regadío"].map(v=>`<option ${f.riego===v?"selected":""}>${v}</option>`).join("")}</select></div></div>
    <div class="field"><label for="f-notas">Notas</label><textarea id="f-notas">${h(f.notas||"")}</textarea></div>
    <div class="actions">${(isNew||S.rol!=="titular")?"":`<button type="button" class="btn danger" data-action="borrar-finca" data-id="${h(f.id)}">Eliminar</button>`}<span class="grow"></span><button type="submit" class="btn primary">${isNew?"Guardar finca":"Guardar cambios"}</button></div>
  </form>`);
  sheetIn._lindes = f.lindes || null; sheetIn._fincaNombre = f.nombre || "";
  if (isNew) setTimeout(()=>{ const x=$("#f-nom"); x&&x.focus(); },60);
  $("#frm-f").addEventListener("submit", async e=>{
    e.preventDefault();
    const nombre=$("#f-nom").value.trim(); if (!nombre){ const er=$("#f-err"); er.textContent="Ponle un nombre a la finca."; er.hidden=false; $("#f-nom").focus(); return; }
    const ha=parseDec($("#f-ha").value), ol=parseInt($("#f-ol").value,10);
    const obj={ id:f.id||uid(), nombre, municipio:$("#f-mun").value.trim()||undefined, poligono:$("#f-pol").value.trim()||undefined,
      ha:fin(ha)&&ha>0?ha:undefined, olivos:fin(ol)&&ol>0?ol:undefined, variedad:$("#f-var").value.trim()||undefined,
      riego:$("#f-riego").value||undefined, lindes: sheetIn._lindes||undefined, notas:$("#f-notas").value.trim()||undefined, color:f.color||PALETTE[S.fincas.length%PALETTE.length], creado:f.creado||Date.now() };
    try{ await putItem("fincas", obj); closeSheet(); toast(isNew?`Finca «${nombre}» añadida`:"Cambios guardados"); }catch(e){}
  });
}

function verFinca(id){
  const f=fincaById(id); if (!f) return;
  const camps=campaigns().filter(c=>recsOf(c,id).length);
  const st=stats(recsOf(UI.camp,id));
  const lin=f.lindes&&f.lindes.length>2;
  let body=`<div class="sil-big">${lin?silSvg(f.lindes,84):""}<div class="small" style="flex:1">${lin?`<b>${nf2.format(geoArea(f.lindes)/10000)} ha</b><br>${kg(geoPerim(f.lindes))} m de linde, ${f.lindes.length} puntos`:(f.ha>0?`<b>${nf2.format(f.ha)} ha</b><br>Superficie escrita a mano`:"Sin superficie. Márcala en el mapa para calcular los kilos por hectárea.")}</div><button class="btn" data-action="medir-finca" data-id="${h(id)}">${lin?"Editar lindes":"Medir"}</button></div>
  <div class="figs" style="grid-template-columns:repeat(2,1fr)">
    <div class="fig"><div class="v">${kg(st.total)}<small>kg</small></div><div class="l">Campaña ${campLabel(UI.camp)}</div></div>
    <div class="fig"><div class="v">${st.nDays}</div><div class="l">Días de recogida</div></div>
    <div class="fig"><div class="v">${f.ha>0&&st.total?kg(st.total/f.ha):"—"}<small>${f.ha>0&&st.total?"kg/ha":""}</small></div><div class="l">${f.ha>0?"Por hectárea":"Añade la superficie para verlo"}</div></div>
    <div class="fig"><div class="v">${fin(st.mg)?nf1.format(st.mg):"—"}<small>${fin(st.mg)?"%":""}</small></div><div class="l">Materia grasa media</div></div></div>`;
  if (camps.length){
    body+=`<h3 style="font-family:var(--display);margin:6px 0 8px">Histórico</h3><div class="tscroll"><table class="t"><thead><tr><th>Campaña</th><th class="r">Kilos</th><th class="r">Días</th>${f.ha>0?'<th class="r">kg/ha</th>':""}${f.olivos>0?'<th class="r">kg/olivo</th>':""}<th class="r">MG</th><th class="r">Aceite</th></tr></thead><tbody>`+
      camps.map(c=>{ const s=stats(recsOf(c,id)); return `<tr><td>${campLabel(c)}</td><td class="r">${kg(s.total)}</td><td class="r">${s.nDays}</td>${f.ha>0?`<td class="r">${kg(s.total/f.ha)}</td>`:""}${f.olivos>0?`<td class="r">${nf1.format(s.total/f.olivos)}</td>`:""}<td class="r">${fin(s.mg)?pct(s.mg):"—"}</td><td class="r">${s.aceite?kg(s.aceite)+" kg":"—"}</td></tr>`; }).join("")+`</tbody></table></div>`;
  } else body+=`<p class="small">Esta finca aún no tiene recogidas.</p>`;
  body+=`<div class="actions"><button class="btn" data-action="editar-finca" data-id="${h(id)}">Editar datos</button><span class="grow"></span><button class="btn primary" data-action="diario-finca" data-id="${h(id)}">Ver su diario</button></div>`;
  openSheet(f.nombre, body);
}


/* ---------- superficie y mapa ---------- */
const R_EARTH=6378137, rad=d=>d*Math.PI/180;
function geoArea(pts){
  if (!pts || pts.length<3) return 0;
  let a=0; for (let i=0;i<pts.length;i++){ const p1=pts[i], p2=pts[(i+1)%pts.length];
    a += rad(p2[1]-p1[1]) * (2 + Math.sin(rad(p1[0])) + Math.sin(rad(p2[0]))); }
  return Math.abs(a*R_EARTH*R_EARTH/2);
}
function geoDist(a,b){ const dLat=rad(b[0]-a[0]), dLon=rad(b[1]-a[1]); const x=Math.sin(dLat/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLon/2)**2; return 2*R_EARTH*Math.asin(Math.sqrt(x)); }
function geoPerim(pts){ if (!pts||pts.length<2) return 0; let p=0; for (let i=0;i<pts.length;i++) p+=geoDist(pts[i],pts[(i+1)%pts.length]); return p; }
function silSvg(pts, size){
  if (!pts || pts.length<3) return "";
  const k=Math.cos(rad(pts[0][0]));
  const xy=pts.map(p=>[p[1]*k, -p[0]]);
  const xs=xy.map(p=>p[0]), ys=xy.map(p=>p[1]);
  const minX=Math.min(...xs), minY=Math.min(...ys), w=Math.max(...xs)-minX||1e-9, hh=Math.max(...ys)-minY||1e-9;
  const sc=(size-6)/Math.max(w,hh), ox=(size-w*sc)/2, oy=(size-hh*sc)/2;
  const d=xy.map((p,i)=>(i?"L":"M")+((p[0]-minX)*sc+ox).toFixed(1)+" "+((p[1]-minY)*sc+oy).toFixed(1)).join(" ")+"Z";
  return `<svg class="sil" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><path d="${d}"/></svg>`;
}

const MAPST={ map:null, pts:[], markers:[], poly:null, line:null, me:null, watch:null, lastFix:null, onSave:null, layers:{}, tileErrors:0, tileOk:0 };
const mapdlg=$("#mapdlg");
function openMap(title, pts, onSave){
  if (!window.L){ toast("No se ha podido cargar el mapa. Revisa la conexión."); return; }
  $("#map-title").textContent = title || "Marcar lindes";
  MAPST.onSave=onSave; MAPST.pts=(pts||[]).map(p=>[p[0],p[1]]);
  mapdlg.showModal();
  if (!MAPST.map) initMap();
  setTimeout(()=>{
    MAPST.map.invalidateSize();
    redrawMap();
    const others=S.fincas.filter(f=>f.lindes&&f.lindes.length>2).flatMap(f=>f.lindes);
    if (MAPST.pts.length>1) MAPST.map.fitBounds(MAPST.pts,{padding:[40,40]});
    else if (MAPST.pts.length===1) MAPST.map.setView(MAPST.pts[0],18);
    else if (others.length) MAPST.map.fitBounds(others,{padding:[40,40],maxZoom:17});
    else locateOnce(true);
  },60);
  startWatch();
}
function initMap(){
  const L=window.L;
  const map=L.map("map",{zoomControl:true,attributionControl:true,maxZoom:20}).setView([37.6,-4.4],9);
  MAPST.layers.foto=L.tileLayer("https://www.ign.es/wmts/pnoa-ma?service=WMTS&request=GetTile&version=1.0.0&format=image/jpeg&layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&tilematrix={z}&tilerow={y}&tilecol={x}",{maxZoom:20,maxNativeZoom:19,attribution:"PNOA © IGN"});
  MAPST.layers.catastro=L.tileLayer.wms("https://ovc.catastro.meh.es/Cartografia/WMS/ServidorWMS.aspx",{layers:"Catastro",format:"image/png",transparent:true,maxZoom:20,attribution:"© Catastro"});
  MAPST.layers.foto.addTo(map);
  const onErr=()=>{ MAPST.tileErrors++; if (MAPST.tileErrors>=4 && !MAPST.tileOk) showNote("No se puede cargar la foto aérea. Revisa la cobertura; puedes medir igualmente con el GPS recorriendo la linde."); };
  const onOk=()=>{ MAPST.tileOk++; $("#map-note").hidden=true; };
  MAPST.layers.foto.on("tileerror",onErr).on("tileload",onOk);
  map.on("click",e=>{ MAPST.pts.push([+e.latlng.lat.toFixed(7),+e.latlng.lng.toFixed(7)]); redrawMap(); });
  document.querySelectorAll("#map .map-layers, #map .map-note").forEach(el=>{ L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); });
  MAPST.map=map;
}
function showNote(t){ const n=$("#map-note"); n.textContent=t; n.hidden=false; }
function vtxIcon(first){ return window.L.divIcon({className:"",html:`<div class="vtx${first?" first":""}"></div>`,iconSize:[20,20],iconAnchor:[10,10]}); }
function redrawMap(){
  const L=window.L, map=MAPST.map;
  MAPST.markers.forEach(m=>map.removeLayer(m)); MAPST.markers=[];
  if (MAPST.poly){ map.removeLayer(MAPST.poly); MAPST.poly=null; }
  const pts=MAPST.pts;
  if (pts.length>=2){
    MAPST.poly = (pts.length>=3 ? L.polygon(pts,{color:"#D9AE3A",weight:3,fillColor:"#D9AE3A",fillOpacity:.22}) : L.polyline(pts,{color:"#D9AE3A",weight:3})).addTo(map);
  }
  pts.forEach((p,i)=>{
    const m=L.marker(p,{icon:vtxIcon(i===0),draggable:true,keyboard:false,bubblingMouseEvents:false}).addTo(map);
    m.on("drag",e=>{ const ll=e.target.getLatLng(); pts[i]=[+ll.lat.toFixed(7),+ll.lng.toFixed(7)]; if (MAPST.poly) MAPST.poly.setLatLngs(pts); updMapInfo(); });
    m.on("click",()=>{});
    MAPST.markers.push(m);
  });
  updMapInfo();
}
function updMapInfo(){
  const a=geoArea(MAPST.pts), n=MAPST.pts.length;
  $("#map-ha").textContent = nf2.format(a/10000)+" ha";
  $("#map-meta").textContent = n===0 ? "Toca el mapa en cada esquina de la finca, o recorre la linde y pulsa «Punto con GPS» en cada esquina."
    : n<3 ? `${n} ${n===1?"punto":"puntos"}. Hacen falta al menos 3.`
    : `${n} puntos, ${kg(geoPerim(MAPST.pts))} m de linde. Arrastra un punto para corregirlo.`;
  $("#map-usar").disabled = n<3;
  $("#map-usar").textContent = n<3 ? "Guardar lindes" : `Guardar lindes (${nf2.format(a/10000)} ha)`;
}
function startWatch(){
  if (!navigator.geolocation || MAPST.watch!=null) return;
  try{
    MAPST.watch = navigator.geolocation.watchPosition(pos=>{
      const c=pos.coords; MAPST.lastFix={lat:c.latitude,lng:c.longitude,acc:c.accuracy,t:Date.now()};
      const L=window.L;
      if (!MAPST.me) MAPST.me=L.marker([c.latitude,c.longitude],{icon:L.divIcon({className:"",html:'<div class="me"></div>',iconSize:[16,16],iconAnchor:[8,8]}),interactive:false}).addTo(MAPST.map);
      else MAPST.me.setLatLng([c.latitude,c.longitude]);
      $("#gps-info").textContent = "GPS: precisión de ±"+Math.round(c.accuracy)+" m"+(c.accuracy>15?". Espera unos segundos al aire libre para afinar.":"");
    }, err=>{ gpsError(err); }, {enableHighAccuracy:true, maximumAge:2000, timeout:20000});
  }catch(e){ gpsError(); }
}
function stopWatch(){ if (MAPST.watch!=null && navigator.geolocation){ navigator.geolocation.clearWatch(MAPST.watch); } MAPST.watch=null; }
function gpsError(err){
  $("#gps-info").textContent = err && err.code===1 ? "El GPS no tiene permiso en esta vista. Puedes marcar los puntos tocando el mapa." : "No se recibe señal de GPS. Puedes marcar los puntos tocando el mapa.";
}
function locateOnce(center){
  if (!navigator.geolocation) return;
  try{ navigator.geolocation.getCurrentPosition(p=>{ if (center && !MAPST.pts.length) MAPST.map.setView([p.coords.latitude,p.coords.longitude],17); },()=>{},{enableHighAccuracy:true,timeout:10000}); }catch(e){}
}
function gpsPoint(){
  const f=MAPST.lastFix;
  if (!f || Date.now()-f.t>15000){ toast("Todavía no hay posición de GPS. Espera unos segundos."); startWatch(); return; }
  MAPST.pts.push([+f.lat.toFixed(7),+f.lng.toFixed(7)]); redrawMap();
  MAPST.map.setView([f.lat,f.lng], Math.max(MAPST.map.getZoom(),18));
  toast(`Punto ${MAPST.pts.length} añadido (±${Math.round(f.acc)} m)`);
}
function closeMap(){ stopWatch(); if (MAPST.me){ MAPST.map.removeLayer(MAPST.me); MAPST.me=null; } if (mapdlg.open) mapdlg.close(); }
mapdlg.addEventListener("close",()=>{ stopWatch(); });
mapdlg.addEventListener("cancel",e=>{ e.preventDefault(); closeMap(); });

/* ---------- exportar / importar ---------- */
async function offerFile(filename, data, mime){
  try{
    const url=URL.createObjectURL(new Blob([data],{type:mime})); const a=document.createElement("a");
    a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),2000);
  }catch(e){ toast("La descarga no está disponible en esta vista."); }
}
function csv(){
  const esc=v=>{ v=String(v??""); return /[;"\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
  const dec=(n,d)=> fin(n)? n.toFixed(d).replace(".",","):"";
  const rows=[["Fecha","Campaña","Finca","Nº vale","Kilos","Materia grasa %","Humedad %","MG s/ seco %","Acidez º","Rend. neto %","Aceite estimado kg","Destino","Tipo","Precio €/kg","Jornaleros","Notas"]];
  [...S.recogidas].sort((a,b)=>a.fecha.localeCompare(b.fecha)).forEach(r=>valesOf(r).forEach(v=>{ const u=rendUso(v);
    rows.push([r.fecha, campLabel(campOf(r.fecha)), fincaName(r.fincaId), v.albaran||"", dec(v.kilos,0), dec(v.mg,1), dec(v.hum,1), dec(mgSeco(v),1), dec(v.acidez,2), dec(v.neto,1), fin(u)?dec(v.kilos*u/100,0):"", r.destino||"", r.tipo||"", dec(r.precio,3), fin(r.jornaleros)?r.jornaleros:"", r.notas||""]); }));
  offerFile("vales-aceituna-"+todayStr()+".csv", "\uFEFF"+rows.map(r=>r.map(esc).join(";")).join("\r\n"), "text/csv");
}
function backup(){ offerFile("olivar-copia-"+todayStr()+".json", JSON.stringify({app:"olivar",version:2,fecha:new Date().toISOString(),ajustes:S.cfg,fincas:S.fincas,recogidas:S.recogidas},null,1), "application/json"); }
$("#import-file").addEventListener("change", async e=>{
  const file=e.target.files[0]; e.target.value=""; if (!file) return;
  try{
    const j=JSON.parse(await file.text());
    if (!j || !Array.isArray(j.fincas) || !Array.isArray(j.recogidas)) throw 0;
    const fIds=new Set(S.fincas.map(x=>x.id)), rIds=new Set(S.recogidas.map(x=>x.id));
    const nf=j.fincas.filter(x=>x&&x.id&&!fIds.has(x.id)), nr=j.recogidas.filter(x=>x&&x.id&&x.fecha&&!rIds.has(x.id));
    for (const x of nf) await putItem("fincas",x);
    for (const x of nr) await putItem("recogidas",x);
    toast(`Copia restaurada: ${nf.length} fincas y ${nr.length} recogidas nuevas`);
  }catch(err){ toast("Ese archivo no es una copia de Olivar. Elige el .json que descargaste desde esta app."); }
});

/* ---------- eventos ---------- */
let toastT;
function toast(msg){ const t=$("#toast"); t.textContent=msg; t.classList.add("show"); clearTimeout(toastT); toastT=setTimeout(()=>t.classList.remove("show"),3400); }
function setTab(t){ UI.tab=t; lsSet("olivar.tab",t); render(); window.scrollTo(0,0); }
function arm(el, label, ms){
  if (el.classList.contains("armed")) return true;
  el.classList.add("armed"); el.textContent=label;
  setTimeout(()=>{ if(el.isConnected){ el.classList.remove("armed"); el.textContent="Eliminar"; } }, ms||4000);
  return false;
}

document.addEventListener("click", async e=>{
  const tabBtn=e.target.closest(".tab[data-tab]"); if (tabBtn){ setTab(tabBtn.dataset.tab); return; }
  const el=e.target.closest("[data-action]"); if (!el) return;
  const a=el.dataset.action, id=el.dataset.id;
  switch(a){
    case "nueva-recogida": formRecogida(); break;
    case "editar-recogida": formRecogida(S.recogidas.find(r=>r.id===id)); break;
    case "nueva-finca": formFinca(); break;
    case "editar-finca": formFinca(fincaById(id)); break;
    case "ver-finca": verFinca(id); break;
    case "diario-finca": closeSheet(); UI.fFinca=id; setTab("diario"); break;
    case "pendientes": formPendientes(); break;
    case "guardar-ana": guardarAna(el); break;
    case "cerrar": closeSheet(); break;
    case "ir-dia": UI.fFinca=""; UI.flash=el.dataset.date; UI.tab="diario"; lsSet("olivar.tab","diario"); render(); break;
    case "mas-vale": { const box=$("#vales"); box.insertAdjacentHTML("beforeend", valeRow({}, sheetIn._isNew)); sheetIn._updVales(); box.lastElementChild.querySelector(".v-alb").focus(); break; }
    case "quitar-vale": { const box=$("#vales"); if (box.children.length>1){ el.closest(".vale").remove(); sheetIn._updVales(); } break; }
    case "guardar-cfg": { const v=parseDec($("#cfg-desc").value); await saveCfg({descuento: fin(v)&&v>=0&&v<50 ? v : 0}); toast("Ajuste guardado"); break; }
    case "borrar-recogida":
      if (!arm(el,"Pulsa otra vez para eliminar")) break;
      try{ await delItem("recogidas", id); closeSheet(); toast("Recogida eliminada"); }catch(err){}
      break;
    case "borrar-finca": {
      const n=S.recogidas.filter(r=>r.fincaId===id).length;
      if (!arm(el, n? `Eliminar con sus ${n} recogidas` : "Pulsa otra vez para eliminar", 5000)) break;
      try{ for (const r of S.recogidas.filter(r=>r.fincaId===id)) await delItem("recogidas", r.id); await delItem("fincas", id); closeSheet(); if (UI.fFinca===id) UI.fFinca=""; toast("Finca eliminada"); }catch(err){}
      break; }
    case "medir-form": {
      const nombre=($("#f-nom")||{}).value||sheetIn._fincaNombre||"la finca";
      openMap("Lindes de "+nombre, sheetIn._lindes, (pts,ha)=>{ sheetIn._lindes=pts; const i=$("#f-ha"); if (i) i.value=decTxt(Math.round(ha*100)/100); const hn=$("#f-ha-hint"); if (hn) hn.textContent="Medida en el mapa"; });
      break; }
    case "medir-finca": {
      const f=fincaById(id); if (!f) break;
      openMap("Lindes de "+f.nombre, f.lindes, async (pts,ha)=>{ try{ await putItem("fincas", Object.assign({}, f, {lindes:pts, ha:Math.round(ha*10000)/10000})); toast(`Superficie guardada: ${nf2.format(ha)} ha`); verFinca(id); }catch(e){} });
      break; }
    case "map-cerrar": closeMap(); break;
    case "map-gps": gpsPoint(); break;
    case "map-deshacer": MAPST.pts.pop(); redrawMap(); break;
    case "map-borrar": if (!MAPST.pts.length) break; if (!el.classList.contains("armed")){ el.classList.add("armed","danger"); el.textContent="¿Borrar puntos?"; setTimeout(()=>{ if(el.isConnected){ el.classList.remove("armed","danger"); el.textContent="Empezar de nuevo"; } },3500); break; } el.classList.remove("armed","danger"); el.textContent="Empezar de nuevo"; MAPST.pts=[]; redrawMap(); break;
    case "map-capa": {
      const c=el.dataset.capa, on=el.getAttribute("aria-pressed")!=="true"; el.setAttribute("aria-pressed", on);
      if (on) MAPST.layers[c].addTo(MAPST.map); else MAPST.map.removeLayer(MAPST.layers[c]);
      break; }
    case "map-usar": {
      if (MAPST.pts.length<3) break;
      const pts=MAPST.pts.map(p=>[p[0],p[1]]), ha=geoArea(pts)/10000, cb=MAPST.onSave;
      closeMap(); if (cb) cb(pts, ha); break; }
    case "cuenta": formCuenta(); break;
    case "sync-info": syncInfo(); break;
    case "cambiar-exp": { const v=$("#acc-exp").value; if (v && v!==S.exp){ closeSheet(); activate(v); } break; }
    case "renombrar": renombrar(); break;
    case "anadir-miembro": anadirMiembro(); break;
    case "quitar-miembro": if (!arm(el,"¿Quitar?",4000)) break; quitarMiembro(el.dataset.uid); break;
    case "crear-exp": crearExplotacion(el.dataset.src); break;
    case "recargar-explos": startUser(S.user); break;
    case "cambiar-pass": cambiarPass(); break;
    case "salir": if (S.queue.length && !el.classList.contains("armed")){ el.classList.add("armed","danger"); el.textContent=`Hay ${S.queue.length} cambios sin enviar. ¿Salir igualmente?`; break; } salir(); break;
    case "csv": csv(); break;
    case "backup": backup(); break;
    case "importar": $("#import-file").click(); break;
  }
});
document.addEventListener("keydown", e=>{
  if ((e.key==="Enter"||e.key===" ") && e.target.matches('[role="button"],rect[data-action]')){ e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click",{bubbles:true})); }
});
document.addEventListener("change", e=>{
  if (e.target.id==="camp"){ UI.camp=Number(e.target.value); render(); }
  if (e.target.id==="f-filter"){ UI.fFinca=e.target.value; render(); }
});

/* ---------- cuentas y explotaciones ---------- */
const LOGO = `<svg class="auth-logo" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3c-1 6-6 9-6 15a6 6 0 0 0 12 0c0-6-5-9-6-15z" fill="currentColor" opacity=".18"/><ellipse cx="16" cy="19" rx="6.2" ry="8" fill="currentColor"/><path d="M16 11c1.5-4 4.5-6.5 9-7-1 4-4 6.5-9 7z" fill="currentColor" opacity=".55"/></svg>`;
const explosKey = () => "olivar.explos." + (S.user ? S.user.id : "");
function saveExplos(){ lsSet(explosKey(), JSON.stringify(S.explos)); }
const errTxt = e => {
  const m = String((e && (e.message || e.error_description)) || e || "");
  if (/invalid login credentials/i.test(m)) return "Email o contraseña incorrectos.";
  if (/email not confirmed/i.test(m)) return "Esta cuenta no está confirmada. Pide al administrador que la confirme en Supabase.";
  if (/password should be at least/i.test(m)) return "La contraseña es demasiado corta (mínimo 6 caracteres).";
  if (isNetErr(e)) return "No hay conexión. Inténtalo cuando tengas cobertura.";
  return m || "Ha ocurrido un error.";
};

function showSetup(){
  document.body.classList.add("auth");
  $("#main").innerHTML = `<div class="auth-box">${LOGO}<h1>Olivar</h1><p class="lead">Falta conectar la app con la base de datos.</p>
  <div class="card"><p style="margin-top:0">Abre el archivo <b>config.js</b> y pega la dirección y la clave pública de tu proyecto de Supabase. Los pasos están en <b>LEEME.md</b>.</p></div></div>`;
}

function showLogin(msg){
  document.body.classList.add("auth"); closeSheet();
  $("#main").innerHTML = `<div class="auth-box">${LOGO}<h1>Olivar</h1><p class="lead">Cuaderno de campaña de la aceituna</p>
  <form class="card" id="frm-login" novalidate>
    <div class="field"><label for="l-email">Email</label><input id="l-email" type="email" autocomplete="username" inputmode="email" required></div>
    <div class="field"><label for="l-pass">Contraseña</label><input id="l-pass" type="password" autocomplete="current-password" required>
      <label class="small" style="display:flex;gap:6px;align-items:center;margin-top:8px;font-weight:400"><input type="checkbox" id="l-show" style="width:auto;min-height:0"> Mostrar contraseña</label></div>
    <div class="err" id="l-err" ${msg?"":"hidden"}>${h(msg||"")}</div>
    <button class="btn primary block" type="submit" style="margin-top:8px">Entrar</button>
  </form>
  <p class="small">Las cuentas las crea quien administra la app. Si no tienes, o has olvidado la contraseña, pídesela.</p></div>`;
  $("#l-show").addEventListener("change", e=>{ $("#l-pass").type = e.target.checked ? "text" : "password"; });
  $("#frm-login").addEventListener("submit", async e=>{
    e.preventDefault();
    const err=$("#l-err"), btn=e.target.querySelector("button[type=submit]");
    const email=$("#l-email").value.trim(), password=$("#l-pass").value;
    if (!email || !password){ err.textContent="Escribe tu email y tu contraseña."; err.hidden=false; return; }
    btn.disabled=true; btn.textContent="Entrando…"; err.hidden=true;
    try{
      const { data, error } = await SB.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await startUser(data.user);
    }catch(x){ err.textContent=errTxt(x); err.hidden=false; btn.disabled=false; btn.textContent="Entrar"; }
  });
  setTimeout(()=>{ const i=$("#l-email"); i&&i.focus(); }, 50);
}

async function loadExplos(){
  let cached=[]; try{ cached=JSON.parse(lsGet(explosKey())||"[]")||[]; }catch(e){}
  if (!navigator.onLine) return cached;
  try{
    const { data, error } = await SB.from("miembros").select("rol, explotaciones(id,nombre)").eq("user_id", S.user.id);
    if (error) return cached;
    const list = data.filter(x=>x.explotaciones).map(x=>({ id:x.explotaciones.id, nombre:x.explotaciones.nombre, rol:x.rol }))
      .sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
    lsSet(explosKey(), JSON.stringify(list));
    return list;
  }catch(e){ return cached; }
}

async function startUser(user){
  S.user = { id:user.id, email:user.email };
  lsSet("olivar.lastUser", JSON.stringify(S.user));
  S.explos = await loadExplos();
  if (!S.explos.length){ showOnboarding(); return; }
  const pref = lsGet("olivar.exp." + S.user.id);
  activate((S.explos.find(x=>x.id===pref) || S.explos[0]).id);
}

function activate(id){
  if (S.exp && S.exp!==id) saveCache();
  S.exp=id;
  const ex=S.explos.find(x=>x.id===id); S.rol = ex ? ex.rol : null;
  lsSet("olivar.exp." + S.user.id, id);
  loadCache(id);
  UI.camp=null; UI.fFinca="";
  document.body.classList.remove("auth");
  render(); setSync(); subscribe(); sync(true);
}

function showOnboarding(){
  document.body.classList.add("auth"); closeSheet();
  $("#main").innerHTML = `<div class="auth-box">${LOGO}<h1>Bienvenido</h1><p class="lead">Has entrado como <b>${h(S.user.email)}</b>, pero todavía no perteneces a ninguna explotación.</p>
  <div class="card"><h3>Crear mi explotación</h3><p class="small" style="margin-top:0">Serás el titular y podrás añadir a tu familia.</p>
    <div class="field"><label for="ob-nom">Nombre de la explotación</label><input id="ob-nom" placeholder="Ej. Familia García"></div>
    <button class="btn primary block" data-action="crear-exp" data-src="ob-nom">Crear explotación</button></div>
  <div class="card"><h3>¿Tu familia ya usa Olivar?</h3><p class="small" style="margin-top:0">Pide al titular que te añada desde su app con tu email: <b>${h(S.user.email)}</b>. Después pulsa aquí.</p>
    <button class="btn block" data-action="recargar-explos">Ya me han añadido</button></div>
  <button class="btn block danger" data-action="salir">Cerrar sesión</button></div>`;
}

async function crearExplotacion(srcId){
  const inp=$("#"+srcId); const nombre=(inp&&inp.value||"").trim();
  if (!nombre){ toast("Ponle un nombre a la explotación."); inp&&inp.focus(); return; }
  if (!navigator.onLine){ toast("Necesitas conexión para crear una explotación."); return; }
  const { data, error } = await SB.rpc("crear_explotacion", { p_nombre:nombre });
  if (error){ toast(errTxt(error)); return; }
  S.explos = await loadExplos();
  closeSheet(); activate(data); toast(`Explotación «${nombre}» creada`);
}

async function formCuenta(){
  const ex=S.explos.find(x=>x.id===S.exp)||{}, tit=S.rol==="titular";
  openSheet("Explotación y cuenta", `
    <p class="small" style="margin:0">Has entrado como <b>${h(S.user.email)}</b></p>
    ${S.explos.length>1?`<div class="acct-sec">Cambiar de explotación</div><div class="inline"><select id="acc-exp" aria-label="Explotación">${S.explos.map(x=>`<option value="${h(x.id)}" ${x.id===S.exp?"selected":""}>${h(x.nombre)}</option>`).join("")}</select><button class="btn" data-action="cambiar-exp">Abrir</button></div>`:""}
    <div class="acct-sec">${h(ex.nombre||"")} <span class="chip">${tit?"Titular":"Colaborador"}</span></div>
    ${tit?`<div class="inline" style="margin-bottom:10px"><input id="acc-nom" value="${h(ex.nombre||"")}" aria-label="Nombre de la explotación"><button class="btn" data-action="renombrar">Renombrar</button></div>`:""}
    <div id="acc-miembros"><p class="small">Cargando personas…</p></div>
    ${tit?`<div class="acct-sec" style="font-size:1rem">Añadir una persona</div>
      <p class="small" style="margin:0 0 8px">Antes crea su cuenta en Supabase (Authentication &gt; Users) y luego añádela aquí con su email.</p>
      <div class="inline" style="flex-wrap:wrap"><input id="acc-email" type="email" inputmode="email" placeholder="email@ejemplo.com" style="min-width:180px"><select id="acc-rol" aria-label="Rol"><option value="colaborador">Colaborador</option><option value="titular">Titular</option></select><button class="btn primary" data-action="anadir-miembro">Añadir</button></div>`:""}
    <details class="more" style="margin-top:16px"><summary>Crear otra explotación</summary>
      <div class="inline"><input id="acc-new" placeholder="Nombre"><button class="btn" data-action="crear-exp" data-src="acc-new">Crear</button></div></details>
    <details class="more"><summary>Cambiar mi contraseña</summary>
      <div class="inline"><input id="acc-pass" type="password" autocomplete="new-password" placeholder="Nueva contraseña"><button class="btn" data-action="cambiar-pass">Cambiar</button></div></details>
    <button class="btn block danger" style="margin-top:12px" data-action="salir">Cerrar sesión</button>`);
  cargarMiembros();
}
async function cargarMiembros(){
  const box=$("#acc-miembros"); if (!box) return;
  if (!navigator.onLine){ box.innerHTML=`<p class="small">Conéctate para ver quién comparte esta explotación.</p>`; return; }
  const { data, error } = await SB.rpc("listar_miembros", { p_explotacion:S.exp });
  if (!$("#acc-miembros")) return;
  if (error){ box.innerHTML=`<p class="small">${h(errTxt(error))}</p>`; return; }
  const tit=S.rol==="titular";
  box.innerHTML = data.map(m=>`<div class="member"><span class="e">${h(m.email)}${m.user_id===S.user.id?" (tú)":""}</span><span class="chip">${m.rol==="titular"?"Titular":"Colaborador"}</span>${tit&&m.user_id!==S.user.id?`<button class="btn danger" data-action="quitar-miembro" data-uid="${h(m.user_id)}">Quitar</button>`:""}</div>`).join("");
}
async function anadirMiembro(){
  const email=($("#acc-email").value||"").trim(), rol=$("#acc-rol").value;
  if (!email){ toast("Escribe el email de la persona."); return; }
  const { error } = await SB.rpc("anadir_miembro", { p_explotacion:S.exp, p_email:email, p_rol:rol });
  if (error){ toast(errTxt(error)); return; }
  $("#acc-email").value=""; toast(`${email} añadido`); cargarMiembros();
}
async function quitarMiembro(uid){
  const { error } = await SB.rpc("quitar_miembro", { p_explotacion:S.exp, p_user:uid });
  if (error){ toast(errTxt(error)); return; }
  toast("Persona quitada de la explotación"); cargarMiembros();
}
async function renombrar(){
  const nombre=($("#acc-nom").value||"").trim(); if (!nombre) return;
  const { error } = await SB.from("explotaciones").update({ nombre }).eq("id", S.exp);
  if (error){ toast(errTxt(error)); return; }
  const ex=S.explos.find(x=>x.id===S.exp); if (ex) ex.nombre=nombre; saveExplos(); render(); toast("Nombre cambiado");
}
async function cambiarPass(){
  const p=$("#acc-pass").value;
  if (!p || p.length<6){ toast("La contraseña debe tener al menos 6 caracteres."); return; }
  const { error } = await SB.auth.updateUser({ password:p });
  if (error){ toast(errTxt(error)); return; }
  $("#acc-pass").value=""; toast("Contraseña cambiada");
}
async function salir(){
  try{ await SB.auth.signOut({ scope:"local" }); }catch(e){}
  if (S.chan){ SB.removeChannel(S.chan); S.chan=null; }
  try{ Object.keys(localStorage).filter(k=>k.startsWith("olivar.c.")||k.startsWith("olivar.explos.")||k==="olivar.lastUser").forEach(k=>localStorage.removeItem(k)); }catch(e){}
  Object.assign(S, { user:null, explos:[], exp:null, rol:null, fincas:[], recogidas:[], cfg:{}, queue:[] });
  showLogin();
}

/* ---------- PWA ---------- */
function registerSW(){
  if (!("serviceWorker" in navigator) || location.protocol==="file:") return;
  navigator.serviceWorker.register("/sw.js").then(reg=>{
    const ask=w=>{ const b=$("#update"); b.hidden=false; b.onclick=()=>{ b.textContent="Actualizando…"; w.postMessage("skipWaiting"); }; };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener("updatefound", ()=>{ const w=reg.installing; if (w) w.addEventListener("statechange", ()=>{ if (w.state==="installed" && navigator.serviceWorker.controller) ask(w); }); });
    setInterval(()=>reg.update().catch(()=>{}), 60*60*1000);
  }).catch(()=>{});
  let reloading=false;
  navigator.serviceWorker.addEventListener("controllerchange", ()=>{ if (reloading) return; reloading=true; location.reload(); });
}

/* ---------- arranque ---------- */
window.addEventListener("online", ()=>{ setSync(); sync(true); });
window.addEventListener("offline", setSync);
document.addEventListener("visibilitychange", ()=>{ if (document.visibilityState==="visible" && S.exp) sync(); });

async function boot(){
  registerSW();
  if (!SB){ showSetup(); return; }
  SB.auth.onAuthStateChange((ev)=>{ if (ev==="TOKEN_REFRESHED") flush(); });
  let session=null, timedOut=false;
  try{
    const r = await Promise.race([ SB.auth.getSession(), new Promise(res=>setTimeout(()=>{ timedOut=true; res(null); }, 5000)) ]);
    session = r && r.data ? r.data.session : null;
  }catch(e){}
  if (session && session.user) return startUser(session.user);
  let last=null; try{ last=JSON.parse(lsGet("olivar.lastUser")||"null"); }catch(e){}
  if (last && lsGet("olivar.auth") && (!navigator.onLine || timedOut)) return startUser(last);
  showLogin();
}
boot();

})();
