/* Ripoti ya bosi: the shop's handwritten weekly sheet, made from the app's data.
   Per product group: stock now (cartons, pieces, value at selling price), customers who owe for that group,
   debts paid in the period, and  stoke iliyopita (+ mzigo mpya) − stoke ya sasa − madeni yaliyolipwa = pesa ya benki. */
import {initializeApp,getAuth,onAuthStateChanged,getFirestore,collection,getDocs,doc,getDoc} from './bosi-fb.js';

const $=id=>document.getElementById(id);
const CFG=window.APP_CONFIG||{};
const GROUPS=['Mbegu','Dawa','Mbolea','Vinginevyo'];
const nf=new Intl.NumberFormat('en-US');
const money=v=>nf.format(Math.round(v||0));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const dstr=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const today=()=>dstr(new Date());
const addDays=(s,n)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return dstr(d)};
const dmy=s=>s?s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4):'';
const dayOf=ms=>ms?dstr(new Date(+ms)):'';
const key=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
function toast(t){const e=document.createElement('div');e.className='toast';e.textContent=t;document.body.appendChild(e);setTimeout(()=>e.remove(),2600)}

/* ---------- the same rules as the app ---------- */
const N=p=>Math.max(1,Math.round(+p.pcsKwaCtn||1));
const pricePc=p=>+(p.beiUzaPc??p.beiUza)||0;
const priceCtn=p=>+p.beiUzaCtn||pricePc(p)*N(p);
const KUNDI=k=>k==='Mbolea'?'Mbolea':k==='Mbegu'?'Mbegu':['Dawa','Dawa za mifugo','Viuatilifu'].includes(k)?'Dawa':'Vinginevyo';
const kundiOf=p=>{const k=KUNDI(p.kundi);return k==='Vinginevyo'&&!String(p.id).startsWith('st-')&&(+p.wakati||0)<1792995459674?'Mbegu':k};
const label=p=>p.jina+(p.kipimo?' '+p.kipimo:'');

let D=null;   // loaded data
let SEL=new Set(['Dawa']);

/* stock (pieces) of every product at the end of day d */
function stockAt(d){
  const q={};
  D.bidhaa.forEach(p=>{q[p.id]=dayOf(p.wakati)&&dayOf(p.wakati)>d?0:(+p.stokiAwali||0)});
  D.manunuzi.forEach(x=>{if(x.bidhaaId in q&&x.tarehe<=d)q[x.bidhaaId]+=+x.idadi||0});
  D.mauzo.forEach(x=>{if(x.bidhaaId in q&&x.tarehe<=d)q[x.bidhaaId]-=+x.idadi||0});
  D.hesabuStoo.forEach(c=>{if(c.tarehe>d)return;(c.items||[]).forEach(i=>{if(i.bidhaaId in q)q[i.bidhaaId]+=(+i.halisi||0)-(+i.mfumo||0)})});
  return q;
}
// whole cartons at the carton price, loose pieces at the retail price (fertiliser has no retail: its share of the bag price)
function split(p,pcs){
  const n=N(p),v=Math.max(0,pcs),ctn=n>1?Math.floor(v/n+1e-9):0,pc=+(v-ctn*n).toFixed(2);
  const loose=p.kundi==='Mbolea'||KUNDI(p.kundi)==='Mbolea'?priceCtn(p)/n:pricePc(p);
  return {ctn,pc,kiasi:n>1?ctn*priceCtn(p)+pc*loose:v*(pricePc(p)||priceCtn(p))};
}

