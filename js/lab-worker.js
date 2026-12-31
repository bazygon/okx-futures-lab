'use strict';
importScripts('./strategy.js?v=261231a');
const {computeSeries,ema,calcATR,calcADX,calcRSI,calcSessionVWAPSeries}=self.Strategy;
const FEATURE_NAMES = [
  'adx',
  'atrRatio',
  'emaGap',
  'emaSlope',
  'rsiAligned',
  'volRatio',
  'vwapAligned',
  'chopCount',
];

const FEATURE_LABELS = {
  adx: 'Siła trendu ADX(14)',
  atrRatio: 'Wzrost zmienności ATR',
  emaGap: 'Rozjście linii (momentum)',
  emaSlope: 'Nachylenie zgodne z kierunkiem',
  rsiAligned: 'Pozycja RSI względem 50',
  volRatio: 'Wolumen vs średnia 20',
  vwapAligned: 'Zgodność z dziennym VWAP',
  chopCount: 'Liczba przecięć w 20 św. (szum)',
};

const finite = x => Number.isFinite(x);
const sigmoid = z => {
  const c = Math.max(-25, Math.min(25, z));
  return 1 / (1 + Math.exp(-c));
};

function meanStd(rows, dim) {
  const n = rows.length || 1;
  const mean = Array(dim).fill(0);
  const std = Array(dim).fill(0);
  for (const r of rows) for (let j = 0; j < dim; j++) mean[j] += r[j];
  for (let j = 0; j < dim; j++) mean[j] /= n;
  for (const r of rows) for (let j = 0; j < dim; j++) {
    const d = r[j] - mean[j];
    std[j] += d * d;
  }
  for (let j = 0; j < dim; j++) {
    const s = Math.sqrt(std[j] / n);
    std[j] = s > 1e-8 ? s : 1;
  }
  return { mean, std };
}

function standardizeRow(x, mean, std) {
  return x.map((v, j) => Math.max(-4, Math.min(4, (v - mean[j]) / (std[j] || 1))));
}

// Compute rich indicator bundle once so feature extraction is O(1) per bar.
function buildFeatureContext(bars, ser) {
  const n = bars.length;
  const atr = ser.atr || calcATR(bars, 14);
  const adx = ser.adx || calcADX(bars, 14);
  const rsi = ser.rsi || calcRSI(bars, 14);
  const vwap = ser.vwap || calcSessionVWAPSeries(bars);
  const closes = bars.map(b => b.c);
  const ef = ema(closes, ser.fast || 9);
  const es = ema(closes, ser.slow || 21);

  // Rolling 50-bar mean ATR & 20-bar mean volume & 20-bar crossover count (chop)
  const atrSma = Array(n).fill(null);
  const volSma = Array(n).fill(null);
  const chop = Array(n).fill(0);

  let aSum = 0, aCnt = 0;
  let vSum = 0;
  let cSum = 0;

  for (let i = 0; i < n; i++) {
    const av = finite(atr[i]) ? atr[i] : 0;
    if (finite(atr[i])) { aSum += av; aCnt++; }
    if (i >= 50 && finite(atr[i - 50])) { aSum -= atr[i - 50]; aCnt--; }
    atrSma[i] = aCnt > 0 ? aSum / aCnt : av;

    const vol = bars[i].base > 0 ? bars[i].base : (bars[i].v > 0 ? bars[i].v : 0);
    vSum += vol;
    if (i >= 20) {
      const pv = bars[i - 20].base > 0 ? bars[i - 20].base : (bars[i - 20].v > 0 ? bars[i - 20].v : 0);
      vSum -= pv;
    }
    volSma[i] = i >= 19 ? vSum / 20 : Math.max(vol, 1e-9);

    const isCross = ser.rawCross[i] && ser.rawCross[i] !== 'NONE' ? 1 : 0;
    cSum += isCross;
    if (i >= 20) cSum -= (ser.rawCross[i - 20] && ser.rawCross[i - 20] !== 'NONE' ? 1 : 0);
    chop[i] = cSum;
  }

  return { atr, atrSma, adx, rsi, vwap, ef, es, volSma, chop };
}

