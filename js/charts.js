/* ================================================================
 * OKX Futures Lab — Upgraded Unified Interactive Chart Engine
 * Features on EVERY chart:
 *  - Zoom in/out (+ / −, mouse wheel centered on cursor, pinch, presets)
 *  - Drag / Touch pan + range slider + Start/Prev/Next/End
 *  - Instant toggle: Classic candles <-> Heikin Ashi (always real HA!)
 *  - Crosshair (vertical + horizontal) with live price & time badges
 *  - Exact crossover ring markers (Fast×Slow / MACD / Supertrend flip)
 *  - Live spread readout ("Do przecięcia: X.XXX%") on hover
 *  - Non-overlapping B / S / ⇄ trade markers + dashed PnL lines
 * ================================================================ */
(function (global) {
  'use strict';

  const fmtNum = (x, n = 2) => (Number.isFinite(x) ? x.toLocaleString('pl-PL', { minimumFractionDigits: n, maximumFractionDigits: n }) : '—');
  const fmtPrice = x => (Number.isFinite(x) ? x.toLocaleString('en-US', { maximumSignificantDigits: 7, useGrouping: false }) : '—');
  const fmtUsd = x => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${fmtNum(x)} USD` : '—');
  const fmtTime = x => (x ? new Date(x).toLocaleTimeString('pl-PL', { hour12: false }) : '—');
  const fmtDt = x => (x ? new Date(x).toLocaleString('pl-PL') : '—');

  function setupCanvas(canvas, defaultH = 440) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width) || 960);
    const h = Math.max(200, Math.round(rect.height) || defaultH);
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function barIndex(times, t) {
    if (!times.length || !Number.isFinite(t)) return -1;
    let lo = 0, hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, Math.min(times.length - 1, lo - 1));
  }

  function formatBackBars(priceBars) {
    if (!Array.isArray(priceBars) || !priceBars.length) return [];
    const base = priceBars.map(z => ({
      ts: z[0], o: z[1], h: z[2], l: z[3], c: z[4],
      fast: z[5], slow: z[6], st: z[7], stDir: z[8],
      haO: z[9], haH: z[10], haL: z[11], haC: z[12],
      vwap: z[13],
      crossDir: z[14] || 0,
    }));
    // Guarantee real Heikin Ashi even for older saved records where haO==o
    const looksRaw = base.length > 5 && base.slice(1, 6).every(b => Math.abs((b.haO ?? b.o) - b.o) < 1e-12 && Math.abs((b.haC ?? b.c) - b.c) < 1e-12);
    if (looksRaw && global.Strategy?.heikinAshi) {
      const ha = global.Strategy.heikinAshi(base);
      for (let i = 0; i < base.length; i++) {
        base[i].haO = ha[i].o;
        base[i].haH = ha[i].h;
        base[i].haL = ha[i].l;
        base[i].haC = ha[i].c;
      }
    }
    return base;
  }

  function drawBadge(ctx, x, y, text, color, filled, maxRight = Infinity) {
    ctx.save();
    ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
    const padX = 5;
    const tw = ctx.measureText(text).width + padX * 2;
    const th = 16;
    const rx = Math.max(4, Math.min(maxRight - tw - 2, x - tw / 2));
    const ry = y - th / 2;
    ctx.fillStyle = filled ? color : '#0a111a';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(rx, ry, tw, th, 4);
    else ctx.rect(rx, ry, tw, th);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = filled ? '#061410' : color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + tw / 2, ry + th / 2 + 0.5);
    ctx.restore();
  }

  /**
   * Draws a full interactive chart with optional crosshair coordinates (crossX, crossY).
   */
  function drawCandleChart(canvas, opts) {
    if (!canvas) return;
    const {
      bars = [], trades = [], openPos = null,
      candleType = 'normal', model = 'ema',
      viewStart = 0, viewSize = 120,
      showVwap = false, showCrossMarks = true,
      focusCrossTs = null, intervalMs = 60000,
      crossX = null, crossY = null,
      hoverEl = null,
    } = opts;

    const { ctx, w, h } = setupCanvas(canvas, 440);
    ctx.fillStyle = '#0a111a';
    ctx.fillRect(0, 0, w, h);

    if (!bars || !bars.length) {
      ctx.fillStyle = '#7c8fa6';
      ctx.font = '14px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Brak świec do wyświetlenia — poczekaj na dane OKX', w / 2, h / 2);
      return;
    }

    const len = Math.max(1, Math.min(viewSize, bars.length));
    const start = Math.max(0, Math.min(bars.length - len, Math.round(viewStart)));
    const slice = bars.slice(start, start + len);
    const isMACD = model === 'macd';
    const L = 12, R = w - 86, T = 26, B = isMACD ? h - 114 : h - 30;
    const macdTop = h - 98, macdBot = h - 28;
    const step = (R - L) / slice.length;
    const xAt = i => L + (i + 0.5) * step;

    const isHA = candleType === 'ha';
    const getO = b => (isHA && Number.isFinite(b.haO) ? b.haO : b.o);
    const getH = b => (isHA && Number.isFinite(b.haH) ? b.haH : b.h);
    const getL = b => (isHA && Number.isFinite(b.haL) ? b.haL : b.l);
    const getC = b => (isHA && Number.isFinite(b.haC) ? b.haC : b.c);

    let min = Infinity, max = -Infinity;
    for (const b of slice) {
      min = Math.min(min, getL(b));
      max = Math.max(max, getH(b));
      if (model === 'ha_st' && Number.isFinite(b.st)) { min = Math.min(min, b.st); max = Math.max(max, b.st); }
      else if (model !== 'macd') {
        if (Number.isFinite(b.fast)) { min = Math.min(min, b.fast); max = Math.max(max, b.fast); }
        if (Number.isFinite(b.slow)) { min = Math.min(min, b.slow); max = Math.max(max, b.slow); }
      }
      if ((model === 'ema_vwap' || showVwap) && Number.isFinite(b.vwap)) {
        const dRef = (b.h - b.l) * 3;
        if (b.vwap >= b.l - dRef && b.vwap <= b.h + dRef) {
          min = Math.min(min, b.vwap);
          max = Math.max(max, b.vwap);
        }
      }
    }
    if (openPos && Number.isFinite(openPos.entry)) {
      min = Math.min(min, openPos.entry);
      max = Math.max(max, openPos.entry);
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    const pad = Math.max((max - min) * 0.13, max * 0.00025);
    min -= pad; max += pad;
    const yAt = v => B - ((v - min) / (max - min)) * (B - T);
    const priceAtY = y => min + ((B - y) / Math.max(1, B - T)) * (max - min);

    // Subtle horizontal grid & price axis
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    for (let i = 0; i <= 5; i++) {
      const val = min + ((max - min) * i) / 5;
      const yy = yAt(val);
      ctx.strokeStyle = '#172333';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(R, yy); ctx.stroke();
      ctx.fillStyle = '#7e93ab';
      ctx.fillText(fmtPrice(val), R + 7, yy + 4);
    }

    // Subtle vertical grid lines
    const tickStep = Math.max(1, Math.floor(slice.length / 7));
    for (let i = 0; i < slice.length; i += tickStep) {
      const xx = xAt(i);
      ctx.strokeStyle = '#131d2b';
      ctx.beginPath(); ctx.moveTo(xx, T); ctx.lineTo(xx, B); ctx.stroke();
    }

    // Mode badge in top-left corner of chart
    ctx.fillStyle = isHA ? '#f4c96b22' : '#4de2aa18';
    ctx.strokeStyle = isHA ? '#f4c96b88' : '#4de2aa55';
    ctx.lineWidth = 1;
    const badgeTxt = isHA ? 'HEIKIN ASHI' : 'ŚWIECE KLASYCZNE';
    ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
    const bw = ctx.measureText(badgeTxt).width + 14;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(L + 4, 6, bw, 16, 4);
    else ctx.rect(L + 4, 6, bw, 16);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = isHA ? '#f4c96b' : '#7aecc2';
    ctx.textAlign = 'left';
    ctx.fillText(badgeTxt, L + 11, 17);

    // Candles
    const bodyW = Math.max(1.2, Math.min(18, step * 0.66));
    for (let i = 0; i < slice.length; i++) {
      const b = slice[i];
      const o = getO(b), hi = getH(b), lo = getL(b), c = getC(b);
      const up = c >= o;
      const xx = xAt(i);
      ctx.strokeStyle = up ? '#4de2aa' : '#ff6e82';
      ctx.fillStyle = up ? '#4de2aa' : '#ff6e82';
      ctx.lineWidth = step > 10 ? 1.4 : 1;
      ctx.beginPath(); ctx.moveTo(xx, yAt(hi)); ctx.lineTo(xx, yAt(lo)); ctx.stroke();
      const y1 = yAt(Math.max(o, c)), y2 = yAt(Math.min(o, c));
      ctx.fillRect(xx - bodyW / 2, y1, bodyW, Math.max(1.2, y2 - y1));
    }

    // Indicator overlays
    if (model === 'ha_st') {
      ctx.lineWidth = 2.2;
      for (let i = 1; i < slice.length; i++) {
        const p = slice[i - 1], cur = slice[i];
        if (!Number.isFinite(p.st) || !Number.isFinite(cur.st)) continue;
        if (p.stDir === cur.stDir) {
          ctx.strokeStyle = cur.stDir === 1 ? '#4de2aa' : '#ff6e82';
          ctx.beginPath();
          ctx.moveTo(xAt(i - 1), yAt(p.st));
          ctx.lineTo(xAt(i), yAt(cur.st));
          ctx.stroke();
        } else if (showCrossMarks) {
          // Draw bright Supertrend flip ring!
          const flipCol = cur.stDir === 1 ? '#4de2aa' : '#ff6e82';
          const fy = yAt(cur.st);
          ctx.save();
          ctx.beginPath();
          ctx.arc(xAt(i), fy, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = '#0a111a';
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = flipCol;
          ctx.stroke();
          ctx.restore();
        }
      }
    } else if (model !== 'macd') {
      const drawLine = (key, color, width = 1.9) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < slice.length; i++) {
          const v = slice[i][key];
          if (!Number.isFinite(v)) continue;
          if (!started) { ctx.moveTo(xAt(i), yAt(v)); started = true; }
          else ctx.lineTo(xAt(i), yAt(v));
        }
        ctx.stroke();
      };
      drawLine('fast', '#4de2aa', 2.0);
      drawLine('slow', '#ff6e82', 2.0);

      // Draw exact interpolated crossover rings so user clearly sees WHERE lines cross!
      if (showCrossMarks) {
        for (let i = 1; i < slice.length; i++) {
          const f0 = slice[i - 1].fast, s0 = slice[i - 1].slow;
          const f1 = slice[i].fast, s1 = slice[i].slow;
          if (![f0, s0, f1, s1].every(Number.isFinite)) continue;
          const d0 = f0 - s0, d1 = f1 - s1;
          const bull = d0 <= 0 && d1 > 0;
          const bear = d0 >= 0 && d1 < 0;
          if (bull || bear) {
            const frac = (Math.abs(d0) + Math.abs(d1)) > 0 ? Math.abs(d0) / (Math.abs(d0) + Math.abs(d1)) : 0.5;
            const cx = xAt(i - 1) + frac * step;
            const cy = yAt(s0 + frac * (s1 - s0));
            const col = bull ? '#4de2aa' : '#ff6e82';
            const isFocus = focusCrossTs !== null && Math.abs((slice[i].ts + intervalMs) - focusCrossTs) < intervalMs / 2;
            ctx.save();
            if (isFocus) {
              ctx.strokeStyle = '#f4c96b99';
              ctx.lineWidth = 1.5;
              ctx.setLineDash([4, 4]);
              ctx.beginPath(); ctx.moveTo(xAt(i), T); ctx.lineTo(xAt(i), B); ctx.stroke();
              ctx.setLineDash([]);
              ctx.beginPath();
              ctx.arc(cx, cy, 13, 0, Math.PI * 2);
              ctx.strokeStyle = '#f4c96b';
              ctx.lineWidth = 2;
              ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(cx, cy, 8, 0, Math.PI * 2);
            ctx.fillStyle = bull ? '#4de2aa28' : '#ff6e8228';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
            ctx.fillStyle = '#0a111a';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = col;
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    // VWAP dashed line
    if (model === 'ema_vwap' || showVwap) {
      ctx.strokeStyle = '#f4c96b';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < slice.length; i++) {
        const v = slice[i].vwap;
        if (!Number.isFinite(v) || v < min || v > max) { started = false; continue; }
        if (!started) { ctx.moveTo(xAt(i), yAt(v)); started = true; }
        else ctx.lineTo(xAt(i), yAt(v));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Latest price horizontal reference line
    const lastBar = slice[slice.length - 1];
    if (lastBar) {
      const ly = yAt(getC(lastBar));
      ctx.strokeStyle = '#7ab3ff55';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(L, ly); ctx.lineTo(R, ly); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Open position horizontal entry line
    if (openPos && Number.isFinite(openPos.entry)) {
      const yy = yAt(openPos.entry);
      const col = openPos.side === 'LONG' ? '#4de2aa' : '#ff6e82';
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(R, yy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = col;
      ctx.fillRect(R + 2, yy - 9, 80, 18);
      ctx.fillStyle = '#061410';
      ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${openPos.side} ${fmtPrice(openPos.entry).slice(0, 7)}`, R + 5, yy + 3);
    }

    // Non-overlapping trade markers
    const allTimes = bars.map(b => b.ts);
    const eventsByBar = new Map();
    const pushEvt = (idx, evt) => {
      if (idx < start || idx >= start + len) return;
      const localIdx = idx - start;
      if (!eventsByBar.has(localIdx)) eventsByBar.set(localIdx, []);
      eventsByBar.get(localIdx).push(evt);
    };

    for (const t of trades) {
      const iOpen = barIndex(allTimes, t.time);
      const iClose = Number.isFinite(t.exitTime) ? barIndex(allTimes, t.exitTime) : -1;
      if (iOpen >= start && iOpen < start + len && iClose >= start && iClose < start + len && iClose !== iOpen) {
        ctx.strokeStyle = (t.pnl ?? 0) >= 0 ? '#4de2aa88' : '#ff6e8288';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(xAt(iOpen - start), yAt(t.entry));
        ctx.lineTo(xAt(iClose - start), yAt(t.exit));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      pushEvt(iOpen, { kind: 'OPEN', side: t.side, price: t.entry, ts: t.time, pnl: null });
      if (iClose >= 0 && Number.isFinite(t.exit)) {
        pushEvt(iClose, { kind: 'CLOSE', side: t.side, price: t.exit, ts: t.exitTime, pnl: t.pnl, reason: t.reason });
      }
    }

    for (const [li, list] of eventsByBar.entries()) {
      const b = slice[li];
      const xx = xAt(li);
      const openEvt = list.find(e => e.kind === 'OPEN');
      const closeEvt = list.find(e => e.kind === 'CLOSE');
      const isFlip = openEvt && closeEvt && openEvt.side !== closeEvt.side;

      if (isFlip) {
        const isLong = openEvt.side === 'LONG';
        const col = isLong ? '#4de2aa' : '#ff6e82';
        const cy = isLong ? Math.min(B - 14, yAt(getL(b)) + 20) : Math.max(T + 14, yAt(getH(b)) - 20);
        drawBadge(ctx, xx, cy, `⇄ ${openEvt.side}`, col, true, R);
      } else {
        let topOff = 18, botOff = 18;
        for (const e of list) {
          const isBull = (e.kind === 'OPEN' && e.side === 'LONG') || (e.kind === 'CLOSE' && e.side === 'SHORT');
          const col = isBull ? '#4de2aa' : '#ff6e82';
          if (isBull) {
            const cy = Math.min(B - 10, yAt(getL(b)) + botOff);
            drawBadge(ctx, xx, cy, e.kind === 'OPEN' ? `B ${e.side}` : 'B ZAMKNIJ', col, e.kind === 'OPEN', R);
            botOff += 19;
          } else {
            const cy = Math.max(T + 10, yAt(getH(b)) - topOff);
            drawBadge(ctx, xx, cy, e.kind === 'OPEN' ? `S ${e.side}` : 'S ZAMKNIJ', col, e.kind === 'OPEN', R);
            topOff += 19;
          }
        }
      }
    }

    // MACD sub-panel
    if (isMACD) {
      let mMax = 0;
      for (const b of slice) {
        if (Number.isFinite(b.fast)) mMax = Math.max(mMax, Math.abs(b.fast));
        if (Number.isFinite(b.slow)) mMax = Math.max(mMax, Math.abs(b.slow));
        if (Number.isFinite(b.fast) && Number.isFinite(b.slow)) mMax = Math.max(mMax, Math.abs(b.fast - b.slow));
      }
      if (mMax === 0) mMax = 1;
      const my = v => macdBot - ((v + mMax) / (2 * mMax)) * (macdBot - macdTop);
      const y0 = my(0);
      ctx.strokeStyle = '#1f2e42';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L, macdTop - 8); ctx.lineTo(R, macdTop - 8); ctx.stroke();
      ctx.strokeStyle = '#33465e';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(L, y0); ctx.lineTo(R, y0); ctx.stroke();
      ctx.setLineDash([]);
      const hw = Math.max(1, bodyW * 0.72);
      for (let i = 0; i < slice.length; i++) {
        const b = slice[i];
        if (!Number.isFinite(b.fast) || !Number.isFinite(b.slow)) continue;
        const hist = b.fast - b.slow;
        ctx.fillStyle = hist >= 0 ? '#4de2aa66' : '#ff6e8266';
        const yh = my(hist);
        ctx.fillRect(xAt(i) - hw / 2, Math.min(y0, yh), hw, Math.max(1, Math.abs(yh - y0)));
      }
      const drawMacdLine = (key, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < slice.length; i++) {
          const v = slice[i][key];
          if (!Number.isFinite(v)) continue;
          if (!started) { ctx.moveTo(xAt(i), my(v)); started = true; }
          else ctx.lineTo(xAt(i), my(v));
        }
        ctx.stroke();
      };
      drawMacdLine('fast', '#4de2aa');
      drawMacdLine('slow', '#ff6e82');

      // Crossover dots in MACD panel
      if (showCrossMarks) {
        for (let i = 1; i < slice.length; i++) {
          const f0 = slice[i - 1].fast, s0 = slice[i - 1].slow;
          const f1 = slice[i].fast, s1 = slice[i].slow;
          if (![f0, s0, f1, s1].every(Number.isFinite)) continue;
          const d0 = f0 - s0, d1 = f1 - s1;
          if ((d0 <= 0 && d1 > 0) || (d0 >= 0 && d1 < 0)) {
            const bull = d1 > 0;
            ctx.beginPath();
            ctx.arc(xAt(i), my(f1), 4, 0, Math.PI * 2);
            ctx.fillStyle = '#0a111a'; ctx.fill();
            ctx.lineWidth = 2; ctx.strokeStyle = bull ? '#4de2aa' : '#ff6e82'; ctx.stroke();
          }
        }
      }

      ctx.fillStyle = '#7e93ab';
      ctx.font = '10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('MACD', R + 7, macdTop + 8);
      ctx.fillText('0', R + 7, y0 + 3);
    }

    // Time axis
    ctx.fillStyle = '#7e93ab';
    ctx.font = '10px "Segoe UI", system-ui, sans-serif';
    for (let i = 0; i < slice.length; i += tickStep) {
      const d = new Date(slice[i].ts);
      const label = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${fmtTime(slice[i].ts).slice(0, 5)}`;
      const tx = xAt(i);
      const half = ctx.measureText(label).width / 2;
      const clampedX = Math.max(L + half + 2, Math.min(R - half - 2, tx));
      ctx.textAlign = 'center';
      ctx.fillText(label, clampedX, h - 9);
    }

    // Interactive Crosshair (vertical + horizontal + axis tags)
    if (crossX !== null && crossY !== null && crossX >= L && crossX <= R && crossY >= T && crossY <= (isMACD ? macdBot : B)) {
      const idx = Math.max(0, Math.min(slice.length - 1, Math.floor((crossX - L) / step)));
      const snapX = xAt(idx);
      const b = slice[idx];

      ctx.save();
      ctx.strokeStyle = '#90a8c455';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(snapX, T); ctx.lineTo(snapX, isMACD ? macdBot : B); ctx.stroke();
      if (crossY <= B) {
        ctx.beginPath(); ctx.moveTo(L, crossY); ctx.lineTo(R, crossY); ctx.stroke();
      }
      ctx.setLineDash([]);

      // Price tag on right Y-axis
      if (crossY <= B) {
        const hp = priceAtY(crossY);
        ctx.fillStyle = '#253952';
        ctx.fillRect(R + 1, crossY - 9, 82, 18);
        ctx.fillStyle = '#e8eef6';
        ctx.font = 'bold 10px ui-monospace, Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(fmtPrice(hp).slice(0, 10), R + 5, crossY + 3.5);
      }

      // Time tag on bottom axis
      const tLabel = fmtDt(b.ts).slice(0, 16);
      const ttw = ctx.measureText(tLabel).width + 12;
      const tx = Math.max(2, Math.min(w - ttw - 2, snapX - ttw / 2));
      ctx.fillStyle = '#253952';
      ctx.fillRect(tx, h - 22, ttw, 17);
      ctx.fillStyle = '#e8eef6';
      ctx.font = 'bold 10px ui-monospace, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(tLabel, tx + ttw / 2, h - 10);
      ctx.restore();

      if (hoverEl && b) {
        let gapTxt = '';
        if (model === 'ha_st' && Number.isFinite(b.st) && b.c > 0) {
          gapTxt = ` | ΔST: ${fmtNum((Math.abs(b.c - b.st) / b.c) * 100, 3)}%`;
        } else if (Number.isFinite(b.fast) && Number.isFinite(b.slow)) {
          const ref = Math.max(1e-9, Math.abs(b.c || 1));
          gapTxt = ` | Szybka: ${fmtPrice(b.fast)} Wolna: ${fmtPrice(b.slow)} (Δ: ${fmtNum((Math.abs(b.fast - b.slow) / ref) * 100, 3)}%)`;
        }
        const evts = eventsByBar.get(idx) || [];
        const evText = evts.length ? ' | ' + evts.map(v => `${v.kind === 'OPEN' ? 'OTW.' : 'ZAM.'} ${v.side} ${fmtPrice(v.price)}${v.pnl != null ? ` (${fmtUsd(v.pnl)})` : ''}`).join(', ') : '';
        hoverEl.textContent = `${fmtDt(b.ts)} | O ${fmtPrice(getO(b))} H ${fmtPrice(getH(b))} L ${fmtPrice(getL(b))} C ${fmtPrice(getC(b))}${isHA ? ' [HA]' : ''}${gapTxt}${evText}`;
      }
    }
  }

  function drawEquityChart(canvas, curve, startBal) {
    if (!canvas) return;
    const { ctx, w, h } = setupCanvas(canvas, 220);
    ctx.fillStyle = '#0a111a';
    ctx.fillRect(0, 0, w, h);
    if (!curve || curve.length < 2) {
      ctx.fillStyle = '#7c8fa6';
      ctx.font = '13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Brak danych do krzywej kapitału', w / 2, h / 2);
      return;
    }
    const L = 82, R = w - 16, T = 18, B = h - 28;
    const vals = curve.map(c => c.equity);
    let min = Math.min(...vals, startBal), max = Math.max(...vals, startBal);
    const pad = Math.max((max - min) * 0.1, 1);
    min -= pad; max += pad;
    const t0 = curve[0].ts, t1 = curve[curve.length - 1].ts;
    const xAt = t => L + ((t - t0) / Math.max(1, t1 - t0)) * (R - L);
    const yAt = v => B - ((v - min) / (max - min)) * (B - T);

    ctx.font = '10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const v = min + ((max - min) * i) / 4;
      const yy = yAt(v);
      ctx.strokeStyle = '#192636';
      ctx.beginPath(); ctx.moveTo(L, yy); ctx.lineTo(R, yy); ctx.stroke();
      ctx.fillStyle = '#7e93ab';
      ctx.fillText(fmtNum(v, 0), L - 6, yy + 3);
    }
    ctx.strokeStyle = '#475a70';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(L, yAt(startBal)); ctx.lineTo(R, yAt(startBal)); ctx.stroke();
    ctx.setLineDash([]);

    const finalEq = vals[vals.length - 1];
    const lineCol = finalEq >= startBal ? '#4de2aa' : '#ff6e82';
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    curve.forEach((p, i) => (i ? ctx.lineTo(xAt(p.ts), yAt(p.equity)) : ctx.moveTo(xAt(p.ts), yAt(p.equity))));
    ctx.stroke();

    // Subtle area fill
    ctx.lineTo(xAt(t1), B);
    ctx.lineTo(xAt(t0), B);
    ctx.closePath();
    ctx.fillStyle = finalEq >= startBal ? '#4de2aa16' : '#ff6e8216';
    ctx.fill();
  }

  /**
   * Reusable controller binding wheel zoom (cursor-centered!), drag/touch pan,
   * pinch zoom, double-click reset, crosshair hover, and slider sync.
   */
  function attachChartController(canvas, scrollEl, stateProvider, onRedraw) {
    if (!canvas) return () => {};
    let drag = null;
    let pinchDist = null;
    let crossX = null;
    let crossY = null;

    const getMetrics = () => {
      const st = stateProvider();
      const total = st.total || 0;
      const size = Math.max(20, Math.min(total || 20, st.viewSize || 120));
      const start = Math.max(0, Math.min(Math.max(0, total - size), st.viewStart || 0));
      return { total, size, start };
    };

    const setRange = (newStart, newSize, follow = false) => {
      const st = stateProvider();
      const total = st.total || 0;
      const size = Math.max(20, Math.min(Math.max(20, total), Math.round(newSize)));
      const maxStart = Math.max(0, total - size);
      const start = Math.max(0, Math.min(maxStart, Math.round(newStart)));
      st.setView(start, size, follow);
      if (scrollEl) {
        scrollEl.max = String(maxStart);
        scrollEl.value = String(start);
      }
      onRedraw(crossX, crossY);
    };

    const onWheel = e => {
      const { total, size, start } = getMetrics();
      if (total < 25) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - 12) / Math.max(1, rect.width - 98)));
      const anchorIdx = start + frac * size;
      const factor = e.deltaY > 0 ? 1.25 : 0.8;
      const newSize = Math.max(20, Math.min(total, Math.round(size * factor)));
      const newStart = anchorIdx - frac * newSize;
      setRange(newStart, newSize, newStart >= total - newSize - 1);
    };

    const onMouseDown = e => {
      const { start, size } = getMetrics();
      drag = { x: e.clientX, start, size };
    };

    const onMouseMove = e => {
      const rect = canvas.getBoundingClientRect();
      const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      if (drag) {
        const { total, size } = getMetrics();
        const pxPerBar = Math.max(1.5, (rect.width - 98) / Math.max(1, size));
        const shift = Math.round((e.clientX - drag.x) / pxPerBar);
        const ns = drag.start - shift;
        setRange(ns, size, ns >= total - size - 1);
        return;
      }
      if (inside) {
        crossX = e.clientX - rect.left;
        crossY = e.clientY - rect.top;
        onRedraw(crossX, crossY);
      }
    };

    const onMouseLeave = () => {
      crossX = null;
      crossY = null;
      onRedraw(null, null);
    };

    const onMouseUp = () => { drag = null; };

    const onDblClick = () => {
      const { total } = getMetrics();
      const def = Math.min(total, 120);
      setRange(Math.max(0, total - def), def, true);
    };

    // Touch pan + pinch zoom support (tablets/phones!)
    const onTouchStart = e => {
      if (e.touches.length === 1) {
        const { start, size } = getMetrics();
        drag = { x: e.touches[0].clientX, start, size };
      } else if (e.touches.length === 2) {
        drag = null;
        pinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    };
    const onTouchMove = e => {
      const rect = canvas.getBoundingClientRect();
      if (e.touches.length === 1 && drag) {
        e.preventDefault();
        const { total, size } = getMetrics();
        const pxPerBar = Math.max(1.5, (rect.width - 98) / Math.max(1, size));
        const shift = Math.round((e.touches[0].clientX - drag.x) / pxPerBar);
        const ns = drag.start - shift;
        setRange(ns, size, ns >= total - size - 1);
      } else if (e.touches.length === 2 && pinchDist) {
        e.preventDefault();
        const d = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const { total, size, start } = getMetrics();
        const factor = pinchDist / Math.max(10, d);
        pinchDist = d;
        const newSize = Math.max(20, Math.min(total, Math.round(size * factor)));
        const center = start + size / 2;
        setRange(center - newSize / 2, newSize, false);
      }
    };
    const onTouchEnd = () => { drag = null; pinchDist = null; };

    const onScroll = () => {
      const { total, size } = getMetrics();
      const ns = Number(scrollEl.value) || 0;
      setRange(ns, size, ns >= total - size - 1);
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('dblclick', onDblClick);
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    if (scrollEl) scrollEl.addEventListener('input', onScroll);

    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('mouseleave', onMouseLeave);
      canvas.removeEventListener('dblclick', onDblClick);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (scrollEl) scrollEl.removeEventListener('input', onScroll);
    };
  }

  /**
   * Draws stacked indicator sub-panels (ATR 14, CVD 1m, ADX 14) synced to the visible candle slice.
   */
  function drawMiniPanels(canvas, slice, panels = [], panelH = 110) {
    if (!canvas) return;
    if (!panels.length || !slice || !slice.length) {
      canvas.hidden = true;
      return;
    }
    canvas.hidden = false;
    const totalH = panels.length * panelH;
    canvas.style.height = totalH + 'px';
    const { ctx, w } = setupCanvas(canvas, totalH);
    ctx.fillStyle = '#0a111a';
    ctx.fillRect(0, 0, w, totalH);

    const L = 12, R = w - 86;
    const step = (R - L) / Math.max(1, slice.length);

    panels.forEach((p, idx) => {
      const top = idx * panelH;
      const bot = (idx + 1) * panelH;
      const vals = slice.map(b => p.get(b));
      const finiteVals = vals.filter(Number.isFinite);

      // Divider
      ctx.strokeStyle = '#1f2d40';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(w, top); ctx.stroke();

      ctx.fillStyle = p.color;
      ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'left';
      const lastV = finiteVals.length ? finiteVals[finiteVals.length - 1] : null;
      ctx.fillText(`${p.label}${lastV !== null ? ' · ' + fmtNum(lastV, p.decimals ?? 4) : ' · brak danych w tym zakresie'}`, L, top + 15);

      if (!finiteVals.length) return;
      let lo = Math.min(...finiteVals), hi = Math.max(...finiteVals);
      if (lo === hi) { lo -= 1; hi += 1; }
      const yAt = v => (bot - 10) - ((v - lo) / (hi - lo)) * (panelH - 34);

      // Horizontal reference (min/max)
      ctx.fillStyle = '#6f859e';
      ctx.font = '10px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(fmtNum(hi, p.decimals ?? 2), R + 7, top + 28);
      ctx.fillText(fmtNum(lo, p.decimals ?? 2), R + 7, bot - 8);

      // Zero line for CVD or ADX=22 guide
      if (p.refLine != null && p.refLine >= lo && p.refLine <= hi) {
        const ry = yAt(p.refLine);
        ctx.strokeStyle = '#475a70';
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(L, ry); ctx.lineTo(R, ry); ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < vals.length; i++) {
        const v = vals[i];
        if (!Number.isFinite(v)) { started = false; continue; }
        const xx = L + (i + 0.5) * step;
        const yy = yAt(v);
        if (!started) { ctx.moveTo(xx, yy); started = true; }
        else ctx.lineTo(xx, yy);
      }
      ctx.stroke();
    });
  }

  global.Charts = {
    barIndex,
    formatBackBars,
    drawCandleChart,
    drawEquityChart,
    drawMiniPanels,
    attachChartController,
  };
})(window);