/* debts: each customer's payments go to their oldest debts first; a debt belongs to the group of the product sold */
function debtsAt(d){
  const cust={};
  const C=k=>cust[k]=cust[k]||{credits:[],paid:0,jina:'',simu:''};
  D.mauzo.forEach(x=>{if(x.malipo!=='Mkopo'||x.tarehe>d)return;const p=D.byId[x.bidhaaId],c=C(key(x.mteja));
    c.jina=c.jina||String(x.mteja||'Bila jina').trim();if(x.simu)c.simu=x.simu;
    c.credits.push({t:x.tarehe,w:+x.wakati||0,amt:(+x.idadi||0)*(+x.bei||0),g:p?p.kundi:'Vinginevyo'})});
  D.malipoMadeni.forEach(x=>{if(x.tarehe>d)return;const c=C(key(x.mteja));c.jina=c.jina||String(x.mteja||'Bila jina').trim();if(x.simu)c.simu=x.simu;
    if(x.aina==='deni')c.credits.push({t:x.tarehe,w:+x.wakati||0,amt:+x.kiasi||0,g:'Madeni ya zamani'});else c.paid+=+x.kiasi||0});
  const owe={},applied={};   // owe[g][customer]=amount; applied[g]=payments that went to group g
  Object.values(cust).forEach(c=>{let left=c.paid;
    c.credits.sort((a,b)=>a.t<b.t?-1:a.t>b.t?1:a.w-b.w).forEach(cr=>{const a=Math.min(cr.amt,Math.max(left,0));left-=a;
      applied[cr.g]=(applied[cr.g]||0)+a;const r=cr.amt-a;if(r>0.5){owe[cr.g]=owe[cr.g]||{};owe[cr.g][c.jina]=(owe[cr.g][c.jina]||0)+r}})});
  return {owe,applied};
}

function model(from,to){
  const prev=addDays(from,-1),S1=stockAt(to),S0=stockAt(prev),D1=debtsAt(to),D0=debtsAt(prev);
  const out=[];
  GROUPS.forEach(g=>{
    const prods=D.bidhaa.filter(p=>p.kundi===g).sort((a,b)=>label(a).localeCompare(label(b)));
    if(!prods.length)return;
    const rows=prods.map(p=>({p,...split(p,S1[p.id]||0)}));
    const stock=rows.reduce((a,r)=>a+r.kiasi,0),stock0=prods.reduce((a,p)=>a+split(p,S0[p.id]||0).kiasi,0);
    const debtors=Object.entries(D1.owe[g]||{}).map(([jina,v])=>({jina,v})).sort((a,b)=>b.v-a.v);
    const deni=debtors.reduce((a,x)=>a+x.v,0),deni0=Object.values(D0.owe[g]||{}).reduce((a,v)=>a+v,0);
    const lipwa=(D1.applied[g]||0)-(D0.applied[g]||0);
    // deliveries in the period, valued like the stock, so new goods are not mistaken for missing money
    let mzigo=0;D.manunuzi.forEach(x=>{const p=D.byId[x.bidhaaId];if(p&&p.kundi===g&&x.tarehe>=from&&x.tarehe<=to)mzigo+=split(p,+x.idadi||0).kiasi});
    const cash=D.mauzo.filter(x=>{const p=D.byId[x.bidhaaId];return p&&p.kundi===g&&x.malipo!=='Mkopo'&&x.tarehe>=from&&x.tarehe<=to}).reduce((a,x)=>a+(+x.idadi||0)*(+x.bei||0),0);
    const iliyopita=stock0+deni0,yaSasa=stock+deni,tofauti=iliyopita+mzigo-yaSasa,benki=tofauti-lipwa;
    out.push({g,rows,stock,debtors,deni,jumlaStoke:yaSasa,lipwa,iliyopita,mzigo,yaSasa,tofauti,benki,cash});
  });
  // debts recorded without a product ("deni la zamani") belong to no group
  const old=Object.entries(D1.owe['Madeni ya zamani']||{}).map(([jina,v])=>({jina,v}));
  return {from,to,groups:out,old,shop:D.shop};
}