function extractFeatures(bars, ctx, i, side) {
  const b = bars[i];
  const dir = side === 'LONG' ? 1 : -1;
  const price = Math.max(b.c, 1e-9);

  const adx = finite(ctx.adx[i]) ? ctx.adx[i] : 20;
  const atrNow = finite(ctx.atr[i]) ? ctx.atr[i] : price * 0.005;
  const atrAvg = finite(ctx.atrSma[i]) && ctx.atrSma[i] > 0 ? ctx.atrSma[i] : atrNow;
  const atrRatio = Math.max(0.2, Math.min(4, atrNow / Math.max(atrAvg, 1e-9)));

  const f = finite(ctx.ef[i]) ? ctx.ef[i] : price;
  const s = finite(ctx.es[i]) ? ctx.es[i] : price;
  const emaGap = Math.min(10, (Math.abs(f - s) / price) * 100);

  const prevF = i >= 3 && finite(ctx.ef[i - 3]) ? ctx.ef[i - 3] : f;
  const emaSlope = Math.max(-5, Math.min(5, (((f - prevF) / price) * 100) * dir));

  const rsi = finite(ctx.rsi[i]) ? ctx.rsi[i] : 50;
  const rsiAligned = ((rsi - 50) / 50) * dir; // >0 = momentum agrees, very high = overbought

  const vol = b.base > 0 ? b.base : (b.v > 0 ? b.v : 0);
  const volAvg = Math.max(ctx.volSma[i] || 1, 1e-9);
  const volRatio = Math.max(0, Math.min(5, vol / volAvg));

  const vwap = ctx.vwap[i];
  const vwapAligned = finite(vwap) ? (b.c >= vwap ? 1 : -1) * dir : 0;

  const chopCount = ctx.chop[i] || 0;

  return [adx, atrRatio, emaGap, emaSlope, rsiAligned, volRatio, vwapAligned, chopCount];
}

function isTrendRegime(rawFeatures) {
  const adx = rawFeatures[0];
  const chop = rawFeatures[7];
  return adx >= 20 && chop <= 3;
}

// L2-regularized Logistic Regression trained cleanly with batch gradient descent
function fitLogisticRegression(X, y, { lr = 0.08, epochs = 380, lambda = 0.25 } = {}) {
  const n = X.length;
  const d = X[0].length;
  const { mean, std } = meanStd(X, d);
  const Xs = X.map(row => standardizeRow(row, mean, std));

  const w = Array(d).fill(0);
  const posCount = y.reduce((s, v) => s + v, 0);
  const pBase = Math.max(0.05, Math.min(0.95, posCount / Math.max(1, n)));
  let bias = Math.log(pBase / (1 - pBase));

  for (let ep = 0; ep < epochs; ep++) {
    const gradW = Array(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      let z = bias;
      const row = Xs[i];
      for (let j = 0; j < d; j++) z += w[j] * row[j];
      const err = sigmoid(z) - y[i];
      gradB += err;
      for (let j = 0; j < d; j++) gradW[j] += err * row[j];
    }
    bias -= lr * (gradB / n);
    for (let j = 0; j < d; j++) {
      gradW[j] = gradW[j] / n + (lambda / n) * w[j];
      w[j] -= lr * gradW[j];
    }
  }

  return { weights: w, bias, mean, std, featureNames: FEATURE_NAMES, trainSamples: n, posRate: pBase };
}

function predictProbability(model, rawFeatures) {
  if (!model || !Array.isArray(model.weights) || rawFeatures.length !== model.weights.length) return 0.5;
  const xs = standardizeRow(rawFeatures, model.mean, model.std);
  let z = model.bias || 0;
  for (let j = 0; j < xs.length; j++) z += model.weights[j] * xs[j];
  return sigmoid(z);
}


