/* ================================================================
 * OKX Futures Lab — In-Browser Demo Trading & Optimizer Engine
 * Manages:
 *  - Isolated per-browser Demo account (up to 5 positions + capital split!)
 *  - Live market discovery & scanner loop (OKX Public API)
 *  - Single Backtest runner (saved to IndexedDB)
 *  - Multi-coin / Multi-TF QuickTest & AutoTest runner (saved to IndexedDB)
 * ================================================================ */
(function (global) {
  'use strict';

  const LARGE_CAPS = new Set(['BTC-USDT-SWAP', 'ETH-USDT-SWAP', 'SOL-USDT-SWAP', 'BNB-USDT-SWAP']);

  const dayKey = () => new Date().toISOString().slice(0, 10);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const isFreshQuote = q => q && Date.now() - q.ts < 60000 && q.ts < Date.now() + 60000;

  let instruments = new Map();
  let quotes = new Map();
  let signalsMap = new Map();
  let cfg = { ...Strategy.DEFAULT_STRATEGY, ...Storage.getLocal('config', {}) };
  let paper = Storage.getLocal('paper', null) || {
    initial: Number(cfg.startBalance) || 40000,
    cash: Number(cfg.startBalance) || 40000,
    positions: [],
    trades: [],
    daily: {},
    seen: {},
    createdAt: Date.now(),
  };
  let logs = Storage.getLocal('logs', []);
  let paused = false;
  let demoArmed = !!Storage.getLocal('demo_armed', false);
  let connection = 'Łączenie…';
  let lastQuotes = 0;
  let lastScan = 0;
  let lastDiscovery = 0;
  let scanBusy = false;
  let scanProgress = { done: 0, total: 0 };
  let backtestBusy = false;
  let backtestProgress = null;
  let optJob = null;
  let listeners = new Set();
  let loopStarted = false;

  const emit = () => listeners.forEach(fn => { try { fn(); } catch {} });
  const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };

  function log(kind, msg) {
    logs.unshift({ ts: Date.now(), kind, msg });
    logs = logs.slice(0, 200);
    Storage.setLocal('logs', logs);
  }

  function persistConfig() { Storage.setLocal('config', cfg); }
  function persistPaper() { Storage.setLocal('paper', paper); }

  function sanitizeConfig(patch = {}) {
    const next = { ...cfg, ...patch };
    next.timeframe = Strategy.normalizeTimeframe(next.timeframe, '1m');
    next.model = Strategy.normalizeModel(next.model);
    next.exitMode = Strategy.normalizeExitMode(next.exitMode);
    next.sizingMode = Strategy.normalizeSizingMode(next.sizingMode);
    next.emaFast = Math.max(2, Math.min(100, Math.floor(Number(next.emaFast) || 9)));
    next.emaSlow = Math.max(next.emaFast + 1, Math.min(200, Math.floor(Number(next.emaSlow) || 21)));
    next.stAtr = Math.max(1, Math.min(50, Number(next.stAtr) || 4));
    next.stMult = Math.max(0.2, Math.min(10, Number(next.stMult) || 1.4));
    next.macdSignal = Math.max(2, Math.min(50, Math.floor(Number(next.macdSignal) || 9)));
    next.adxMin = Math.max(5, Math.min(60, Number(next.adxMin) || 20));
    next.leverage = Strategy.leverageOf(next);
    next.marginPct = Math.max(1, Math.min(100, Math.round(Number(next.marginPct) || 80)));
    next.maxPositions = Math.max(1, Math.min(5, Math.floor(Number(next.maxPositions) || 5)));
    next.splitMode = ['equal', 'fixed_pct', 'custom'].includes(next.splitMode) ? next.splitMode : 'equal';
    next.slotPct = Math.max(1, Math.min(100, Number(next.slotPct) || Math.round(100 / next.maxPositions)));
    if (!next.slotAllocations || typeof next.slotAllocations !== 'object') next.slotAllocations = {};
    next.stopPct = Math.max(0.05, Math.min(25, Number(next.stopPct) || 1));
    next.feeBps = Math.max(0, Math.min(50, Number(next.feeBps ?? 5)));
    next.slippageBps = Math.max(0, Math.min(100, Number(next.slippageBps ?? 2)));
    next.startBalance = Math.max(1, Math.min(1e8, Number(next.startBalance) || 40000));
    next.symbols = Strategy.parseSymbolList(next.symbols, 5).join(',') || 'BTC-USDT-SWAP';
    next.candleType = next.candleType === 'ha' ? 'ha' : 'normal';
    return next;
  }

  function updateConfig(patch) {
    cfg = sanitizeConfig(patch);
    persistConfig();
    log('INFO', `Zapisano ustawienia Demo: ${Strategy.strategyLabel(cfg)} (${cfg.timeframe}) · ${cfg.leverage}× · ${cfg.sizingMode === 'margin_slot' ? `sloty (${cfg.splitMode})` : cfg.sizingMode}`);
    emit();
    scan().catch(() => {});
  }

  function startNewDemoSession(patch = {}, capital = null) {
    cfg = sanitizeConfig({ ...patch, ...(capital ? { startBalance: capital } : {}) });
    const startCap = Math.max(1, Number(capital ?? cfg.startBalance) || 40000);
    paper = {
      initial: startCap,
      cash: startCap,
      positions: [],
      trades: [],
      daily: { [dayKey()]: startCap },
      seen: {},
      createdAt: Date.now(),
    };
    persistConfig();
    persistPaper();
    log('INFO', `Nowa sesja Demo: kapitał ${startCap.toLocaleString('pl-PL')} USD · maks. ${cfg.maxPositions} pozycji.`);
    emit();
    scan().catch(() => {});
  }

  function setDemoArmed(enabled) {
    demoArmed = !!enabled;
    Storage.setLocal('demo_armed', demoArmed);
    log(demoArmed ? 'SIGNAL' : 'INFO', demoArmed ? 'Autohandel DEMO WŁĄCZONY (działa gdy ta karta przeglądarki jest otwarta).' : 'Autohandel DEMO wyłączony.');
    emit();
  }

  function setPaused(val) {
    paused = !!val;
    log('INFO', paused ? 'Skaner wstrzymany.' : 'Skaner wznowiony.');
    emit();
  }

  function demoAccount() {
    let pnl = 0, exposure = 0, marginUsed = 0, stale = 0;
    const open = (paper.positions || []).map(p => {
      const q = quotes.get(p.id);
      const fresh = isFreshQuote(q);
      const dir = p.side === 'LONG' ? 1 : -1;
      const px = fresh ? (dir === 1 ? q.bid : q.ask) : (p.last || p.entry);
      const gross = (px - p.entry) * p.qty * dir;
      const estExitFee = px * p.qty * ((cfg.feeBps || 0) / 10000);
      const unrealized = gross - (p.entryFee || 0) - estExitFee;
      pnl += unrealized;
      exposure += p.entry * p.qty;
      marginUsed += p.margin ?? (p.entry * p.qty / (p.leverage || 1));
      if (!fresh) stale++;
      return { ...p, last: px, gross, unrealized, stale: !fresh };
    });
    const closed = paper.trades || [];
    const realized = closed.reduce((s, t) => s + (t.pnl || 0), 0);
    const realizedGross = closed.reduce((s, t) => s + (t.gross ?? t.pnl ?? 0), 0);
    const realizedFees = closed.reduce((s, t) => s + ((t.entryFee || 0) + (t.exitFee || 0)), 0);
    const wins = closed.filter(t => t.pnl > 0).length;
    const baseline = paper.daily?.[dayKey()] ?? (paper.cash + pnl);
    return {
      balance: paper.cash,
      initial: paper.initial,
      equity: paper.cash + pnl,
      unrealized: pnl,
      exposure,
      marginUsed,
      stale,
      positions: open,
      dailyPnl: (paper.cash + pnl) - baseline,
      closedCount: closed.length,
      winRate: closed.length ? (wins / closed.length) * 100 : null,
      realized,
      realizedGross,
      realizedFees,
    };
  }

  function fillPrice(q, side, isEntry) {
    const buy = isEntry ? side === 'LONG' : side === 'SHORT';
    const slip = (cfg.slippageBps || 0) / 10000;
    return (buy ? q.ask : q.bid) * (1 + (buy ? 1 : -1) * slip);
  }

  function closeDemoPosition(p, q, reason, flip = false) {
    const pxQ = q || quotes.get(p.id);
    const exit = pxQ && isFreshQuote(pxQ) ? fillPrice(pxQ, p.side, false) : (p.last || p.entry);
    const dir = p.side === 'LONG' ? 1 : -1;
    const feeRate = (cfg.feeBps || 0) / 10000;
    const exitFee = exit * p.qty * feeRate;
    const gross = (exit - p.entry) * p.qty * dir;
    const pnl = gross - (p.entryFee || 0) - exitFee;
    paper.cash += gross - exitFee;
    paper.positions = paper.positions.filter(x => x.uid !== p.uid);
    paper.trades.unshift({ ...p, exit, exitTime: Date.now(), gross, exitFee, pnl, reason, flip });
    paper.trades = paper.trades.slice(0, 3000);
    persistPaper();
    log(pnl >= 0 ? 'PROFIT' : 'LOSS', `DEMO ${p.id} ${p.side} zamknięta (${reason}) · netto ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} USD`);
    emit();
    return true;
  }

  function closeDemoById(id = null) {
    const targets = id ? paper.positions.filter(p => p.id === id) : [...paper.positions];
    for (const p of targets) closeDemoPosition(p, quotes.get(p.id), 'ZAMKNIĘTO RĘCZNIE');
    if (!id) setDemoArmed(false);
    emit();
  }

  function openDemoPosition(id, side, s, flip = false) {
    if (!demoArmed || paused) return false;
    const q = quotes.get(id), m = instruments.get(id);
    if (!isFreshQuote(q)) { log('WARN', `DEMO ${id}: brak świeżej ceny`); return false; }
    if (paper.positions.some(p => p.id === id)) return false;
    const a = demoAccount();
    if (a.positions.length >= cfg.maxPositions) {
      log('INFO', `DEMO ${id}: osiągnięto limit ${cfg.maxPositions} otwartych pozycji`);
      return false;
    }

    const pureMode = Strategy.normalizeExitMode(cfg.exitMode) === 'pure';
    if (!pureMode) {
      const d = dayKey();
      if (!Number.isFinite(paper.daily[d])) { paper.daily[d] = a.equity; persistPaper(); }
      if (a.equity <= paper.daily[d] * (1 - cfg.dailyLossPct / 100)) {
        log('INFO', `DEMO ${id}: blokada limitu dziennej straty`);
        return false;
      }
    }

    const entry = fillPrice(q, side, true);
    const spec = m ? Strategy.contractSpec(m) : null;
    const dist = Strategy.stopDistance(s?.atr, entry, cfg);
    const size = Strategy.sizePosition(paper.initial, a.equity, entry, dist, cfg, spec, a.marginUsed, id);
    if (!size) { log('WARN', `DEMO ${id}: za mały wolny margin na kolejny slot / min. kontrakt.`); return false; }

    const feeRate = (cfg.feeBps || 0) / 10000;
    const entryFee = entry * size.qty * feeRate;
    const dir = side === 'LONG' ? 1 : -1;
    const slEnabled = Strategy.useStop(cfg);
    const tpEnabled = Strategy.useTarget(cfg);
    const liqDist = Strategy.liquidationDistance(entry, cfg);

    paper.cash -= entryFee;
    paper.positions.push({
      uid: Date.now() + '-' + id + '-' + Math.floor(Math.random() * 1000),
      id, side, entry, qty: size.qty, contracts: size.contracts,
      notional: size.notional, margin: size.margin, leverage: size.leverage,
      entryFee,
      stop: slEnabled ? entry - dir * Math.min(dist, liqDist * 0.95) : null,
      target: tpEnabled ? entry + dir * dist * (Number(cfg.rr) || 2) : null,
      liquidation: entry - dir * liqDist,
      time: Date.now(), signalTs: s?.ts || Date.now(), last: entry, flip,
      strategy: Strategy.strategyLabel(cfg),
    });
    persistPaper();
    log('TRADE', `DEMO OTWARCIE ${id} ${side} · ${size.leverage}× · margin ${size.margin.toFixed(0)} USD (nominał ${size.notional.toFixed(0)} USD) @ ${entry}`);
    emit();
    return true;
  }

  function monitorDemoPositions() {
    if (!paper.positions.length) return;
    let changed = false;
    for (const p of [...paper.positions]) {
      const q = quotes.get(p.id);
      if (!isFreshQuote(q)) continue;
      const dir = p.side === 'LONG' ? 1 : -1;
      p.last = dir === 1 ? q.bid : q.ask;
      if (p.stop !== null && (dir === 1 ? p.last <= p.stop : p.last >= p.stop)) {
        closeDemoPosition(p, q, 'STOP LOSS'); changed = true;
      } else if (p.target !== null && (dir === 1 ? p.last >= p.target : p.last <= p.target)) {
        closeDemoPosition(p, q, 'TAKE PROFIT'); changed = true;
      }
    }
    if (changed) persistPaper();
  }

  async function scan() {
    if (scanBusy || paused) return;
    scanBusy = true;
    const demoList = Strategy.parseSymbolList(cfg.symbols, 5);
    const allSymbols = [...new Set([...demoList, ...paper.positions.map(p => p.id)])];
    scanProgress = { done: 0, total: allSymbols.length };
    try {
      for (const id of allSymbols) {
        if (paused) break;
        try {
          const tf = cfg.timeframe;
          const bars = await OkxApi.getLiveCandles(id, tf, 300);
          const s = Strategy.evaluateLatest(bars, cfg);
          const q = quotes.get(id);
          if (!s) {
            signalsMap.set(id, { id, status: 'Rozgrzewka', quote: q, updated: Date.now() });
            continue;
          }
          const closeTs = s.ts + Strategy.MS[tf];
          const freshSignal = Date.now() - closeTs <= Strategy.MS[tf] + 30000;
          const status = s.signal !== 'WAIT' ? s.signal : (s.direction !== 'NONE' ? `WAIT (${s.direction})` : 'WAIT');
          signalsMap.set(id, { ...s, id, quote: q, updated: Date.now(), status, freshSignal });

          if (demoList.includes(id) && freshSignal && isFreshQuote(q)) {
            const seenKey = `demo|${id}|${tf}|${cfg.model}|${cfg.emaFast}|${cfg.emaSlow}|${cfg.stAtr}|${cfg.stMult}`;
            const existing = paper.positions.find(p => p.id === id);

            if (s.signal !== 'WAIT' && paper.seen[seenKey] !== s.ts) {
              paper.seen[seenKey] = s.ts;
              persistPaper();
              log('SIGNAL', `DEMO ${id} ${s.signal} · ${Strategy.strategyLabel(cfg)} (${tf})`);
              if (demoArmed) {
                if (existing && existing.side !== s.signal && Strategy.exitOnCross(cfg)) {
                  closeDemoPosition(existing, q, 'PRZECIWNY SYGNAŁ', true);
                  openDemoPosition(id, s.signal, s, true);
                } else if (!existing) {
                  openDemoPosition(id, s.signal, s, false);
                }
              }
            } else if (demoArmed && existing && Strategy.exitOnCross(cfg) && s.cross !== 'NONE' && s.cross !== existing.side && paper.seen[seenKey + '|x'] !== s.ts) {
              paper.seen[seenKey + '|x'] = s.ts;
              persistPaper();
              closeDemoPosition(existing, q, 'PRZECIWNE PRZECIĘCIE', false);
            }
          }
        } catch (e) {
          signalsMap.set(id, { id, status: 'Błąd', error: e.message.slice(0, 100), quote: quotes.get(id), updated: Date.now() });
        } finally {
          scanProgress.done++;
        }
      }
      lastScan = Date.now();
    } finally {
      scanBusy = false;
      emit();
    }
  }

  async function refreshNow() {
    try {
      if (!instruments.size || Date.now() - lastDiscovery > 20 * 60000) {
        instruments = await OkxApi.discoverInstruments();
        lastDiscovery = Date.now();
        log('INFO', `Załadowano ${instruments.size} kontraktów liniowych OKX (${OkxApi.currentHostLabel()}).`);
      }
      quotes = await OkxApi.fetchTickers(instruments);
      lastQuotes = Date.now();
      connection = 'Połączono';
      monitorDemoPositions();
      emit();
      await scan();
    } catch (e) {
      connection = 'Błąd połączenia';
      log('ERROR', e.message);
      emit();
    }
  }

  function startLoop() {
    if (loopStarted) return;
    loopStarted = true;
    (async () => {
      while (true) {
        try {
          if (!instruments.size || Date.now() - lastDiscovery > 20 * 60000) {
            instruments = await OkxApi.discoverInstruments();
            lastDiscovery = Date.now();
          }
          quotes = await OkxApi.fetchTickers(instruments);
          lastQuotes = Date.now();
          connection = 'Połączono';
          monitorDemoPositions();
          emit();
          if (!scanBusy && !paused) {
            await scan();
          }
        } catch (e) {
          connection = 'Brak połączenia';
          emit();
        }
        await sleep(connection === 'Brak połączenia' ? 9000 : Math.max(4, cfg.refreshSeconds || 6) * 1000);
      }
    })();
  }

  // ---------- Backtest Runner ----------
  async function runSingleBacktest(body, onProgress = null) {
    if (backtestBusy) throw new Error('Inny backtest już trwa.');
    backtestBusy = true;
    try {
      const id = Strategy.parseSymbolList(body.id || 'BTC-USDT-SWAP', 1)[0];
      const tf = Strategy.normalizeTimeframe(body.timeframe, '1m');
      const ms = Strategy.MS[tf];
      const capital = Math.max(1, Math.min(1e8, Number(body.capital) || 40000));
      const days = Math.max(1, Math.min(1460, Math.floor(Number(body.days) || 3)));
      const endAt = Math.floor(Math.min(body.endAt || Date.now(), Date.now()) / ms) * ms;
      const startAt = endAt - days * 86400000;
      const reqBars = Math.floor((endAt - startAt) / ms);

      if (reqBars > 26000) {
        throw new Error(`Zakres obejmuje ${reqBars.toLocaleString('pl-PL')} świec (${tf}). Dla tak długiego okresu wybierz większy interwał (np. 15m, 1H, 4H lub 1D) — limit to 26 000 świec.`);
      }

      backtestProgress = { id, received: 0, expected: reqBars, phase: 'Pobieranie świec historycznych…' };
      emit();
      const { bars, gapCount } = await OkxApi.fetchHistory({ id, tf, startAt, endAt }, p => {
        backtestProgress = { id, ...p };
        if (onProgress) onProgress(backtestProgress);
        emit();
      });

      const sample = bars.filter(b => b.ts >= startAt && b.ts < endAt);
      if (gapCount || sample.length !== reqBars || sample.some((b,i) => b.ts !== startAt + i*ms)) {
        throw new Error('Niepełne dane ' + id + ' (' + sample.length + '/' + reqBars + '). Odczekaj chwilę i ponów test lub skróć okres.');
      }
      backtestProgress = { id, received: reqBars, expected: reqBars, phase: 'Obliczanie strategii…' };
      if (onProgress) onProgress(backtestProgress);
      if (!instruments.has(id)) instruments = await OkxApi.discoverInstruments();
      const meta = instruments.get(id);
      if (!meta) throw Error('Brak specyfikacji kontraktu ' + id + ' na OKX.');
      const btCfg = {
        ...Strategy.DEFAULT_STRATEGY,
        ...body,
        id,
        timeframe: tf,
        startBalance: capital,
        maxPositions: body.sizingMode === 'margin_slot' ? (Number(body.maxPositions) || cfg.maxPositions || 5) : 1,
      };
      const result = Strategy.backtest(bars, btCfg, meta, { startAt, endAt });
      // Also compute comparison with compound vs fixed
      let compareCompound = null, compareFixed = null;
      if (btCfg.sizingMode === 'leverage_fixed') {
        const cmp = Strategy.backtest(bars, { ...btCfg, sizingMode: 'leverage_compound' }, meta, { startAt, endAt, summary: true });
        compareCompound = { net: cmp.net, gross: cmp.gross, returnPct: cmp.returnPct };
      } else if (btCfg.sizingMode === 'leverage_compound') {
        const cmp = Strategy.backtest(bars, { ...btCfg, sizingMode: 'leverage_fixed' }, meta, { startAt, endAt, summary: true });
        compareFixed = { net: cmp.net, gross: cmp.gross, returnPct: cmp.returnPct };
      }
      const detail = {
        ...result,
        runId: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        id,
        gapCount,
        created: Date.now(),
        feeBps: btCfg.feeBps, slippageBps: btCfg.slippageBps,
        compareCompound,
        compareFixed,
        days,
      };
      await Storage.saveBacktest(detail);
      log('INFO', `Backtest: ${id} ${detail.label} (${tf}) · ${detail.count} tr. · netto ${detail.net >= 0 ? '+' : ''}${detail.net.toFixed(2)} USD`);
      return detail;
    } finally {
      backtestBusy = false;
      backtestProgress = null;
      emit();
    }
  }

  // ---------- Preview Chart Runner (no IndexedDB bloat, used by QuickTest & AutoTest) ----------
  async function runPreview(params) {
    const id = Strategy.parseSymbolList(params.id || 'BTC-USDT-SWAP', 1)[0];
    const tf = Strategy.normalizeTimeframe(params.tf || params.timeframe, '5m');
    const ms = Strategy.MS[tf];
    const days = Math.max(1, Math.min(1460, Math.floor(Number(params.days) || 3)));
    const endAt = params.endAt ? Math.floor(params.endAt/60000)*60000 : Math.floor(Date.now() / ms) * ms;
    const maxBars = tf === '1m' ? 20000 : tf === '5m' ? 20000 : 18000;
    const effStart = params.endAt ? endAt-days*86400000 : Math.floor((endAt - Math.max(days * 86400000, ms * 60)) / ms) * ms;
    const startAt = Math.floor((endAt - effStart) / ms) > maxBars ? endAt - maxBars * ms : effStart;

    const { bars } = await OkxApi.fetchHistory({ id, tf, startAt, endAt });
    const meta = instruments.get(id) || null;
    const btCfg = {
      ...Strategy.DEFAULT_STRATEGY,
      ...params,
      id,
      timeframe: tf,
      startBalance: Number(params.capital) || 40000,
      maxPositions: params.sizingMode === 'margin_slot' ? (Number(params.maxPositions) || 5) : 1,
    };
    const res = Strategy.backtest(bars, btCfg, meta, { startAt, endAt });
    return { ...res, id, days, feeBps:btCfg.feeBps, slippageBps:btCfg.slippageBps };
  }

  // ---------- Multi-Coin / Multi-TF Optimizer (QuickTest & AutoTest) ----------
  function stopOptimizer() {
    if (optJob && optJob.running) {
      optJob.cancelled = true;
      optJob.phase = 'Zatrzymywanie…';
      emit();
    }
  }

  async function startOptimizer(opts, kind = 'auto') {
    if (optJob && optJob.running) throw new Error('Test wielorynkowy już trwa. Poczekaj lub zatrzymaj bieżący.');
    const ids = Strategy.parseSymbolList(opts.ids || 'BTC,ETH,SOL,XRP,DOGE,ADA', 12);
    if (!ids.length) throw new Error('Wybierz co najmniej jedną walutę.');
    const timeframes = [...new Set((opts.timeframes || ['1m', '5m']).map(t => Strategy.normalizeTimeframe(t)))];
    if (!timeframes.length) throw new Error('Wybierz co najmniej jeden interwał.');

    const days = Math.max(1, Math.min(1460, Math.floor(Number(opts.days) || 3)));
    const capital = Math.max(1, Math.min(1e8, Number(opts.capital) || 1000));
    const leverage = Strategy.leverageOf(opts);
    const sizingMode = Strategy.normalizeSizingMode(opts.sizingMode || 'leverage_compound');
    const marginPct = Math.max(1, Math.min(100, Number(opts.marginPct) || 80));
    const exitMode = Strategy.normalizeExitMode(opts.exitMode || 'pure');
    const maxPositions = Math.max(1, Math.min(5, Number(opts.maxPositions) || 5));
    const feeBps = Math.max(0, Math.min(50, Number(opts.feeBps ?? cfg.feeBps ?? 5)));
    const slippageBps = Math.max(0, Math.min(100, Number(opts.slippageBps ?? cfg.slippageBps ?? 2)));
    const endAt = Math.floor(Date.now() / 60000) * 60000;
    const startAt = endAt - days * 86400000;
    const presets = Strategy.STRATEGY_PRESETS;

    const runId = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    optJob = {
      run: runId, kind, created: Date.now(), running: true, cancelled: false,
      ids, timeframes, days, capital, leverage, exitMode, sizingMode, marginPct,
      totalTasks: ids.length * timeframes.length, doneTasks: 0, progress: 0,
      phase: 'Startowanie testów…', log: [],
    };
    emit();

    const j = optJob;
    const allRows = [];
    const markets = [];

    try {
      for (const tf of timeframes) {
        if (j.cancelled) break;
        const ms = Strategy.MS[tf];
        const barCount = Math.floor((endAt - startAt) / ms);
        const maxBars = tf === '1m' ? 20000 : tf === '5m' ? 20000 : 18000;
        const effStart = barCount > maxBars ? endAt - maxBars * ms : startAt;
        const effDays = Math.max(1, Math.round((endAt - effStart) / 86400000));

        for (const id of ids) {
          if (j.cancelled) break;
          j.phase = `Pobieranie świec ${id.replace('-USDT-SWAP', '')} (${tf})…`;
          j.progress = Math.round((j.doneTasks / j.totalTasks) * 100);
          emit();

          let data;
          try {
            data = await OkxApi.fetchHistory({ id, tf, startAt: effStart, endAt }, p => {
              j.phase = `Pobieranie ${id.replace('-USDT-SWAP', '')} (${tf}): ${p.received}/${p.expected} świec`;
              emit();
            });
          } catch (e) {
            j.log.push(`${id} (${tf}) — pominięto: ${e.message}`);
            j.doneTasks++;
            continue;
          }
          if (j.cancelled) break;
          if (!data?.bars || data.bars.length < 60) {
            j.log.push(`${id} (${tf}) — za mało świec`);
            j.doneTasks++;
            continue;
          }

          const meta = instruments.get(id) || null;
          markets.push({ id, tf, bars: data.bars.length, days: effDays, gapCount: data.gapCount || 0 });
          j.phase = `Testuję ${presets.length} strategii na ${id.replace('-USDT-SWAP', '')} (${tf})…`;
          emit();
          await sleep(10); // yield to browser UI thread

          const coinSize = LARGE_CAPS.has(id) ? 'large' : 'small';
          for (const preset of presets) {
            if (j.cancelled) break;
            const tCfg = {
              id, timeframe: tf, model: preset.model,
              emaFast: preset.emaFast, emaSlow: preset.emaSlow,
              stAtr: preset.stAtr || 4, stMult: preset.stMult || 1.4,
              macdSignal: preset.macdSignal || 9, adxMin: preset.adxMin || 20,
              exitMode, sizingMode, marginPct, maxPositions, leverage,
              startBalance: capital, feeBps, slippageBps,
              stopMode: 'percent', stopPct: 1, rr: 2,
              candleType: preset.candleType || 'normal',
            };
            const series = Strategy.computeSeries(data.bars, tCfg);
            const res = Strategy.backtest(data.bars, tCfg, meta, { startAt: effStart, endAt, series, summary: true });
            allRows.push({
              id, coin: id.replace('-USDT-SWAP', ''), coinSize, tf, days: effDays, bars: res.bars,
              presetId: preset.id, label: preset.label, model: preset.model,
              emaFast: preset.emaFast, emaSlow: preset.emaSlow,
              stAtr: preset.stAtr || 4, stMult: preset.stMult || 1.4,
              macdSignal: preset.macdSignal || 9, adxMin: preset.adxMin || 20,
              candleType: preset.candleType || 'normal',
              exitMode, sizingMode, marginPct, leverage, capital,
              count: res.count, wins: res.wins, winRate: res.winRate,
              profitFactor: res.profitFactor, maxDrawdown: res.maxDrawdown,
              gross: res.gross, fees: res.fees, net: res.net,
              returnPct: res.returnPct, grossReturnPct: res.grossReturnPct,
              maxNotional: res.maxNotional,
            });
          }

          j.doneTasks++;
          j.progress = Math.round((j.doneTasks / j.totalTasks) * 100);
          j.log.push(`✓ ${id.replace('-USDT-SWAP', '')} (${tf}) — ${presets.length} strategii`);
          emit();
        }
      }

      const groups = new Map();
      for (const r of allRows) {
        const k = `${r.tf}|${r.presetId}`;
        if (!groups.has(k)) {
          groups.set(k, {
            key: k, tf: r.tf, presetId: r.presetId, label: r.label, model: r.model,
            emaFast: r.emaFast, emaSlow: r.emaSlow, stAtr: r.stAtr, stMult: r.stMult,
            macdSignal: r.macdSignal, adxMin: r.adxMin, candleType: r.candleType,
            exitMode, sizingMode, marginPct, leverage, rows: [],
          });
        }
        groups.get(k).rows.push(r);
      }

      const ranking = [...groups.values()].map(g => {
        const list = g.rows;
        const avg = fn => (list.length ? list.reduce((s, x) => s + (fn(x) || 0), 0) / list.length : 0);
        const profitable = list.filter(x => x.net > 0).length;
        const largeRows = list.filter(x => x.coinSize === 'large');
        const smallRows = list.filter(x => x.coinSize === 'small');
        const avgNet = avg(x => x.net);
        const avgGross = avg(x => x.gross);
        const avgReturn = avg(x => x.returnPct);
        const avgDD = avg(x => x.maxDrawdown);
        const withWin = list.filter(x => x.winRate !== null);
        const avgWin = withWin.length ? withWin.reduce((s, x) => s + x.winRate, 0) / withWin.length : null;
        const avgTrades = avg(x => x.count);
        const largeAvgRet = largeRows.length ? largeRows.reduce((s, x) => s + x.returnPct, 0) / largeRows.length : null;
        const smallAvgRet = smallRows.length ? smallRows.reduce((s, x) => s + x.returnPct, 0) / smallRows.length : null;
        const bestCoin = list.slice().sort((a, b) => b.returnPct - a.returnPct)[0];
        const score = avgReturn - avgDD * 0.35 + (profitable / Math.max(1, list.length)) * 5;
        return {
          key: g.key, tf: g.tf, presetId: g.presetId, label: g.label, model: g.model,
          emaFast: g.emaFast, emaSlow: g.emaSlow, stAtr: g.stAtr, stMult: g.stMult,
          macdSignal: g.macdSignal, adxMin: g.adxMin, candleType: g.candleType,
          exitMode: g.exitMode, sizingMode: g.sizingMode, marginPct: g.marginPct, leverage: g.leverage,
          coinsTested: list.length, profitableCoins: profitable,
          avgNet, avgGross, avgReturn, avgDD, avgWin, avgTrades,
          largeAvgRet, smallAvgRet,
          bestCoin: bestCoin ? `${bestCoin.coin} (${bestCoin.returnPct >= 0 ? '+' : ''}${bestCoin.returnPct.toFixed(2)}%)` : '—',
          score, days: list[0]?.days || days,
        };
      }).sort((a, b) => b.score - a.score);

      const bestByTf = {};
      for (const r of ranking) if (!bestByTf[r.tf]) bestByTf[r.tf] = r;
      const bestLarge = ranking.filter(r => r.largeAvgRet !== null).slice().sort((a, b) => b.largeAvgRet - a.largeAvgRet)[0] || null;
      const bestSmall = ranking.filter(r => r.smallAvgRet !== null).slice().sort((a, b) => b.smallAvgRet - a.smallAvgRet)[0] || null;

      const output = {
        run: runId, kind, created: j.created, finished: Date.now(), cancelled: !!j.cancelled,
        ids, timeframes, days, capital, leverage, sizingMode, marginPct, exitMode,
        endAt, maxPositions, feeBps, slippageBps, markets, ranking, bestOverall: ranking[0] || null,
        bestByTf, bestLarge, bestSmall, rows: allRows, log: j.log,
      };
      await Storage.saveAutoTest(output);
      j.phase = j.cancelled ? 'Zatrzymano' : 'Gotowe';
      j.progress = 100;
      j.running = false;
      log('INFO', `${kind === 'quick' ? 'Najlepszy filtr' : 'AutoTest'}: ${allRows.length} kombinacji. Lider: ${output.bestOverall ? `${output.bestOverall.label} (${output.bestOverall.tf})` : 'brak'}`);
      emit();
      return output;
    } catch (e) {
      j.phase = 'Błąd: ' + e.message;
      j.running = false;
      emit();
      throw e;
    }
  }

  function reloadFromStorage() {
    cfg = sanitizeConfig({ ...Strategy.DEFAULT_STRATEGY, ...Storage.getLocal('config', {}) });
    paper = Storage.getLocal('paper', null) || {
      initial: cfg.startBalance, cash: cfg.startBalance, positions: [], trades: [], daily: {}, seen: {}, createdAt: Date.now(),
    };
    logs = Storage.getLocal('logs', []);
    demoArmed = !!Storage.getLocal('demo_armed', false);
    emit();
  }

  function getState() {
    const demoList = Strategy.parseSymbolList(cfg.symbols, 5);
    const signals = demoList.map(id => {
      const s = signalsMap.get(id);
      return s || { id, status: 'Oczekiwanie', quote: quotes.get(id), direction: 'NONE' };
    });
    return {
      config: cfg,
      demoList,
      availableInstruments: [...instruments.keys()].sort(),
      account: demoAccount(),
      demoTrades: paper.trades || [],
      signals,
      logs,
      paused,
      demoArmed,
      connection,
      host: OkxApi.currentHostLabel(),
      lastQuotes,
      lastScan,
      scanProgress,
      backtestBusy,
      backtestProgress,
      optJob,
    };
  }

  global.Engine = {
    subscribe,
    startLoop,
    refreshNow,
    getState,
    updateConfig,
    startNewDemoSession,
    setDemoArmed,
    setPaused,
    closeDemoById,
    runSingleBacktest,
    runPreview,
    startOptimizer,
    stopOptimizer,
    reloadFromStorage,
  };
})(window);
