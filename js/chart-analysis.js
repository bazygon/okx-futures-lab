/* ================================================================
 * OKX Futures Lab — Chart Analysis & Mini-Optimizer
 * Powers:
 *  - Indicator switcher directly on any chart
 *  - ATR 14 / ADX 14 / VWAP UTC enrichment
 *  - "Dobierz wskaźnik do trendu" regime comparison (no orders)
 *  - Crossover jump-to event list
 * ================================================================ */
(function (global) {
  'use strict';

  function createEngine(lib) {
    const { MS, calcATR, calcADX, computeSeries, heikinAshi, STRATEGY_PRESETS } = lib;
    const session = t => Math.floor(t / 86400000);

    function indicators(bars, cfg, preserve = false) {
      if (!bars || !bars.length) return [];
      const s = computeSeries(bars, cfg);
      const ha = s.haBars || heikinAshi(bars);
      const adx = s.adx || calcADX(bars, 14);
      return bars.map((b, i) => ({
        ...b,
        fast: preserve && Number.isFinite(b.fast) ? b.fast : s.fastLine[i],
        slow: preserve && Number.isFinite(b.slow) ? b.slow : s.slowLine[i],
        st: preserve && Number.isFinite(b.st) ? b.st : s.stLine[i],
        stDir: preserve && b.stDir ? b.stDir : s.stDir[i],
        atr: b.atr ?? s.atr[i],
        adx: adx[i],
        htf: s.midTrend?.[i],
        haO: Number.isFinite(ha[i]?.o) ? ha[i].o : b.o,
        haH: Number.isFinite(ha[i]?.h) ? ha[i].h : b.h,
        haL: Number.isFinite(ha[i]?.l) ? ha[i].l : b.l,
        haC: Number.isFinite(ha[i]?.c) ? ha[i].c : b.c,
        vwap: Number.isFinite(b.vwap) ? b.vwap : s.vwap[i],
      }));
    }

    function compare(input, tf, regime = 'auto', fee = 5, slip = 3, stop = 1.5) {
      const bars = (input || []).slice(-5000);
      const last = bars.length - 1;
      if (last < 100 || bars.some((b, i) => i && b.ts - bars[i - 1].ts !== MS[tf])) {
        return { reason: 'Za mało danych lub luka w świecach', rows: [], best: null };
      }
      const adx = calcADX(bars, 14);
      const atr = calcATR(bars, 14);
      const states = bars.map((_, i) => (adx[i] >= 22 ? 'trend' : 'range'));
      const chosen = regime === 'auto' ? states[last] : regime;
      const variants = STRATEGY_PRESETS.filter(p =>
        ['ema_9_21', 'ema_20_50', 'ema_9_21_vw', 'macd_12_26', 'ha_st_10_2', 'ha_st_10_3'].includes(p.id)
      );
      const base = variants.find(p => p.id === 'ema_9_21') || STRATEGY_PRESETS[1];
      const rows = [
        ...variants,
        { ...base, id: 'pull', label: 'EMA 9/21 · powrót' },
        { ...base, id: 'pullvw', label: 'Powrót + VWAP' },
      ].map(p => {
        const s = computeSeries(bars, { ...p, timeframe: tf });
        const returns = [];
        const marks = [];
        for (let i = 60; i + 10 <= last; i++) {
          if (chosen !== 'all' && states[i] !== chosen) continue;
          const b = bars[i], f = s.fastLine[i], g = s.slowLine[i];
          let d = s.rawCross[i] === 'LONG' ? 1 : s.rawCross[i] === 'SHORT' ? -1 : 0;
          if (p.id.startsWith('pull')) {
            d = f > g && b.l <= f && b.c > f && bars[i - 1].c > s.fastLine[i - 1]
              ? 1
              : f < g && b.h >= f && b.c < f && bars[i - 1].c < s.fastLine[i - 1]
                ? -1
                : 0;
          }
          const v = b.vwap ?? s.vwap[i];
          if ((p.model === 'ema_vwap' || p.id === 'pullvw') &&
              (!(v > 0) || d * (b.c - v) <= 0 || (session(b.ts) === session(bars[0].ts) && bars[0].ts % 86400000 !== 0))) {
            continue;
          }
          if (!d || !(atr[i] > 0)) continue;
          const entry = bars[i + 1].o * (1 + (d * slip) / 10000);
          const sl = entry - d * stop * atr[i];
          let j = i + 1, exit;
          for (; j <= i + 10; j++) {
            const a = bars[j];
            if (stop > 0 && (d > 0 ? a.l <= sl : a.h >= sl)) {
              exit = d > 0 ? Math.min(sl, a.o) : Math.max(sl, a.o);
              break;
            }
            if (j === i + 10) { exit = a.c; break; }
          }
          exit *= 1 - (d * slip) / 10000;
          const ret = ((d * (exit - entry) - (fee / 10000) * (entry + exit)) / entry) * 100;
          returns.push(ret);
          marks.push({
            time: bars[i + 1].ts, exitTime: bars[j].ts, entry, exit,
            side: d > 0 ? 'LONG' : 'SHORT', pnl: ret, reason: 'SYMULACJA %',
          });
          i = j - 1;
        }
        const n = returns.length;
        const sum = returns.reduce((a, b) => a + b, 0);
        return { p, n, sum, avg: n ? sum / n : null, marks };
      });
      rows.sort((a, b) => (b.avg ?? -Infinity) - (a.avg ?? -Infinity));
      return { chosen, adx: adx[last], rows, best: rows.find(r => r.n >= 10 && r.avg > 0) || null };
    }

    function crosses(bars, tf) {
      const list = [];
      const ms = MS[tf];
      for (let i = 1; i < bars.length; i++) {
        const a = bars[i - 1], b = bars[i];
        if (!a || !b || b.ts - a.ts !== ms) continue;
        if (![a.fast, a.slow, b.fast, b.slow].every(Number.isFinite)) continue;
        const before = a.fast - a.slow;
        const after = b.fast - b.slow;
        if ((before <= 0 && after > 0) || (before >= 0 && after < 0)) {
          list.push({ i, ts: b.ts + ms, up: after > 0 });
        }
      }
      return list;
    }

    return { indicators, compare, crosses };
  }

  global.ChartAnalysis = createEngine(global.Strategy);
})(window);
