// Strategy reports: same immutable backtest as the table, no network requests.
const StrategyReport = (() => {
  'use strict';
  const pl='ĄĆĘŁŃÓŚŹŻąćęłńóśźż×·';
  const glyphs='Aogonek Cacute Eogonek Lslash Nacute Oacute Sacute Zacute Zdotaccent aogonek cacute eogonek lslash nacute oacute sacute zacute zdotaccent multiply periodcentered';
  const ink='0.06 0.13 0.20',gray='0.28 0.37 0.46',green='0.00 0.45 0.34',red='0.75 0.16 0.26',blue='0.09 0.34 0.72',amber='0.77 0.40 0.04',white='1 1 1',paper='0.94 0.96 0.98',grid='0.83 0.87 0.91';
  const n=x=>Math.round(x*100)/100;
  const num=(v,d=2)=>Number.isFinite(v)?v.toFixed(d).replace('.',','):'-';
  const sign=v=>(v>0?'+':'')+num(v);
  const color=v=>v<0?red:v>0?green:ink;
  const price=v=>Number.isFinite(v)?String(+v.toPrecision(8)).replace('.',','):'-';
  const clock=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const date=t=>clock.format(t).replace(',','');
  const short=t=>date(t).replace(/\.\d{4} /,' ');
  const pdfString=s=>Array.from(String(s).replace(/[–—−]/g,'-').replace(/[\u00a0\u202f]/g,' '),c=>{
    if(pl.includes(c))return '\\'+(128+pl.indexOf(c)).toString(8);
    if('()\\'.includes(c))return '\\'+c;
    return /[ -~]/.test(c)?c:'?';
  }).join('');
  function pack(pages){
    const obj=[null,'<< /Type /Catalog /Pages 2 0 R >>',''];
    for(const font of ['Helvetica','Helvetica-Bold']){
      obj.push('<< /Type /Font /Subtype /Type1 /BaseFont /'+font+' /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [128 /'+glyphs.split(' ').join(' /')+'] >> >>');
    }
    const ids=[];
    for(const page of pages){
      const id=obj.length;
      ids.push(id+' 0 R');
      obj.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(id+1)+' 0 R >>');
      obj.push('<< /Length '+page.length+' >>\nstream\n'+page+'endstream');
    }
    obj[2]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.join(' ')+'] >>';
    const out=['%PDF-1.4\n'], offsets=['0000000000 65535 f \n'];
    let pos=out[0].length;
    for(let i=1;i<obj.length;i++){
      const data=i+' 0 obj\n'+obj[i]+'\nendobj\n';
      offsets.push(String(pos).padStart(10,'0')+' 00000 n \n');out.push(data);pos+=data.length;
    }
    out.push('xref\n0 '+obj.length+'\n'+offsets.join('')+'trailer\n<< /Size '+obj.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n');
    return new Uint8Array(new TextEncoder().encode(out.join('')));
  }
  function build(r,opts={}){
    const bars=r.priceBars, deals=[...(r.trades||[])].sort((a,b)=>a.time-b.time);
    if(!bars?.length||!r.id)throw Error('Brak wykresu do eksportu.');
    if(r.count!=null&&r.count!==deals.length)throw Error('Historia transakcji jest niepełna.');
    const ha=(opts.candle||r.candleType)==='ha', macd=r.model==='macd',st=r.model==='ha_st';
    const steps={'1m':60000,'5m':300000,'15m':900000,'1H':3600000,'4H':14400000,'1D':86400000};
    const end=bars.at(-1)[0]+steps[r.timeframe];
    const title=r.id+'   /   '+r.label+'   /   '+r.timeframe;
    const period=date(bars[0][0])+'  -  '+date(end)+'   ·   Europe/Warsaw';
    const candlesPerPage=300, rowsPerPage=16;
    const chartPages=Math.ceil(bars.length/candlesPerPage);
    const total=chartPages+Math.max(1,Math.ceil(deals.length/rowsPerPage));
    const pages=[];let cmds=[];
    function txt(x,y,s,size=9,col=ink,bold=false,max=790){
      const width=Array.from(String(s)).reduce((acc,c)=>acc+('iIl.,: /|'.includes(c)?.28:'WM@'.includes(c)?.94:/[A-Z]/.test(c)?.7:.56),0);
      const scale=Math.min(100,Math.floor(100*max/(size*width||1)));
      cmds.push('BT /F'+(bold?2:1)+' '+size+' Tf '+scale+' Tz '+col+' rg '+n(x)+' '+n(595-y)+' Td ('+pdfString(s)+') Tj ET');
    }
    function box(x,y,w,h,c){cmds.push(c+' rg '+n(x)+' '+n(595-y-h)+' '+n(w)+' '+n(h)+' re f')}
    function line(x,y,x2,y2,c,w=.6){cmds.push(c+' RG '+w+' w '+n(x)+' '+n(595-y)+' m '+n(x2)+' '+n(595-y2)+' l S')}
    function header(section){
      box(0,0,842,61,ink);box(0,0,7,61,green);
      txt(26,21,'FUTURES STATION    /    '+section,9,'0.47 0.91 0.78',true,535);
      txt(26,44,title,16,white,true,510);txt(546,43,period,9,white,false,269);
    }
    function finish(){
      line(26,558,816,558,grid);txt(26,577,'SYMULACJA    /    OKX     ·     Ceny i wynik w USD     ·     Wyniki historyczne nie gwarantują zysku.',8.5,gray);
      txt(749,577,'Str. '+(pages.length+1)+' / '+total,9,ink,true,67);
      pages.push(cmds.join('\n')+'\n');cmds=[];
    }
    const events=new Map();
    function mark(ts,side){
      let lo=0,hi=bars.length;
      while(lo<hi){const mid=(lo+hi)>>1;if(bars[mid][0]<=ts)lo=mid+1;else hi=mid}
      const i=Math.max(0,lo-1),v=events.get(i)||{B:0,S:0};v[side]++;events.set(i,v);
    }
    for(const t of deals){const long=t.side==='LONG';mark(t.time,long?'B':'S');mark(t.exitTime,long?'S':'B')}
    const cfg=r.config||r, rank=opts.rank;
    const costs='Prowizja '+(cfg.feeBps??'n/d')+' pb   ·   Poślizg '+(cfg.slippageBps??'n/d')+' pb na stronę   ·   Bez fundingu';
    const sizing=({leverage_compound:'procent składany',leverage_fixed:'stały nominał',risk_atr:'ryzyko ATR',margin_slot:'sloty'})[r.sizingMode]||r.sizingMode||'';
    for(let chunk=0;chunk<chartPages;chunk++){
      const first=chunk*candlesPerPage, a=bars.slice(first,first+candlesPerPage);
      header('WYKRES STRATEGII    /    '+(first+1)+' - '+(first+a.length)+' z '+bars.length+' świec');
      const cards=[['KAPITAŁ',num(r.startBalance)],['SALDO',num(r.equity)],['NETTO',sign(r.net),color(r.net)],['ZWROT',sign(r.returnPct)+'%',color(r.net)],['MAX. OBSUNIĘCIE',num(r.maxDrawdown)+'%'],['TRANSAKCJE',deals.length+'  /  '+(deals.length?num(r.winRate,1)+'%':'-')]];
      cards.forEach(([label,value,c],i)=>{const x=26+133*i;box(x,75,125,48,paper);txt(x+9,91,label,8,gray,true);txt(x+9,112,value,14,c||ink,true,108)});
      txt(26,141,r.leverage+'×   ·   '+r.marginPct+'%   ·   '+sizing+'   ·   '+(({pure:'tylko przecięcia',cross_sl:'przecięcie + SL',both:'przecięcie + SL/TP',sl_tp:'SL/TP'})[r.exitMode]||r.exitMode),9,ink,true,380);
      txt(423,141,costs,9,gray,false,390);
      txt(26,165,ha?'Heikin Ashi':'Świece zwykłe',10,ink,true,102);
      txt(135,165,st?'Supertrend  '+r.stAtr+' / '+r.stMult:macd?'MACD i sygnał':'EMA '+r.emaFast+' / '+r.emaSlow,10,blue,true,174);
      txt(357,165,'B   Kupno',9,green,true);txt(422,165,'S   Sprzedaż',9,red,true);
      txt(505,165,'×2  Dwie operacje na jednej świecy przy odwróceniu',8.5,gray,false,310);
      const top=197,bot=macd?362:444,left=27,right=744,dx=(right-left)/a.length;
      const x=i=>left+dx*(i+.5);
      const candle=b=>ha&&Number.isFinite(b[9])?b.slice(9,13):b.slice(1,5);
      const values=a.flatMap(b=>[...candle(b),...(st?[b[7]]:macd?[]:[b[5],b[6]])]).filter(Number.isFinite);
      const min=Math.min(...values),max=Math.max(...values),span=max-min||Math.abs(min)*.01||1;
      const y=v=>bot-(v-min)/span*(bot-top);
      for(let j=0;j<=4;j++){const v=min+j*span/4;line(left,y(v),right,y(v),grid);txt(750,y(v)+3,price(v),8,gray,false,65)}
      const plot=(col,c,yy=y)=>a.forEach((b,i)=>{if(i&&Number.isFinite(b[col])&&Number.isFinite(a[i-1][col]))line(x(i-1),yy(a[i-1][col]),x(i),yy(b[col]),c,1.1)});
      a.forEach((b,i)=>{
        const [o,h,l,c]=candle(b),tint=c>=o?green:red,w=Math.min(6,dx*.68);
        line(x(i),y(h),x(i),y(l),tint,.65);
        box(x(i)-w/2,y(Math.max(o,c)),w,Math.max(.7,Math.abs(y(c)-y(o))),tint);
        if(st&&i&&b[8]===a[i-1][8]&&Number.isFinite(b[7])&&Number.isFinite(a[i-1][7]))line(x(i-1),y(a[i-1][7]),x(i),y(b[7]),b[8]>0?green:red,1.45);
      });
      if(!st&&!macd){plot(5,blue);plot(6,amber)}
      if(macd){
        const z=Math.max(1e-14,...a.flatMap(b=>[b[5],b[6]]).filter(Number.isFinite).map(Math.abs)),ym=v=>417-32*v/z;
        line(left,417,right,417,grid);txt(750,420,'0',8,gray);txt(750,393,'MACD',8,blue,true);txt(750,441,'Sygnał',8,amber,true);plot(5,blue,ym);plot(6,amber,ym);
      }
      const avoid=[];
      a.forEach((b,i)=>{
        const event=events.get(first+i);if(!event)return;
        for(const tag of ['B','S']){
          if(!event[tag])continue;
          const buy=tag==='B',c=buy?green:red,xx=x(i),anchor=y(candle(b)[buy?2:1]);
          const label=tag+(event[tag]>1?'×'+event[tag]:''),w=label.length===1?11:21,lx=Math.max(left,Math.min(right-w,xx-w/2));
          let cy=anchor+(buy?11:-11);
          for(let k=0;k<24&&avoid.some(z=>lx<z.r+1&&lx+w>z.l-1&&Math.abs(z.y-cy)<12);k++)cy+=buy?12:-12;
          if(cy>bot+16||cy<top-16)cy=anchor+(buy?11:-11);
          avoid.push({r:lx+w,l:lx,y:cy});
          line(xx,anchor,xx,cy,c);box(lx,cy-5.5,w,11,c);txt(lx+2.6,cy+3,label,8,white,true,w-3);
        }
      });
      const ticks=Math.min(a.length,6);
      for(let k=0;k<ticks;k++){
        const i=Math.round((a.length-1)*k/Math.max(1,ticks-1));txt(Math.min(700,Math.max(left,x(i)-21)),474,short(a[i][0]),8,gray);
      }
      box(26,489,790,56,paper);
      txt(36,506,'Brutto '+sign(r.gross)+' USD   ·   Prowizje '+num(r.fees)+' USD   ·   Wynik tabeli '+sign(r.net)+' USD   ·   '+(r.gapCount?'Luki w danych: '+r.gapCount:bars.length+' świec w teście'),10,ink,true,763);
      txt(36,522,rank?'Ranking: '+sign(rank.net)+' USD   ·   Poślizg '+(opts.slip??'n/d')+' pb   ·   Prowizja '+(opts.fee??'n/d')+' pb   ·   Szac. funding '+num(rank.fundingFees||0)+' USD. Tabela dotyczy podglądu.':'Czasy na osi oznaczają otwarcia świec. Tabela zawiera daty i ceny wykonania symulowanych operacji.',9,gray,false,765);
      txt(36,536,'LONG zaczyna się kupnem B, SHORT sprzedażą S. Wykres obejmuje cały test niezależnie od powiększenia. Ceny transakcji pochodzą ze zwykłych świec.',8.6,gray,false,765);
      finish();
    }
    for(let start=0;start<Math.max(1,deals.length);start+=rowsPerPage){
      header('HISTORIA TRANSAKCJI    /    '+deals.length+' pozycji');
      txt(26,83,'Kolejność chronologiczna    ·    Wejście i wyjście w czasie warszawskim    ·    Wartości w USD po uwzględnieniu poślizgu',9,gray);
      const cols=[26,51,100,193,270,363,440,511,626,690,749,816];
      box(26,95,790,23,ink);
      const row=(y,v,head=false)=>v.forEach((s,i)=>txt(cols[i]+4,y,s,head?8:8.6,head?white:i===10?(String(s).startsWith('-')?red:green):i===1?(s==='LONG'?green:red):ink,head||i===1||i===10,cols[i+1]-cols[i]-7));
      row(110,['Lp.','Strona','Wejście','Cena wej.','Wyjście','Cena wyj.','Nominał','Powód','Brutto','Prowizja','Netto'],true);
      if(!deals.length)txt(35,155,'Brak zamkniętych transakcji w tym okresie.',12,gray);
      deals.slice(start,start+rowsPerPage).forEach((t,i)=>{
        const y=118+i*24;
        if(i%2===0)box(26,y,790,24,paper);
        row(y+15,[start+i+1,t.side,date(t.time),price(t.entry),date(t.exitTime),price(t.exit),num(t.notional),t.reason||'-',sign(t.gross),num(t.fees),sign(t.pnl)]);
      });
      box(26,515,790,31,ink);
      txt(36,535,'CAŁY TEST     /     '+deals.length+' pozycji     ·     Kwoty zaokrąglono dopiero do wyświetlenia.',9,white,true,510);
      txt(552,535,'Netto  '+sign(r.net)+' USD     /     Saldo  '+num(r.equity)+' USD',10,white,true,250);
      finish();
    }
    return pack(pages);
  }
  function mount(anchor,r,options){
    if(!anchor)return;
    const id=anchor.id+'Report';
    document.getElementById(id)?.remove();
    if(!r?.priceBars?.length)return;
    const bar=document.createElement('div'),button=document.createElement('button'),note=document.createElement('span');
    bar.id=id;bar.style.cssText='display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:14px 0';
    button.type='button';button.className='secondary';button.textContent='Pobierz PDF · wykres i transakcje';
    note.className='muted tiny';note.setAttribute('role','status');
    const info=options?.()||{},rank=info.rank;
    const description=r.id+' · '+r.timeframe+' · Pełny okres · '+r.priceBars.length+' świec · '+(r.trades||[]).length+' transakcji';
    note.textContent=description;
    if(rank&&Math.abs(rank.net-r.net)>.005){
      note.textContent+=' · Ranking '+sign(rank.net)+' USD (poślizg '+(info.slip??'n/d')+' pb, szac. funding '+num(rank.fundingFees||0)+' USD) · Podgląd '+sign(r.net)+' USD (poślizg '+(r.config?.slippageBps??r.slippageBps??'n/d')+' pb, bez fundingu). PDF zawiera transakcje podglądu.';
    }
    button.onclick=()=>{
      try{
        const data=build(r,options?.()||{}),a=document.createElement('a');
        const url=URL.createObjectURL(new Blob([data],{type:'application/pdf'}));
        a.download=['Strategia',r.id,r.label,r.timeframe,new Date(r.from).toISOString().slice(0,10),new Date(r.to).toISOString().slice(0,10)].join('-').replace(/[^a-zA-Z0-9._-]+/g,'-')+'.pdf';
        a.href=url;document.body.appendChild(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
      }catch(e){note.textContent='Nie udało się utworzyć PDF. '+e.message;}
    };
    bar.append(button,note);
    const target=anchor.closest('.table-wrap')||anchor.closest('table')||anchor;
    target.before(bar);
  }
  return {build,mount};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=StrategyReport;