/* ---------- screen ---------- */
function render(){
  const from=$('from').value,to=$('to').value,out=$('out');
  if(!D)return;
  if(!from||!to||from>to){out.innerHTML='<div class="msg err">Chagua tarehe sahihi: "Kuanzia" isiwe baada ya "Hadi".</div>';return}
  const M=model(from,to),gs=M.groups.filter(x=>SEL.has(x.g));
  if(!gs.length){out.innerHTML='<div class="msg">Hakuna bidhaa kwenye kundi hili.</div>';return}
  out.innerHTML=gs.map(x=>`<div class="sheet">
    <h2>${esc(x.g.toUpperCase())} · TR ${dmy(M.to)}</h2>
    <table><thead><tr><th>Bidhaa</th><th class="c">CTN</th><th class="c">PC</th><th class="n">Kiasi</th></tr></thead><tbody>
    ${x.rows.map(r=>`<tr class="${r.kiasi?'':'dim'}"><td>${esc(label(r.p))}</td><td class="c">${r.ctn||'—'}</td><td class="c">${r.pc||'—'}</td><td class="n">${r.kiasi?money(r.kiasi):'—'}</td></tr>`).join('')}
    <tr class="tot"><td colspan="3">JUMLA KUU</td><td class="n">${money(x.stock)}</td></tr></tbody></table>
    <h3>Madeni ya ${esc(x.g.toLowerCase())}</h3>
    <table><tbody>${x.debtors.length?x.debtors.map(d=>`<tr><td>${esc(d.jina)}</td><td class="n">${money(d.v)}</td></tr>`).join(''):'<tr class="dim"><td>Hakuna anayedaiwa</td><td class="n">0</td></tr>'}
    <tr class="tot"><td>Jumla ya madeni</td><td class="n">${money(x.deni)}</td></tr>
    <tr><td>+ Stoo (jumla kuu)</td><td class="n">${money(x.stock)}</td></tr>
    <tr class="grand"><td>JUMLA KUU YA STOKE</td><td class="n">${money(x.jumlaStoke)}</td></tr></tbody></table>
    <h3>Hesabu ya kipindi ${dmy(M.from)} – ${dmy(M.to)}</h3>
    <table><tbody>
    <tr><td>Madeni yaliyolipwa</td><td class="n">${money(x.lipwa)}</td></tr>
    <tr><td>Stoke iliyopita (${dmy(addDays(M.from,-1))})</td><td class="n">${money(x.iliyopita)}</td></tr>
    ${x.mzigo?`<tr><td>+ Mzigo ulioingia</td><td class="n">${money(x.mzigo)}</td></tr>`:''}
    <tr><td>− Stoke ya sasa</td><td class="n">${money(x.yaSasa)}</td></tr>
    <tr class="tot"><td>= Tofauti</td><td class="n">${money(x.tofauti)}</td></tr>
    <tr><td>− Madeni yaliyolipwa</td><td class="n">${money(x.lipwa)}</td></tr>
    <tr class="grand"><td>BANK ILIYOWEKWA</td><td class="n">${money(x.benki)}</td></tr>
    <tr class="dim"><td>Kwa kulinganisha: mauzo ya taslimu kwenye mfumo</td><td class="n">${money(x.cash)}</td></tr>
    </tbody></table></div>`).join('')
    +(M.old.length&&SEL.size>1?`<div class="sheet"><h3>Madeni ya zamani (bila kundi)</h3><table><tbody>${M.old.map(d=>`<tr><td>${esc(d.jina)}</td><td class="n">${money(d.v)}</td></tr>`).join('')}</tbody></table></div>`:'');
}

function chips(){
  $('groups').innerHTML=GROUPS.map(g=>`<button class="chip" type="button" data-g="${g}" aria-pressed="${SEL.has(g)}">${g}</button>`).join('')+
    `<button class="chip" type="button" data-g="zote" aria-pressed="${SEL.size===GROUPS.length}">Zote</button>`;
}
$('groups').addEventListener('click',e=>{const b=e.target.closest('[data-g]');if(!b)return;const g=b.dataset.g;
  if(g==='zote')SEL=new Set(GROUPS);else if(SEL.size===GROUPS.length)SEL=new Set([g]);else{SEL.has(g)?SEL.delete(g):SEL.add(g);if(!SEL.size)SEL.add(g)}
  chips();render()});
$('quick').addEventListener('click',e=>{const b=e.target.closest('[data-q]');if(!b)return;const t=today();
  if(b.dataset.q==='wiki'){$('from').value=addDays(t,-6);$('to').value=t}
  else if(b.dataset.q==='mwezi'){$('from').value=t.slice(0,8)+'01';$('to').value=t}
  else{const d=new Date(t+'T12:00:00'),dow=(d.getDay()+6)%7,mon=addDays(t,-dow-7);$('from').value=mon;$('to').value=addDays(mon,6)}
  render()});
['from','to'].forEach(id=>$(id).addEventListener('change',render));

/* ---------- files ---------- */
const LIB={
  pdf:'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  table:'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
  xlsx:'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js'};
