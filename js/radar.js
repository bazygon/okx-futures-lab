/* ================================================================
 * OKX Futures Lab — Radar ML (100% Client-Side Read-Only Analysis)
 * Scans up to 18 liquid OKX USDT-SWAP markets across 15m / 1H / 4H
 * with walk-forward logistic regression next-candle probability.
 * Observations are stored locally per browser in localStorage.
 * ================================================================ */
(function (global) {
  'use strict';

  const ms = { '15m': 900000, '1H': 3600000, '4H': 14400000 };
  const basket = 'BTC ETH SOL XRP DOGE ADA LINK AVAX SUI LTC NEAR DOT PEPE SHIB TRX ARB OP UNI BCH AAVE FIL APT ATOM INJ ETC WIF TON BNB'.split(' ');
  const pick = ids => basket.map(x => x + '-USDT-SWAP').filter(id => ids.includes(id)).slice(0, 18);
  const clip = x => Math.max(-3, Math.min(3, x));
  const names = ['impuls', 'zmiana 4 świec', 'EMA 9/21', 'nachylenie EMA', 'korpus', 'pozycja w świecy', 'zmienność', 'siła kierunku'];

  function analyze(input, tf, now) {
    const dt = ms[tf];
    const end = Math.floor(now / dt) * dt;
    const bars = (input || []).filter(b => b.ts + dt <= now).slice(-260);
    if (!dt || bars.length < 220) throw new Error('Za krótka historia');
    if (bars[bars.length - 1].ts + dt !== end) throw new Error('Brak najnowszej świecy');

    const w = Array(9).fill(0);
    let fast = bars[0].c, slow = fast, atr = 0, prevX, prevP, prevTrend, trend, age = 0;
    let hits = 0, n = 0, loss = 0, baseLoss = 0, emaHits = 0, ups = 0, seen = 0;
    const trace = [];

    for (let i = 0; i < bars.length; i++) {
      const b = bars[i], last = bars[i - 1];
      if (![b.o, b.c, b.l, b.h].every(v => Number.isFinite(v) && v > 0) ||
          b.h < Math.max(b.o, b.c) || b.l > Math.min(b.o, b.c) || b.ts % dt ||
          (i && b.ts - last.ts !== dt)) {
        throw new Error('Luka lub błędna świeca');
      }
      const prev = last?.c ?? b.o;
      const oldFast = fast;
      fast += (b.c - fast) / 5;
      slow += (b.c - slow) / 11;
      atr += (Math.max(b.h - b.l, Math.abs(b.h - prev), Math.abs(b.l - prev)) - atr) / 14;
      if (i < 40) continue;

      if (prevX) {
        const y = Number(b.c > prev);
        if (i >= bars.length - 100) {
          n++;
          hits += Number((prevP >= 0.5) === !!y);
          emaHits += Number((prevX[2] >= 0) === !!y);
          loss += (prevP - y) ** 2;
          baseLoss += ((ups + 1) / (seen + 2) - y) ** 2;
        }
        seen++; ups += y;
        for (let j = 0; j < w.length; j++) w[j] = 0.996 * w[j] + 0.018 * (y - prevP) * prevX[j];
      }
      const a = Math.max(atr, b.c * 1e-8);
      const gap = (fast - slow) / a;
      const momentum = (b.c - bars[i - 4].c) / a;
      const x = [
        (b.c - prev) / a, momentum / 2, gap, (fast - oldFast) / a,
        (b.c - b.o) / a, (2 * b.c - b.h - b.l) / Math.max(b.h - b.l, a * 0.01),
        (b.h - b.l) / a - 1, Math.abs(gap), 1,
      ].map(clip);
      prevTrend = trend;
      trend = gap > 0.25 && fast >= oldFast ? 1 : gap < -0.25 && fast <= oldFast ? -1 : 0;
      age = trend === prevTrend ? age + 1 : 1;
      prevX = x;
      prevP = 1 / (1 + Math.exp(-w.reduce((s, v, j) => s + v * x[j], 0)));
      trace.push([b.ts, b.c, prevP, trend]);
    }
    const factors = names.map((name, j) => ({ name, value: w[j] * prevX[j] }))
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
      .slice(0, 2);
    return {
      end, tf, p: prevP, c: bars[bars.length - 1].c, trend, prevTrend, age,
      atr: (100 * atr) / bars[bars.length - 1].c,
      n, hits, emaHits, emaUp: prevX[2] >= 0, freq: (ups + 1) / (seen + 2),
      brier: loss / n, base: baseLoss / n, factors, trace: trace.slice(-48),
    };
  }

  function update(book, id, tf, bars, q, now) {
    const key = id + '|' + tf;
    const old = book[key];
    const r = analyze(bars, tf, now);
    if (old?.end === r.end) return;
    const log = old?.log?.slice() || [];
    const close = bars.find(b => b.ts === old?.end);
    if (old?.p != null && close && old.end < r.end) {
      log.push([old.end, old.p, Number(close.c > old.c)]);
    }
    book[key] = { ...r, id, log: log.slice(-200), volume: q?.volume, spread: q?.spread, quoteTs: q?.ts };
  }

  function createRunner({ load, read, write, ids, enabled, delay = 320 }) {
    const book = read() || {};
    let busy = false, progress = '', error = '', last = 0;
    const state = () => ({ book, busy, progress, error, last, ids: pick(ids()) });
    async function tick() {
      if (busy || !enabled()) return;
      const selected = pick(ids());
      if (!selected.length) return;
      busy = true;
      try {
        const tasks = selected.flatMap(id => Object.keys(ms).map(tf => [id, tf])).filter(([id, tf]) => {
          const x = book[id + '|' + tf];
          return !x || x.end + ms[tf] <= Date.now();
        });
        let i = 0;
        for (const [id, tf] of tasks) {
          if (!enabled()) break;
          progress = `${++i}/${tasks.length} · ${id.split('-')[0]} ${tf}`;
          const key = id + '|' + tf;
          try {
            const { bars, q } = await load(id, tf);
            update(book, id, tf, bars, q, Date.now());
          } catch (e) {
            book[key] = { ...book[key], id, tf, error: String(e.message).slice(0, 80) };
          }
          if (i % 6 === 0) write(book);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
        if (tasks.length) write(book);
        error = '';
        last = Date.now();
      } catch (e) {
        error = e.message;
      } finally {
        busy = false;
        progress = '';
      }
    }
    return { tick, state };
  }

  global.RadarLib = { ms, pick, analyze, update, createRunner };
})(window);
