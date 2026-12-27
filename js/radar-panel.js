/* ================================================================
 * OKX Futures Lab — Radar ML UI Controller (Pure Client-Side)
 * Fetches live 15m / 1H / 4H candles straight from OKX Public API.
 * Saves observations per browser locally via Storage (localStorage).
 * ================================================================ */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'radar_observations_v1';
  const $ = id => document.getElementById(id);
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const R = global.RadarLib;
  const frames = Object.keys(R.ms);

  const client = R.createRunner({
    ids: () => global.Engine?.getState().availableInstruments || [],
    enabled: () => {
      const st = global.Engine?.getState();
      return !!st && !st.paused && st.availableInstruments.length > 0;
    },
    read: () => global.Storage.getLocal(STORAGE_KEY, null),
    write: book => global.Storage.setLocal(STORAGE_KEY, book),
    load: async (id, tf) => {
      const bars = await global.OkxApi.getLiveCandles(id, tf, 300);
      const sig = (global.Engine?.getState().signals || []).find(s => s.id === id);
      return { bars, q: sig?.quote || null };
    },
  });

  let chosen = 'BTC-USDT-SWAP';
  let focus = '15m';
  let active = false;
  let nextRun = 0;

  const dir = x => (x === 1 ? '↗ wzrost' : x === -1 ? '↘ spadek' : '→ bok');
  const color = x => (x === 1 ? 'good' : x === -1 ? 'bad' : 'muted');
  const pc = v => (v * 100).toFixed(1) + '%';
  const timeFmt = t => new Date(t).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const valid = r => r && !r.error && r.end <= Date.now() && r.end + R.ms[r.tf] > Date.now();
  const coin = id => esc(String(id).split('-')[0]);
  const score = r => r.brier < Math.min(0.25, r.base) && r.hits > r.emaHits;

  function paint() {
    if (!$('radar') || !$('radar').classList.contains('active')) return;
    const st = client.state();
    const { book, ids, progress, error, busy } = st;
    const paused = !!global.Engine?.getState().paused;
    const row = (id, tf) => book[id + '|' + tf];
    const volume = id => row(id, '15m')?.volume || 0;
    const ranked = ids.slice().sort((a, b) => volume(b) - volume(a));
    const ready = ids.flatMap(id => frames.map(tf => row(id, tf))).filter(valid);
    const changed = ready.filter(x => x.age === 1);

    $('rdStatus').textContent = `Przeglądarka (OKX live) · ${paused ? 'pauza' : (error || progress || (busy ? 'skanowanie…' : 'oczekiwanie na zamknięcie świecy'))}`;
    $('rdInfo').textContent = ids.length
      ? `${ready.length} / ${ids.length * 3} aktualnych prognoz · ${changed.length} zmian trendu · ${ready.filter(score).length} lepszych od punktów odniesienia`
      : 'Ładowanie listy rynków z OKX…';

    const group = $('rdFilter').value;
    $('rdBody').innerHTML = ranked.map((id, i) => {
      const r = row(id, focus);
      const tier = volume(id) ? ['Duży', 'Średni', 'Mały'][Math.floor(i / 6)] : '—';
      if (group === 'changes' && !frames.some(tf => valid(row(id, tf)) && row(id, tf).age === 1)) return '';
      if (group === 'better' && (!valid(r) || !score(r))) return '';
      if (group === 'aligned' && !frames.every(tf => valid(row(id, tf)) && r?.trend && row(id, tf).trend === r.trend)) return '';
      return `<tr class="${id === chosen ? 'selected-row' : ''}">
        <td><button type="button" class="secondary" data-coin="${esc(id)}">${coin(id)}</button></td>
        <td>${tier} <small>${volume(id) ? (volume(id) / 1e6).toFixed(1) + ' mln' : '—'}</small></td>
        ${frames.map(tf => {
          const a = row(id, tf);
          if (!valid(a)) return `<td class="muted">${esc(a?.error || (a ? 'Nieaktualne' : '…'))}</td>`;
          return `<td><button type="button" data-coin="${esc(id)}" data-frame="${tf}" class="rdCell ${color(a.trend)}">${dir(a.trend)}${a.age === 1 ? ' ✦' : ''}<small>↑ ${pc(a.p)}</small></button></td>`;
        }).join('')}
        ${valid(r)
          ? `<td>${r.hits}% / ${r.emaHits}%</td><td class="${score(r) ? 'good' : 'muted'}">${score(r) ? 'Lepszy w próbie' : 'Brak przewagi'}</td>`
          : '<td colspan="2">—</td>'}
      </tr>`;
    }).join('') || `<tr><td colspan="7" class="empty">${ids.length ? 'Brak pasujących wyników' : 'Czekam na połączenie z OKX…'}</td></tr>`;

    const r = row(chosen, focus);
    $('rdName').textContent = `${chosen.split('-')[0]} · ${focus}`;
    const box = $('rdDetail');
    if (!valid(r)) {
      box.innerHTML = `<p class="muted">${esc(r?.error || 'Czekam na aktualne świece OKX dla tej pary (skan trwa w tle co kilka sekund).')}</p>`;
      return;
    }
    const log = r.log || [];
    const wins = log.filter(([, p, y]) => (p >= 0.5) === !!y).length;
    const data = r.trace;
    const lo = Math.min(...data.map(x => x[1]));
    const hi = Math.max(...data.map(x => x[1]));
    const pts = data.map((x, i) => [10 + (i * 780) / Math.max(1, data.length - 1), 108 - (95 * (x[1] - lo)) / (hi - lo || 1)]);
    const dots = pts.map(([x, y], i) => (i && data[i][3] !== data[i - 1][3]
      ? `<circle cx="${x}" cy="${y}" r="4.5" fill="${data[i][3] > 0 ? '#4de2aa' : data[i][3] < 0 ? '#ff6e82' : '#f4c96b'}"><title>${timeFmt(data[i][0] + R.ms[focus])} · ${dir(data[i][3])} · ${data[i][1]}</title></circle>`
      : '')).join('');

    box.innerHTML = `<div class="rdGrid">
      <div>
        <div class="panelhead"><b>${r.c} USDT · ${dir(r.trend)} od ${r.age} świec</b><span>ATR ${r.atr.toFixed(2)}%</span></div>
        <svg viewBox="0 0 800 120" role="img" aria-label="Cena i zmiany trendu"><polyline points="${pts.join(' ')}" fill="none" stroke="#7ab3ff" stroke-width="2.5"/>${dots}</svg>
        <div class="panelhead muted tiny"><span>${timeFmt(data[0][0] + R.ms[focus])}</span><span>min ${lo} · maks ${hi}</span><span>${timeFmt(r.end)}</span></div>
      </div>
      <div>
        <b>Wzrost ${pc(r.p)} · spadek lub bez zmian ${pc(1 - r.p)}</b>
        <p class="muted tiny">Do ${timeFmt(r.end + R.ms[focus])} · największy wpływ: ${r.factors.map(f => `${f.value > 0 ? '↑ ' : '↓ '}${esc(f.name)}`).join(', ')}</p>
        <p class="muted tiny">Błąd Briera <b>${r.brier.toFixed(4)}</b> · baza ${r.base.toFixed(4)} (mniej = lepiej)</p>
        <p class="muted tiny">Po publikacji: ${log.length ? `${wins} / ${log.length} trafień` : 'czekam na kolejne zamknięcie świecy'}</p>
      </div>
    </div>`;
  }

  function tick() {
    if (!active) return;
    if (Date.now() >= nextRun && !client.state().busy) {
      nextRun = Date.now() + 18000;
      client.tick().then(paint).catch(() => {});
    }
    paint();
  }

  function activate() {
    active = true;
    tick();
  }

  function bind() {
    $('rdBody')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-coin]');
      if (!btn) return;
      chosen = btn.dataset.coin;
      focus = btn.dataset.frame || focus;
      $('rdFrame').value = focus;
      paint();
    });
    $('rdInspect')?.addEventListener('click', () => {
      if (typeof global.openCoinFromRadar === 'function') global.openCoinFromRadar(chosen, focus);
    });
    $('rdFrame')?.addEventListener('change', e => { focus = e.target.value; paint(); });
    $('rdFilter')?.addEventListener('change', paint);
    $('rdRefreshBtn')?.addEventListener('click', () => { nextRun = 0; tick(); });
    setInterval(tick, 2500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  global.RadarUI = { activate, paint };
})(window);