const loaded={};
const script=u=>loaded[u]=loaded[u]||new Promise((ok,no)=>{const s=document.createElement('script');s.src=u;s.onload=ok;s.onerror=()=>{delete loaded[u];no(new Error('load'))};document.head.appendChild(s)});
async function busy(b,fn){if(b.disabled)return;const t=b.textContent;b.disabled=true;b.textContent='Inatayarisha…';
  try{await fn()}catch(e){if(e&&e.name!=='AbortError')toast('Imeshindikana. Hakikisha una intaneti, kisha ujaribu tena.')}finally{b.disabled=false;b.textContent=t}}
const current=()=>{const M=model($('from').value,$('to').value);M.groups=M.groups.filter(x=>SEL.has(x.g));return M};
const fname=(M,ext)=>'ripoti-bosi-'+M.to+'.'+ext;

async function makePdf(){
  await script(LIB.pdf);await script(LIB.table);
  const M=current(),{jsPDF}=window.jspdf,docp=new jsPDF({unit:'mm',format:'a4'}),W=docp.internal.pageSize.getWidth(),m=14,green=[28,106,58];
  const t=s=>String(s).replace(/[−–]/g,'-');
  M.groups.forEach((x,i)=>{
    if(i)docp.addPage();
    docp.setFillColor(...green);docp.rect(0,0,W,22,'F');docp.setTextColor(255);docp.setFont('helvetica','bold');docp.setFontSize(15);
    docp.text(x.g.toUpperCase()+'  TR '+dmy(M.to),m,10);docp.setFont('helvetica','normal');docp.setFontSize(10);docp.text(t(M.shop+'  |  Kipindi '+dmy(M.from)+' - '+dmy(M.to)),m,17);
    const base={margin:{left:m,right:m},theme:'grid',styles:{fontSize:9.5,cellPadding:1.8,textColor:20},headStyles:{fillColor:green,textColor:255},
      footStyles:{fillColor:[216,234,220],textColor:20,fontStyle:'bold'}};
    docp.autoTable({...base,startY:28,head:[['BIDHAA','CTN','PC','KIASI']],
      body:x.rows.map(r=>[t(label(r.p)),r.ctn||'-',r.pc||'-',r.kiasi?money(r.kiasi):'-']),
      foot:[['JUMLA KUU','','',money(x.stock)]],didParseCell:c=>{if(c.section==='foot'&&c.column.index===3)c.cell.styles.halign='right'},columnStyles:{1:{halign:'center',cellWidth:18},2:{halign:'center',cellWidth:18},3:{halign:'right',cellWidth:34}}});
    let y=docp.lastAutoTable.finalY+7;
    const two=(title,rows,bold)=>{docp.setFont('helvetica','bold');docp.setFontSize(10.5);docp.setTextColor(...green);docp.text(title,m,y);
      docp.autoTable({...base,startY:y+2,body:rows,columnStyles:{1:{halign:'right',cellWidth:40}},
        didParseCell:c=>{if(bold(c.row.index,rows)){c.cell.styles.fontStyle='bold';c.cell.styles.fillColor=c.row.index===rows.length-1?[245,229,195]:[216,234,220]}}});
      y=docp.lastAutoTable.finalY+7};
    const dr=x.debtors.map(d=>[t(d.jina),money(d.v)]);
    two('MADENI YA '+x.g.toUpperCase(),[...(dr.length?dr:[['Hakuna anayedaiwa','0']]),['Jumla ya madeni',money(x.deni)],['+ Stoo (jumla kuu)',money(x.stock)],['JUMLA KUU YA STOKE',money(x.jumlaStoke)]],
      (i,r)=>i>=r.length-3&&i!==r.length-2);
    const rec=[['Madeni yaliyolipwa',money(x.lipwa)],['Stoke iliyopita ('+dmy(addDays(M.from,-1))+')',money(x.iliyopita)],...(x.mzigo?[['+ Mzigo ulioingia',money(x.mzigo)]]:[]),
      ['- Stoke ya sasa',money(x.yaSasa)],['= Tofauti',money(x.tofauti)],['- Madeni yaliyolipwa',money(x.lipwa)],['BANK ILIYOWEKWA',money(x.benki)]];
    two('HESABU YA KIPINDI',rec,(i,r)=>i===r.length-1||r[i][0]==='= Tofauti');
    docp.setFont('helvetica','normal');docp.setFontSize(8.5);docp.setTextColor(90);
    docp.text(docp.splitTextToSize('Kwa kulinganisha: mauzo ya taslimu kwenye mfumo '+money(x.cash)+'. Kiasi ni kwa bei ya kuuza (katoni kwa bei ya jumla, vipande kwa bei ya rejareja).',W-2*m),m,Math.min(y,283));
  });
  const name=fname(M,'pdf'),file=new File([docp.output('blob')],name,{type:'application/pdf'});
  if(navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title:name});else{docp.save(name);toast('PDF imepakuliwa')}
}

