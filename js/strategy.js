/* ================================================================
 * OKX Futures Lab — Strategy & Indicator Engine (Pure Browser JS)
 * Supports: EMA Cross, Heikin Ashi + Supertrend, Heikin Ashi + EMA,
 *           MACD, EMA + ADX, EMA + VWAP, EMA + HTF Trend
 * ================================================================ */
(function (global) {
  'use strict';

  const TIMEFRAMES = {
    '1m':  { label: '1 min',   ms: 60000 },
    '5m':  { label: '5 min',   ms: 300000 },
    '15m': { label: '15 min',  ms: 900000 },
    '1H':  { label: '1 godz.', ms: 3600000 },
    '4H':  { label: '4 godz.', ms: 14400000 },
    '1D':  { label: '1 dzień', ms: 86400000 },
  };

  const MS = Object.fromEntries(Object.entries(TIMEFRAMES).map(([k, v]) => [k, v.ms]));
  const TF_ORDER = { '1m': 1, '5m': 2, '15m': 3, '1H': 4, '4H': 5, '1D': 6 };

  const MODELS = {
    ema:       'EMA — samo przecięcie',
    ha_st:     'Heikin Ashi + Supertrend',
    ha_ema:    'Heikin Ashi + EMA',
    macd:      'MACD — przecięcie linii',
    ema_adx:   'EMA + ADX',
    ema_vwap:  'EMA + VWAP',
    ema_trend: 'EMA + trend wyższego TF',
  };

  const EXIT_MODES = {
    pure:     'Tylko przecięcia (bez SL/TP)',
    cross_sl: 'Przecięcie + Stop Loss',
    both:     'Przecięcie + SL / TP',
    bracket:  'Tylko SL / TP',
  };

  const SIZING_MODES = {
    margin_slot:       'Podział na sloty (równy lub własny % na maks. 5 pozycji)',
    leverage_fixed:    'Stała pozycja (Kapitał × % × dźwignia)',
    leverage_compound: 'Procent składany (Saldo × % × dźwignia)',
    risk_atr:          'Stałe ryzyko % / Stop Loss',
  };

  const STRATEGY_PRESETS = [
    { id: 'ema_5_10',        label: 'EMA 5/10',                  model: 'ema',       emaFast: 5,  emaSlow: 10,  stAtr: 4,  stMult: 1.4, candleType: 'normal' },
    { id: 'ema_9_21',        label: 'EMA 9/21',                  model: 'ema',       emaFast: 9,  emaSlow: 21,  stAtr: 4,  stMult: 1.4, candleType: 'normal' },
    { id: 'ema_12_26',       label: 'EMA 12/26',                 model: 'ema',       emaFast: 12, emaSlow: 26,  stAtr: 4,  stMult: 1.4, candleType: 'normal' },
    { id: 'ema_20_50',       label: 'EMA 20/50',                 model: 'ema',       emaFast: 20, emaSlow: 50,  stAtr: 4,  stMult: 1.4, candleType: 'normal' },
    { id: 'ema_34_89',       label: 'EMA 34/89',                 model: 'ema',       emaFast: 34, emaSlow: 89,  stAtr: 10, stMult: 2.0, candleType: 'normal' },
    { id: 'ema_50_200',      label: 'EMA 50/200',                model: 'ema',       emaFast: 50, emaSlow: 200, stAtr: 10, stMult: 3.0, candleType: 'normal' },
    { id: 'ha_st_2_3',       label: 'Heikin Ashi + ST 2/3',    model: 'ha_st',     emaFast: 9,  emaSlow: 21,  stAtr: 2,  stMult: 3.0, candleType: 'ha' },
    { id: 'ha_st_4_1',       label: 'Heikin Ashi + ST 4/1.0',    model: 'ha_st',     emaFast: 9,  emaSlow: 21,  stAtr: 4,  stMult: 1.0, candleType: 'ha' },
    { id: 'ha_st_4_14',      label: 'Heikin Ashi + ST 4/1.4',    model: 'ha_st',     emaFast: 9,  emaSlow: 21,  stAtr: 4,  stMult: 1.4, candleType: 'ha' },
    { id: 'ha_st_10_2',      label: 'Heikin Ashi + ST 10/2.0',   model: 'ha_st',     emaFast: 9,  emaSlow: 21,  stAtr: 10, stMult: 2.0, candleType: 'ha' },
    { id: 'ha_st_10_3',      label: 'Heikin Ashi + ST 10/3.0',   model: 'ha_st',     emaFast: 9,  emaSlow: 21,  stAtr: 10, stMult: 3.0, candleType: 'ha' },
    { id: 'ha_ema_9_21',     label: 'Heikin Ashi + EMA 9/21',    model: 'ha_ema',    emaFast: 9,  emaSlow: 21,  stAtr: 4,  stMult: 1.4, candleType: 'ha' },
    { id: 'ha_ema_21_50',    label: 'Heikin Ashi + EMA 21/50',   model: 'ha_ema',    emaFast: 21, emaSlow: 50,  stAtr: 10, stMult: 2.0, candleType: 'ha' },
    { id: 'macd_12_26',      label: 'MACD 12/26/9',              model: 'macd',      emaFast: 12, emaSlow: 26,  macdSignal: 9, stAtr: 4, stMult: 1.4, candleType: 'normal' },
    { id: 'macd_5_13',       label: 'MACD 5/13/5 (szybki)',      model: 'macd',      emaFast: 5,  emaSlow: 13,  macdSignal: 5, stAtr: 4, stMult: 1.4, candleType: 'normal' },
    { id: 'ema_9_21_adx',    label: 'EMA 9/21 + ADX 20',         model: 'ema_adx',   emaFast: 9,  emaSlow: 21,  adxMin: 20, stAtr: 4, stMult: 1.4, candleType: 'normal' },
    { id: 'ema_20_50_adx25', label: 'EMA 20/50 + ADX 25',        model: 'ema_adx',   emaFast: 20, emaSlow: 50,  adxMin: 25, stAtr: 4, stMult: 1.4, candleType: 'normal' },
    { id: 'ema_9_21_vw',     label: 'EMA 9/21 + VWAP',           model: 'ema_vwap',  emaFast: 9,  emaSlow: 21,  stAtr: 4, stMult: 1.4, candleType: 'normal' },
    { id: 'ema_20_50_vw',    label: 'EMA 20/50 + VWAP',          model: 'ema_vwap',  emaFast: 20, emaSlow: 50,  stAtr: 4, stMult: 1.4, candleType: 'normal' },
    { id: 'ema_9_21_tr',     label: 'EMA 9/21 + Trend HTF',      model: 'ema_trend', emaFast: 9,  emaSlow: 21,  stAtr: 4, stMult: 1.4, candleType: 'normal' },
  ];

  const DEFAULT_STRATEGY = {
    symbols: 'BTC-USDT-SWAP,ETH-USDT-SWAP,SOL-USDT-SWAP,XRP-USDT-SWAP,DOGE-USDT-SWAP',
    timeframe: '1m',
    model: 'ema',
    emaFast: 9,
    emaSlow: 21,
    stAtr: 4,
    stMult: 1.4,
    macdSignal: 9,
    adxMin: 20,
    exitMode: 'pure',
    sizingMode: 'margin_slot',
    leverage: 10,
    marginPct: 80,
    splitMode: 'equal',       // 'equal' | 'fixed_pct' | 'custom'
    slotPct: 20,              // used when splitMode === 'fixed_pct'
    slotAllocations: {},      // { 'BTC-USDT-SWAP': 20, ... } used when splitMode === 'custom'
    riskPct: 1.0,
    stopMode: 'percent',
    stopAtr: 2.0,
    stopPct: 1.0,
    rr: 2.0,
    maxPositions: 5,
    dailyLossPct: 20,
    feeBps: 5,
    slippageBps: 2,
    candleType: 'normal',
    startBalance: 40000,
    refreshSeconds: 6,
  };

  const finite = x => Number.isFinite(x);
  const num = x => Number(x);
  const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

  function normalizeModel(m) {
    if (Object.prototype.hasOwnProperty.call(MODELS, m)) return m;
    if (m === 'adx') return 'ema_adx';
    if (m === 'vwap') return 'ema_vwap';
    if (m === 'trend' || m === 'legacy') return 'ema_trend';
    return 'ema';
  }

  function normalizeExitMode(m) {
    if (Object.prototype.hasOwnProperty.call(EXIT_MODES, m)) return m;
    return 'pure';
  }

  function normalizeSizingMode(m) {
    if (Object.prototype.hasOwnProperty.call(SIZING_MODES, m)) return m;
    return 'margin_slot';
  }

  function normalizeTimeframe(tf, fallback = '1m') {
    if (Object.prototype.hasOwnProperty.call(TIMEFRAMES, tf)) return tf;
    return fallback;
  }

  function higherTimeframe(tf) {
    return ({ '1m': '5m', '5m': '15m', '15m': '1H', '1H': '4H', '4H': '1D', '1D': '1D' })[tf] || '1H';
  }

  function strategyLabel(cfg = {}) {
    const m = normalizeModel(cfg.model);
    const f = Number(cfg.emaFast) || 9;
    const s = Number(cfg.emaSlow) || 21;
    const stA = Number(cfg.stAtr) || 4;
    const stM = Number(cfg.stMult) || 1.4;
    if (m === 'ema') return `EMA ${f}/${s}`;
    if (m === 'ha_st') return `Heikin Ashi + ST ${stA}/${stM}`;
    if (m === 'ha_ema') return `Heikin Ashi + EMA ${f}/${s}`;
    if (m === 'macd') return `MACD ${f}/${s}/${Number(cfg.macdSignal) || 9}`;
    if (m === 'ema_adx') return `EMA ${f}/${s} + ADX ${Number(cfg.adxMin) || 20}`;
    if (m === 'ema_vwap') return `EMA ${f}/${s} + VWAP`;
    if (m === 'ema_trend') return `EMA ${f}/${s} + Trend ${higherTimeframe(normalizeTimeframe(cfg.timeframe))}`;
    return m;
  }

  const leverageOf = c => Math.max(1, Math.min(50, Number(c.leverage) || 1));
  const useStop = c => normalizeExitMode(c.exitMode) !== 'pure';
  const useTarget = c => ['both', 'bracket'].includes(normalizeExitMode(c.exitMode));
  const exitOnCross = c => ['pure', 'cross_sl', 'both'].includes(normalizeExitMode(c.exitMode));

  function parseSymbolList(raw, max = 5) {
    const list = String(raw || '')
      .toUpperCase()
      .split(/[\s,;]+/)
      .filter(Boolean)
      .map(s => (s.includes('-') ? s : s + '-USDT-SWAP'));
    return [...new Set(list)].slice(0, max);
  }

  function getSlotSharePct(cfg, coinId) {
    const maxPos = Math.max(1, Math.min(5, Math.floor(Number(cfg.maxPositions) || 5)));
    const splitMode = cfg.splitMode || 'equal';
    if (splitMode === 'custom' && coinId && cfg.slotAllocations && finite(Number(cfg.slotAllocations[coinId]))) {
      return Math.max(0, Math.min(100, Number(cfg.slotAllocations[coinId])));
    }
    if (splitMode === 'fixed_pct' && finite(Number(cfg.slotPct))) {
      return Math.max(1, Math.min(100, Number(cfg.slotPct)));
    }
    return 100 / maxPos;
  }

  function contractSpec(m) {
    if (!m || m.ctType !== 'linear') return null;
    const base = (m.instFamily || m.uly || m.instId || '').split('-')[0];
    if (m.ctValCcy !== base && (!m.baseCcy || m.ctValCcy !== m.baseCcy)) return null;
    const value = Number(m.ctVal) * (Number(m.ctMult) > 0 ? Number(m.ctMult) : 1);
    const lot = Number(m.lotSz);
    const minimum = Number(m.minSz);
    return value > 0 && lot > 0 && minimum > 0 ? { value, lot, minimum } : null;
  }

  function floorSize(quantity, spec) {
    if (!spec || !finite(quantity) || quantity <= 0) return null;
    const contracts = Math.floor(quantity / spec.value / spec.lot + 1e-10) * spec.lot;
    return contracts >= spec.minimum && contracts > 0 ? { contracts, qty: contracts * spec.value } : null;
  }

  /**
   * Computes position size with full support for 5-slot capital splitting!
   * - baseCapital: initial session capital (reference for leverage_fixed & equal slot share)
   * - currentEquity: live account equity (balance + unrealized PnL)
   * - usedMargin: margin already locked in other open positions
   * - coinId: optional instrument ID for custom per-coin slot allocation
   */
  function sizePosition(baseCapital, currentEquity, entry, stopDist, cfg, spec, usedMargin = 0, coinId = null) {
    if (!(entry > 0 && currentEquity > 0)) return null;
    const leverage = leverageOf(cfg);
    const mode = normalizeSizingMode(cfg.sizingMode);
    const maxPos = Math.max(1, Math.min(5, Math.floor(Number(cfg.maxPositions) || 5)));
    const feeRate = (Number(cfg.feeBps) || 0) / 10000;
    const marginSafety = 1 / (1 + leverage * feeRate * 2.5);
    const marginPct = Math.max(1, Math.min(100, Number(cfg.marginPct) || 100)) / 100;
    const freeMargin = Math.max(0, currentEquity - usedMargin);

    let desiredNotional = 0;

    if (mode === 'leverage_fixed') {
      const cap = Math.max(0, baseCapital) * leverage * marginPct;
      desiredNotional = Math.min(cap, freeMargin * leverage * marginSafety);
    } else if (mode === 'leverage_compound') {
      const cap = currentEquity * leverage * marginPct;
      desiredNotional = Math.min(cap, freeMargin * leverage * marginSafety);
    } else if (mode === 'margin_slot') {
      const sharePct = getSlotSharePct({ ...cfg, maxPositions: maxPos }, coinId) / 100;
      const slotMargin = currentEquity * marginPct * sharePct;
      desiredNotional = Math.min(slotMargin, freeMargin) * leverage * marginSafety;
    } else {
      if (!(stopDist > 0)) return null;
      const risk = currentEquity * (Math.max(0.05, Number(cfg.riskPct) || 1) / 100);
      const slipRate = (Number(cfg.slippageBps) || 0) / 10000;
      const unitRisk = stopDist + entry * (2 * feeRate + 2 * slipRate);
      const byRisk = (risk / unitRisk) * entry;
      const byMargin = freeMargin * leverage * marginSafety;
      desiredNotional = Math.min(byRisk, byMargin);
    }

    if (!(desiredNotional > 0)) return null;
    const desiredQty = desiredNotional / entry;
    const sized = spec ? floorSize(desiredQty, spec) : { qty: desiredQty, contracts: null };
    if (!sized || !(sized.qty > 0)) return null;
    const notional = sized.qty * entry;
    const margin = notional / leverage;
    return { ...sized, leverage, margin, notional };
  }

  function liquidationDistance(entry, cfg) {
    return entry * Math.max(0.005, 1 / leverageOf(cfg) - 0.005 - (Number(cfg.feeBps) || 0) / 10000);
  }

  function stopDistance(atrVal, price, cfg) {
    if (cfg.stopMode === 'percent') return price * (Math.max(0.05, Number(cfg.stopPct) || 1) / 100);
    const atrSafe = finite(atrVal) && atrVal > 0 ? atrVal : price * 0.005;
    return atrSafe * Math.max(0.25, Number(cfg.stopAtr) || 2);
  }

  function candles(rows, includeUnconfirmed = false) {
    if (!Array.isArray(rows)) return [];
    const filtered = rows.filter(r => r.length >= 9 && (includeUnconfirmed || String(r[8]) === '1'));
    return [...new Map(filtered.map(r => {
      const [ts, o, h, l, c, v, base, quote] = r.map(num);
      return [ts, { ts, o, h, l, c, v, base, quote }];
    }).filter(([, r]) => [r.ts, r.o, r.h, r.l, r.c].every(finite) && r.o > 0 && r.c > 0 && r.l > 0 && r.h >= r.l)).values()]
      .sort((a, b) => a.ts - b.ts);
  }

  function heikinAshi(bars) {
    const out = [];
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const hc = (b.o + b.h + b.l + b.c) / 4;
      const ho = i === 0 ? (b.o + b.c) / 2 : (out[i - 1].o + out[i - 1].c) / 2;
      const hh = Math.max(b.h, ho, hc);
      const hl = Math.min(b.l, ho, hc);
      out.push({ ts: b.ts, o: ho, h: hh, l: hl, c: hc, v: b.v, base: b.base, quote: b.quote, rawC: b.c });
    }
    return out;
  }

  function ema(values, n) {
    const len = values.length;
    const out = Array(len).fill(null);
    if (n <= 0 || len < n) return out;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += values[i];
    let e = sum / n;
    out[n - 1] = e;
    const k = 2 / (n + 1);
    for (let i = n; i < len; i++) {
      e += (values[i] - e) * k;
      out[i] = e;
    }
    return out;
  }

  function emaSkipNull(values, n) {
    const out = Array(values.length).fill(null);
    const firstIdx = values.findIndex(v => finite(v));
    if (firstIdx < 0) return out;
    const valid = values.slice(firstIdx);
    const res = ema(valid, n);
    for (let i = 0; i < res.length; i++) out[firstIdx + i] = res[i];
    return out;
  }

  function wilder(a, n) {
    const out = Array(a.length).fill(null);
    if (n <= 0 || a.length < n) return out;
    let s = mean(a.slice(0, n));
    out[n - 1] = s;
    for (let i = n; i < a.length; i++) {
      s = (s * (n - 1) + a[i]) / n;
      out[i] = s;
    }
    return out;
  }

  function calcATR(bars, n = 14) {
    const tr = bars.map((c, i) => {
      const p = bars[Math.max(0, i - 1)];
      return Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c));
    });
    return wilder(tr, n);
  }

  function calcSupertrend(bars, atrPeriod = 4, multiplier = 1.4) {
    const len = bars.length;
    const line = Array(len).fill(null);
    const dir = Array(len).fill(0);
    const atr = calcATR(bars, Math.max(1, Math.floor(atrPeriod)));
    const finalUpper = Array(len).fill(null);
    const finalLower = Array(len).fill(null);

    for (let i = 0; i < len; i++) {
      if (!finite(atr[i])) continue;
      const hl2 = (bars[i].h + bars[i].l) / 2;
      const basicUpper = hl2 + multiplier * atr[i];
      const basicLower = hl2 - multiplier * atr[i];

      if (i === 0 || !finite(finalUpper[i - 1])) {
        finalUpper[i] = basicUpper;
        finalLower[i] = basicLower;
        dir[i] = bars[i].c >= hl2 ? 1 : -1;
        line[i] = dir[i] === 1 ? finalLower[i] : finalUpper[i];
        continue;
      }

      const prevClose = bars[i - 1].c;
      finalUpper[i] = (basicUpper < finalUpper[i - 1] || prevClose > finalUpper[i - 1]) ? basicUpper : finalUpper[i - 1];
      finalLower[i] = (basicLower > finalLower[i - 1] || prevClose < finalLower[i - 1]) ? basicLower : finalLower[i - 1];

      if (dir[i - 1] === 1) {
        dir[i] = bars[i].c < finalLower[i] ? -1 : 1;
      } else {
        dir[i] = bars[i].c > finalUpper[i] ? 1 : -1;
      }
      line[i] = dir[i] === 1 ? finalLower[i] : finalUpper[i];
    }
    return { line, dir, atr };
  }

  function calcMACD(closes, fast = 12, slow = 26, signalLen = 9) {
    const ef = ema(closes, fast);
    const es = ema(closes, slow);
    const line = closes.map((_, i) => (finite(ef[i]) && finite(es[i]) ? ef[i] - es[i] : null));
    const sig = emaSkipNull(line, signalLen);
    const hist = line.map((v, i) => (finite(v) && finite(sig[i]) ? v - sig[i] : null));
    return { line, signal: sig, hist };
  }

  function calcADX(bars, n = 14) {
    const plus = [], minus = [], tr = [];
    for (let i = 0; i < bars.length; i++) {
      const c = bars[i], p = bars[Math.max(0, i - 1)];
      const up = c.h - p.h, dn = p.l - c.l;
      tr.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
      plus.push(up > dn && up > 0 ? up : 0);
      minus.push(dn > up && dn > 0 ? dn : 0);
    }
    const atr = wilder(tr, n), pd = wilder(plus, n), md = wilder(minus, n);
    const dx = atr.map((x, i) => (x === null || x === 0 ? 0 : (100 * Math.abs(pd[i] - md[i])) / Math.max(pd[i] + md[i], 1e-12)));
    const raw = wilder(dx.slice(n - 1), n);
    return Array(n - 1).fill(null).concat(raw);
  }

  function calcRSI(bars, n = 14) {
    const gain = [], loss = [];
    for (let i = 0; i < bars.length; i++) {
      const p = bars[Math.max(0, i - 1)];
      gain.push(Math.max(0, bars[i].c - p.c));
      loss.push(Math.max(0, p.c - bars[i].c));
    }
    const g = wilder(gain, n), l = wilder(loss, n);
    return g.map((x, i) => (x === null ? null : l[i] === 0 ? (x === 0 ? 50 : 100) : 100 - 100 / (1 + x / l[i])));
  }

  function calcSessionVWAPSeries(bars) {
    const out = Array(bars.length).fill(null);
    let curDay = -1, vol = 0, val = 0;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const d = Math.floor(b.ts / 86400000);
      if (d !== curDay) { curDay = d; vol = 0; val = 0; }
      const v = b.base > 0 ? b.base : (b.v > 0 ? b.v : 0);
      if (v > 0) {
        vol += v;
        val += b.quote > 0 ? b.quote : ((b.h + b.l + b.c) / 3) * v;
      }
      out[i] = vol > 0 ? val / vol : null;
    }
    return out;
  }

  function resample(bars, targetMs, baseMs) {
    if (!bars.length || targetMs <= baseMs) return bars;
    const buckets = new Map();
    for (const x of bars) {
      const ts = Math.floor(x.ts / targetMs) * targetMs;
      let z = buckets.get(ts);
      if (!z) { z = { ...x, ts, count: 0, base: 0, quote: 0, v: 0 }; buckets.set(ts, z); }
      z.h = Math.max(z.h, x.h);
      z.l = Math.min(z.l, x.l);
      z.c = x.c;
      z.base += x.base || 0;
      z.quote += x.quote || 0;
      z.v += x.v || 0;
      z.count++;
    }
    const expected = Math.round(targetMs / baseMs);
    return [...buckets.values()].filter(z => z.count >= expected).sort((a, b) => a.ts - b.ts);
  }

  function computeSeries(bars, cfg = {}, midBarsOverride = null) {
    const model = normalizeModel(cfg.model);
    const tf = normalizeTimeframe(cfg.timeframe, '1m');
    const baseMs = MS[tf] || 60000;
    const fast = Math.max(2, Math.min(100, Math.floor(Number(cfg.emaFast) || 9)));
    const slow = Math.max(fast + 1, Math.min(200, Math.floor(Number(cfg.emaSlow) || 21)));
    const stAtr = Math.max(1, Math.min(50, Number(cfg.stAtr) || 4));
    const stMult = Math.max(0.2, Math.min(10, Number(cfg.stMult) || 1.4));
    const macdSig = Math.max(2, Math.min(50, Math.floor(Number(cfg.macdSignal) || 9)));
    const adxMin = Math.max(5, Math.min(60, Number(cfg.adxMin) || 20));

    const n = bars.length;
    const closes = bars.map(b => b.c);
    // Always compute Heikin Ashi so every chart can toggle seamlessly!
    const haBars = heikinAshi(bars);
    const atr = calcATR(bars, 14);
    const adx = model === 'ema_adx' ? calcADX(bars, 14) : null;
    const rsi = calcRSI(bars, 14);
    const vwap = calcSessionVWAPSeries(bars);

    let fastLine = Array(n).fill(null);
    let slowLine = Array(n).fill(null);
    let stLine = Array(n).fill(null);
    let stDir = Array(n).fill(0);
    let macdObj = null;
    let midTrend = null;

    if (model === 'ha_st') {
      const st = calcSupertrend(haBars, stAtr, stMult);
      stLine = st.line;
      stDir = st.dir;
    } else if (model === 'ha_ema') {
      const hc = haBars.map(b => b.c);
      fastLine = ema(hc, fast);
      slowLine = ema(hc, slow);
    } else if (model === 'macd') {
      macdObj = calcMACD(closes, fast, slow, macdSig);
      fastLine = macdObj.line;
      slowLine = macdObj.signal;
    } else {
      fastLine = ema(closes, fast);
      slowLine = ema(closes, slow);
    }

    if (model === 'ema_trend') {
      const htf = higherTimeframe(tf);
      const htfMs = MS[htf];
      const hBars = midBarsOverride || resample(bars, htfMs, baseMs);
      const hCloses = hBars.map(b => b.c);
      const hE20 = ema(hCloses, 20), hE50 = ema(hCloses, 50);
      midTrend = Array(n).fill('NONE');
      let hi = 0;
      for (let i = 0; i < n; i++) {
        while (hi < hBars.length && hBars[hi].ts + htfMs <= bars[i].ts + baseMs) hi++;
        const j = hi - 1;
        if (j >= 0 && finite(hE20[j]) && finite(hE50[j])) {
          if (hE20[j] > hE50[j] && hBars[j].c > hE50[j]) midTrend[i] = 'LONG';
          else if (hE20[j] < hE50[j] && hBars[j].c < hE50[j]) midTrend[i] = 'SHORT';
        }
      }
    }

    const rawCross = Array(n).fill('NONE');
    const signals = Array(n).fill('WAIT');
    const bias = Array(n).fill('NONE');

    for (let i = 1; i < n; i++) {
      let cross = 'NONE';
      let b = 'NONE';

      if (model === 'ha_st') {
        if (stDir[i] === 1) b = 'LONG';
        else if (stDir[i] === -1) b = 'SHORT';
        if (stDir[i] === 1 && stDir[i - 1] === -1) cross = 'LONG';
        else if (stDir[i] === -1 && stDir[i - 1] === 1) cross = 'SHORT';
      } else {
        const f0 = fastLine[i - 1], s0 = slowLine[i - 1], f1 = fastLine[i], s1 = slowLine[i];
        if (finite(f0) && finite(s0) && finite(f1) && finite(s1)) {
          b = f1 > s1 ? 'LONG' : 'SHORT';
          if (f1 > s1 && f0 <= s0) cross = 'LONG';
          else if (f1 < s1 && f0 >= s0) cross = 'SHORT';
        }
      }

      rawCross[i] = cross;
      bias[i] = b;

      if (cross !== 'NONE') {
        let ok = true;
        if (model === 'ema_adx') ok = finite(adx?.[i]) && adx[i] >= adxMin;
        else if (model === 'ema_vwap') ok = finite(vwap[i]) && (cross === 'LONG' ? bars[i].c > vwap[i] : bars[i].c < vwap[i]);
        else if (model === 'ema_trend') ok = midTrend?.[i] === cross;
        signals[i] = ok ? cross : 'WAIT';
      }
    }

    return {
      model, tf, fast, slow, stAtr, stMult, macdSig, adxMin,
      haBars, fastLine, slowLine, stLine, stDir, macdObj,
      atr, adx, rsi, vwap, midTrend,
      rawCross, signals, bias,
    };
  }

  function evaluateLatest(bars, cfg = {}, midBars = null) {
    if (!bars || bars.length < 15) return null;
    const ser = computeSeries(bars, cfg, midBars);
    const i = bars.length - 1;
    const b = bars[i];
    const at = finite(ser.atr[i]) && ser.atr[i] > 0 ? ser.atr[i] : b.c * 0.005;
    const atrPct = b.c > 0 ? (at / b.c) * 100 : 0;
    const cross = ser.rawCross[i];
    const signal = ser.signals[i];
    const direction = cross !== 'NONE' ? cross : ser.bias[i];
    const m = ser.model;
    const adxVal = ser.adx ? ser.adx[i] : null;

    const chartLen = Math.min(300, bars.length);
    const start = bars.length - chartLen;
    const chart = [];
    for (let k = start; k < bars.length; k++) {
      const ha = ser.haBars[k];
      chart.push({
        ts: bars[k].ts, o: bars[k].o, h: bars[k].h, l: bars[k].l, c: bars[k].c,
        haO: ha.o, haH: ha.h, haL: ha.l, haC: ha.c,
        fast: ser.fastLine[k], slow: ser.slowLine[k],
        st: ser.stLine[k], stDir: ser.stDir[k],
        vwap: ser.vwap[k],
        cross: ser.rawCross[k],
      });
    }

    let proximityPct = null;
    if (b.c > 0) {
      if (m === 'ha_st' && finite(ser.stLine[i])) {
        proximityPct = (Math.abs(b.c - ser.stLine[i]) / b.c) * 100;
      } else if (finite(ser.fastLine[i]) && finite(ser.slowLine[i])) {
        proximityPct = (Math.abs(ser.fastLine[i] - ser.slowLine[i]) / b.c) * 100;
      }
    }

    return {
      ts: b.ts,
      price: b.c,
      model: m,
      tf: ser.tf,
      direction,
      cross,
      signal,
      fast: ser.fastLine[i],
      slow: ser.slowLine[i],
      st: ser.stLine[i],
      stDir: ser.stDir[i],
      vwap: ser.vwap[i],
      atr: at,
      atrPct,
      adx: adxVal,
      rsi: ser.rsi[i],
      mid: ser.midTrend ? ser.midTrend[i] : '—',
      proximityPct,
      chart,
    };
  }

  function backtest(bars, cfg = {}, metadata = null, period = {}) {
    const c = { ...DEFAULT_STRATEGY, ...cfg };
    const tf = normalizeTimeframe(c.timeframe, '1m');
    const baseMs = MS[tf] || 60000;
    const model = normalizeModel(c.model);
    const exitMode = normalizeExitMode(c.exitMode);
    const sizingMode = normalizeSizingMode(c.sizingMode);
    const leverage = leverageOf(c);
    const feeRate = Math.max(0, Number(c.feeBps) || 0) / 10000;
    const slipRate = Math.max(0, Number(c.slippageBps) || 0) / 10000;
    const startBalance = Math.max(1, Number(c.startBalance ?? c.capital) || 1000);
    const dailyLossPct = Math.max(0.5, Number(c.dailyLossPct) || 20);
    const pureMode = exitMode === 'pure';
    const fillOnClose = period.fillAt === 'close';

    const spec = metadata ? contractSpec(metadata) : null;
    const ser = period.series || computeSeries(bars, { ...c, timeframe: tf, model }, period.midBars || null);

    const startAt = finite(period.startAt) ? period.startAt : (bars[0]?.ts || 0);
    const endAt = finite(period.endAt) ? period.endAt : ((bars[bars.length - 1]?.ts || 0) + baseMs);

    let equity = startBalance;
    let peak = equity;
    let maxDD = 0;
    let pos = null;
    let pending = null;
    let dailyStart = equity;
    let curDay = -1;
    let totalFees = 0;
    let totalGross = 0;
    let signalCount = 0;
    let skippedSizing = 0;
    let gapCount = 0;

    const trades = [];
    const curve = [{ ts: startAt, equity }];

    const closePos = (px, ts, reason, isFlip = false) => {
      if (!pos) return;
      const dir = pos.side === 'LONG' ? 1 : -1;
      const fill = px * (1 - dir * slipRate);
      const entryFee = pos.entryFee;
      const exitFee = fill * pos.qty * feeRate;
      const gross = (fill - pos.entry) * pos.qty * dir;
      const fees = entryFee + exitFee;
      const pnl = gross - fees;
      equity += (gross - exitFee);
      totalFees += exitFee;
      totalGross += gross;
      trades.push({
        side: pos.side,
        entry: pos.entry,
        exit: fill,
        qty: pos.qty,
        contracts: pos.contracts,
        notional: pos.notional,
        margin: pos.margin,
        leverage: pos.leverage,
        time: pos.time,
        exitTime: ts,
        gross,
        fees,
        pnl,
        equityAfter: equity,
        reason,
        flip: isFlip,
      });
      pos = null;
      peak = Math.max(peak, equity);
      if (peak > 0) maxDD = Math.max(maxDD, (peak - equity) / peak);
      curve.push({ ts, equity });
    };

    const openPos = (side, px, ts, atrVal, isFlip = false) => {
      if (equity <= 0) { skippedSizing++; return false; }
      if (!pureMode && equity <= dailyStart * (1 - dailyLossPct / 100)) { skippedSizing++; return false; }
      const dir = side === 'LONG' ? 1 : -1;
      const fill = px * (1 + dir * slipRate);
      const dist = stopDistance(atrVal, fill, c);
      const sizingCfg = { ...c, leverage, sizingMode };
      const sized = (!metadata || spec) ? sizePosition(startBalance, equity, fill, dist, sizingCfg, spec, 0, c.id || null) : null;
      if (!sized || !(sized.qty > 0)) { skippedSizing++; return false; }

      const entryFee = fill * sized.qty * feeRate;
      equity -= entryFee;
      totalFees += entryFee;

      const slEnabled = useStop(c);
      const tpEnabled = useTarget(c);
      const liqDist = liquidationDistance(fill, c);
      pos = {
        side,
        entry: fill,
        qty: sized.qty,
        contracts: sized.contracts,
        notional: sized.notional,
        margin: sized.margin,
        leverage: sized.leverage,
        entryFee,
        stop: slEnabled ? fill - dir * Math.min(dist, liqDist * 0.95) : null,
        target: tpEnabled ? fill + dir * dist * (Number(c.rr) || 2) : null,
        liquidation: fill - dir * liqDist,
        time: ts,
        flip: isFlip,
      };
      return true;
    };

    let firstPeriodIdx = -1;
    let lastPeriodBar = null;

    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      if (b.ts >= endAt || b.ts + baseMs > endAt) break;

      const d = Math.floor(b.ts / 86400000);
      if (d !== curDay) { curDay = d; dailyStart = equity; }

      if (b.ts >= startAt) {
        if (firstPeriodIdx < 0) firstPeriodIdx = i;
        if (lastPeriodBar && b.ts - lastPeriodBar.ts !== baseMs) gapCount++;
        lastPeriodBar = b;
      }

      if (pending) {
        const pSide = pending.side;
        const pAtr = pending.atr;
        pending = null;
        if (pos && pos.side !== pSide && exitOnCross(c)) {
          closePos(b.o, b.ts, 'PRZECIWNY SYGNAŁ', true);
          openPos(pSide, b.o, b.ts, pAtr, true);
        } else if (!pos) {
          openPos(pSide, b.o, b.ts, pAtr, false);
        }
      }

      if (pos) {
        const dir = pos.side === 'LONG' ? 1 : -1;
        if (leverage > 1 && !pureMode) {
          if ((dir === 1 && b.l <= pos.liquidation) || (dir === -1 && b.h >= pos.liquidation)) {
            closePos(pos.liquidation, b.ts, 'LIKWIDACJA');
          }
        }
        if (pos && pos.stop !== null) {
          if ((dir === 1 && b.l <= pos.stop) || (dir === -1 && b.h >= pos.stop)) {
            closePos(dir === 1 ? Math.min(b.o, pos.stop) : Math.max(b.o, pos.stop), b.ts, 'STOP LOSS');
          }
        }
        if (pos && pos.target !== null) {
          if ((dir === 1 && b.h >= pos.target) || (dir === -1 && b.l <= pos.target)) {
            closePos(pos.target, b.ts, 'TAKE PROFIT');
          }
        }
      }

      if (b.ts >= startAt) {
        const sig = ser.signals[i];
        const cross = ser.rawCross[i];

        if (sig !== 'WAIT') {
          signalCount++;
          if (fillOnClose) {
            if (pos && pos.side !== sig && exitOnCross(c)) {
              closePos(b.c, b.ts + baseMs, 'PRZECIWNY SYGNAŁ', true);
              openPos(sig, b.c, b.ts + baseMs, ser.atr[i], true);
            } else if (!pos) {
              openPos(sig, b.c, b.ts + baseMs, ser.atr[i], false);
            }
          } else {
            pending = { side: sig, atr: ser.atr[i] };
          }
        } else if (pos && exitOnCross(c) && cross !== 'NONE' && cross !== pos.side) {
          if (fillOnClose) closePos(b.c, b.ts + baseMs, 'PRZECIWNE PRZECIĘCIE');
          else {
            const nextBar = bars[i + 1];
            if (nextBar && nextBar.ts < endAt) closePos(nextBar.o, nextBar.ts, 'PRZECIWNE PRZECIĘCIE');
          }
        }
      }

      if (pos && b.ts >= startAt) {
        const dir = pos.side === 'LONG' ? 1 : -1;
        const mark = equity + (b.c - pos.entry) * pos.qty * dir - b.c * pos.qty * feeRate;
        peak = Math.max(peak, mark);
        if (peak > 0) maxDD = Math.max(maxDD, (peak - mark) / peak);
      }
    }

    let openAtEnd = null;
    if (pos && lastPeriodBar) {
      openAtEnd = { ...pos, markPrice: lastPeriodBar.c };
      closePos(lastPeriodBar.c, lastPeriodBar.ts + baseMs, 'KONIEC OKRESU');
    }

    const periodBars = firstPeriodIdx >= 0 ? bars.slice(firstPeriodIdx).filter(b => b.ts + baseMs <= endAt) : [];
    const wins = trades.filter(t => t.pnl > 0);
    const losses = trades.filter(t => t.pnl < 0);
    const winSum = wins.reduce((s, t) => s + t.pnl, 0);
    const lossSum = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    const net = equity - startBalance;
    const maxNotional = trades.reduce((m, t) => Math.max(m, t.notional || 0), 0);
    const maxMargin = trades.reduce((m, t) => Math.max(m, t.margin || 0), 0);

    const priceBars = [];
    if (!period.summary && periodBars.length) {
      const startIdx = firstPeriodIdx;
      const endIdx = Math.min(bars.length, startIdx + periodBars.length);
      for (let i = startIdx; i < endIdx; i++) {
        const b = bars[i];
        const ha = ser.haBars[i];
        priceBars.push([
          b.ts, b.o, b.h, b.l, b.c,
          ser.fastLine[i], ser.slowLine[i],
          ser.stLine[i], ser.stDir[i],
          ha.o, ha.h, ha.l, ha.c,
          ser.vwap[i],
          ser.rawCross[i] === 'LONG' ? 1 : (ser.rawCross[i] === 'SHORT' ? -1 : 0),
        ]);
      }
    }

    const marginPct = Math.max(1, Math.min(100, Number(c.marginPct) || 100));
    return {
      bars: periodBars.length,
      warmupBars: firstPeriodIdx > 0 ? firstPeriodIdx : 0,
      gapCount,
      from: periodBars[0]?.ts || startAt,
      to: periodBars.length ? periodBars[periodBars.length - 1].ts : endAt,
      startBalance,
      equity,
      net,
      gross: totalGross,
      fees: totalFees,
      returnPct: (net / startBalance) * 100,
      grossReturnPct: (totalGross / startBalance) * 100,
      maxDrawdown: maxDD * 100,
      wipedOut: equity <= 0.01,
      count: trades.length,
      wins: wins.length,
      losses: losses.length,
      winRate: trades.length ? (wins.length / trades.length) * 100 : null,
      profitFactor: lossSum > 0 ? winSum / lossSum : (winSum > 0 ? 999 : null),
      signalCount,
      skippedSizing,
      maxNotional,
      maxMargin,
      model,
      label: strategyLabel({ ...c, timeframe: tf, model }),
      timeframe: tf,
      exitMode,
      sizingMode,
      marginPct,
      maxPositions: Math.max(1, Math.min(5, Math.floor(Number(c.maxPositions) || 5))),
      splitMode: c.splitMode || 'equal',
      slotPct: Number(c.slotPct) || 20,
      leverage,
      emaFast: ser.fast,
      emaSlow: ser.slow,
      stAtr: ser.stAtr,
      stMult: ser.stMult,
      macdSignal: ser.macdSig,
      adxMin: ser.adxMin,
      candleType: c.candleType || (model.startsWith('ha_') ? 'ha' : 'normal'),
      openAtEnd,
      trades: trades.slice().reverse(),
      curve: curve.length > 400
        ? curve.filter((_, i) => i === 0 || i === curve.length - 1 || i % Math.ceil(curve.length / 400) === 0)
        : curve,
      priceBars,
    };
  }

  global.Strategy = {
    TIMEFRAMES, MS, TF_ORDER, MODELS, EXIT_MODES, SIZING_MODES, STRATEGY_PRESETS, DEFAULT_STRATEGY,
    normalizeModel, normalizeExitMode, normalizeSizingMode, normalizeTimeframe, higherTimeframe,
    strategyLabel, leverageOf, useStop, useTarget, exitOnCross, parseSymbolList, getSlotSharePct,
    contractSpec, floorSize, sizePosition, liquidationDistance, stopDistance,
    candles, heikinAshi, ema, calcATR, calcSupertrend, calcMACD, calcADX, calcRSI, calcSessionVWAPSeries,
    resample, computeSeries, evaluateLatest, backtest,
  };
})(typeof window === 'undefined' ? self : window);
