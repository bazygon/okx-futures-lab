/* ================================================================
 * OKX Futures Lab — UI Controller (Pure Client-Side SPA)
 * ================================================================ */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (x, n = 2) => (Number.isFinite(x) ? x.toLocaleString('pl-PL', { minimumFractionDigits: n, maximumFractionDigits: n }) : '—');
  const usd = x => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${fmt(x)} USD` : '—');
  const money = x => (Number.isFinite(x) ? `${fmt(x)} USD` : '—');
  const price = x => (Number.isFinite(x) ? x.toLocaleString('en-US', { maximumSignificantDigits: 7, useGrouping: false }) : '—');
  const pct = x => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${fmt(x)}%` : '—');
  const cls = x => (Number(x) >= 0 ? 'good' : 'bad');
  const tm = x => (x ? new Date(x).toLocaleTimeString('pl-PL', { hour12: false }) : '—');
  const dt = x => (x ? new Date(x).toLocaleString('pl-PL') : '—');
  const shortCoin = id => String(id || '').replace(/-USDT-SWAP$/i, '');
  const fullCoin = id => {
    const s = String(id || '').trim().toUpperCase();
    if (!s) return 'BTC-USDT-SWAP';
    return s.includes('-') ? s : s + '-USDT-SWAP';
  };
  const sideBadge = side => {
    const s = String(side || '').toUpperCase();
    const c = s.includes('LONG') ? 'LONG' : s.includes('SHORT') ? 'SHORT' : '';
    return `<span class="badge-side ${c}">${esc(side || 'WAIT')}</span>`;
  };
  const clampPct = v => Math.max(1, Math.min(100, Math.round(Number(v) || 100)));
  const TF_ORDER = Strategy.TF_ORDER;
  const TF_LABEL = Object.fromEntries(Object.entries(Strategy.TIMEFRAMES).map(([k, v]) => [k, v.label]));
  const SLOT_COLORS = ['#4de2aa', '#7ab3ff', '#f4c96b', '#ff6e82', '#c39bff'];

  function toast(msg, ms = 4500) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.add('hidden'), ms);
  }

  function exportCsv(filename, rows, cols) {
    const csv = [cols.join(';'), ...rows.map(r => cols.map(c => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(';'))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = filename;
    a.click();
  }

  // ---------------- App State ----------------
  let activeTab = 'quick';
  let monInitialized = false;
  let monCoins = [];
  let monSplitMode = 'equal';
  let monSlotAllocs = {};

  // Monitor chart state
  let monChartCoin = 'BTC-USDT-SWAP';
  let monChartTf = '1m';
  let monCandles = [];
  let monRawBars = [];
  let monViewSize = 120;
  let monViewStart = 0;
  let monFollowLive = true;
  let monLastFetch = 0;
  let monDeskPreset = '';
  let monDeskSim = null; // { rows, selected, marks, preset }
  let monDeskFocusTs = null;
  let monDeskDeltas = null;
  let monDeskDeltaMsg = '';
  let monDeskCrossList = [];

  // QuickTest state
  let qBestResult = null;
  let qBestTfFilter = 'ALL';
  let qBestViewMode = 'overall';
  let qBestSortKey = 'score';
  let qBestSortDir = 'desc';
  let qSingleBacktest = null;
  let qpStrat = null;
  let qpReport = null, previewSeq = 0, autoPreviewSeq = 0;
  let qpCoin = 'BTC-USDT-SWAP';
  let qpData = null;
  let qpViewSize = 240;
  let qpViewStart = 0;
  let qpCandleType = 'normal';
  let qpTf = '5m';

  // AutoTest state
  let autoData = null;
  let autoHistoryList = [];
  let atpStrat = null;
  let atpData = null;
  let atpViewSize = 240;
  let atpViewStart = 0;
  let atpCandleType = 'normal';
  let atpTf = '5m';

  // Backtest state
  let bDetail = null;
  let bSelectedRun = null;
  let bHistList = [];
  let bViewSize = 240;
  let bViewStart = 0;
  let bCandleType = 'normal';

  // Alerts state
  let audioCtx = null;
  let alertCooldowns = new Map();
  let lastSeenDemoTradeUid = null;

  // ---------------- Navigation ----------------
  function setTab(tab) {
    activeTab = tab;
    if(tab==='backtest') refreshTest();
    document.querySelectorAll('.tab').forEach(el => el.classList.toggle('active', el.id === tab));
    document.querySelectorAll('.nav').forEach(el => el.classList.toggle('active', el.dataset.tab === tab));
    if (tab === 'monitor') {
      fetchMonitorCandles(true);
      drawMonChart();
    } else if (tab === 'quick' && qpData) {
      drawPreviewChart();
    } else if (tab === 'autotest' && atpData) {
      drawAtpChart();
    } else if (tab === 'backtest' && bDetail) {
      drawBackCharts();
    } else if (tab === 'radar' && window.RadarUI) {
      window.RadarUI.activate();
    }
  }
  window.openCoinFromRadar = (id, tf) => {
    monChartCoin = id;
    monChartTf = tf || '15m';
    monDeskPreset = 'ema_9_21';
    monDeskSim = null;
    monDeskFocusTs = null;
    monFollowLive = true;
    if ($('mChartTf')) $('mChartTf').value = monChartTf;
    if ($('mDeskInd')) $('mDeskInd').value = 'ema_9_21';
    if ($('mDeskCvd')) $('mDeskCvd').checked = false;
    if ($('mChartAnyCoin')) $('mChartAnyCoin').value = id;
    renderCoinChips();
    setTab('monitor');
    fetchMonitorCandles(true);
    $('mChartDesk')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  document.querySelectorAll('.nav').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('topProfileBadge').onclick = () => setTab('guide');
  $('btnPause').onclick = () => Engine.setPaused(!Engine.getState().paused);
  $('btnDemoArm').onclick = () => Engine.setDemoArmed(!Engine.getState().demoArmed);

  // ---------------- Guide ("Jak to działa") instant search ----------------
  function filterGuide() {
    const q = ($('guideSearch')?.value || '').trim().toLowerCase();
    let shown = 0;
    let total = 0;
    document.querySelectorAll('#guide .guide-item').forEach(el => {
      total++;
      const match = !q || el.textContent.toLowerCase().includes(q);
      el.classList.toggle('hidden-by-filter', !match);
      if (match) shown++;
    });
    document.querySelectorAll('#guide .guide-section').forEach(sec => {
      const items = sec.querySelectorAll('.guide-item');
      if (!items.length) {
        sec.classList.toggle('hidden', !!q && !sec.textContent.toLowerCase().includes(q));
      } else {
        const anyVisible = sec.querySelectorAll('.guide-item:not(.hidden-by-filter)').length > 0;
        sec.classList.toggle('hidden', !!q && !anyVisible);
      }
    });
    if ($('guideSearchInfo')) {
      $('guideSearchInfo').textContent = q ? `Pasujących opisów: ${shown} / ${total}` : '';
    }
  }
  $('guideSearch')?.addEventListener('input', filterGuide);
  $('guideSearchClear')?.addEventListener('click', () => {
    if ($('guideSearch')) $('guideSearch').value = '';
    filterGuide();
  });

  // ---------------- Local Profile, Export, Import, Reset ----------------
  function updateProfileBadge() {
    const name = (Storage.getLocal('profile_name', '') || '').trim();
    $('topProfileBadge').textContent = `🔒 Dane lokalne: ${name || 'tylko u Ciebie'}`;
    if ($('profileNameInput').value !== name && document.activeElement !== $('profileNameInput')) {
      $('profileNameInput').value = name;
    }
  }
  $('profileNameInput').addEventListener('input', () => {
    Storage.setLocal('profile_name', $('profileNameInput').value.trim().slice(0, 24));
    updateProfileBadge();
  });
  $('btnExportBackup').onclick = async () => {
    try {
      const payload = await Storage.exportAllData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const label = (payload.profileName || 'profil').replace(/[^a-zA-Z0-9_-]/g, '');
      a.download = `okx-futures-lab-backup-${label}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      toast('✓ Zapisano kopię Twoich danych (JSON).');
    } catch (e) {
      toast('Błąd eksportu: ' + e.message, 5000);
    }
  };
  $('btnImportBackup').onclick = () => $('importFileInput').click();
  $('importFileInput').onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      await Storage.importAllData(data);
      Engine.reloadFromStorage();
      monInitialized = false;
      updateProfileBadge();
      await loadSavedHistories();
      render();
      toast('✓ Wczytano kopię danych!');
    } catch (err) {
      toast('Nieprawidłowy plik backupu: ' + err.message, 6000);
    } finally {
      e.target.value = '';
    }
  };
  $('btnClearLocal').onclick = async () => {
    if (!confirm('Usunąć WSZYSTKIE Twoje lokalne dane w tej przeglądarce (saldo Demo, pozycje, historię, backtesty i AutoTesty)?')) return;
    await Storage.clearAllData();
    location.reload();
  };

  // ---------------- Cushion ("Wjazd / Poduszka") UI ----------------
  function syncCushionUI(inputId, infoId, getCap, getLev) {
    const el = $(inputId);
    if (!el) return;
    const pctVal = clampPct(el.value);
    const row = el.closest('.cushion-row');
    row?.querySelectorAll('button[data-pct]').forEach(b => b.classList.toggle('active', Number(b.dataset.pct) === pctVal));
    const cap = Number(getCap()) || 0;
    const lev = Number(getLev()) || 1;
    const margin = cap * (pctVal / 100);
    const cushion = cap - margin;
    const infoEl = $(infoId);
    if (infoEl) {
      infoEl.textContent = cap > 0
        ? `Aktywne: ${money(margin)} (×${lev} = ${money(margin * lev)}) · Rezerwa: ${money(cushion)}`
        : `${pctVal}% wjazd / ${100 - pctVal}% rezerwa`;
    }
  }
  function bindAllCushions() {
    const defs = [
      ['qMarginPct', 'qCushionInfo', () => $('qCap').value, () => $('qLev').value, ['qCap', 'qLev', 'qSizing']],
      ['mMarginPct', 'mCushionInfo', () => $('mCapital').value, () => $('mLev').value, ['mCapital', 'mLev', 'mSizing']],
      ['aMarginPct', 'aCushionInfo', () => $('aCap').value, () => $('aLev').value, ['aCap', 'aLev', 'aSizing']],
      ['bMarginPct', 'bCushionInfo', () => $('bCap').value, () => $('bLev').value, ['bCap', 'bLev', 'bSizing']],
    ];
    for (const [inId, infoId, getCap, getLev, deps] of defs) {
      const el = $(inId);
      if (!el) continue;
      const update = () => {
        syncCushionUI(inId, infoId, getCap, getLev);
        if (inId === 'qMarginPct') updateQuickHint();
        if (inId === 'mMarginPct') renderCapitalSplitPanel();
      };
      el.addEventListener('input', update);
      el.closest('.cushion-row')?.querySelectorAll('button[data-pct]').forEach(b => {
        b.onclick = () => { el.value = b.dataset.pct; update(); };
      });
      for (const d of deps) $(d)?.addEventListener('input', update);
      update();
    }
  }

  // ---------------- Dedicated 5-Slot Capital Split Panel ----------------
  function renderCapitalSplitPanel() {
    const sizing = $('mSizing').value;
    const box = $('mSplitBox');
    if (!box) return;
    box.classList.toggle('hidden', sizing !== 'margin_slot');
    if (sizing !== 'margin_slot') return;

    const maxPos = Math.max(1, Math.min(5, Math.floor(Number($('mMaxPos').value) || 5)));
    const cap = Math.max(1, Number($('mCapital').value) || Engine.getState().account.equity || 40000);
    const activePct = clampPct($('mMarginPct').value) / 100;
    const activeCap = cap * activePct;
    const lev = Number($('mLev').value) || 10;
    const fixedPct = Math.max(1, Math.min(100, Number($('mSlotPctInput').value) || 20));

    $('mSplitModeToggle').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.split === monSplitMode));
    $('mSplitFixedRow').classList.toggle('hidden', monSplitMode !== 'fixed_pct');
    $('mSplitFixedRow').querySelectorAll('button[data-sp]').forEach(b => b.classList.toggle('active', Number(b.dataset.sp) === Math.round(fixedPct)));

    const list = monCoins.length ? monCoins.slice(0, 5) : ['BTC-USDT-SWAP'];
    const shares = list.map(id => {
      if (monSplitMode === 'equal') return 100 / maxPos;
      if (monSplitMode === 'fixed_pct') return fixedPct;
      if (Number.isFinite(Number(monSlotAllocs[id]))) return Math.max(0, Math.min(100, Number(monSlotAllocs[id])));
      return Math.round(100 / list.length);
    });

    $('mSlotCards').innerHTML = list.map((id, i) => {
      const share = shares[i];
      const slotMargin = activeCap * (share / 100);
      const slotNotional = slotMargin * lev;
      const col = SLOT_COLORS[i % SLOT_COLORS.length];
      return `
        <div class="slot-card" style="border-top: 3px solid ${col}">
          <div class="slot-top"><span>${esc(shortCoin(id))}</span><span style="color:${col}">${fmt(share, monSplitMode === 'equal' ? 1 : 0)}%</span></div>
          ${monSplitMode === 'custom'
            ? `<input type="number" min="0" max="100" step="1" class="slot-custom-inp" data-id="${esc(id)}" value="${Math.round(share)}" aria-label="Udział ${esc(shortCoin(id))}">`
            : `<div style="text-align:center;font-weight:700;font-size:15px;padding:4px 0">${fmt(share, 1)}%</div>`}
          <div class="slot-meta">
            Margin: <b style="color:#e8eef6">${money(slotMargin)}</b><br>
            Nominał (${lev}×): ${money(slotNotional)}
          </div>
        </div>`;
    }).join('');

    $('mSlotCards').querySelectorAll('.slot-custom-inp').forEach(inp => {
      inp.oninput = () => {
        monSlotAllocs[inp.dataset.id] = Math.max(0, Math.min(100, Number(inp.value) || 0));
        renderCapitalSplitSummaryOnly(list, activeCap, cap, lev);
      };
    });

    renderCapitalSplitSummaryOnly(list, activeCap, cap, lev);
  }

  function renderCapitalSplitSummaryOnly(list, activeCap, cap, lev) {
    const maxPos = Math.max(1, Math.min(5, Math.floor(Number($('mMaxPos').value) || 5)));
    const fixedPct = Math.max(1, Math.min(100, Number($('mSlotPctInput').value) || 20));
    const shares = list.map(id => {
      if (monSplitMode === 'equal') return 100 / maxPos;
      if (monSplitMode === 'fixed_pct') return fixedPct;
      if (Number.isFinite(Number(monSlotAllocs[id]))) return Math.max(0, Math.min(100, Number(monSlotAllocs[id])));
      return Math.round(100 / list.length);
    });
    const totalShare = shares.reduce((s, v) => s + v, 0);
    const barMax = Math.max(100, totalShare);
    $('mSplitBar').innerHTML = shares.map((s, i) =>
      `<span style="width:${(s / barMax) * 100}%;background:${SLOT_COLORS[i % SLOT_COLORS.length]}" title="${shortCoin(list[i])}: ${fmt(s, 1)}%"></span>`
    ).join('');

    const totalMargin = activeCap * (totalShare / 100);
    const okMsg = totalShare <= 100.1
      ? `<span class="good">✓ Wszystkich ${list.length} pozycji zmieści się jednocześnie!</span>`
      : `<span class="warn">⚠ Suma slotów (${fmt(totalShare, 0)}%) &gt; 100% — po otwarciu pierwszych pozycji zabraknie marginu na kolejne.</span>`;
    const freePct = Math.max(0, 100 - totalShare);
    $('mSplitSummary').innerHTML = `
      <span>Łącznie alokowano: <b>${fmt(totalShare, 1)}%</b> aktywnego kapitału (${money(totalMargin)} z ${money(activeCap)}) · rezerwa dodatkowa: <b>${fmt(freePct, 1)}%</b></span>
      ${okMsg}
    `;
  }

  $('mSplitModeToggle').onclick = e => {
    const mode = e.target.dataset?.split;
    if (!mode) return;
    monSplitMode = mode;
    if (mode === 'custom') {
      const list = monCoins.length ? monCoins.slice(0, 5) : ['BTC-USDT-SWAP'];
      const hasAny = list.some(id => Number.isFinite(Number(monSlotAllocs[id])));
      if (!hasAny) {
        const eq = Math.floor(100 / list.length);
        list.forEach((id, i) => { monSlotAllocs[id] = i === 0 ? 100 - eq * (list.length - 1) : eq; });
      }
    }
    renderCapitalSplitPanel();
  };
  $('mSplitFixedRow').onclick = e => {
    const sp = e.target.dataset?.sp;
    if (!sp) return;
    $('mSlotPctInput').value = sp;
    renderCapitalSplitPanel();
  };
  $('mSlotPctInput').addEventListener('input', renderCapitalSplitPanel);
  for (const id of ['mSizing', 'mMaxPos', 'mCapital', 'mLev']) {
    $(id)?.addEventListener('input', renderCapitalSplitPanel);
  }

  // ---------------- TAB 1: SZYBKI TEST ----------------
  function updateQuickHint() {
    const cap = Number($('qCap').value) || 0;
    const lev = Number($('qLev').value) || 1;
    const mPct = clampPct($('qMarginPct').value);
    const sizing = $('qSizing').value;
    const exit = $('qExit').value;
    const margin = cap * (mPct / 100);
    const cushion = cap - margin;
    const notional = margin * lev;
    let msg = '';
    if (sizing === 'leverage_compound') msg = `<strong>Procent składany (${mPct}/${100 - mPct}):</strong> po każdej transakcji kolejna pozycja = aktualne saldo × ${mPct}% × ${lev}×. Start: <strong>${money(margin)}</strong> (nominał <strong>${money(notional)}</strong>), poduszka <strong>${money(cushion)}</strong>.`;
    else if (sizing === 'leverage_fixed') msg = `<strong>Stała pozycja (${mPct}/${100 - mPct}):</strong> za każdym razem ${money(margin)} × ${lev}× = <strong>${money(notional)}</strong> nominału.`;
    else if (sizing === 'margin_slot') msg = `<strong>Podział na sloty (1/5):</strong> każda pozycja dostaje 20% aktywnego kapitału (${money(margin * 0.2)} margin × ${lev}× = ${money(margin * 0.2 * lev)} nominału), dzięki czemu otworzysz nawet 5 walut naraz.`;
    else msg = `Ryzyko % / SL: wielkość liczona z odległości Stop Lossa.`;
    msg += exit === 'pure'
      ? ' Tryb <strong>Tylko przecięcia</strong>: pozycja odwracana wyłącznie na przeciwnym przecięciu.'
      : ' Uwaga: włączono Stop Loss — może zamknąć pozycję przed przeciwnym przecięciem.';
    $('qHint').innerHTML = msg;
    syncCushionUI('qMarginPct', 'qCushionInfo', () => $('qCap').value, () => $('qLev').value);
  }

  $('qDayChips').onclick = e => {
    const d = e.target.dataset?.days;
    if (!d) return;
    $('qDays').value = d;
    $('qDayChips').querySelectorAll('button').forEach(b => b.classList.toggle('active', b === e.target));
  };
  for (const id of ['qCap', 'qLev', 'qSizing', 'qExit', 'qMarginPct']) $(id).addEventListener('input', updateQuickHint);

  function setQuickBestTfs(list) {
    const set = new Set(list);
    $('qBestTfChecks').querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = set.has(cb.value); });
  }
  $('qTfOnly1m').onclick = () => setQuickBestTfs(['1m']);
  $('qTfShort').onclick = () => setQuickBestTfs(['1m', '5m', '15m']);
  $('qTfLong').onclick = () => setQuickBestTfs(['15m', '1H', '4H']);

  function getQuickPayload() {
    const preset = Strategy.STRATEGY_PRESETS.find(p => p.id === $('qPreset').value) || Strategy.STRATEGY_PRESETS[1];
    return {
      id: fullCoin($('qCoin').value),
      capital: Number($('qCap').value) || 40000,
      days: Number($('qDays').value) || 3,
      timeframe: $('qTf').value,
      leverage: Number($('qLev').value) || 10,
      sizingMode: $('qSizing').value,
      marginPct: clampPct($('qMarginPct').value),
      exitMode: $('qExit').value,
      model: preset.model,
      emaFast: preset.emaFast,
      emaSlow: preset.emaSlow,
      feeBps:5, slippageBps:3,
      stAtr: preset.stAtr || 4,
      stMult: preset.stMult || 1.4,
      macdSignal: preset.macdSignal || 9,
      adxMin: preset.adxMin || 20,
      candleType: preset.candleType || 'normal',
    };
  }

  $('qBtnBest').onclick = async () => {
    try {
      const p = getQuickPayload();
      const tfs = [...$('qBestTfChecks').querySelectorAll('input:checked')].map(cb => cb.value);
      if (!tfs.length) { toast('Zaznacz co najmniej jeden interwał.'); return; }
      $('qBtnBest').disabled = true;
      $('qBtnStop').classList.remove('hidden');
      $('qProgWrap').classList.remove('hidden');
      $('qProgBar').style.width = '2%';
      $('qStatus').textContent = `Startuję test 6 walut × ${tfs.join(', ')} × ${Strategy.STRATEGY_PRESETS.length} strategii…`;
      const out = await Engine.startOptimizer({
        ids: 'BTC, ETH, SOL, XRP, DOGE, ADA',
        timeframes: tfs,
        days: p.days, capital: p.capital, leverage: p.leverage,
        sizingMode: p.sizingMode, marginPct: p.marginPct, exitMode: p.exitMode,
      }, 'quick');
      qBestResult = out;
      $('qProgBar').style.width = '100%';
      $('qStatus').textContent = `✓ Gotowe! Przetestowano ${out.rows.length} kombinacji na świecach OKX.`;
      renderQuickBest();
      await loadSavedHistories();
    } catch (e) {
      toast(e.message, 6000);
      $('qStatus').textContent = 'Błąd: ' + e.message;
    } finally {
      $('qBtnBest').disabled = false;
      $('qBtnStop').classList.add('hidden');
    }
  };
  $('qBtnStop').onclick = () => Engine.stopOptimizer();

  $('qBtnSingle').onclick = async () => {
    try {
      const p = getQuickPayload();
      $('qBtnSingle').disabled = true;
      $('qProgWrap').classList.remove('hidden');
      $('qStatus').textContent = `Testuję ${shortCoin(p.id)} (${p.timeframe})…`;
      const detail = await Engine.runSingleBacktest(p, prog => {
        if (prog?.expected) {
          $('qProgBar').style.width = Math.min(99, (prog.received / prog.expected) * 100) + '%';
          $('qStatus').textContent = `${prog.phase} (${prog.received}/${prog.expected})`;
        }
      });
      qSingleBacktest = detail;
      $('qProgBar').style.width = '100%';
      $('qStatus').textContent = '✓ Test ukończony i zapisany lokalnie!';
      renderQuickSingle();
      await loadSavedHistories();
    } catch (e) {
      toast(e.message, 6000);
      $('qStatus').textContent = 'Błąd: ' + e.message;
    } finally {
      $('qBtnSingle').disabled = false;
    }
  };

  function renderQuickSingle() {
    const r = qSingleBacktest;
    StrategyReport.mount($('qSingleCompare'),r);
    if (!r) return;
    $('qSinglePanel').classList.remove('hidden');
    $('qSingleTitle').textContent = `${shortCoin(r.id)} · ${r.label} (${r.timeframe}) · ${r.leverage}×`;
    $('qSingleMeta').textContent = `${dt(r.from)} – ${dt(r.to)} · ${r.bars} świec · ${r.count} transakcji · maks. nominał ${money(r.maxNotional)}`;
    $('qSingleMetrics').innerHTML = [
      ['Wynik netto (po prowizjach)', usd(r.net), cls(r.net)],
      ['Wynik brutto (przed prowizją)', usd(r.gross), cls(r.gross)],
      ['Prowizje giełdowe', money(r.fees), 'warn'],
      ['Zwrot / Max DD', `${pct(r.returnPct)} / ${fmt(r.maxDrawdown, 1)}%`, cls(r.returnPct)],
    ].map(([l, v, c]) => `<article><span>${l}</span><strong class="${c}">${v}</strong></article>`).join('');
    $('qSingleCompare').textContent = r.compareCompound
      ? `Porównanie z procentem składanym: netto ${usd(r.compareCompound.net)} (${pct(r.compareCompound.returnPct)}).`
      : r.compareFixed ? `Porównanie ze stałą pozycją: netto ${usd(r.compareFixed.net)} (${pct(r.compareFixed.returnPct)}).` : '';
    $('qCopyDemo').onclick = () => applyStrategyToTarget(r, 'demo', { coin: r.id, capital: r.startBalance });
    $('qCopyBack').onclick = () => { setTab('backtest'); loadBackDetail(r.runId); };
  }

  $('qBestViewMode').onclick = e => {
    const mode = e.target.dataset?.mode;
    if (!mode) return;
    qBestViewMode = mode;
    $('qBestViewMode').querySelectorAll('button').forEach(b => b.classList.toggle('active', b === e.target));
    renderQuickBest();
  };
  $('qBestSort').onchange = () => {
    qBestSortKey = $('qBestSort').value;
    qBestSortDir = qBestSortKey === 'avgDD' ? 'asc' : 'desc';
    renderQuickBest();
  };
  $('qBestHead').onclick = e => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const key = th.dataset.sort;
    if (qBestSortKey === key) qBestSortDir = qBestSortDir === 'desc' ? 'asc' : 'desc';
    else { qBestSortKey = key; qBestSortDir = ['avgDD', 'tf', 'label'].includes(key) ? 'asc' : 'desc'; }
    if ($('qBestSort').querySelector(`option[value="${key}"]`)) $('qBestSort').value = key;
    renderQuickBest();
  };
  $('qBestTfFilter').onclick = e => {
    const tf = e.target.dataset?.tf;
    if (!tf) return;
    qBestTfFilter = tf;
    $('qBestTfFilter').querySelectorAll('button').forEach(b => b.classList.toggle('active', b === e.target));
    renderQuickBest();
  };

  function compareRankItems(a, b) {
    const k = qBestSortKey;
    const mul = qBestSortDir === 'asc' ? 1 : -1;
    if (k === 'label') return String(a.label || '').localeCompare(String(b.label || ''), 'pl') * mul;
    if (k === 'tf') return ((TF_ORDER[a.tf] || 99) - (TF_ORDER[b.tf] || 99)) * mul || (b.score - a.score);
    const va = Number.isFinite(a[k]) ? a[k] : (qBestSortDir === 'asc' ? 1e9 : -1e9);
    const vb = Number.isFinite(b[k]) ? b[k] : (qBestSortDir === 'asc' ? 1e9 : -1e9);
    return (va - vb) * mul || (b.score - a.score);
  }

  function renderRankRowHtml(x, rankNum, highlightTop) {
    return `
      <tr class="${highlightTop ? 'selected-row' : ''} ${qpStrat?.key === x.key ? 'preview-active' : ''}" data-key="${esc(x.key)}">
        <td>${rankNum}</td>
        <td><b>${esc(x.label)}</b></td>
        <td>${esc(x.tf)}</td>
        <td>${x.profitableCoins}/${x.coinsTested}</td>
        <td class="${cls(x.avgNet)}">${usd(x.avgNet)}</td>
        <td class="${cls(x.avgReturn)}">${pct(x.avgReturn)}</td>
        <td class="${cls(x.largeAvgRet ?? 0)}">${pct(x.largeAvgRet)}</td>
        <td class="${cls(x.smallAvgRet ?? 0)}">${pct(x.smallAvgRet)}</td>
        <td>${x.avgWin == null ? '—' : fmt(x.avgWin, 1) + '%'}</td>
        <td class="bad">${fmt(x.avgDD, 1)}%</td>
        <td>${fmt(x.avgTrades, 0)}</td>
        <td>${esc(x.bestCoin)}</td>
        <td>
          <div class="btn-row-compact">
            <button class="secondary btn-preview-best" data-key="${esc(x.key)}">Wykres</button>
            <button class="primary btn-use-best" data-key="${esc(x.key)}" data-target="demo">Demo</button>
            <button class="secondary btn-use-best" data-key="${esc(x.key)}" data-target="back">Test</button>
          </div>
        </td>
      </tr>`;
  }

  function renderQuickBest() {
    if (!qBestResult?.ranking) return;
    const r = qBestResult;
    $('qBestPanel').classList.remove('hidden');
    $('qBestMeta').textContent = `Waluty: ${r.ids.map(shortCoin).join(', ')} · Kapitał: ${money(r.capital)} · Dźwignia: ${r.leverage}× · ${r.exitMode === 'pure' ? 'Tylko przecięcia' : r.exitMode}`;
    $('qBestWinnerPill').textContent = r.bestOverall ? `Lider: ${r.bestOverall.label} (${r.bestOverall.tf})` : 'Brak';
    $('qBestCards').innerHTML = [
      ['Najlepszy ogólnie', r.bestOverall ? r.bestOverall.label : '—', r.bestOverall ? `${r.bestOverall.tf} · śr. ${pct(r.bestOverall.avgReturn)}` : ''],
      ['Najlepszy na 1 min', r.bestByTf?.['1m'] ? r.bestByTf['1m'].label : '—', r.bestByTf?.['1m'] ? `śr. ${pct(r.bestByTf['1m'].avgReturn)}` : 'Nie testowano'],
      ['Najlepszy: duże waluty', r.bestLarge ? `${r.bestLarge.label} (${r.bestLarge.tf})` : '—', r.bestLarge ? `BTC/ETH/SOL: ${pct(r.bestLarge.largeAvgRet)}` : ''],
      ['Najlepszy: tańsze waluty', r.bestSmall ? `${r.bestSmall.label} (${r.bestSmall.tf})` : '—', r.bestSmall ? `XRP/DOGE/ADA: ${pct(r.bestSmall.smallAvgRet)}` : ''],
    ].map(([l, v, s]) => `<article><span>${l}</span><strong class="small-strong">${esc(v)}</strong><small>${esc(s)}</small></article>`).join('');

    $('qBestHead').querySelectorAll('th[data-sort]').forEach(th => {
      const base = th.dataset.baseLabel || th.textContent.replace(/\s*[↑↓]$/, '');
      th.dataset.baseLabel = base;
      const active = th.dataset.sort === qBestSortKey;
      th.classList.toggle('sorted', active);
      th.textContent = active ? `${base} ${qBestSortDir === 'asc' ? '↑' : '↓'}` : base;
    });

    const presentTfs = new Set(r.ranking.map(x => x.tf));
    $('qBestTfFilter').querySelectorAll('button[data-tf]').forEach(b => {
      b.classList.toggle('hidden', b.dataset.tf !== 'ALL' && !presentTfs.has(b.dataset.tf));
    });
    if (qBestTfFilter !== 'ALL' && !presentTfs.has(qBestTfFilter)) qBestTfFilter = 'ALL';

    const filtered = r.ranking.filter(x => qBestTfFilter === 'ALL' || x.tf === qBestTfFilter);
    if (qBestViewMode === 'by_tf') {
      const tfs = [...new Set(filtered.map(x => x.tf))].sort((a, b) => (TF_ORDER[a] || 99) - (TF_ORDER[b] || 99));
      $('qBestRows').innerHTML = tfs.map(tf => {
        const group = filtered.filter(x => x.tf === tf).slice().sort(compareRankItems);
        const leader = group[0];
        return `<tr class="tf-group-row"><td colspan="13">Interwał: ${esc(TF_LABEL[tf] || tf)} <small>· lider: ${leader ? `${esc(leader.label)} (${pct(leader.avgReturn)})` : '—'}</small></td></tr>` +
          group.map((x, idx) => renderRankRowHtml(x, idx + 1, idx === 0)).join('');
      }).join('');
    } else {
      $('qBestRows').innerHTML = filtered.slice().sort(compareRankItems).map((x, idx) => renderRankRowHtml(x, idx + 1, idx === 0)).join('');
    }

    $('qBestRows').querySelectorAll('tr[data-key]').forEach(tr => {
      tr.onclick = e => {
        if (e.target.closest('.btn-use-best')) return;
        const item = r.ranking.find(v => v.key === tr.dataset.key);
        if (item) openStrategyPreview(item, r);
      };
    });
    $('qBestRows').querySelectorAll('.btn-use-best').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const item = r.ranking.find(v => v.key === btn.dataset.key);
        if (item) applyStrategyToTarget(item, btn.dataset.target, { capital: r.capital, days: r.days, coin: $('qCoin').value });
      };
    });
  }

  // ---------- QuickTest Interactive Preview Chart (with TF + HA + Zoom!) ----------
  function reportSettings(report) {
    return {endAt:report?.endAt||report?.created, feeBps:report?.feeBps??5, slippageBps:report?.slippageBps??2,
      maxPositions:report?.maxPositions??5, stopMode:'percent', stopPct:1, rr:2};
  }
  async function openStrategyPreview(strat, report, coinOverride = null, tfOverride = null) {
    const token = ++previewSeq;
    qpData = null;
    StrategyReport.mount($('qpTradeRows'),null);
    $('qpTradeRows').replaceChildren();
    $('qpMetrics').replaceChildren();
    $('qpChart').style.visibility='hidden';
    qpStrat = strat;
    qpReport = report;
    const rowsForStrat = (report?.rows || []).filter(x => x.tf === (strat.tf || strat.timeframe) && (x.presetId === strat.presetId || x.label === strat.label));
    const sortedCoins = rowsForStrat.slice().sort((a, b) => b.net - a.net);
    qpCoin = coinOverride || sortedCoins[0]?.id || fullCoin(strat.id || $('qCoin').value);
    qpTf = tfOverride || strat.tf || strat.timeframe || '5m';
    if (!tfOverride) qpCandleType = strat.candleType || (strat.model?.startsWith('ha_') ? 'ha' : 'normal');

    $('qPreviewPanel').classList.remove('hidden');
    $('qpTfSel').value = qpTf;
    $('qpCandleType').value = qpCandleType;
    $('qpTitle').textContent = `Podgląd: ${strat.label} (${qpTf}) · ${shortCoin(qpCoin)}`;
    $('qpMeta').textContent = `Kapitał: ${money(report?.capital || strat.capital || 40000)} · Dźwignia: ${strat.leverage || report?.leverage || 10}× · ${strat.exitMode === 'pure' ? 'Tylko przecięcia' : strat.exitMode}`;

    $('qpCoinPills').innerHTML = sortedCoins.map(c => `
      <button type="button" class="preview-coin-btn ${c.id === qpCoin ? 'active' : ''}" data-id="${esc(c.id)}">
        <b>${esc(c.coin)}</b>
        <span class="ret ${cls(c.returnPct)}">${pct(c.returnPct)}</span>
        <span class="tiny muted">${c.count} tr.</span>
      </button>`).join('');
    $('qpCoinPills').querySelectorAll('button').forEach(b => {
      b.onclick = () => openStrategyPreview(strat, report, b.dataset.id, qpTf);
    });

    $('qpCopyDemo').onclick = () => applyStrategyToTarget({ ...strat, tf: qpTf }, 'demo', { coin: qpCoin, capital: report?.capital });
    $('qpCopyBack').onclick = () => applyStrategyToTarget({ ...strat, tf: qpTf }, 'back', { coin: qpCoin, capital: report?.capital, days: report?.days || strat.days });
    $('qpClose').onclick = () => $('qPreviewPanel').classList.add('hidden');

    $('qpChartSub').textContent = `Pobieranie świec ${shortCoin(qpCoin)} (${qpTf})…`;
    $('qPreviewPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });

    try {
      const preview = await Engine.runPreview({
        ...reportSettings(report), candleType: strat.candleType,
        id: qpCoin, tf: qpTf, model: strat.model || 'ema',
        emaFast: strat.emaFast || 9, emaSlow: strat.emaSlow || 21,
        stAtr: strat.stAtr || 4, stMult: strat.stMult || 1.4,
        macdSignal: strat.macdSignal || 9, adxMin: strat.adxMin || 20,
        exitMode: strat.exitMode || report?.exitMode || 'pure',
        sizingMode: strat.sizingMode || report?.sizingMode || 'leverage_compound',
        marginPct: strat.marginPct || report?.marginPct || 80,
        leverage: strat.leverage || report?.leverage || 10,
        capital: report?.capital || strat.capital || 40000,
        days: report?.days || strat.days || 3,
      });
      if(token!==previewSeq)return;
      qpData=preview;
      $('qpChart').style.visibility='';
      const z = $('qpZoom').value;
      qpViewSize = z === 'ALL' ? qpData.priceBars.length : Math.min(Number(z) || 240, Math.max(30, qpData.priceBars.length));
      qpViewStart = Math.max(0, qpData.priceBars.length - qpViewSize);
      renderPreviewDetail(sortedCoins);
    } catch (e) {
      if(token!==previewSeq)return;
      $('qpChartSub').textContent = 'Błąd ładowania wykresu: ' + e.message;
    }
  }

  function renderPreviewDetail(sortedCoins = []) {
    const r = qpData;
    StrategyReport.mount($('qpTradeRows'),r,()=>({candle:qpCandleType,rank:sortedCoins.find(c=>c.id===r.id&&c.tf===r.timeframe),fee:qpReport?.feeBps,slip:qpReport?.slippageBps}));
    if (!r) return;
    const wins = (r.trades || []).filter(t => t.pnl > 0);
    const losses = (r.trades || []).filter(t => t.pnl < 0);
    const avgWin = wins.length ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 0;
    const avgLoss = losses.length ? losses.reduce((s, t) => s + t.pnl, 0) / losses.length : 0;
    const profitableCoins = sortedCoins.filter(c => c.net > 0).length;
    const reasons = [];
    if (sortedCoins.length > 1) {
      reasons.push(`Strategia <b>${esc(r.label)}</b> była na plusie na <b>${profitableCoins}/${sortedCoins.length}</b> testowanych walutach.`);
    }
    if (r.count > 0 && wins.length && losses.length && Math.abs(avgWin) > Math.abs(avgLoss) * 1.4) {
      reasons.push(`Na <b>${esc(shortCoin(r.id))} (${esc(r.timeframe)})</b> zysk pochodzi głównie z większych ruchów: śr. wygrana <b>${usd(avgWin)}</b> vs śr. strata <b>${usd(avgLoss)}</b>.`);
    } else if (r.winRate >= 55) {
      reasons.push(`Wysoka trafność: <b>${fmt(r.winRate, 1)}%</b> zyskownych transakcji.`);
    }
    $('qpReason').innerHTML = reasons.join(' ') || `Symulacja na <b>${esc(shortCoin(r.id))} (${esc(r.timeframe)})</b> — przełącz interwał lub typ świec powyżej, aby lepiej zobaczyć przecięcia.`;

    $('qpMetrics').innerHTML = [
      [`Netto (${shortCoin(r.id)})`, usd(r.net), cls(r.net), `${pct(r.returnPct)} · saldo ${money(r.equity)}`],
      ['Brutto / Prowizja', usd(r.gross), cls(r.gross), `Prowizje: ${money(r.fees)}`],
      ['Transakcje / Trafność', `${r.count} / ${r.winRate == null ? '—' : fmt(r.winRate, 1) + '%'}`, '', `Śr. zysk ${usd(avgWin)}`],
      ['Max DD / Nominał', `${fmt(r.maxDrawdown, 1)}%`, 'bad', `Pozycja: ${money(r.maxNotional)}`],
    ].map(([l, v, c, s]) => `<article><span>${l}</span><strong class="${c}">${v}</strong><small>${s}</small></article>`).join('');

    $('qpChartSub').textContent = `${shortCoin(r.id)} · ${r.timeframe} · ${dt(r.from)} – ${dt(r.to)} · ${r.bars} świec`;
    $('qpTradeRows').innerHTML = (r.trades || []).length ? r.trades.map((t, i) => `
      <tr class="selectable" data-idx="${i}">
        <td>${dt(t.time)}</td><td>${sideBadge(t.side)}</td><td>${money(t.notional)}</td>
        <td>${price(t.entry)}</td><td>${dt(t.exitTime)}</td><td>${price(t.exit)}</td>
        <td>${esc(t.reason)}</td><td class="${cls(t.gross)}">${usd(t.gross)}</td>
        <td class="warn">${money(t.fees)}</td><td class="${cls(t.pnl)}"><b>${usd(t.pnl)}</b></td>
      </tr>`).join('') : '<tr><td colspan="10" class="empty">Brak transakcji na tym interwale.</td></tr>';
    $('qpTradeRows').querySelectorAll('tr[data-idx]').forEach(row => {
      row.onclick = () => {
        const t = r.trades[Number(row.dataset.idx)];
        const idx = Charts.barIndex((r.priceBars || []).map(z => z[0]), t.time);
        qpViewStart = Math.max(0, idx - Math.floor(qpViewSize / 3));
        drawPreviewChart();
        $('qpChart').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    });
    drawPreviewChart();
  }

  function drawPreviewChart(cx = null, cy = null) {
    if (!qpData?.priceBars?.length) return;
    const bars = Charts.formatBackBars(qpData.priceBars);
    const maxStart = Math.max(0, bars.length - qpViewSize);
    qpViewStart = Math.max(0, Math.min(maxStart, qpViewStart));
    $('qpScroll').max = String(maxStart);
    $('qpScroll').value = String(qpViewStart);
    Charts.drawCandleChart($('qpChart'), {
      bars, trades: qpData.trades || [], candleType: qpCandleType, model: qpData.model,
      viewStart: qpViewStart, viewSize: qpViewSize, crossX: cx, crossY: cy, hoverEl: $('qpHover'),
    });
  }
  Charts.attachChartController($('qpChart'), $('qpScroll'),
    () => ({ total: qpData?.priceBars?.length || 0, viewSize: qpViewSize, viewStart: qpViewStart, setView: (s, sz) => { qpViewStart = s; qpViewSize = sz; } }),
    drawPreviewChart
  );
  $('qpTfSel').onchange = () => qpStrat && openStrategyPreview(qpStrat, qpReport, qpCoin, $('qpTfSel').value);
  $('qpCandleType').onchange = () => { qpCandleType = $('qpCandleType').value; drawPreviewChart(); };
  $('qpZoom').onchange = () => {
    const v = $('qpZoom').value;
    qpViewSize = v === 'ALL' ? (qpData?.priceBars?.length || 240) : (Number(v) || 240);
    qpViewStart = Math.max(0, (qpData?.priceBars?.length || 0) - qpViewSize);
    drawPreviewChart();
  };
  $('qpZoomIn').onclick = () => { qpViewSize = Math.max(20, Math.round(qpViewSize * 0.72)); qpViewStart = Math.max(0, (qpData?.priceBars?.length || 0) - qpViewSize); drawPreviewChart(); };
  $('qpZoomOut').onclick = () => { const tot = qpData?.priceBars?.length || 240; qpViewSize = Math.min(tot, Math.round(qpViewSize * 1.4)); qpViewStart = Math.max(0, tot - qpViewSize); drawPreviewChart(); };
  $('qpStart').onclick = () => { qpViewStart = 0; drawPreviewChart(); };
  $('qpPrev').onclick = () => { qpViewStart = Math.max(0, qpViewStart - Math.max(10, Math.floor(qpViewSize / 2))); drawPreviewChart(); };
  $('qpNext').onclick = () => { qpViewStart = Math.min(Math.max(0, (qpData?.priceBars?.length || 0) - qpViewSize), qpViewStart + Math.max(10, Math.floor(qpViewSize / 2))); drawPreviewChart(); };
  $('qpLatest').onclick = () => { qpViewStart = Math.max(0, (qpData?.priceBars?.length || 0) - qpViewSize); drawPreviewChart(); };

  // ---------------- Copy Strategy Helper ----------------
  function applyStrategyToTarget(strat, target, extra = {}) {
    const tf = strat.tf || strat.timeframe || '1m';
    const coin = fullCoin(extra.coin || strat.id || 'BTC-USDT-SWAP');
    const mPct = clampPct(strat.marginPct ?? 80);
    if (target === 'demo') {
      $('mTf').value = tf;
      monChartTf = tf;
      $('mChartTf').value = tf;
      $('mModel').value = strat.model || 'ema';
      $('mFast').value = strat.emaFast || 9;
      $('mSlow').value = strat.emaSlow || 21;
      $('mStAtr').value = strat.stAtr || 4;
      $('mStMult').value = strat.stMult || 1.4;
      $('mExit').value = strat.exitMode || 'pure';
      $('mSizing').value = 'margin_slot'; // keep 5-position split safe by default!
      $('mMarginPct').value = mPct;
      $('mLev').value = String(strat.leverage || 10);
      if (strat.candleType) $('mCandleType').value = strat.candleType;
      toggleParamInputs();
      syncCushionUI('mMarginPct', 'mCushionInfo', () => $('mCapital').value, () => $('mLev').value);
      renderCapitalSplitPanel();
      setTab('monitor');
      toast(`Skopiowano ${strat.label || strat.model} (${tf}) do Monitora Demo — kliknij „Zapisz ustawienia Demo”.`);
    } else if (target === 'back') {
      $('bCoin').value = coin;
      $('bTf').value = tf;
      $('bModel').value = strat.model || 'ema';
      $('bFast').value = strat.emaFast || 9;
      $('bSlow').value = strat.emaSlow || 21;
      $('bStAtr').value = strat.stAtr || 4;
      $('bStMult').value = strat.stMult || 1.4;
      $('bExit').value = strat.exitMode || 'pure';
      $('bSizing').value = strat.sizingMode || 'leverage_compound';
      $('bMarginPct').value = mPct;
      $('bLev').value = String(strat.leverage || 10);
      if (extra.capital) $('bCap').value = extra.capital;
      if (extra.days) $('bDays').value = extra.days;
      syncCushionUI('bMarginPct', 'bCushionInfo', () => $('bCap').value, () => $('bLev').value);
      setTab('backtest');
      toast(`Skopiowano ${strat.label || strat.model} (${tf}) do Backtestów.`);
    }
  }

  // ---------------- TAB 2: MONITOR (DEMO) ----------------
  function renderCoinChips() {
    $('mCoinChips').innerHTML = monCoins.map(id => `
      <span class="chip-coin">${esc(shortCoin(id))}<button type="button" data-id="${esc(id)}" title="Usuń">×</button></span>
    `).join('') || '<span class="muted tiny">Brak wybranych walut</span>';
    $('mCoinChips').querySelectorAll('button').forEach(b => b.onclick = () => {
      monCoins = monCoins.filter(x => x !== b.dataset.id);
      renderCoinChips();
      renderCapitalSplitPanel();
    });
    $('mChartCoinTabs').innerHTML = monCoins.map(id => `
      <button type="button" class="${id === monChartCoin ? 'active' : ''}" data-id="${esc(id)}">${esc(shortCoin(id))}</button>
    `).join('');
    $('mChartCoinTabs').querySelectorAll('button').forEach(b => b.onclick = () => {
      monChartCoin = b.dataset.id;
      monFollowLive = true;
      renderCoinChips();
      fetchMonitorCandles(true);
    });
  }

  $('mAddCoinBtn').onclick = () => {
    const raw = $('mAddCoin').value.trim();
    if (!raw) return;
    const id = fullCoin(raw);
    if (monCoins.includes(id)) { $('mAddCoin').value = ''; return; }
    if (monCoins.length >= 5) { toast('Maksymalnie 5 walut jednocześnie.'); return; }
    monCoins.push(id);
    $('mAddCoin').value = '';
    renderCoinChips();
    renderCapitalSplitPanel();
  };

  function toggleParamInputs() {
    const m = $('mModel').value;
    const ex = $('mExit').value;
    document.querySelectorAll('#mParamRow .p-ema').forEach(el => el.classList.toggle('hidden', m === 'ha_st'));
    document.querySelectorAll('#mParamRow .p-st').forEach(el => el.classList.toggle('hidden', m !== 'ha_st'));
    document.querySelectorAll('#mParamRow .p-adx').forEach(el => el.classList.toggle('hidden', m !== 'ema_adx'));
    document.querySelectorAll('#mParamRow .p-sl').forEach(el => el.classList.toggle('hidden', ex === 'pure'));
  }
  $('mModel').onchange = toggleParamInputs;
  $('mExit').onchange = toggleParamInputs;

  function readMonConfig() {
    return {
      symbols: monCoins.join(',') || 'BTC-USDT-SWAP',
      timeframe: $('mTf').value,
      model: $('mModel').value,
      exitMode: $('mExit').value,
      leverage: Number($('mLev').value) || 10,
      sizingMode: $('mSizing').value,
      marginPct: clampPct($('mMarginPct').value),
      splitMode: monSplitMode,
      slotPct: Math.max(1, Math.min(100, Number($('mSlotPctInput').value) || 20)),
      slotAllocations: { ...monSlotAllocs },
      emaFast: Number($('mFast').value) || 9,
      emaSlow: Number($('mSlow').value) || 21,
      stAtr: Number($('mStAtr').value) || 4,
      stMult: Number($('mStMult').value) || 1.4,
      macdSignal: Number($('mMacd')?.value) || 9,
      adxMin: Number($('mAdx').value) || 20,
      stopMode: 'percent',
      stopPct: Number($('mStopPct').value) || 1,
      maxPositions: Math.max(1, Math.min(5, Number($('mMaxPos').value) || 5)),
      startBalance: Number($('mCapital').value) || 40000,
      candleType: $('mCandleType').value,
    };
  }

  $('mApplyHa23').onclick = () => {
    $('mTf').value = '1m'; monChartTf = '1m'; $('mChartTf').value = '1m';
    $('mModel').value = 'ha_st'; $('mStAtr').value = 2; $('mStMult').value = 3; $('mExit').value = 'pure'; $('mCandleType').value = 'ha';
    toggleParamInputs(); fetchMonitorCandles(true);
    toast('Ustawiono Heikin Ashi + ST 2/3 (1 min) — kliknij „Zapisz ustawienia Demo”.');
  };
  $('mApplyHa1').onclick = () => {
    $('mTf').value = '1m'; monChartTf = '1m'; $('mChartTf').value = '1m';
    $('mModel').value = 'ha_st'; $('mStAtr').value = 4; $('mStMult').value = 1.0; $('mExit').value = 'pure'; $('mCandleType').value = 'ha';
    toggleParamInputs(); fetchMonitorCandles(true);
    toast('Ustawiono Heikin Ashi + ST 4/1.0 (1 min) — kliknij „Zapisz ustawienia Demo”.');
  };
  $('mApplyHa14').onclick = () => {
    $('mTf').value = '1m'; monChartTf = '1m'; $('mChartTf').value = '1m';
    $('mModel').value = 'ha_st'; $('mStAtr').value = 4; $('mStMult').value = 1.4; $('mExit').value = 'pure'; $('mCandleType').value = 'ha';
    toggleParamInputs(); fetchMonitorCandles(true);
    toast('Ustawiono Heikin Ashi + ST 4/1.4 (1 min) — kliknij „Zapisz ustawienia Demo”.');
  };
  $('mApplyEma9').onclick = () => {
    $('mTf').value = '1m'; monChartTf = '1m'; $('mChartTf').value = '1m';
    $('mModel').value = 'ema'; $('mFast').value = 9; $('mSlow').value = 21; $('mExit').value = 'pure'; $('mCandleType').value = 'normal';
    toggleParamInputs(); fetchMonitorCandles(true);
    toast('Ustawiono EMA 9/21 (1 min) — kliknij „Zapisz ustawienia Demo”.');
  };
  $('mSaveBtn').onclick = () => {
    const patch = readMonConfig();
    monChartTf = patch.timeframe;
    $('mChartTf').value = patch.timeframe;
    Engine.updateConfig(patch);
    fetchMonitorCandles(true);
    toast('✓ Zapisano ustawienia Demo i podział kapitału!');
  };
  $('mStartNewBtn').onclick = () => {
    const cap = Number($('mCapital').value) || 40000;
    if (!confirm(`Uruchomić nową sesję Demo z kapitałem ${money(cap)}? Obecna historia Demo zostanie wyzerowana.`)) return;
    Engine.startNewDemoSession(readMonConfig(), cap);
    fetchMonitorCandles(true);
    toast('✓ Nowa sesja Demo uruchomiona!');
  };
  $('monCloseAll').onclick = () => {
    if (confirm('Zamknąć wszystkie otwarte pozycje Demo?')) {
      Engine.closeDemoById(null);
      toast('Zamknięto pozycje Demo.');
    }
  };
  $('monRefreshNow').onclick = () => { Engine.refreshNow(); fetchMonitorCandles(true); };

  // Monitor chart controls
  $('mChartAnyCoin').onchange = () => {
    if (!$('mChartAnyCoin').value) return;
    monChartCoin = $('mChartAnyCoin').value;
    monFollowLive = true;
    renderCoinChips();
    fetchMonitorCandles(true);
  };
  $('mChartTf').onchange = () => {
    monChartTf = $('mChartTf').value;
    monFollowLive = true;
    fetchMonitorCandles(true);
  };
  $('mCandleType').onchange = () => drawMonChart();
  $('mZoom').onchange = () => {
    monViewSize = Number($('mZoom').value) || 120;
    if (monFollowLive) monViewStart = Math.max(0, monCandles.length - monViewSize);
    drawMonChart();
  };

  // Monitor Chart Desk controls (VWAP UTC, ATR 14, CVD 1m, indicator preview, regime mini-lab, crossovers)
  function activeMonChartCfg() {
    const base = { ...Engine.getState().config, timeframe: monChartTf };
    if (monDeskSim?.preset) return { ...base, ...monDeskSim.preset, timeframe: monChartTf };
    if (monDeskPreset) {
      const p = Strategy.STRATEGY_PRESETS.find(x => x.id === monDeskPreset);
      if (p) return { ...base, ...p, timeframe: monChartTf };
    }
    return base;
  }
  function clearMonDeskSim() {
    monDeskSim = null;
    if ($('mDeskRank')) $('mDeskRank').innerHTML = '';
    if ($('mDeskMsg')) $('mDeskMsg').textContent = '';
  }
  function recomputeMonDeskBars() {
    if (!monRawBars.length) return;
    const cfgC = activeMonChartCfg();
    monCandles = ChartAnalysis.indicators(monRawBars, cfgC, false).slice(-300);
    monDeskCrossList = cfgC.model === 'ha_st' ? [] : ChartAnalysis.crosses(monCandles, monChartTf);
    if ($('mDeskCrosses')) {
      const evs = monDeskCrossList.slice().reverse();
      $('mDeskCrosses').replaceChildren(
        new Option(`${cfgC.model === 'macd' ? 'MACD' : 'EMA'} · ${evs.length} przecięć`, ''),
        ...evs.map(x => new Option(`${x.up ? '↑ W górę · ' : '↓ W dół · '}${dt(x.ts)}`, String(x.ts)))
      );
      if (monDeskFocusTs && monDeskCrossList.some(x => x.ts === monDeskFocusTs)) {
        $('mDeskCrosses').value = String(monDeskFocusTs);
      } else {
        monDeskFocusTs = null;
      }
    }
    const planCfg = Engine.getState().config;
    if ($('mDeskRead')) {
      const vwOn = $('mDeskVw')?.checked || cfgC.model === 'ema_vwap';
      $('mDeskRead').textContent =
        `Plan: ${planCfg.timeframe} · ${Strategy.strategyLabel(planCfg)}  |  Wykres: ${shortCoin(monChartCoin)} · ${monChartTf} · ${Strategy.strategyLabel(cfgC)}` +
        (vwOn ? ' · VWAP UTC' : '') +
        (monDeskDeltaMsg && $('mDeskCvd')?.checked ? ' · ' + monDeskDeltaMsg : '');
    }
  }
  $('mDeskInd')?.addEventListener('change', () => {
    monDeskPreset = $('mDeskInd').value;
    monDeskFocusTs = null;
    clearMonDeskSim();
    recomputeMonDeskBars();
    drawMonChart();
  });
  $('mDeskVw')?.addEventListener('change', () => { recomputeMonDeskBars(); drawMonChart(); });
  $('mDeskAtr')?.addEventListener('change', () => drawMonChart());
  $('mDeskCvd')?.addEventListener('change', () => {
    if ($('mDeskCvd').checked) {
      monChartTf = '1m';
      $('mChartTf').value = '1m';
    } else {
      monDeskDeltas = null;
      monDeskDeltaMsg = '';
    }
    fetchMonitorCandles(true);
  });
  $('mDesk1m')?.addEventListener('click', () => {
    clearMonDeskSim();
    monChartTf = '1m';
    monDeskPreset = 'ema_9_21';
    $('mChartTf').value = '1m';
    $('mDeskInd').value = 'ema_9_21';
    $('mDeskVw').checked = true;
    $('mDeskAtr').checked = true;
    fetchMonitorCandles(true);
  });
  $('mDeskReset')?.addEventListener('click', () => {
    clearMonDeskSim();
    monDeskPreset = '';
    monDeskFocusTs = null;
    monDeskDeltas = null;
    monDeskDeltaMsg = '';
    monChartTf = Engine.getState().config.timeframe || '1m';
    $('mChartTf').value = monChartTf;
    $('mDeskInd').value = '';
    $('mDeskVw').checked = false;
    $('mDeskAtr').checked = false;
    $('mDeskCvd').checked = false;
    fetchMonitorCandles(true);
  });
  $('mDeskHeight')?.addEventListener('input', () => {
    $('monChart').style.height = $('mDeskHeight').value + 'px';
    drawMonChart();
  });
  $('mDeskDepth')?.addEventListener('input', () => drawMonChart());
  $('mDeskViewReset')?.addEventListener('click', () => {
    $('mDeskHeight').value = '440';
    $('mDeskDepth').value = '110';
    $('monChart').style.height = '440px';
    monDeskFocusTs = null;
    monViewSize = Math.min(120, monCandles.length || 120);
    monViewStart = Math.max(0, monCandles.length - monViewSize);
    monFollowLive = true;
    drawMonChart();
  });
  $('mDeskCrosses')?.addEventListener('change', () => {
    const val = Number($('mDeskCrosses').value);
    if (!val) { monDeskFocusTs = null; drawMonChart(); return; }
    const x = monDeskCrossList.find(c => c.ts === val);
    if (x) {
      monDeskFocusTs = x.ts;
      monViewSize = Math.min(monViewSize, 60);
      monViewStart = Math.max(0, Math.min(Math.max(0, monCandles.length - monViewSize), x.i - Math.floor(monViewSize / 2)));
      monFollowLive = false;
      drawMonChart();
    }
  });
  async function runMonDeskAuto(selectedId = '') {
    if (!monRawBars.length) { toast('Poczekaj na załadowanie świec.'); return; }
    const planCfg = Engine.getState().config;
    const mode = $('mDeskMode').value;
    const stop = Number($('mDeskStop').value);
    const fee = Number(planCfg.feeBps ?? 5);
    const slip = Number(planCfg.slippageBps ?? 2);
    const res = ChartAnalysis.compare(monRawBars, monChartTf, mode, fee, slip, stop);
    const rankEl = $('mDeskRank');
    rankEl.innerHTML = `<p class="tiny muted">${esc(res.reason || `Ostatni ADX: ${fmt(res.adx, 1)} (${res.adx >= 22 ? 'trend' : 'ruch boczny'}) · filtr: ${res.chosen} · ${fee} pb prowizji, ${slip} pb poślizgu · średnia na transakcję`)}</p>` +
      res.rows.map((r, i) => `<button type="button" class="secondary" data-idx="${i}">${esc(r.p.label)} · ${r.n} tr. · ${r.n ? fmt(r.avg, 3) + '%' : '—'}</button>`).join('');
    rankEl.querySelectorAll('button').forEach(b => {
      b.onclick = () => runMonDeskAuto(res.rows[Number(b.dataset.idx)].p.id);
    });
    const choice = res.rows.find(r => r.p.id === selectedId) || res.best;
    if (choice) {
      monDeskSim = { preset: choice.p, marks: choice.marks };
      $('mDeskMsg').textContent = `SYMULACJA · ${selectedId ? 'wybór ręczny' : 'lider próby'} · ${choice.p.label} (${choice.n} wejść, śr. ${fmt(choice.avg, 3)}%) — plan Demo bez zmian.`;
    } else {
      monDeskSim = null;
      $('mDeskMsg').textContent = 'Brak wyraźnej przewagi (min. 10 wejść i średnia > 0). Pozostawiono wykres bazowy.';
    }
    recomputeMonDeskBars();
    drawMonChart();
  }
  $('mDeskAuto')?.addEventListener('click', () => runMonDeskAuto(''));
  $('mDeskOff')?.addEventListener('click', () => { clearMonDeskSim(); recomputeMonDeskBars(); drawMonChart(); });
  $('mDeskMode')?.addEventListener('change', () => { if (monDeskSim || $('mDeskRank')?.innerHTML) runMonDeskAuto(''); });
  $('mDeskStop')?.addEventListener('change', () => { if (monDeskSim || $('mDeskRank')?.innerHTML) runMonDeskAuto(''); });
  $('mZoomIn').onclick = () => {
    monViewSize = Math.max(20, Math.round(monViewSize * 0.72));
    if (monFollowLive) monViewStart = Math.max(0, monCandles.length - monViewSize);
    drawMonChart();
  };
  $('mZoomOut').onclick = () => {
    monViewSize = Math.min(Math.max(20, monCandles.length), Math.round(monViewSize * 1.4));
    if (monFollowLive) monViewStart = Math.max(0, monCandles.length - monViewSize);
    drawMonChart();
  };
  $('mNavStart').onclick = () => { monFollowLive = false; monViewStart = 0; drawMonChart(); };
  $('mNavPrev').onclick = () => { monFollowLive = false; monViewStart = Math.max(0, monViewStart - Math.max(10, Math.floor(monViewSize / 2))); drawMonChart(); };
  $('mNavNext').onclick = () => {
    const maxS = Math.max(0, monCandles.length - monViewSize);
    monViewStart = Math.min(maxS, monViewStart + Math.max(10, Math.floor(monViewSize / 2)));
    monFollowLive = monViewStart >= maxS - 1;
    drawMonChart();
  };
  $('mChartLatest').onclick = () => { monFollowLive = true; monViewStart = Math.max(0, monCandles.length - monViewSize); drawMonChart(); };

  async function fetchMonitorCandles(force = false) {
    if (!monChartCoin) return;
    if (!force && Date.now() - monLastFetch < 5000) return;
    monLastFetch = Date.now();
    try {
      const cfgNow = Engine.getState().config;
      const bars = await OkxApi.getLiveCandles(monChartCoin, monChartTf, 300);
      monRawBars = bars;
      const cfgView = activeMonChartCfg();
      const ev = Strategy.evaluateLatest(bars, cfgView);
      if (!ev?.chart) return;
      if ($('mDeskCvd')?.checked && monChartTf === '1m') {
        try {
          const d = await OkxApi.fetchDelta1m(monChartCoin, bars);
          if (d?.values?.length) {
            let sum = 0;
            monDeskDeltas = new Map(d.values.map(([t, v]) => [t, (sum += v)]));
            monDeskDeltaMsg = `CVD od ${tm(d.values[0][0])} · ${fmt(sum, 2)} kontr. (${d.values.length} min)`;
          } else {
            monDeskDeltas = null;
            monDeskDeltaMsg = 'CVD: brak pełnych transakcji w ostatnim oknie';
          }
        } catch (e) {
          monDeskDeltas = null;
          monDeskDeltaMsg = 'CVD niedostępne: ' + e.message;
        }
      }
      recomputeMonDeskBars();
      if (monFollowLive) monViewStart = Math.max(0, monCandles.length - monViewSize);
      $('mChartTitle').textContent = `${shortCoin(monChartCoin)} · ${monChartTf}`;
      $('mChartSignal').textContent = ev.signal !== 'WAIT' ? ev.signal : `WAIT (${ev.direction || '—'})`;
      $('mChartSignal').className = 'pill ' + (ev.signal === 'LONG' ? 'good' : ev.signal === 'SHORT' ? 'bad' : '');
      const thresh = Number($('alProxPct')?.value) || 0.12;
      const hot = ev.proximityPct != null && ev.proximityPct <= thresh;
      $('mChartProx').textContent = ev.proximityPct == null ? 'Do przecięcia: —' : `Do przecięcia: ${fmt(ev.proximityPct, 3)}%${hot ? ' ⚡' : ''}`;
      $('mChartProx').className = 'pill ' + (hot ? 'warn' : '');
      $('mChartInfo').textContent = `Cena: ${price(ev.price)} · Odświeżono: ${tm(Date.now())}`;
      drawMonChart();
      checkProximityAlert(monChartCoin, ev);
    } catch {}
  }

  function drawMonChart(cx = null, cy = null) {
    if (activeTab !== 'monitor') return;
    const maxStart = Math.max(0, monCandles.length - monViewSize);
    monViewStart = Math.max(0, Math.min(maxStart, monViewStart));
    $('monScroll').max = String(maxStart);
    $('monScroll').value = String(monViewStart);
    const st = Engine.getState();
    const cfgView = activeMonChartCfg();
    const coinTrades = monDeskSim?.marks ? monDeskSim.marks : (st.demoTrades || []).filter(t => t.id === monChartCoin);
    const openPos = monDeskSim?.marks ? null : ((st.account.positions || []).find(p => p.id === monChartCoin) || null);
    const tradesToDraw = openPos ? [openPos, ...coinTrades] : coinTrades;
    Charts.drawCandleChart($('monChart'), {
      bars: monCandles, trades: tradesToDraw, openPos,
      candleType: $('mCandleType').value, model: cfgView.model,
      viewStart: monViewStart, viewSize: monViewSize,
      showVwap: !!($('mDeskVw')?.checked || cfgView.model === 'ema_vwap'),
      focusCrossTs: monDeskFocusTs, intervalMs: Strategy.MS[monChartTf] || 60000,
      crossX: cx, crossY: cy, hoverEl: $('monHover'),
    });
    // Synced sub-panels: ATR 14, CVD 1m, ADX 14
    const slice = monCandles.slice(monViewStart, monViewStart + monViewSize);
    const panels = [];
    if ($('mDeskAtr')?.checked) panels.push({ label: 'ATR 14', color: '#f4c96b', decimals: 4, get: b => b.atr });
    if ($('mDeskCvd')?.checked && monDeskDeltas) panels.push({ label: 'CVD 1m (kontr.)', color: '#7ab3ff', decimals: 2, refLine: 0, get: b => monDeskDeltas.get(b.ts) ?? null });
    if (cfgView.model === 'ema_adx') panels.push({ label: 'ADX 14', color: '#b793ff', decimals: 1, refLine: 22, get: b => b.adx });
    Charts.drawMiniPanels($('monMini'), slice, panels, Number($('mDeskDepth')?.value) || 110);
  }
  Charts.attachChartController($('monChart'), $('monScroll'),
    () => ({
      total: monCandles.length, viewSize: monViewSize, viewStart: monViewStart,
      setView: (s, sz, follow) => { monViewStart = s; monViewSize = sz; monFollowLive = follow; },
    }),
    drawMonChart
  );

  // ---------------- Web Audio & Polish Voice Alerts ----------------
  function ensureAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch { return null; }
  }
  function beep(notes) {
    if (!$('alMaster')?.checked) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    let t = ctx.currentTime;
    for (const [freq, dur, vol = 0.14, type = 'sine'] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t); osc.stop(t + dur + 0.02);
      t += dur + 0.04;
    }
  }
  function speakPL(text) {
    if (!$('alMaster')?.checked || !$('alVoice')?.checked || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'pl-PL'; u.rate = 1.05;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {}
  }
  function triggerAlert(kind, msg, speech = '') {
    toast(msg, 5000);
    if (kind === 'SOON' && $('alSoon')?.checked) beep([[740, 0.09, 0.12], [920, 0.09, 0.12]]);
    else if (kind === 'LONG' && $('alTrade')?.checked) beep([[523, 0.1, 0.16], [659, 0.1, 0.16], [784, 0.18, 0.18]]);
    else if (kind === 'SHORT' && $('alTrade')?.checked) beep([[659, 0.1, 0.16], [523, 0.1, 0.16], [392, 0.18, 0.18, 'triangle']]);
    else if (kind === 'WIN' && $('alPnl')?.checked) beep([[587, 0.09, 0.15], [740, 0.09, 0.15], [1174, 0.2, 0.18]]);
    else if (kind === 'LOSS' && $('alPnl')?.checked) beep([[330, 0.14, 0.16, 'sawtooth'], [247, 0.2, 0.16, 'sawtooth']]);
    if (speech) speakPL(speech);
  }
  function checkProximityAlert(id, ev) {
    const thresh = Number($('alProxPct')?.value) || 0.12;
    const coin = shortCoin(id);
    const now = Date.now();
    if (ev.proximityPct != null && ev.proximityPct <= thresh && ev.signal === 'WAIT') {
      const key = `soon|${id}`;
      if (now - (alertCooldowns.get(key) || 0) > 180000) {
        alertCooldowns.set(key, now);
        triggerAlert('SOON', `⚡ ${coin}: zaraz przecięcie! Odległość ${fmt(ev.proximityPct, 3)}%`, `Uwaga, na ${coin} zaraz przecięcie.`);
      }
    }
    if (ev.signal !== 'WAIT') {
      const key = `sig|${id}|${ev.ts}`;
      if (!alertCooldowns.has(key)) {
        alertCooldowns.set(key, now);
        triggerAlert(ev.signal, `${ev.signal === 'LONG' ? '🟢 LONG' : '🔴 SHORT'} · ${coin} @ ${price(ev.price)}`, `${ev.signal === 'LONG' ? 'Kupno long' : 'Sprzedaż short'} ${coin}`);
      }
    }
  }
  const savedAlerts = Storage.getLocal('alerts', {});
  for (const id of ['alMaster', 'alSoon', 'alTrade', 'alPnl', 'alVoice']) {
    if (typeof savedAlerts[id] === 'boolean' && $(id)) $(id).checked = savedAlerts[id];
  }
  if (Number.isFinite(savedAlerts.alProxPct)) $('alProxPct').value = savedAlerts.alProxPct;
  for (const id of ['alMaster', 'alSoon', 'alTrade', 'alPnl', 'alVoice', 'alProxPct']) {
    $(id)?.addEventListener('change', () => {
      Storage.setLocal('alerts', {
        alMaster: !!$('alMaster').checked, alSoon: !!$('alSoon').checked,
        alTrade: !!$('alTrade').checked, alPnl: !!$('alPnl').checked,
        alVoice: !!$('alVoice').checked, alProxPct: Number($('alProxPct').value) || 0.12,
      });
    });
  }
  $('alTestBtn').onclick = () => {
    ensureAudio();
    $('alStatusText').textContent = '✓ Audio odblokowane — alerty dźwiękowe aktywne!';
    triggerAlert('LONG', 'Test dźwięku OK — tak brzmi otwarcie pozycji LONG', 'Alerty dźwiękowe włączone.');
  };
  $('alTestCross').onclick = () => { ensureAudio(); triggerAlert('SOON', 'Test: zaraz przecięcie (0.06%)', 'Uwaga, zaraz przecięcie.'); };

  // ---------------- TAB 3: POZYCJE I HISTORIA ----------------
  $('pdCloseAll').onclick = () => { if (confirm('Zamknąć wszystkie pozycje Demo?')) Engine.closeDemoById(null); };
  $('pdExport').onclick = () => exportCsv('okx-demo-trades.csv', Engine.getState().demoTrades || [], ['exitTime', 'id', 'side', 'entry', 'exit', 'reason', 'gross', 'exitFee', 'pnl']);

  // ---------------- TAB 4: AUTOTEST (WITH EMBEDDED CHART!) ----------------
  $('aBasketMix').onclick = () => { $('aCoins').value = 'BTC, ETH, SOL, XRP, DOGE, ADA'; };
  $('aBasketTop').onclick = () => { $('aCoins').value = 'BTC, ETH, SOL'; };
  $('aBasketAlt').onclick = () => { $('aCoins').value = 'XRP, DOGE, ADA, SUI'; };

  $('aStartBtn').onclick = async () => {
    try {
      const tfs = [...$('aTfChecks').querySelectorAll('input:checked')].map(i => i.value);
      if (!tfs.length) { toast('Wybierz co najmniej jeden interwał.'); return; }
      $('aStartBtn').disabled = true;
      $('aStopBtn').disabled = false;
      const out = await Engine.startOptimizer({
        ids: $('aCoins').value, capital: Number($('aCap').value) || 1000,
        days: Number($('aDays').value) || 7, leverage: Number($('aLev').value) || 10,
        exitMode: $('aExit').value, sizingMode: $('aSizing').value,
        marginPct: clampPct($('aMarginPct').value), timeframes: tfs,
      }, 'auto');
      autoData = out;
      populateAutoFilters();
      renderAutoRows();
      await loadSavedHistories();
      toast(`✓ AutoTest ukończony (${out.rows.length} testów)!`);
    } catch (e) {
      toast(e.message, 6000);
    } finally {
      $('aStartBtn').disabled = false;
      $('aStopBtn').disabled = true;
    }
  };
  $('aStopBtn').onclick = () => Engine.stopOptimizer();
  $('aHistory').onchange = async () => {
    const id = $('aHistory').value;
    if (!id) return;
    autoData = await Storage.getAutoTest(id);
    populateAutoFilters();
    renderAutoRows();
  };
  for (const id of ['aFilterCoin', 'aFilterTf', 'aSearch']) $(id).oninput = renderAutoRows;
  $('aExportCsv').onclick = () => {
    if (!autoData?.rows?.length) return;
    exportCsv(`autotest-${autoData.run}.csv`, autoData.rows, ['coin', 'tf', 'label', 'count', 'winRate', 'gross', 'fees', 'net', 'returnPct', 'maxDrawdown']);
  };

  function populateAutoFilters() {
    const coins = [...new Set((autoData?.rows || []).map(r => r.coin))];
    const tfs = [...new Set((autoData?.rows || []).map(r => r.tf))];
    $('aFilterCoin').innerHTML = '<option value="">Wszystkie</option>' + coins.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    $('aFilterTf').innerHTML = '<option value="">Wszystkie</option>' + tfs.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
  }

  function renderAutoRows() {
    const rows = (autoData?.rows || []).filter(r => {
      if ($('aFilterCoin').value && r.coin !== $('aFilterCoin').value) return false;
      if ($('aFilterTf').value && r.tf !== $('aFilterTf').value) return false;
      const q = $('aSearch').value.trim().toLowerCase();
      if (q && !`${r.coin} ${r.tf} ${r.label}`.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => b.net - a.net);

    $('aRows').innerHTML = rows.length ? rows.slice(0, 220).map((r, i) => `
      <tr>
        <td><b>${esc(r.coin)}</b></td><td>${esc(r.tf)}</td><td>${esc(r.label)}</td>
        <td>${r.count}</td><td>${r.winRate == null ? '—' : fmt(r.winRate, 1) + '%'}</td>
        <td class="${cls(r.gross)}">${usd(r.gross)}</td>
        <td class="warn">${money(r.fees)}</td>
        <td class="${cls(r.net)}"><b>${usd(r.net)}</b></td>
        <td class="${cls(r.returnPct)}">${pct(r.returnPct)}</td>
        <td class="bad">${fmt(r.maxDrawdown, 1)}%</td>
        <td>
          <div class="btn-row-compact">
            <button class="secondary a-preview" data-i="${i}">Wykres</button>
            <button class="primary a-copy" data-i="${i}" data-t="demo">Demo</button>
            <button class="secondary a-copy" data-i="${i}" data-t="back">Test</button>
          </div>
        </td>
      </tr>`).join('') : '<tr><td colspan="11" class="empty">Brak wyników dla wybranego filtra.</td></tr>';

    $('aRows').querySelectorAll('.a-preview').forEach(btn => {
      btn.onclick = () => openAutoPreview(rows[Number(btn.dataset.i)]);
    });
    $('aRows').querySelectorAll('.a-copy').forEach(btn => {
      btn.onclick = () => {
        const r = rows[Number(btn.dataset.i)];
        applyStrategyToTarget(r, btn.dataset.t, { coin: r.id, capital: r.capital, days: r.days });
      };
    });
  }

  async function openAutoPreview(row, tfOverride = null) {
    const token=++autoPreviewSeq, report=autoData;
    atpData=null;
    StrategyReport.mount($('atpChart'),null);
    $('atpChart').style.visibility='hidden';
    atpStrat = row;
    atpTf = tfOverride || row.tf || '5m';
    if (!tfOverride) atpCandleType = row.candleType || (row.model?.startsWith('ha_') ? 'ha' : 'normal');
    $('atPreviewPanel').classList.remove('hidden');
    $('atpTfSel').value = atpTf;
    $('atpCandleType').value = atpCandleType;
    $('atpTitle').textContent = `Wykres: ${shortCoin(row.id)} · ${row.label} (${atpTf})`;
    $('atpMeta').textContent = `Kapitał: ${money(row.capital)} · Dźwignia: ${row.leverage}× · Okres: ${row.days} dni`;
    $('atpSub').textContent = 'Pobieranie świec z OKX…';
    $('atpCopyDemo').onclick = () => applyStrategyToTarget({ ...row, tf: atpTf }, 'demo', { coin: row.id });
    $('atpCopyBack').onclick = () => applyStrategyToTarget({ ...row, tf: atpTf }, 'back', { coin: row.id, capital: row.capital, days: row.days });
    $('atpClose').onclick = () => $('atPreviewPanel').classList.add('hidden');
    $('atPreviewPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });

    try {
      const preview=await Engine.runPreview({ ...row, ...reportSettings(report), days:report?.days||row.days, tf: atpTf });
      if(token!==autoPreviewSeq)return;
      atpData=preview;
      $('atpChart').style.visibility='';
      StrategyReport.mount($('atpChart'),atpData,()=>({candle:atpCandleType,rank:row.tf===atpTf?row:null,fee:report?.feeBps,slip:report?.slippageBps}));
      const z = $('atpZoom').value;
      atpViewSize = z === 'ALL' ? atpData.priceBars.length : Math.min(Number(z) || 240, Math.max(30, atpData.priceBars.length));
      atpViewStart = Math.max(0, atpData.priceBars.length - atpViewSize);
      $('atpSub').textContent = `${shortCoin(row.id)} · ${atpTf} · ${atpData.count} transakcji · Netto: ${usd(atpData.net)} (${pct(atpData.returnPct)}) · ${atpData.bars} świec`;
      drawAtpChart();
    } catch (e) {
      if(token!==autoPreviewSeq)return;
      $('atpSub').textContent = 'Błąd: ' + e.message;
    }
  }
  function drawAtpChart(cx = null, cy = null) {
    if (!atpData?.priceBars?.length) return;
    const bars = Charts.formatBackBars(atpData.priceBars);
    const maxStart = Math.max(0, bars.length - atpViewSize);
    atpViewStart = Math.max(0, Math.min(maxStart, atpViewStart));
    $('atpScroll').max = String(maxStart);
    $('atpScroll').value = String(atpViewStart);
    Charts.drawCandleChart($('atpChart'), {
      bars, trades: atpData.trades || [], candleType: atpCandleType, model: atpData.model,
      viewStart: atpViewStart, viewSize: atpViewSize, crossX: cx, crossY: cy, hoverEl: $('atpHover'),
    });
  }
  Charts.attachChartController($('atpChart'), $('atpScroll'),
    () => ({ total: atpData?.priceBars?.length || 0, viewSize: atpViewSize, viewStart: atpViewStart, setView: (s, sz) => { atpViewStart = s; atpViewSize = sz; } }),
    drawAtpChart
  );
  $('atpTfSel').onchange = () => atpStrat && openAutoPreview(atpStrat, $('atpTfSel').value);
  $('atpCandleType').onchange = () => { atpCandleType = $('atpCandleType').value; drawAtpChart(); };
  $('atpZoom').onchange = () => {
    const v = $('atpZoom').value;
    atpViewSize = v === 'ALL' ? (atpData?.priceBars?.length || 240) : (Number(v) || 240);
    atpViewStart = Math.max(0, (atpData?.priceBars?.length || 0) - atpViewSize);
    drawAtpChart();
  };
  $('atpZoomIn').onclick = () => { atpViewSize = Math.max(20, Math.round(atpViewSize * 0.72)); atpViewStart = Math.max(0, (atpData?.priceBars?.length || 0) - atpViewSize); drawAtpChart(); };
  $('atpZoomOut').onclick = () => { const tot = atpData?.priceBars?.length || 240; atpViewSize = Math.min(tot, Math.round(atpViewSize * 1.4)); atpViewStart = Math.max(0, tot - atpViewSize); drawAtpChart(); };
  $('atpStart').onclick = () => { atpViewStart = 0; drawAtpChart(); };
  $('atpPrev').onclick = () => { atpViewStart = Math.max(0, atpViewStart - Math.max(10, Math.floor(atpViewSize / 2))); drawAtpChart(); };
  $('atpNext').onclick = () => { atpViewStart = Math.min(Math.max(0, (atpData?.priceBars?.length || 0) - atpViewSize), atpViewStart + Math.max(10, Math.floor(atpViewSize / 2))); drawAtpChart(); };
  $('atpLatest').onclick = () => { atpViewStart = Math.max(0, (atpData?.priceBars?.length || 0) - atpViewSize); drawAtpChart(); };

  // ---------------- TAB 5: BACKTESTY ----------------
  $('bPresetHa1').onclick = () => { $('bTf').value = '1m'; $('bModel').value = 'ha_st'; $('bStAtr').value = 4; $('bStMult').value = 1.0; $('bExit').value = 'pure'; bCandleType = 'ha'; };
  $('bPresetHa14').onclick = () => { $('bTf').value = '1m'; $('bModel').value = 'ha_st'; $('bStAtr').value = 4; $('bStMult').value = 1.4; $('bExit').value = 'pure'; bCandleType = 'ha'; };
  $('bPresetEma9').onclick = () => { $('bTf').value = '1m'; $('bModel').value = 'ema'; $('bFast').value = 9; $('bSlow').value = 21; $('bExit').value = 'pure'; bCandleType = 'normal'; };
  $('bCopyDemo').onclick = () => applyStrategyToTarget({
    tf: $('bTf').value, model: $('bModel').value, emaFast: Number($('bFast').value), emaSlow: Number($('bSlow').value),
    stAtr: Number($('bStAtr').value), stMult: Number($('bStMult').value), exitMode: $('bExit').value,
    sizingMode: $('bSizing').value, leverage: Number($('bLev').value), marginPct: clampPct($('bMarginPct').value),
  }, 'demo');

  const testFields = ['Coin','Tf','Cap','Days','Lev','Model','Fast','Slow','StAtr','StMult','Macd','Adx','Exit','Sizing','MarginPct','Fee','Slip','End'];
  const basket = ['BTC','ETH','SOL','ADA','PEPE'];
  const haPreset = { Tf:'1m', Model:'ha_st', StAtr:2, StMult:3, Exit:'pure' };
  const haExample = { ...haPreset, Cap:100, Days:7, Lev:3, Sizing:'leverage_compound', MarginPct:80, Fee:5, Slip:3, End:'' };
  let running = false;
  function refreshTest(){
    const ha = $('bModel').value === 'ha_st';
    $('bAtrField').hidden = $('bMultField').hidden = !ha;
    $('bFast').closest('label').hidden = ha;
    $('bMacd').closest('label').hidden = !['macd','ema_adx'].includes($('bModel').value);
    const name = ha ? 'Heikin Ashi + Supertrend '+$('bStAtr').value+'/'+$('bStMult').value : $('bModel').selectedOptions[0]?.textContent;
    $('bSummary').textContent = [name,$('bTf').value,$('bCap').value+' USD',$('bDays').value+' dni',$('bLev').value+'×',
      'koszt na stronę '+$('bFee').value+' + '+$('bSlip').value+' pb', $('bEnd').value ? 'do '+$('bEnd').value.replace('T',' ')+' UTC':'do ostatniej pełnej świecy'].join(' · ');
    for(const el of $('bCoins').children) el.setAttribute('aria-pressed',String(fullCoin(el.dataset.coin)===fullCoin($('bCoin').value)));
  }
  function applyTest(values) {
    for(const k of testFields) if(Object.hasOwn(values,k)) $('b'+k).value = values[k];
    bCandleType = $('bModel').value.startsWith('ha_')?'ha':'normal';
    syncCushionUI('bMarginPct', 'bCushionInfo', () => $('bCap').value, () => $('bLev').value);
    refreshTest();
    if(!running) $('bFeedback').textContent = 'Ustawienia gotowe. Uruchom backtest lub porównaj 5 walut.';
  }
  function openTestHash(){
    if(location.hash==='#lab'){setTab('lab');return;}
    if(location.hash==='#ha23'){applyTest({...haExample,Coin:'BTC-USDT-SWAP'});setTab('backtest');return;}
    if(!location.hash.startsWith('#test?'))return;
    const params = new URLSearchParams(location.hash.slice(6)), values={};
    for(const k of testFields){
      const el=$('b'+k), v=params.get(k);
      const probe=el.cloneNode(true);
      probe.value=v??'';
      if(v==null || (k==='Coin' && !/^[A-Z0-9]{1,30}-(USDT|USDC|USD|USDG)-SWAP$/.test(v))
        || (k!=='End' && !v) || probe.value!==v || !probe.checkValidity()){
        toast('Nieprawidłowy link do testu. Sprawdź ustawienia.',6000);return;
      }
      values[k]=v;
    }
    applyTest(values);
    setTab('backtest');
  }
  function testPayload(){
    for(const k of testFields){
      const el=$('b'+k);
      if(!el.checkValidity() || (k!=='End' && !el.value.trim())){
        if(el.closest('details'))el.closest('details').open=true;
        el.reportValidity();throw Error('Sprawdź pola formularza testu.');
      }
    }
    if(!/^[A-Z0-9]{1,30}-(USDT|USDC|USD|USDG)-SWAP$/.test(fullCoin($('bCoin').value)))throw Error('Wybierz kontrakt z listy.');
    const endAt=$('bEnd').value ? Date.parse($('bEnd').value+'Z') : Date.now();
    if(!Number.isFinite(endAt)||endAt<=0||endAt>Date.now())throw Error('Podaj poprawny koniec okresu w UTC, bez przyszłych dat.');
    return {
        id: fullCoin($('bCoin').value),
        timeframe: $('bTf').value,
        capital: Number($('bCap').value) || 40000,
        days: Number($('bDays').value) || 3,
        leverage: Number($('bLev').value) || 10,
        model: $('bModel').value,
        emaFast: Number($('bFast').value) || 9,
        emaSlow: Number($('bSlow').value) || 21,
        stAtr: Number($('bStAtr').value) || 4,
        stMult: Number($('bStMult').value) || 1.4,
        macdSignal: Number($('bMacd')?.value) || 9,
        adxMin: Number($('bAdx')?.value) || 20,
        exitMode: $('bExit').value,
        sizingMode: $('bSizing').value,
        marginPct: clampPct($('bMarginPct').value),
        candleType: ($('bModel').value.startsWith('ha_') ? 'ha' : 'normal'),

        feeBps:Number($('bFee').value),slippageBps:Number($('bSlip').value),endAt,
        maxPositions:$('bSizing').value==='margin_slot'?5:1,
    };
  }
  $('bShare').onclick = async () => {
    try {
      const cfg=testPayload();
      const p = new URLSearchParams(testFields.map(k=>[k,k==='Coin'?cfg.id:$('b'+k).value]));
      const link=location.origin+location.pathname+'#test?'+p;
      try{await navigator.clipboard.writeText(link);toast('Skopiowano link do ustawień testu.');}
      catch {window.prompt('Skopiuj link do ustawień',link);}
    }catch(e){toast(e.message);}
  };
  $('qOpenHa').onclick=()=>{applyTest({...haExample,Coin:fullCoin($('qCoin').value)});setTab('backtest');};
  $('bExample').onclick=()=>applyTest(haExample);
  $('bPresetHa23').onclick=()=>applyTest(haPreset);
  $('bCoins').onclick=e=>{if(e.target.dataset.coin)applyTest({Coin:fullCoin(e.target.dataset.coin)});};
  $('backtest').addEventListener('input',refreshTest);
  for(const id of ['bPresetHa1','bPresetHa14','bPresetEma9'])$(id).addEventListener('click',refreshTest);
  async function executeBacktestFromForm(tfOverride=null, multi=false) {
    if(running)return;
    if(tfOverride)$('bTf').value=tfOverride;
    refreshTest();
    const status=$('bFeedback'), compare=$('bCompare');
    try{
      const payload=testPayload();
      const ids=multi?basket.map(fullCoin):[payload.id];
      running=true;
      $('bRunBtn').disabled=$('bBatch').disabled=true;
      compare.replaceChildren();
      if(detachBackCtrl){detachBackCtrl();detachBackCtrl=null;}
      bDetail=null;bSelectedRun=null;$('bResults').replaceChildren();
      if(multi){
        const caption=document.createElement('p');
        caption.textContent='Każda waluta ma osobny kapitał. '+$('bSummary').textContent;
        const table=document.createElement('table');
        table.innerHTML='<thead><tr><th>Waluta</th><th>Saldo USD</th><th>Netto USD</th><th>Obsunięcie</th><th>Transakcje</th><th>Wykres</th></tr></thead><tbody></tbody>';
        compare.append(caption,table);
      }
      let completed=0, last;
      for(const [i,id] of ids.entries()){
        status.textContent='Test '+(i+1)+'/'+ids.length+' · '+id;
        const row=multi?compare.querySelector('tbody').insertRow():null;
        if(row)row.insertCell().textContent=shortCoin(id);
        try{
          const r=await Engine.runSingleBacktest({...payload,id});
          last=r; completed++;
          if(row){
            for(const val of [fmt(r.equity),fmt(r.net),pct(r.maxDrawdown),r.count])row.insertCell().textContent=val;
            row.cells[2].className=cls(r.net);
            const view=document.createElement('button');view.textContent='Pokaż';view.className='secondary';
            const runId=r.runId;
            view.onclick=async()=>{await loadBackDetail(runId);status.textContent='Wynik poniżej · '+id;$('bResults').scrollIntoView({behavior:'smooth'});};
            row.insertCell().append(view);
          }
        }catch(e){if(!row)throw e;const cell=row.insertCell();cell.colSpan=5;cell.textContent=e.message;}
      }
      if(last && completed){
        bDetail=last;bSelectedRun=last.runId;bCandleType=last.candleType;
        bViewSize=Math.min(240,last.priceBars.length);bViewStart=Math.max(0,last.priceBars.length-bViewSize);
        renderBackDetail();
        await loadSavedHistories();
      }
      status.textContent='Ukończono '+completed+'/'+ids.length+' testów.'+(last?' Wynik poniżej · '+last.id+' · '+last.label:' Sprawdź dostęp do OKX.');
    }catch(e){status.textContent=e.message;toast(e.message,6000);}
    finally{running=false;$('bRunBtn').disabled=$('bBatch').disabled=false;}
  }
  $('bRunBtn').onclick=()=>executeBacktestFromForm();
  $('bBatch').onclick=()=>executeBacktestFromForm(null,true);

  async function loadBackDetail(runId) {
    if (!runId) return;
    const found = await Storage.getBacktest(runId);
    if (!found) { toast('Nie znaleziono zapisanego backtestu.'); return; }
    bSelectedRun = runId;
    bDetail = found;
    bCandleType = found.candleType || (found.model?.startsWith('ha_') ? 'ha' : 'normal');
    bViewSize = Math.min(240, Math.max(30, found.priceBars?.length || 240));
    bViewStart = Math.max(0, (found.priceBars?.length || 0) - bViewSize);
    renderBackDetail();
  }

  let detachBackCtrl = null;
  function renderBackDetail() {
    const r = bDetail;
    if (!r) return;
    const hasBars = Array.isArray(r.priceBars) && r.priceBars.length > 0;
    $('bResults').innerHTML = `
      ${r.wipedOut ? `<div class="wiped-banner"><b>⚠ KONTO WYCZYSZCZONE (saldo ≤ 0 USD)!</b> Zmniejsz wjazd (poduszkę), dźwignię albo włącz Stop Loss.</div>` : ''}
      <div class="metrics">
        <article><span>Wynik netto (po prowizjach)</span><strong class="${cls(r.net)}">${usd(r.net)}</strong><small>${pct(r.returnPct)} · saldo ${money(r.equity)}</small></article>
        <article><span>Wynik brutto (przed prowizją)</span><strong class="${cls(r.gross)}">${usd(r.gross)}</strong><small>${pct(r.grossReturnPct)} · prowizje ${money(r.fees)}</small></article>
        <article><span>Transakcje / Trafność</span><strong>${r.count} / ${r.winRate == null ? '—' : fmt(r.winRate, 1) + '%'}</strong><small>Profit factor: ${fmt(r.profitFactor)}</small></article>
        <article><span>Max obsunięcie / Nominał</span><strong class="bad">${fmt(r.maxDrawdown, 1)}%</strong><small>Pozycja: ${money(r.maxNotional)} (${r.leverage}×)</small></article>
      </div>
      <article class="panel chart-panel">
        <div class="chart-top">
          <div>
            <h3>${esc(shortCoin(r.id))} · ${esc(r.label)} (${esc(r.timeframe)})</h3>
            <p class="muted tiny">${dt(r.from)} – ${dt(r.to)} · ${r.bars} świec · ${r.feeBps??5} + ${r.slippageBps??2} pb na stronę</p>
          </div>
          <div class="chart-controls-inline">
            <select id="bChartTf" class="tf-sel" title="Przelicz wykres na innym interwale">
              ${['1m', '5m', '15m', '1H', '4H', '1D'].map(t => `<option value="${t}" ${r.timeframe === t ? 'selected' : ''}>TF: ${t}</option>`).join('')}
            </select>
            <select id="bCandleSel" class="ha-sel">
              <option value="normal" ${bCandleType === 'normal' ? 'selected' : ''}>Świece klasyczne</option>
              <option value="ha" ${bCandleType === 'ha' ? 'selected' : ''}>Heikin Ashi</option>
            </select>
            <button type="button" class="secondary icon-btn" id="bZoomIn">+</button>
            <button type="button" class="secondary icon-btn" id="bZoomOut">−</button>
            <select id="bZoomSel">
              <option value="30">30 świec</option>
              <option value="60">60 świec</option>
              <option value="120">120 świec</option>
              <option value="240" selected>240 świec</option>
              <option value="500">500 świec</option>
              <option value="1000">1000 świec</option>
              <option value="ALL">Wszystkie</option>
            </select>
          </div>
        </div>
        ${hasBars ? `
          <canvas id="backChart" class="live-canvas" width="1100" height="440"></canvas>
          <div class="chart-nav-bar">
            <button type="button" class="secondary" id="bNavStart">|◀ Start</button>
            <button type="button" class="secondary" id="bNavPrev">◀</button>
            <input id="backScroll" type="range" min="0" max="0" value="0" class="scroll-slider">
            <button type="button" class="secondary" id="bNavNext">▶</button>
            <button type="button" class="secondary" id="bNavEnd">Koniec ▶|</button>
          </div>
          <div class="legend-row">
            <span class="leg"><i class="sw mint"></i>Szybka EMA / ST UP / MACD</span>
            <span class="leg"><i class="sw red"></i>Wolna EMA / ST DOWN / Signal</span>
            <span class="leg"><i class="ring-dot"></i>Dokładne przecięcie</span>
            <span class="good">● B = LONG</span><span class="bad">● S = SHORT</span><span>⇄ = odwrócenie</span>
            <span class="hover-info" id="backHover">Przeciągaj wykres · kółko myszy = zoom · dwuklik = reset</span>
          </div>` : '<p class="muted">Brak świec w tym zapisie.</p>'}
      </article>
      <article class="panel">
        <div class="panelhead"><h3>Krzywa kapitału</h3><span class="muted tiny">${r.compareCompound ? `Procent składany: ${usd(r.compareCompound.net)}` : r.compareFixed ? `Stała pozycja: ${usd(r.compareFixed.net)}` : ''}</span></div>
        <canvas id="backEqChart" class="eq-canvas" width="1100" height="220"></canvas>
      </article>
      <article class="panel">
        <div class="panelhead"><h3>Transakcje (${r.count}) — kliknij wiersz, aby przejść na wykresie</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Wejście</th><th>Strona</th><th>Nominał</th><th>Cena wej.</th><th>Wyjście</th><th>Cena wyj.</th><th>Powód</th><th>Brutto</th><th>Prowizja</th><th>Netto</th></tr></thead>
            <tbody id="bTradeRows">${(r.trades || []).map((t, i) => `
              <tr class="selectable" data-idx="${i}">
                <td>${dt(t.time)}</td><td>${sideBadge(t.side)}</td><td>${money(t.notional)}</td>
                <td>${price(t.entry)}</td><td>${dt(t.exitTime)}</td><td>${price(t.exit)}</td>
                <td>${esc(t.reason)}</td><td class="${cls(t.gross)}">${usd(t.gross)}</td>
                <td class="warn">${money(t.fees)}</td><td class="${cls(t.pnl)}"><b>${usd(t.pnl)}</b></td>
              </tr>`).join('')}</tbody>
          </table>
        </div>
      </article>`;

    if (hasBars) {
      StrategyReport.mount($('bTradeRows'),r,()=>({candle:bCandleType}));
      if (detachBackCtrl) detachBackCtrl();
      detachBackCtrl = Charts.attachChartController($('backChart'), $('backScroll'),
        () => ({ total: bDetail?.priceBars?.length || 0, viewSize: bViewSize, viewStart: bViewStart, setView: (s, sz) => { bViewStart = s; bViewSize = sz; } }),
        drawBackPriceOnly
      );
      $('bChartTf').onchange = () => {
        // Re-run backtest with same parameters on the new selected timeframe!
        $('bCoin').value = r.id;
        $('bModel').value = r.model;
        $('bFast').value = r.emaFast;
        $('bSlow').value = r.emaSlow;
        $('bStAtr').value = r.stAtr;
        $('bStMult').value = r.stMult;
        $('bExit').value = r.exitMode;
        $('bSizing').value = r.sizingMode;
        $('bMarginPct').value = r.marginPct || 80;
        $('bLev').value = String(r.leverage || 10);
        $('bCap').value = r.startBalance;
        $('bDays').value = r.days || 3;
        applyTest({Fee:r.feeBps??5,Slip:r.slippageBps??2,Macd:r.macdSignal??9,Adx:r.adxMin??20,
          End:new Date(r.to+Strategy.MS[r.timeframe]).toISOString().slice(0,16)});
        executeBacktestFromForm($('bChartTf').value);
      };
      $('bCandleSel').onchange = () => { bCandleType = $('bCandleSel').value; drawBackCharts(); };
      $('bZoomSel').onchange = () => {
        const v = $('bZoomSel').value;
        bViewSize = v === 'ALL' ? r.priceBars.length : (Number(v) || 240);
        bViewStart = Math.max(0, r.priceBars.length - bViewSize);
        drawBackPriceOnly();
      };
      $('bZoomIn').onclick = () => { bViewSize = Math.max(20, Math.round(bViewSize * 0.72)); bViewStart = Math.max(0, r.priceBars.length - bViewSize); drawBackPriceOnly(); };
      $('bZoomOut').onclick = () => { bViewSize = Math.min(r.priceBars.length, Math.round(bViewSize * 1.4)); bViewStart = Math.max(0, r.priceBars.length - bViewSize); drawBackPriceOnly(); };
      $('bNavStart').onclick = () => { bViewStart = 0; drawBackPriceOnly(); };
      $('bNavPrev').onclick = () => { bViewStart = Math.max(0, bViewStart - Math.max(10, Math.floor(bViewSize / 2))); drawBackPriceOnly(); };
      $('bNavNext').onclick = () => { bViewStart = Math.min(Math.max(0, r.priceBars.length - bViewSize), bViewStart + Math.max(10, Math.floor(bViewSize / 2))); drawBackPriceOnly(); };
      $('bNavEnd').onclick = () => { bViewStart = Math.max(0, r.priceBars.length - bViewSize); drawBackPriceOnly(); };
      $('bTradeRows').querySelectorAll('tr[data-idx]').forEach(row => {
        row.onclick = () => {
          const t = r.trades[Number(row.dataset.idx)];
          const idx = Charts.barIndex(r.priceBars.map(z => z[0]), t.time);
          const exit = Charts.barIndex(r.priceBars.map(z => z[0]), t.exitTime);
          bViewSize = Math.min(r.priceBars.length, [60,120,240,500,1000].find(n=>n>=exit-idx+25) || r.priceBars.length);
          bViewStart = Math.max(0, Math.min(r.priceBars.length-bViewSize,Math.floor((idx+exit-bViewSize)/2)));
          $('bZoomSel').value = bViewSize === r.priceBars.length?'ALL':String(bViewSize);
          drawBackPriceOnly();
          $('backChart').scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
      });
    }
    drawBackCharts();
  }

  function drawBackPriceOnly(cx = null, cy = null) {
    if (!bDetail?.priceBars?.length || !$('backChart')) return;
    const bars = Charts.formatBackBars(bDetail.priceBars);
    const maxStart = Math.max(0, bars.length - bViewSize);
    bViewStart = Math.max(0, Math.min(maxStart, bViewStart));
    $('backScroll').max = String(maxStart);
    $('backScroll').value = String(bViewStart);
    Charts.drawCandleChart($('backChart'), {
      bars, trades: bDetail.trades || [], candleType: bCandleType, model: bDetail.model,
      viewStart: bViewStart, viewSize: bViewSize, crossX: cx, crossY: cy, hoverEl: $('backHover'),
    });
  }
  function drawBackCharts() {
    if (activeTab !== 'backtest' || !bDetail) return;
    drawBackPriceOnly();
    if ($('backEqChart')) Charts.drawEquityChart($('backEqChart'), bDetail.curve, bDetail.startBalance);
  }

  // ---------------- Load Saved IndexedDB Histories ----------------
  async function loadSavedHistories() {
    bHistList = await Storage.listBacktests(50);
    $('bHistCount').textContent = String(bHistList.length);
    $('bHistRows').innerHTML = bHistList.length ? bHistList.map(r => `
      <tr class="${r.runId === bSelectedRun ? 'selected-row' : ''}">
        <td>${dt(r.created)}</td><td><b>${esc(shortCoin(r.id))}</b></td><td>${esc(r.timeframe || '—')}</td>
        <td>${esc(r.label || r.model || '—')}</td><td>${r.leverage || 1}×</td><td>${r.count ?? '—'}</td>
        <td class="${cls(r.gross ?? r.net)}">${usd(r.gross ?? r.net)}</td>
        <td class="${cls(r.net)}"><b>${usd(r.net)}</b></td>
        <td class="${cls(r.returnPct)}">${pct(r.returnPct)}</td>
        <td><button class="secondary b-open" data-id="${esc(r.runId)}">Otwórz</button></td>
      </tr>`).join('') : '<tr><td colspan="10" class="empty">Brak zapisanych backtestów w tej przeglądarce</td></tr>';
    $('bHistRows').querySelectorAll('.b-open').forEach(b => b.onclick = () => loadBackDetail(b.dataset.id));

    autoHistoryList = await Storage.listAutoTests(25);
    $('aHistory').innerHTML = autoHistoryList.length
      ? autoHistoryList.map(h => `<option value="${esc(h.run)}">${dt(h.created)} · ${h.ids.length} walut · ${h.days}d · ${esc(h.winner)}</option>`).join('')
      : '<option value="">Brak zapisanych AutoTestów</option>';
    if (!qBestResult && autoHistoryList.length) {
      const latestQuick = autoHistoryList.find(h => h.kind === 'quick') || autoHistoryList[0];
      const loaded = await Storage.getAutoTest(latestQuick.run);
      if (loaded?.ranking?.length) { qBestResult = loaded; renderQuickBest(); }
    }
    if (!autoData && autoHistoryList.length) {
      autoData = await Storage.getAutoTest(autoHistoryList[0].run);
      populateAutoFilters();
      renderAutoRows();
    }
  }

  // ---------------- Main Render Loop ----------------
  function render() {
    const S = Engine.getState();
    $('clock').textContent = tm(Date.now());
    $('network').textContent = S.connection === 'Połączono' ? `OKX: Połączono` : S.connection;
    $('network').className = 'pill ' + (S.connection === 'Połączono' ? 'good' : 'warn');
    $('scanState').textContent = S.paused ? 'PAUSE' : 'ON';
    $('scanLight').classList.toggle('on', !S.paused && S.lastQuotes > 0);
    $('scanText').textContent = S.paused ? 'Skaner wstrzymany' : `${S.scanProgress.done}/${S.scanProgress.total} walut`;
    $('scanBar').style.width = S.scanProgress.total ? `${(S.scanProgress.done / S.scanProgress.total) * 100}%` : '0%';
    $('btnPause').textContent = S.paused ? 'Wznów skan' : 'Wstrzymaj skan';

    $('demoState').textContent = S.demoArmed ? 'ON' : 'OFF';
    $('demoLight').classList.toggle('on', S.demoArmed);
    $('btnDemoArm').textContent = S.demoArmed ? 'Wyłącz auto DEMO' : 'Włącz auto DEMO';
    $('topDemoBadge').textContent = S.demoArmed ? 'DEMO: AUTO ON' : 'DEMO: OFF';
    $('topDemoBadge').className = 'pill ' + (S.demoArmed ? 'good' : 'paper');
    $('demoRiskText').textContent = `${S.config.sizingMode === 'margin_slot' ? 'Sloty' : 'Skład.'} · ${S.config.leverage}× · max ${S.config.maxPositions} poz.`;

    if (S.availableInstruments?.length && !$('instrumentList').children.length) {
      $('instrumentList').innerHTML = S.availableInstruments.map(id => `<option value="${esc(id)}"></option>`).join('');
      $('mChartAnyCoin').innerHTML = '<option value="">Inna waluta…</option>' + S.availableInstruments.map(id => `<option value="${esc(id)}">${esc(shortCoin(id))}</option>`).join('');
    }
    if (!$('qPreset').children.length) {
      $('qPreset').innerHTML = Strategy.STRATEGY_PRESETS.map(p => `<option value="${esc(p.id)}" ${p.id === 'ema_9_21' ? 'selected' : ''}>${esc(p.label)}</option>`).join('');
    }
    if ($('mDeskInd') && $('mDeskInd').children.length <= 1) {
      $('mDeskInd').innerHTML = '<option value="">Według strategii</option>' +
        Strategy.STRATEGY_PRESETS.map(p => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('');
    }

    if (!monInitialized) {
      monInitialized = true;
      monCoins = S.demoList?.length ? [...S.demoList] : ['BTC-USDT-SWAP', 'ETH-USDT-SWAP', 'SOL-USDT-SWAP', 'XRP-USDT-SWAP', 'DOGE-USDT-SWAP'];
      monChartCoin = monCoins[0];
      monChartTf = S.config.timeframe || '1m';
      monSplitMode = S.config.splitMode || 'equal';
      monSlotAllocs = { ...(S.config.slotAllocations || {}) };
      $('mTf').value = monChartTf;
      $('mChartTf').value = monChartTf;
      $('mModel').value = S.config.model || 'ema';
      $('mExit').value = S.config.exitMode || 'pure';
      $('mLev').value = String(S.config.leverage || 10);
      $('mSizing').value = S.config.sizingMode || 'margin_slot';
      $('mMarginPct').value = S.config.marginPct || 80;
      $('mSlotPctInput').value = S.config.slotPct || 20;
      $('mFast').value = S.config.emaFast || 9;
      $('mSlow').value = S.config.emaSlow || 21;
      $('mStAtr').value = S.config.stAtr || 4;
      $('mStMult').value = S.config.stMult || 1.4;
      if ($('mMacd')) $('mMacd').value = S.config.macdSignal || 9;
      $('mAdx').value = S.config.adxMin || 20;
      $('mStopPct').value = S.config.stopPct || 1;
      $('mMaxPos').value = S.config.maxPositions || 5;
      $('mCapital').value = S.config.startBalance || 40000;
      $('mCandleType').value = S.config.candleType || 'normal';
      toggleParamInputs();
      renderCoinChips();
      syncCushionUI('mMarginPct', 'mCushionInfo', () => $('mCapital').value, () => $('mLev').value);
      renderCapitalSplitPanel();
    }

    const acc = S.account;
    $('mEquity').textContent = money(acc.equity);
    $('mBalance').textContent = `Saldo: ${money(acc.balance)}`;
    $('mDaily').textContent = usd(acc.dailyPnl);
    $('mDaily').className = cls(acc.dailyPnl);
    $('mRealized').textContent = `Zrealizowane: ${usd(acc.realized)}`;
    $('mPosCount').textContent = `${acc.positions.length} / ${S.config.maxPositions}`;
    $('mMargin').textContent = `Użyty margin: ${money(acc.marginUsed)} · wolny: ${money(Math.max(0, acc.equity - acc.marginUsed))}`;
    $('mStrat').textContent = Strategy.strategyLabel(S.config);
    $('mStratSub').textContent = `${S.config.timeframe} · ${S.config.leverage}× · ${S.config.exitMode === 'pure' ? 'Tylko przecięcia' : S.config.exitMode}`;
    $('mOpenBadge').textContent = `${acc.positions.length} / ${S.config.maxPositions}`;
    $('mScanTime').textContent = `Skan: ${tm(S.lastScan)}`;

    $('mOpenRows').innerHTML = acc.positions.length ? acc.positions.map(p => `
      <tr>
        <td><b>${esc(shortCoin(p.id))}</b></td><td>${sideBadge(p.side)}</td><td>${p.leverage}×</td>
        <td>${money(p.margin)}</td><td>${money(p.entry * p.qty)}</td><td>${price(p.entry)}</td><td>${price(p.last)}</td>
        <td class="${cls(p.unrealized)}"><b>${usd(p.unrealized)}</b></td>
        <td><button class="secondary m-close-one" data-id="${esc(p.id)}">Zamknij</button></td>
      </tr>`).join('') : '<tr><td colspan="9" class="empty">Brak otwartych pozycji Demo</td></tr>';
    $('mOpenRows').querySelectorAll('.m-close-one').forEach(b => b.onclick = () => Engine.closeDemoById(b.dataset.id));

    $('mScanRows').innerHTML = (S.signals || []).map(r => `
      <tr class="${r.id === monChartCoin ? 'selected-row' : ''}">
        <td><b>${esc(shortCoin(r.id))}</b></td>
        <td>${price(r.quote?.last)}</td>
        <td class="${cls(r.quote?.change ?? 0)}">${pct(r.quote?.change)}</td>
        <td>${r.proximityPct == null ? '—' : fmt(r.proximityPct, 3) + '%'}</td>
        <td>${sideBadge(r.status)}</td>
        <td><button class="secondary m-pick" data-id="${esc(r.id)}">Pokaż</button></td>
      </tr>`).join('');
    $('mScanRows').querySelectorAll('.m-pick').forEach(b => b.onclick = () => {
      monChartCoin = b.dataset.id;
      monFollowLive = true;
      renderCoinChips();
      fetchMonitorCandles(true);
    });

    $('mLogs').innerHTML = (S.logs || []).slice(0, 60).map(l => `
      <div class="log"><time>${tm(l.ts)}</time><b class="${esc(l.kind)}">${esc(l.kind)}</b><span>${esc(l.msg)}</span></div>
    `).join('');

    // Positions tab
    $('pdEquity').textContent = money(acc.equity);
    $('pdUnreal').textContent = usd(acc.unrealized);
    $('pdUnreal').className = cls(acc.unrealized);
    $('pdRealized').textContent = usd(acc.realized);
    $('pdRealized').className = cls(acc.realized);
    $('pdGross').textContent = `Brutto: ${usd(acc.realizedGross)} · Prow.: ${money(acc.realizedFees)}`;
    $('pdCount').textContent = acc.closedCount;
    $('pdWin').textContent = `Trafność: ${acc.winRate == null ? '—' : fmt(acc.winRate, 1) + '%'}`;
    $('pdOpenRows').innerHTML = acc.positions.length ? acc.positions.map(p => `
      <tr>
        <td><b>${esc(p.id)}</b></td><td>${sideBadge(p.side)}</td><td>${p.leverage}×</td>
        <td>${money(p.margin)}</td><td>${price(p.contracts)}</td><td>${money(p.entry * p.qty)}</td>
        <td>${price(p.entry)}</td><td>${price(p.last)}</td>
        <td class="${cls(p.unrealized)}"><b>${usd(p.unrealized)}</b></td>
        <td><button class="secondary pd-close" data-id="${esc(p.id)}">Zamknij</button></td>
      </tr>`).join('') : '<tr><td colspan="10" class="empty">Brak otwartych pozycji Demo</td></tr>';
    $('pdOpenRows').querySelectorAll('.pd-close').forEach(b => b.onclick = () => Engine.closeDemoById(b.dataset.id));

    $('pdTradeRows').innerHTML = (S.demoTrades || []).length ? S.demoTrades.map(t => `
      <tr>
        <td>${dt(t.exitTime)}</td><td><b>${esc(shortCoin(t.id))}</b></td><td>${sideBadge(t.side)}</td>
        <td>${price(t.entry)}</td><td>${price(t.exit)}</td><td>${esc(t.reason)}</td>
        <td class="${cls(t.gross ?? t.pnl)}">${usd(t.gross ?? t.pnl)}</td>
        <td class="warn">${money((t.entryFee || 0) + (t.exitFee || 0))}</td>
        <td class="${cls(t.pnl)}"><b>${usd(t.pnl)}</b></td>
      </tr>`).join('') : '<tr><td colspan="9" class="empty">Brak zamkniętych transakcji Demo</td></tr>';

    // Optimizer progress (QuickTest / AutoTest)
    if (S.optJob) {
      if (S.optJob.kind === 'quick') {
        $('qProgBar').style.width = (S.optJob.progress || 0) + '%';
        $('qStatus').textContent = `${S.optJob.phase} (${S.optJob.progress || 0}%)`;
      } else {
        $('aProgBar').style.width = (S.optJob.progress || 0) + '%';
        $('aStatus').textContent = `${S.optJob.phase} (${S.optJob.progress || 0}%)`;
        $('aLog').textContent = (S.optJob.log || []).slice(-4).join(' · ');
      }
    }

    // Backtest progress
    if (S.backtestBusy && S.backtestProgress) {
      const bp = S.backtestProgress;
      $('bStatus').textContent = `${bp.phase} (${bp.received}/${bp.expected})`;
      $('bProgBar').style.width = bp.expected ? Math.min(99, (bp.received / bp.expected) * 100) + '%' : '20%';
    } else if (!S.backtestBusy) {
      $('bStatus').textContent = 'Gotowy';
      $('bProgBar').style.width = '0%';
    }

    // Closed trade alert detection
    const newest = S.demoTrades?.[0];
    if (newest) {
      const uid = newest.uid || `${newest.exitTime}-${newest.id}`;
      if (lastSeenDemoTradeUid && lastSeenDemoTradeUid !== uid) {
        const win = (newest.pnl || 0) >= 0;
        triggerAlert(win ? 'WIN' : 'LOSS', `DEMO zamknięto ${shortCoin(newest.id)} ${newest.side}: ${usd(newest.pnl)}`,
          `Demo zamknięto ${shortCoin(newest.id)}. ${win ? 'Zysk' : 'Strata'} ${Math.abs(newest.pnl).toFixed(1)} dolarów.`);
      }
      lastSeenDemoTradeUid = uid;
    }

    if (activeTab === 'monitor') fetchMonitorCandles(false);
  }

  // ---------------- Boot ----------------
  bindAllCushions();
  updateQuickHint();
  updateProfileBadge();
  Engine.subscribe(render);
  loadSavedHistories().then(() => {
    render();
    refreshTest();
    openTestHash();
    window.addEventListener('hashchange', openTestHash);
    Engine.startLoop();
  });
  setInterval(() => { $('clock').textContent = tm(Date.now()); }, 1000);
  window.addEventListener('resize', () => {
    if (activeTab === 'monitor') drawMonChart();
    if (activeTab === 'quick' && qpData) drawPreviewChart();
    if (activeTab === 'autotest' && atpData) drawAtpChart();
    if (activeTab === 'backtest' && bDetail) drawBackCharts();
  });
})();
