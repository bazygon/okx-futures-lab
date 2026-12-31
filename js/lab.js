(() => {
'use strict';
const $=id=>document.getElementById(id);
let walletsSource;
function paintWallets(data){
 const status=$('walletStatus');
 if(!status)return;
 walletsSource=data;
 const sel=$('walletChoice'),live=$('walletMode').value==='live';
 const group=live?data?.live:data?.history;
 const date=t=>new Date(t).toLocaleString('pl-PL',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 const num=v=>v.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2});
 const pct=x=>num(x)+'%';
 const color=n=>n>0?'#64e7b6':n<0?'#ff8395':'#abb9ca';
 for(const id of ['walletGrid','walletDays','walletDeals','walletCurve','walletNote','walletInsight','walletMarkets'])$(id).replaceChildren();
 if(!group){status.textContent=data?.error||'Kliknij „Uruchom LAB”, aby porównać portfele.';return}
 const stale=live && Date.now()-data.until>35*60000;
 const wait=group.through<=group.at;
 const warn=data.error|| (stale?'Dane opóźnione':'');
 status.style.color=warn?'#efbc76':'';
 status.textContent=(warn?warn+' · ':'')+(live?'Symulacja od ':'Zapis historyczny od ')+date(group.at)+
 (wait?' · pierwsze rozliczenie po '+date(group.at+900000):' do '+date(group.through)+' · modele '+group.ready+'/10')+
 ' · świece 15 min · bez zleceń';
 const list=group.wallets.slice().sort((x,y)=>y.equity-x.equity);
 if(sel.options.length!==list.length)sel.replaceChildren(...group.wallets.map(w=>new Option(w.name,w.key)));
 function table(id,labels){
   const el=document.createElement('table');$(id).append(el);
   const row=(parent,items,tag)=>{
     const tr=parent.insertRow();
     items.forEach(item=>{const cell=document.createElement(tag);cell.style.whiteSpace='nowrap';cell.textContent=item;tr.append(cell)});
     return tr;
   };
   row(el.createTHead(),labels,'th');
   const body=el.createTBody();return items=>row(body,items,'td');
 }
 const line=table('walletGrid',['Strategia','Kapitał USD','Netto USD','Zwrot','Obsunięcie','Zamknięte','Zyskowne','Otwarte','Pominięte']);
 for(const w of list){
   const profit=w.equity-40000;
   const tr=line(['',num(w.equity),num(profit),pct(profit/400),pct(w.dd),w.count,w.count?pct(100*w.wins/w.count):'—',w.open.length,w.skips+' / '+w.signals]);
   const btn=document.createElement('button');btn.textContent=w.name;btn.type='button';
   btn.style.cssText='padding:5px 9px;font-size:12px';
   btn.onclick=()=>{sel.value=w.key;paintWallets(data)};
   tr.cells[0].append(btn);
   if(w.key===sel.value)tr.style.background='#65e8bc12';
   tr.cells[2].style.color=tr.cells[3].style.color=color(profit);
 }
 const w=list.find(x=>x.key===sel.value)||list[0];
 $('walletNote').textContent='Zamknięte '+num(w.closed)+' USD · otwarte '+num(w.equity-40000-w.closed)+' USD'+(w.locked?' · dzienny limit wejść':'');
 const stats=w.distribution;
 if(stats){
   const markets=table('walletMarkets',['Rynek','Zamknięte','Zrealizowane USD','Otwarte USD','Razem USD']);
   for(const x of stats.markets){
     const n=x.net+x.open;
     markets([x.id.split('-')[0],x.count,num(x.net),num(x.open),num(n)]).lastChild.style.color=color(n);
   }
   const insight=$('walletInsight');
   insight.textContent=stats.removed===2?'Po odjęciu dwóch największych zysków suma pozostałych zamknięć wynosi '+num(stats.remaining)+' USD. '+(stats.remaining<0&&w.closed>0?'Wynik zależy od pojedynczych transakcji.':''):'Do oceny wpływu najlepszych transakcji potrzeba dwóch zyskownych zamknięć.';
   insight.style.color=stats.remaining<0&&w.closed>0?'#efbc76':'';
 }
 const daily=table('walletDays',['Dzień','Kapitał USD','Wynik dnia USD']);
 for(const p of w.daily.slice().reverse())daily([new Date(p.day*86400000).toISOString().slice(0,10),num(p.equity),num(p.change)]).lastChild.style.color=color(p.change);
 const points=[{ts:group.at,equity:40000},...w.daily];
 if(points.length>1){
   const values=points.map(p=>p.equity),low=Math.min(...values)-10,high=Math.max(...values)+10;
   const y=n=>12+100*(high-n)/(high-low);
   const route=points.map(p=>(105+868*(p.ts-group.at)/(group.through-group.at))+','+y(p.equity)).join(' ');
   $('walletCurve').innerHTML='<svg viewBox="0 0 1000 145" style="width:100%;margin-top:10px;background:#09121d;border-radius:10px" role="img" aria-label="Kapitał na koniec każdego dnia w USD"><path d="M105 '+y(40000)+' H973" stroke="#7186a4" stroke-dasharray="5 6"/><polyline fill="none" stroke="'+color(w.equity-40000)+'" stroke-width="2.3" points="'+route+'"/><g fill="#b5c5d5" font-size="12"><text x="12" y="18">'+num(high-10)+'</text><text x="12" y="115">'+num(low+10)+'</text><text x="105" y="137">'+date(group.at)+'</text><text x="973" y="137" text-anchor="end">'+date(group.through)+'</text></g></svg>';
 }else $('walletCurve').textContent='Wykres pojawi się po pierwszej rozliczonej świecy.';
 const deal=table('walletDeals',['Rynek','Strona','Wejście','Cena','Wyjście','Cena / wycena','Ocena ML','Wielkość','Netto USD','Powód']);
 for(const p of [...w.open,...w.recent]){
   const price=n=>n.toLocaleString('pl-PL',{maximumSignificantDigits:8});
   const pnl=p.pnl??p.unrealized;
   deal([p.id.split('-')[0],p.dir===1?'LONG':'SHORT',date(p.time),price(p.entry),p.end?date(p.end):'otwarta',price(p.exit??p.mark),p.prob==null?'—':pct(100*p.prob),pct(100*p.fraction),num(pnl),p.why||'—']).cells[8].style.color=color(pnl);
 }
 if(!w.open.length&&!w.recent.length)$('walletDeals').textContent='Brak pozycji w tym okresie.';
}
$('walletMode').onchange=$('walletChoice').onchange=()=>paintWallets(walletsSource);

const step=900000, day=96*step;
const progress=$('labProgress'),start=$('labStart'),pause=$('labPause'),reset=$('labReset');
let generation=0, timer, worker, saved;
const ready=Storage.loadLab().then(data=>{
 saved=data;
 if(saved){paintWallets(saved.report); start.textContent='Wznów LAB';}
}).catch(()=>{progress.textContent='Brak dostępu do zapisanych wyników.';});
function stop(){
 ++generation;clearTimeout(timer);worker?.terminate();
 start.disabled=false;pause.disabled=true;
 start.textContent=saved?'Wznów LAB':'Uruchom LAB';
 progress.textContent='Wstrzymano';
}
async function cycle(token){
 if(token!==generation)return;
 try{
   const end=Math.floor(Date.now()/step)*step;
   const begin=Math.ceil(Date.now()/step)*step;
   if(saved?.report.until>=end){progress.textContent='Czekam na następną zamkniętą świecę.';return;}
   const from=saved?Math.min(end-121*day,saved.state.live.last-120*day):end-180*day;
   if(end-from>26000*step)throw Error('Przerwa przekracza zakres pamięci. Wybierz „Nowy test”.');
   const series={};
   for(const coin of ['BTC','ETH','SOL','PEPE','ADA']){
     const id=coin+'-USDT-SWAP', label=(Object.keys(series).length+1)+'/5 · '+coin;
     progress.textContent=label+' · pobieranie świec…';
     const {selected}=await OkxApi.fetchHistory({id,tf:'15m',startAt:from,endAt:end},p=>{
       if(token!==generation)throw Error('Wstrzymano');
       progress.textContent=label+' · '+p.received+' / '+p.expected;
     });
     if(token!==generation)return;
     if(selected.length!==(end-from)/step||selected.some((b,i)=>b.ts!==from+i*step||!Number.isFinite(b.v)))
       throw Error('Brak pełnej serii '+coin+'. Spróbuj ponownie.');
     series[id]=selected.map(({ts,o,h,l,c,v})=>({ts,o,h,l,c,v}));
   }
   progress.textContent='Trening modeli i porównanie 8 portfeli…';
   const output=await new Promise((resolve,reject)=>{
     worker=new Worker('./js/lab-worker.js?v=261231a');
     worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data);
     worker.onerror=e=>reject(Error(e.message||'Nie można uruchomić obliczeń LAB.'));
     worker.postMessage({series,end,begin,previous:saved?.state});
   });
   if(token!==generation)return;
   worker.terminate();
   saved=output;
   paintWallets(output.report);
   const ok=await Storage.saveLab(output);
   if(token===generation)progress.textContent=ok?'Zapisano · następny cykl po zamknięciu świecy.':'Wynik tylko w pamięci. Sprawdź dostęp do pamięci przeglądarki.';
 }catch(e){
   if(token===generation){stop();progress.textContent=e.message+' Kliknij przycisk, aby ponowić.';}
 }finally{
   if(token===generation)timer=setTimeout(()=>cycle(token),Math.max(15000,Math.floor(Date.now()/step)*step+step+12000-Date.now()));
 }
}
function run(){start.disabled=true;pause.disabled=false;cycle(++generation);}
start.onclick=async()=>{await ready;run();};
pause.onclick=stop;
reset.onclick=async()=>{
 await ready;
 if((saved||start.disabled)&&!confirm('Zastąpić bieżący test LAB nowym po zakończeniu obliczeń?'))return;
 stop();saved=null;paintWallets(null);$('walletMode').value='history';run();
};
})();