async function makeXlsx(){
  await script(LIB.xlsx);
  const X=window.XLSX,M=current(),wb=X.utils.book_new();
  const G='1C6A3A',b={style:'thin',color:{rgb:'C9D4C7'}},box={top:b,bottom:b,left:b,right:b},f=o=>({name:'Calibri',sz:11,color:{rgb:'15201A'},...o});
  const ST={title:{font:f({sz:15,bold:true,color:{rgb:G}})},sub:{font:f({bold:true,color:{rgb:'56655B'}})},sec:{font:f({bold:true,color:{rgb:G}})},
    head:{font:f({bold:true,color:{rgb:'FFFFFF'}}),fill:{patternType:'solid',fgColor:{rgb:G}},border:box,alignment:{horizontal:'center'}},
    data:{font:f(),border:box},tot:{font:f({bold:true}),fill:{patternType:'solid',fgColor:{rgb:'D8EADC'}},border:box},
    grand:{font:f({bold:true,sz:12}),fill:{patternType:'solid',fgColor:{rgb:'F5E5C3'}},border:box},note:{font:f({sz:9.5,italic:true,color:{rgb:'56655B'}})}};
  M.groups.forEach(x=>{
    const rows=[],kinds=[],add=(k,r)=>{rows.push(r);kinds.push(k)};
    add('title',[x.g.toUpperCase()+'  TR '+dmy(M.to)]);add('sub',[M.shop+' · Kipindi '+dmy(M.from)+' – '+dmy(M.to)]);add('blank',[]);
    add('head',['BIDHAA','CTN','PC','KIASI']);
    x.rows.forEach(r=>add('data',[label(r.p),r.ctn||'—',r.pc||'—',r.kiasi?Math.round(r.kiasi):'—']));
    add('tot',['JUMLA KUU','','',Math.round(x.stock)]);add('blank',[]);
    add('sec',['MADENI YA '+x.g.toUpperCase()]);
    (x.debtors.length?x.debtors:[{jina:'Hakuna anayedaiwa',v:0}]).forEach(d=>add('data',[d.jina,'','',Math.round(d.v)]));
    add('tot',['Jumla ya madeni','','',Math.round(x.deni)]);add('data',['+ Stoo (jumla kuu)','','',Math.round(x.stock)]);add('grand',['JUMLA KUU YA STOKE','','',Math.round(x.jumlaStoke)]);
    add('blank',[]);add('sec',['HESABU YA KIPINDI']);
    add('data',['Madeni yaliyolipwa','','',Math.round(x.lipwa)]);add('data',['Stoke iliyopita ('+dmy(addDays(M.from,-1))+')','','',Math.round(x.iliyopita)]);
    if(x.mzigo)add('data',['+ Mzigo ulioingia','','',Math.round(x.mzigo)]);
    add('data',['− Stoke ya sasa','','',Math.round(x.yaSasa)]);add('tot',['= Tofauti','','',Math.round(x.tofauti)]);
    add('data',['− Madeni yaliyolipwa','','',Math.round(x.lipwa)]);add('grand',['BANK ILIYOWEKWA','','',Math.round(x.benki)]);
    add('blank',[]);add('note',['Kwa kulinganisha: mauzo ya taslimu kwenye mfumo '+money(x.cash)+'. Kiasi ni kwa bei ya kuuza.']);
    const ws=X.utils.aoa_to_sheet(rows),merges=[];
    rows.forEach((r,ri)=>{const k=kinds[ri],st=ST[k];if(!st)return;
      if(['title','sub','sec','note'].includes(k))merges.push({s:{r:ri,c:0},e:{r:ri,c:3}});
      for(let c=0;c<(['data','tot','grand','head'].includes(k)?4:1);c++){const ref=X.utils.encode_cell({r:ri,c});const cell=ws[ref]||(ws[ref]={t:'s',v:''});
        const s={...st,alignment:{...(st.alignment||{})}};
        if(cell.t==='n'){s.numFmt='#,##0';s.alignment.horizontal='right'}else if(c>0&&k!=='head')s.alignment.horizontal='center';
        cell.s=s}});
    ws['!merges']=merges;ws['!cols']=[{wch:36},{wch:8},{wch:8},{wch:16}];
    X.utils.book_append_sheet(wb,ws,x.g);
  });
  X.writeFile(wb,fname(M,'xlsx'));toast('Excel imepakuliwa');
}

