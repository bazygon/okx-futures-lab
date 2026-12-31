/* ================================================================
 * OKX Futures Lab — Isolated Per-User Browser Storage
 * Everything is saved ONLY in the visitor's own browser
 * (localStorage + IndexedDB). Zero server mixing between users!
 * ================================================================ */
(function (global) {
  'use strict';

  const DB_NAME = 'okx_futures_lab_db_v1';
  const DB_VER = 1;
  const PREFIX = 'okx_flab_v1_';

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('backtests')) db.createObjectStore('backtests', { keyPath: 'runId' });
        if (!db.objectStoreNames.contains('autotests')) db.createObjectStore('autotests', { keyPath: 'run' });
        if (!db.objectStoreNames.contains('candles')) db.createObjectStore('candles', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  function idbOp(storeName, mode, fn) {
    return openDB().then(db => {
      if (!db) return null;
      return new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(storeName, mode);
          const store = tx.objectStore(storeName);
          const req = fn(store);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    });
  }

  function getLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function setLocal(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  async function saveBacktest(detail) {
    return idbOp('backtests', 'readwrite', s => s.put(detail));
  }

  async function getBacktest(runId) {
    return idbOp('backtests', 'readonly', s => s.get(runId));
  }

  async function deleteBacktest(runId) {
    return idbOp('backtests', 'readwrite', s => s.delete(runId));
  }

  async function listBacktests(limit = 50) {
    const all = (await idbOp('backtests', 'readonly', s => s.getAll())) || [];
    return all
      .sort((a, b) => (b.created || 0) - (a.created || 0))
      .slice(0, limit)
      .map(r => ({
        runId: r.runId, id: r.id, timeframe: r.timeframe, label: r.label,
        model: r.model, emaFast: r.emaFast, emaSlow: r.emaSlow,
        stAtr: r.stAtr, stMult: r.stMult, exitMode: r.exitMode,
        sizingMode: r.sizingMode, marginPct: r.marginPct, leverage: r.leverage,
        bars: r.bars, from: r.from, to: r.to, startBalance: r.startBalance,
        equity: r.equity, gross: r.gross, fees: r.fees, net: r.net,
        returnPct: r.returnPct, grossReturnPct: r.grossReturnPct,
        maxDrawdown: r.maxDrawdown, count: r.count, winRate: r.winRate,
        profitFactor: r.profitFactor, maxNotional: r.maxNotional, created: r.created,
      }));
  }

  async function saveAutoTest(output) {
    return idbOp('autotests', 'readwrite', s => s.put(output));
  }

  async function getAutoTest(runId) {
    return idbOp('autotests', 'readonly', s => s.get(runId));
  }

  async function listAutoTests(limit = 25) {
    const all = (await idbOp('autotests', 'readonly', s => s.getAll())) || [];
    return all
      .sort((a, b) => (b.created || 0) - (a.created || 0))
      .slice(0, limit)
      .map(o => ({
        run: o.run, kind: o.kind, created: o.created, ids: o.ids,
        timeframes: o.timeframes, days: o.days, capital: o.capital,
        leverage: o.leverage, exitMode: o.exitMode, tests: (o.rows || []).length,
        winner: o.bestOverall ? `${o.bestOverall.label} (${o.bestOverall.tf})` : '—',
        winnerReturn: o.bestOverall?.avgReturn ?? null,
      }));
  }

  async function getCandleCache(key) {
    const rec = await idbOp('candles', 'readonly', s => s.get(key));
    if (!rec) return null;
    return rec;
  }

  async function saveCandleCache(key, bars) {
    const trimmed = bars.slice(-26000);
    return idbOp('candles', 'readwrite', s => s.put({ key, updated: Date.now(), bars: trimmed }));
  }

  async function exportAllData() {
    const backtests = (await idbOp('backtests', 'readonly', s => s.getAll())) || [];
    const autotests = (await idbOp('autotests', 'readonly', s => s.getAll())) || [];
    return {
      version: 1,
      exportedAt: Date.now(),
      profileName: getLocal('profile_name', ''),
      config: getLocal('config', null),
      paper: getLocal('paper', null),
      logs: getLocal('logs', []),
      alerts: getLocal('alerts', null),
      backtests: backtests.slice(0, 20),
      autotests: autotests.slice(0, 10),
    };
  }

  async function importAllData(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Nieprawidłowy plik kopii zapasowej.');
    if (typeof payload.profileName === 'string') setLocal('profile_name', payload.profileName);
    if (payload.config) setLocal('config', payload.config);
    if (payload.paper) setLocal('paper', payload.paper);
    if (Array.isArray(payload.logs)) setLocal('logs', payload.logs);
    if (payload.alerts) setLocal('alerts', payload.alerts);
    if (Array.isArray(payload.backtests)) {
      for (const b of payload.backtests) {
        if (b && b.runId) await saveBacktest(b);
      }
    }
    if (Array.isArray(payload.autotests)) {
      for (const a of payload.autotests) {
        if (a && a.run) await saveAutoTest(a);
      }
    }
  }

  async function clearAllData() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach(k => localStorage.removeItem(k));
    const db = await openDB();
    if (db) {
      for (const name of ['backtests', 'autotests', 'candles']) {
        await idbOp(name, 'readwrite', s => s.clear());
      }
    }
  }

  global.Storage = {
    getLocal, setLocal,
    loadLab: () => idbOp('candles','readonly',s=>s.get('lab-wallets-v1')),
    saveLab: data => idbOp('candles','readwrite',s=>s.put({key:'lab-wallets-v1',...data})),
    saveBacktest, getBacktest, deleteBacktest, listBacktests,
    saveAutoTest, getAutoTest, listAutoTests,
    getCandleCache, saveCandleCache,
    exportAllData, importAllData, clearAllData,
  };
})(window);
