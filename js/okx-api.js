/* ================================================================
 * OKX Futures Lab — Direct Browser Public REST API Client
 * Fetches live tickers, instruments & historical candles straight
 * from OKX Public API v5 (no backend, no API keys, CORS-enabled).
 * ================================================================ */
(function (global) {
  'use strict';

  const HOSTS = ['https://www.okx.com', 'https://openapi.okx.com'];
  let activeHostIdx = 0;
  let lastReqAt = 0;
  const liveCandleCache = new Map();

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const N = x => Number(x);
  const pos = x => Number.isFinite(x) && x > 0;

  async function apiGet(path, params = {}, attempt = 0) {
    // Gentle throttle to stay safely inside OKX public rate limits
    const now = Date.now();
    const wait = Math.max(0, lastReqAt + 95 - now);
    if (wait > 0) await sleep(wait);
    lastReqAt = Date.now();

    const host = HOSTS[activeHostIdx];
    const qs = new URLSearchParams(params).toString();
    const url = `${host}${path}${qs ? '?' + qs : ''}`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    try {
      const res = await fetch(url, { method: 'GET', signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(timer);
      if (res.status === 429 && attempt < 3) {
        await sleep(800 * (attempt + 1));
        return apiGet(path, params, attempt + 1);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.code !== '0') throw new Error(json.msg || `OKX code ${json.code}`);
      return json.data || [];
    } catch (err) {
      clearTimeout(timer);
      if (attempt < HOSTS.length - 1) {
        activeHostIdx = (activeHostIdx + 1) % HOSTS.length;
        return apiGet(path, params, attempt + 1);
      }
      throw new Error(`OKX API: ${err.name === 'AbortError' ? 'timeout' : err.message}`);
    }
  }

  function currentHostLabel() {
    return HOSTS[activeHostIdx].replace('https://', '');
  }

  async function discoverInstruments() {
    const found = await apiGet('/api/v5/public/instruments', { instType: 'SWAP' });
    const map = new Map();
    for (const x of found) {
      if (
        x.state === 'live' &&
        x.ctType === 'linear' &&
        ['USDT', 'USDC', 'USD', 'USDG'].includes(x.settleCcy) &&
        pos(N(x.ctVal)) && pos(N(x.lotSz)) && pos(N(x.minSz))
      ) {
        map.set(x.instId, x);
      }
    }
    return map;
  }

  async function fetchTickers(instrumentsMap) {
    const all = await apiGet('/api/v5/market/tickers', { instType: 'SWAP' });
    const out = new Map();
    for (const x of all) {
      const last = N(x.last), bid = N(x.bidPx), ask = N(x.askPx), ts = N(x.ts);
      if (!pos(last) || !pos(bid) || !pos(ask) || ask < bid || !pos(ts)) continue;
      const mid = (bid + ask) / 2;
      const m = instrumentsMap?.get(x.instId);
      out.set(x.instId, {
        id: x.instId,
        last,
        bid,
        ask,
        ts,
        spread: ((ask - bid) / mid) * 10000,
        volume: pos(N(x.volCcy24h)) ? N(x.volCcy24h) * last : 0,
        change: pos(N(x.open24h)) ? ((last / N(x.open24h)) - 1) * 100 : 0,
        settle: m?.settleCcy || 'USDT',
      });
    }
    return out;
  }

  async function getLiveCandles(id, tf, wantLimit = 300) {
    const bar = Strategy.normalizeTimeframe(tf, '1m');
    const ms = Strategy.MS[bar];
    const key = `${id}|${bar}`;
    const old = liveCandleCache.get(key);
    const lastClosedTs = Math.floor(Date.now() / ms) * ms - ms;
    if (old && old.length >= 120 && old[old.length - 1].ts >= lastClosedTs && Date.now() - (old._fetchedAt || 0) < 12000) {
      return old;
    }

    const batch = Strategy.candles(await apiGet('/api/v5/market/candles', { instId: id, bar, limit: 300 }));
    let merged = [...new Map([...(old || []), ...batch].map(x => [x.ts, x])).values()]
      .sort((a, b) => a.ts - b.ts)
      .slice(-Math.max(400, wantLimit));

    if (wantLimit > 300 && merged.length < wantLimit && merged.length > 0) {
      try {
        const older = Strategy.candles(await apiGet('/api/v5/market/history-candles', {
          instId: id, bar, limit: 300, after: String(merged[0].ts),
        }));
        merged = [...new Map([...older, ...merged].map(x => [x.ts, x])).values()]
          .sort((a, b) => a.ts - b.ts)
          .slice(-wantLimit);
      } catch {}
    }
    merged._fetchedAt = Date.now();
    liveCandleCache.set(key, merged);
    return merged;
  }

  async function fetchHistory({ id, tf, startAt, endAt }, onProgress = null) {
    const bar = Strategy.normalizeTimeframe(tf, '5m');
    const ms = Strategy.MS[bar];
    const warmup = Math.max(80 * ms, (bar === '1m' ? 80 : 120) * ms);
    const target = startAt - warmup;
    const expected = Math.max(10, Math.floor((endAt - startAt) / ms));
    const cacheKey = `${id}|${bar}`;

    const rows = new Map();
    try {
      const cached = await Storage.getCandleCache(cacheKey);
      if (cached && Array.isArray(cached.bars)) {
        const isFreshRange = Date.now() - endAt < 3600000;
        if (!isFreshRange || Date.now() - (cached.updated || 0) < 6 * 3600000) {
          for (const x of cached.bars) {
            if (x.ts >= target - 86400000 && x.ts <= endAt + 86400000) rows.set(x.ts, x);
          }
        }
      }
    } catch {}

    const countInWindow = () => {
      let c = 0;
      for (const ts of rows.keys()) if (ts >= startAt && ts + ms <= endAt) c++;
      return c;
    };

    const existingKeys = [...rows.keys()].sort((a, b) => a - b);
    const hasStart = existingKeys.length > 0 && existingKeys[0] <= startAt + ms * 3;
    const hasEnd = existingKeys.length > 0 && existingKeys[existingKeys.length - 1] >= endAt - ms * 3;
    const coverage = countInWindow() / Math.max(1, expected);

    if (!(hasStart && hasEnd && coverage >= 0.92)) {
      let after = endAt;
      const maxPages = Math.min(100, Math.ceil((expected + 150) / 280) + 12);
      let pages = 0;
      while (pages < maxPages) {
        let batch = [];
        try {
          batch = Strategy.candles(await apiGet('/api/v5/market/history-candles', {
            instId: id, bar, limit: 300, after: String(after),
          }));
        } catch (e) {
          if (pages === 0) throw e;
          break;
        }
        if (!batch.length) break;
        for (const b of batch) rows.set(b.ts, b);
        pages++;
        if (onProgress) {
          onProgress({
            received: countInWindow(),
            expected,
            phase: `Pobieranie świec ${id.replace('-USDT-SWAP', '')} (${bar})`,
          });
        }
        const oldest = batch[0].ts;
        if (oldest >= after || oldest <= target) break;
        after = oldest;
      }
      // Save merged bars to IndexedDB cache
      const arr = [...rows.values()].sort((a, b) => a.ts - b.ts);
      Storage.saveCandleCache(cacheKey, arr).catch(() => {});
    } else if (onProgress) {
      onProgress({ received: countInWindow(), expected, phase: 'Wczytano z cache przeglądarki' });
    }

    const all = [...rows.values()]
      .filter(x => x.ts >= target && x.ts + ms <= endAt)
      .sort((a, b) => a.ts - b.ts);
    const selected = all.filter(x => x.ts >= startAt);
    if (selected.length < 15) {
      throw new Error(`Za mało danych historycznych dla ${id} (${bar}): ${selected.length} świec.`);
    }
    const gapCount = selected.slice(1).filter((x, i) => x.ts - selected[i].ts !== ms).length;
    return { bars: all, selected, gapCount };
  }

  // Cumulative Volume Delta (1m) in contracts via public OKX history-trades (CORS-enabled!)
  const cvdCache = new Map();
  let cvdBusy = false;
  async function fetchDelta1m(id, bars) {
    const end = Math.floor(Date.now() / 60000) * 60000;
    const hit = cvdCache.get(id);
    if (hit && hit.end === end) return hit;
    if (cvdBusy) throw new Error('CVD zajęte, spróbuj ponownie za chwilę');
    cvdBusy = true;
    try {
      const data = hit?.values || [];
      const start = Math.max(end - 25 * 60000, ((data.length ? data[data.length - 1][0] : 0) + 60000));
      let query = { instId: id, type: '2', after: String(end), limit: 100 };
      const trades = new Map();
      const seen = new Set();
      for (let i = 0; i < 15; i++) {
        const page = await apiGet('/api/v5/market/history-trades', query);
        if (!page.length) break;
        for (const x of page) {
          if (x.instId !== id || !x.tradeId || !['buy', 'sell'].includes(x.side) || !(Number(x.sz) > 0) || !Number.isFinite(+x.ts)) continue;
          if (seen.has(x.tradeId)) continue;
          seen.add(x.tradeId);
          const t = Math.floor(+x.ts / 60000) * 60000;
          const a = trades.get(t) || [0, 0];
          a[0] += Number(x.sz);
          a[1] += (x.side === 'buy' ? 1 : -1) * Number(x.sz);
          trades.set(t, a);
        }
        if (+page[page.length - 1].ts < start || page.length < 100) break;
        query = { instId: id, type: '1', after: page[page.length - 1].tradeId, limit: 100 };
      }
      const values = data.slice();
      for (const b of bars) {
        if (b.ts < start || b.ts >= end) continue;
        const [vol, d] = trades.get(b.ts) || [0, 0];
        // If volume matches candle closely (or we collected trades in that minute), keep delta
        if (!(vol > 0)) continue;
        if (Number.isFinite(b.v) && b.v > 0 && Math.abs(vol - b.v) > Math.max(1e-6, b.v * 0.05)) continue;
        if (values.length && values[values.length - 1][0] !== b.ts - 60000) values.length = 0;
        values.push([b.ts, d]);
      }
      const result = { end, values: values.slice(-240) };
      if (cvdCache.size > 30) cvdCache.clear();
      if (values.length && values[values.length - 1][0] === end - 60000) cvdCache.set(id, result);
      return result;
    } finally {
      cvdBusy = false;
    }
  }

  global.OkxApi = {
    currentHostLabel,
    discoverInstruments,
    fetchTickers,
    getLiveCandles,
    fetchHistory,
    fetchDelta1m,
  };
})(window);