const STEP=900000,DAY=96*STEP,WEEK=7*DAY,START=40000;
const IDs=['BTC','ETH','SOL','PEPE','ADA'].map(s=>s+'-USDT-SWAP');
const variants=[
 ['ema','EMA bez ML','ema'],['trend','EMA + trend 1H','ema'],
 ['strict','EMA + ML 55%','ema'],['macd','MACD bez ML','macd'],
 ['macdML','MACD + ML 55%','macd'],['scale','EMA + wielkość wg ML','ema'],
 ['rank','EMA + ranking ML','ema'],['trail','Ranking + wyjście ATR','ema']
];
const fee=.0005,slip=.0003;
const fill=(price,dir)=>price*(1+dir*slip);
const net=(p,price)=>{
 const out=fill(price,-p.dir);
 return p.qty*((out-p.entry)*p.dir-fee*(p.entry+out));
};
function prepare(bars,kind){
 const ema=kind==='ema';
 const series=computeSeries(bars,{timeframe:'15m',model:ema?'ema_trend':'macd',emaFast:ema?9:12,emaSlow:ema?21:26,macdSignal:9,candleType:'normal'});
 const ctx=buildFeatureContext(bars,series);
 const crosses=new Map(),labeled=[];
 let prev;
 for(let i=100;i<bars.length;i++){
   const side=series.rawCross[i];
   if(side!=='SHORT'&&side!=='LONG')continue;
   if(prev&&bars[i+1]){
     const entry=fill(bars[prev.i+1].o,prev.dir);
     labeled.push({...prev,end:bars[i+1].ts,y:+(net({dir:prev.dir,qty:1,entry},bars[i+1].o)>0)});
   }
   prev={ts:bars[i].ts,i,dir:side==='LONG'?1:-1,trend:series.signals[i]===side,x:extractFeatures(bars,ctx,i,side)};
   crosses.set(prev.ts,prev);
 }
 return {crosses,labeled,atr:series.atr};
}
// Freeze model and empirical score distribution for one UTC week.
// Only outcomes closed strictly before each boundary are used.
function fit(data,week){
 const cut=week-21*DAY;
 const train=data.labeled.filter(e=>e.ts>=cut-90*DAY&&e.end<cut);
 const ref=data.labeled.filter(e=>e.ts>=cut&&e.end<week);
 if(train.length<50||ref.length<20||new Set(train.map(e=>e.y)).size<2)return null;
 const lr=fitLogisticRegression(train.map(e=>e.x),train.map(e=>e.y));
 const scores=ref.map(e=>predictProbability(lr,e.x)).sort((a,b)=>a-b);
 if(!scores.every(Number.isFinite))return null;
 return {lr,scores,week};
}
function share(key,e){
 if(key==='ema'||key==='macd')return 1;
 if(key==='trend')return +e.trend;
 if(!Number.isFinite(e.prob))return 0;
 if(key==='scale')return e.prob>=.55?1:e.prob>=.45?.5:.25;
 if(key==='rank'||key==='trail')return e.rank>=.9?1:e.rank>=.75?.5:e.rank>=.5?.2:0;
 return +(e.prob>=.55);
}
function start(at){
 return {at,last:at-STEP,models:{},wallets:variants.map(([key,name,kind])=>({
  key,name,kind,cash:START,equity:START,peak:START,dd:0,open:{},deals:[],daily:[],signals:0,skips:0
 }))};
}
function processWallet(w,ts,ticks){
 const day=Math.floor(ts/DAY);
 if(w.day!==day){w.day=day;w.base=w.equity;w.locked=false}
 function close(id,price,why,when){
   const p=w.open[id],pnl=net(p,price);
   w.cash+=pnl;
   w.deals.push({...p,id,exit:fill(price,-p.dir),end:when,pnl,why});
   delete w.open[id];
 }
 // A signal on the previous closed bar can only be executed at this open.
 for(const {id,b,signal} of ticks){
   const e=signal[w.kind],p=w.open[id];
   if(p&&e&&e.dir!==p.dir)close(id,b.o,'Przecięcie',ts);
 }
 const marked=(field)=>w.cash+ticks.reduce((v,{id,b})=>v+(w.open[id]?net(w.open[id],b[field]):0),0);
 const available=marked('o');
 if(available<=w.base*.98)w.locked=true;
 let room=available*.5-Object.values(w.open).reduce((a,p)=>a+p.qty*p.entry,0);
 for(const {id,b,signal} of ticks){
   const e=signal[w.kind];if(!e)continue;
   w.signals++;
   const fraction=share(w.key,e),size=Math.min(room,available*.1*fraction);
   if(w.locked||size<=0||w.open[id]){w.skips++;continue}
   const entry=fill(b.o,e.dir);
   w.open[id]={entry,qty:size/entry,dir:e.dir,time:ts,stop:entry*(1-e.dir*.01),fraction,prob:e.prob,rank:e.rank};
   room-=size;
 }
 for(const {id,b,atr} of ticks){
   const p=w.open[id];if(!p)continue;
   const hit=p.dir>0?b.l<=p.stop:b.h>=p.stop;
   if(hit){
     const px=p.dir>0?Math.min(b.o,p.stop):Math.max(b.o,p.stop);
     close(id,px,p.trailing?'ATR':'Stop 1%',ts+STEP);
     continue;
   }
   // The stop derived from this close takes effect only on the next bar.
   if(w.key==='trail'&&atr>0&&p.dir*(b.c/p.entry-1)>=.005){
     const next=b.c-p.dir*2*atr;
     if(p.dir*(next-p.stop)>0){p.stop=next;p.trailing=true}
   }
   p.mark=b.c;p.unrealized=net(p,b.c);
 }
 w.equity=marked('c');
 if(w.equity<=w.base*.98)w.locked=true;
 w.peak=Math.max(w.peak,w.equity);
 w.dd=Math.max(w.dd,100*(1-w.equity/w.peak));
 const point={day,ts:ts+STEP,equity:w.equity,change:w.equity-w.base};
 if(w.daily.at(-1)?.day===day)w.daily[w.daily.length-1]=point;else w.daily.push(point);
}
function advance(state,series,until){
 if(state.last>=until)return;
 const data=IDs.map(id=>{
   const bars=series[id],first=bars[0].ts;
   if(first>state.last+STEP-119*DAY||bars.at(-1).ts<until||bars.some((b,i)=>b.ts!==first+i*STEP||
     ![b.o,b.h,b.l,b.c].every(x=>Number.isFinite(x)&&x>0)||b.h<Math.max(b.c,b.o)||b.l>Math.min(b.c,b.o)))
     throw Error('Niepełna seria '+id);
   return {id,bars,first,ema:prepare(bars,'ema'),macd:prepare(bars,'macd')};
 });
 for(let ts=state.last+STEP;ts<=until;ts+=STEP){
   const week=Math.floor((ts-STEP)/WEEK)*WEEK;
   const ticks=data.map(m=>{
     const i=(ts-m.first)/STEP,signal={};
     for(const kind of ['ema','macd']){
       const key=m.id+kind;
       if(state.models[key]?.week!==week)state.models[key]=fit(m[kind],week)||{week};
       const model=state.models[key],e=m[kind].crosses.get(ts-STEP);
       if(!e)continue;
       if(model.lr){
         e.prob=predictProbability(model.lr,e.x);
         e.rank=model.scores.filter(v=>v<e.prob).length/model.scores.length;
       }
       signal[kind]=e;
     }
     return {id:m.id,b:m.bars[i],atr:m.ema.atr[i],signal};
   });
   for(const w of state.wallets)processWallet(w,ts,ticks);
   state.last=ts;
 }
}
function distribution(w){
 const largest=w.deals.filter(e=>e.pnl>0).map(e=>e.pnl).sort((a,b)=>b-a).slice(0,2);
 const markets=IDs.map(id=>{
   const closed=w.deals.filter(e=>e.id===id);
   return {id,count:closed.length,net:closed.reduce((v,e)=>v+e.pnl,0),open:w.open[id]?.unrealized||0};
 });
 return {markets,remaining:w.cash-START-largest.reduce((a,b)=>a+b,0),removed:largest.length};
}
function summary(state){
 return {at:state.at,through:state.last+STEP,ready:Object.values(state.models).filter(m=>m.lr).length,
 wallets:state.wallets.map(w=>({
   distribution:distribution(w),key:w.key,name:w.name,equity:w.equity,closed:w.cash-START,dd:w.dd,signals:w.signals,skips:w.skips,
   count:w.deals.length,wins:w.deals.filter(e=>e.pnl>0).length,
   open:Object.entries(w.open).map(([id,e])=>({id,...e})),daily:w.daily.slice(-90),locked:w.locked,
   recent:w.deals.slice(-20).reverse()
 }))};
}

self.onmessage = ({data:{series,previous,end,begin}})=>{
 try{
   const until=end-STEP;
   let state=previous;
   if(!state){
     const history=start(end-60*DAY);
     advance(history,series,until);
     state={history:summary(history),live:start(begin)};
   }
   advance(state.live,series,until);
   const report={history:state.history,live:summary(state.live),until:end};
   self.postMessage({state,report});
 }catch(e){self.postMessage({error:e.message});}
};