function makeText(){
  const M=current(),L=['*'+M.shop+'*'];
  M.groups.forEach(x=>{
    L.push('','*'+x.g.toUpperCase()+' TR '+dmy(M.to)+'*');
    x.rows.filter(r=>r.kiasi).forEach(r=>L.push(label(r.p)+': '+(r.ctn?r.ctn+' ctn':'')+(r.ctn&&r.pc?' + ':'')+(r.pc?r.pc+' pc':'')+' = '+money(r.kiasi)));
    L.push('*JUMLA KUU: '+money(x.stock)+'*','','_Madeni ya '+x.g.toLowerCase()+'_');
    x.debtors.forEach(d=>L.push(d.jina+': '+money(d.v)));
    L.push('Jumla ya madeni: '+money(x.deni),'*JUMLA KUU YA STOKE: '+money(x.jumlaStoke)+'*','',
      'Madeni yaliyolipwa: '+money(x.lipwa),'Stoke iliyopita: '+money(x.iliyopita),...(x.mzigo?['+ Mzigo ulioingia: '+money(x.mzigo)]:[]),
      'Stoke ya sasa: '+money(x.yaSasa),'Tofauti: '+money(x.tofauti),'− Madeni yaliyolipwa: '+money(x.lipwa),'*BANK ILIYOWEKWA: '+money(x.benki)+'*');
  });
  return L.join('\n');
}
async function copyText(t){
  try{await navigator.clipboard.writeText(t);toast('Imenakiliwa. Ibandike WhatsApp.')}
  catch(_){const ta=document.createElement('textarea');ta.value=t;ta.style.cssText='position:fixed;opacity:0';document.body.appendChild(ta);ta.select();
    let ok=false;try{ok=document.execCommand('copy')}catch(e){}ta.remove();toast(ok?'Imenakiliwa. Ibandike WhatsApp.':'Imeshindikana kunakili.')}
}
$('pdf').addEventListener('click',e=>busy(e.currentTarget,makePdf));
$('xls').addEventListener('click',e=>busy(e.currentTarget,makeXlsx));
$('txt').addEventListener('click',()=>{if(D)copyText(makeText())});

/* ---------- data ---------- */
const app=initializeApp(CFG.firebase),auth=getAuth(app),db=getFirestore(app);
const COLS=['bidhaa','mauzo','manunuzi','malipoMadeni','hesabuStoo'];
onAuthStateChanged(auth,async u=>{
  if(!u){$('out').innerHTML='<div class="msg">Hujaingia. <a href="./">Fungua app</a>, ingia, kisha urudi hapa.</div>';return}
  $('who').textContent=u.email||'';
  try{
    const [snaps,duka]=await Promise.all([Promise.all(COLS.map(c=>getDocs(collection(db,c)))),getDoc(doc(db,'mipangilio','duka')).catch(()=>null)]);
    D={};COLS.forEach((c,i)=>D[c]=snaps[i].docs.map(d=>({id:d.id,...d.data()})));
    D.bidhaa.forEach(p=>p.kundi=kundiOf(p));D.byId=Object.fromEntries(D.bidhaa.map(p=>[p.id,p]));
    D.shop=(duka&&duka.exists()&&duka.data().jina)||'Mchina Agrovet';
    render();
  }catch(e){$('out').innerHTML='<div class="msg err">Imeshindikana kupakua data. Hakikisha una intaneti na umeruhusiwa kwenye app, kisha fungua ukurasa upya.</div>'}
});
{const t=today();$('from').value=addDays(t,-6);$('to').value=t}
chips();
