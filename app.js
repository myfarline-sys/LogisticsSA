const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbzL2ndLCGjaq2Is6ECW3o1Imf0iWumJ4-NMtyfiMjW-uhTzB3KPjSNpVbo3wHgGGFms/exec';
const LS_URL = 'sa_gas_url';
const LS_STAFF = 'sa_staff_name';
const LS_PASSCODE = 'sa_staff_passcode';
const LS_STAFF_VERIFIED = 'sa_staff_verified_v2';
const LS_MASTER = 'sa_master_cache';
const LS_QUEUE = 'sa_offline_queue';
const LS_DRAF = 'sa_staging_draf';

/* ==================== STORAN INDEXEDDB (DENGAN HAD MASA ANTI-SEKAT) ==================== */
const IDB_NAME = 'ShahAlamTrackerDB_V4';
const IDB_STORE = 'kv_store';
const IDB_TIMEOUT_MS = 2500;
let idbConn = null;

function openIdb() {
  return new Promise((resolve) => {
    if (!window.indexedDB) return resolve(null);
    if (idbConn) return resolve(idbConn);
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), IDB_TIMEOUT_MS);
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = (e) => {
        idbConn = e.target.result;
        idbConn.onversionchange = () => {
          try { idbConn.close(); } catch (err) {}
          idbConn = null;
        };
        finish(idbConn);
      };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch (e) { finish(null); }
  });
}

async function storeSet(key, val) {
  const db = await openIdb();
  if (db) {
    const ok = await new Promise((resolve) => {
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      };
      const timer = setTimeout(() => finish(false), IDB_TIMEOUT_MS);
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = () => finish(true);
        tx.onerror = () => finish(false);
        tx.onabort = () => finish(false);
      } catch (e) { finish(false); }
    });
    if (ok) return true;
  }
  try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
}

async function storeGet(key, fallback) {
  const db = await openIdb();
  if (db) {
    const val = await new Promise((resolve) => {
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      };
      const timer = setTimeout(() => finish(undefined), IDB_TIMEOUT_MS);
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => finish(req.result);
        req.onerror = () => finish(undefined);
        tx.onabort = () => finish(undefined);
      } catch (e) { finish(undefined); }
    });
    if (val !== undefined) return val;
  }
  // Migrasi automatik daripada localStorage V3 jika ada
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      storeSet(key, parsed);
      return parsed;
    }
  } catch (e) {}
  return fallback;
}

function safeLsGet(key, def = '') {
  try { return localStorage.getItem(key) || def; } catch (e) { return def; }
}
function safeLsSet(key, val) {
  try { localStorage.setItem(key, val); } catch (e) {}
}
function safeLsRemove(key) {
  try { localStorage.removeItem(key); } catch (e) {}
}

function getGasUrl() { return safeLsGet(LS_URL, DEFAULT_GAS_URL); }
function getStaffPasscode() { return safeLsGet(LS_PASSCODE, ''); }

// fetch dengan had masa supaya UI tidak tersangkut pada sambungan lemah
function fetchT(url, opts, ms) {
  const isPost = opts && opts.method === 'POST';
  const limit = ms || (isPost ? 45000 : 30000);
  const checkOk = (res) => {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res;
  };
  if (typeof AbortController === 'undefined') return fetch(url, opts).then(checkOk);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), limit);
  return fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal }))
    .then(checkOk)
    .finally(() => clearTimeout(timer));
}

// Tindakan baca melalui POST supaya nama staf & passcode tidak muncul dalam URL
function fetchRead(paramsObj) {
  return fetchT(getGasUrl(), {
    method: 'POST',
    body: JSON.stringify(Object.assign({
      staff: safeLsGet(LS_STAFF, ''),
      passcode: getStaffPasscode()
    }, paramsObj || {}))
  });
}

/* ==================== KESELAMATAN HTML, TARIKH TEMPATAN & PEMBANTU ==================== */
function escapeHtml(str) {
  const amp = String.fromCharCode(38);
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, amp + 'amp;')
    .replace(/</g, amp + 'lt;')
    .replace(/>/g, amp + 'gt;')
    .replace(/"/g, amp + 'quot;')
    .replace(/'/g, amp + '#39;');
}
function getLocalDateIso(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseValidPositiveLength(val) {
  const s = String(val === null || val === undefined ? '' : val).trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  return String(Math.round(n * 1000) / 1000);
}

function makeDraftId() {
  return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function debounce(fn, delay) {
  let timer = null;
  return function(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function togglePasswordVisibility(inputId, btnEl) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  if (btnEl) {
    btnEl.textContent = show ? '🙈' : '👁️';
    btnEl.setAttribute('aria-label', show ? 'Sembunyikan Passcode' : 'Tunjuk Passcode');
  }
}

function markAppBooted() {
  window.__SA_BOOTED = true;
  const box = document.getElementById('bootBanner');
  if (box) box.style.display = 'none';
}

/* ==================== KEADAAN APLIKASI ==================== */
let masterData = [];
let activeLots = [];
let archiveHistory = [];
let archiveHistoryLoaded = false;
let staging = [];
let offlineQueue = [];
let lotRollsCache = {};

let lotFilter = 'all';
let selectedLotKey = null;
let isSyncing = false;
let isSyncingQueue = false;
let isSubmitting = false;
let inFlightDraftIds = new Set();
let lastKnownDateIso = getLocalDateIso();
let hasBooted = false;
let localStatePromise = Promise.resolve();

// Had paparan DOM (elak lag di telefon)
let monitorLimit = 30;
let masterLimit = 40;
let modalLotLimit = 40;

const debouncedRenderMonitor = debounce(() => { monitorLimit = 30; renderMonitorLots(false); }, 250);
const debouncedRenderMaster = debounce(() => { masterLimit = 40; renderMasterList(false); }, 250);
const debouncedRenderModalLots = debounce(() => { modalLotLimit = 40; renderLotSwitcherModal(false); }, 200);

/* ==================== LOG MASUK WAJIB (PASSCODE PER STAF) ==================== */
function isStaffLoggedIn() {
  return safeLsGet(LS_STAFF_VERIFIED) === '1'
    && Boolean(safeLsGet(LS_STAFF).trim())
    && Boolean(getStaffPasscode());
}

function isStaffAuthError(result) {
  if (!result) return false;
  return result.code === 'STAFF_UNAUTHORIZED'
    || result.code === 'PASSCODE_INVALID'
    || result.code === 'PASSCODE_LIST_EMPTY'
    || result.code === 'STAFF_LIST_EMPTY'
    || result.code === 'UNAUTHORIZED';
}

function setLoginError(msg) {
  const errEl = document.getElementById('loginError');
  if (!errEl) return;
  if (!msg) {
    errEl.style.display = 'none';
    errEl.textContent = '';
    return;
  }
  errEl.textContent = msg;
  errEl.style.display = 'block';
}

function showLoginGate(errorMsg = '') {
  const appShell = document.getElementById('appShell');
  const gate = document.getElementById('loginGate');
  const frame = document.getElementById('saPrintFrame');
  if (frame) frame.remove();

  const setModal = document.getElementById('settingsModal');
  const lotModal = document.getElementById('lotSwitcherModal');
  if (setModal) setModal.style.display = 'none';
  if (lotModal) lotModal.style.display = 'none';

  if (appShell) appShell.style.display = 'none';
  if (gate) gate.style.display = 'flex';

  const urlInp = document.getElementById('loginUrlInput');
  if (urlInp) urlInp.value = getGasUrl();

  const passInp = document.getElementById('loginPasscodeInput');
  if (passInp) {
    passInp.value = '';
    passInp.type = 'password';
  }
  const passToggle = document.getElementById('loginPasscodeToggle');
  if (passToggle) {
    passToggle.textContent = '👁️';
    passToggle.setAttribute('aria-label', 'Tunjuk Passcode');
  }
  setLoginError(errorMsg);

  const inp = document.getElementById('loginStaffInput');
  if (inp) {
    inp.value = '';
    setTimeout(() => inp.focus(), 100);
  }
}

function unlockAppShell() {
  const gate = document.getElementById('loginGate');
  const appShell = document.getElementById('appShell');
  if (gate) gate.style.display = 'none';
  if (appShell) appShell.style.display = 'block';
  const hdr = document.getElementById('hdrStaff');
  if (hdr) hdr.textContent = safeLsGet(LS_STAFF, '-');
}

function forceLogout(reasonMsg = '') {
  safeLsRemove(LS_STAFF);
  safeLsRemove(LS_PASSCODE);
  safeLsRemove(LS_STAFF_VERIFIED);
  const hdr = document.getElementById('hdrStaff');
  if (hdr) hdr.textContent = '-';
  showLoginGate(reasonMsg);
}

function logoutStaff() {
  const cur = safeLsGet(LS_STAFF, '');
  const queuedRolls = offlineQueue.reduce((sum, b) => sum + (Array.isArray(b) ? b.length : 0), 0);
  const stagingRolls = staging.length;

  let extraNote = '';
  if (stagingRolls > 0 || queuedRolls > 0) {
    extraNote = `\n\nNota: Masih ada ${stagingRolls} roll Draf dan ${queuedRolls} roll Draf Offline dalam peranti. Rekod tersebut akan kekal selamat atas nama "${cur || 'staf asal'}".`;
  } else {
    extraNote = ' Draf offline yang belum dihantar akan kekal selamat dalam peranti.';
  }

  const msg = cur
    ? `Log keluar staf "${cur}"?${extraNote}`
    : 'Log keluar dari aplikasi?';
  if (!confirm(msg)) return;
  forceLogout('');
}

async function attemptLogin() {
  const nameRaw = (document.getElementById('loginStaffInput').value || '').trim();
  const passcodeRaw = (document.getElementById('loginPasscodeInput').value || '').trim();
  const urlRaw = (document.getElementById('loginUrlInput').value || '').trim();
  const advDetails = document.getElementById('loginAdvDetails');

  if (!nameRaw) return setLoginError('Sila masukkan nama staf anda.');
  if (!passcodeRaw) {
    document.getElementById('loginPasscodeInput').focus();
    return setLoginError('Sila masukkan passcode peribadi anda.');
  }

  if (urlRaw) safeLsSet(LS_URL, urlRaw);
  else safeLsRemove(LS_URL);

  const url = getGasUrl();
  if (!url) {
    if (advDetails) advDetails.open = true;
    return setLoginError('Sila masukkan URL Web App Google Apps Script.');
  }
  if (!navigator.onLine) {
    return setLoginError('Perlukan sambungan internet untuk pengesahan log masuk.');
  }

  const btn = document.getElementById('btnLoginSubmit');
  btn.disabled = true;
  btn.textContent = 'Mengesahkan...';
  setLoginError('');

  try {
    const res = await fetchT(url, {
      method: 'POST',
      body: JSON.stringify({ action: 'verifyLogin', staff: nameRaw, passcode: passcodeRaw })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const result = await res.json();

    if (result.status === 'ok' && result.staff) {
      safeLsSet(LS_STAFF, result.staff);
      safeLsSet(LS_PASSCODE, passcodeRaw);
      safeLsSet(LS_STAFF_VERIFIED, '1');
      unlockAppShell();
      showToast('✅ Log masuk disahkan: ' + result.staff);

      await localStatePromise;
      if (navigator.onLine && offlineQueue.length > 0) {
        await syncPendingQueue(false);
      }
      syncAll();
    } else {
      setLoginError(result.message || 'Nama staf atau passcode tidak sah.');
      const pEl = document.getElementById('loginPasscodeInput');
      if (pEl) {
        pEl.value = '';
        pEl.focus();
      }
    }
  } catch (e) {
    setLoginError('Gagal menyambung ke pelayan. Pastikan internet aktif dan URL Web App betul.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Log Masuk';
  }
}

/* ==================== PENYEMAK PERTUKARAN TARIKH TENGAH MALAM ==================== */
function syncTodayDateIfRolledOver() {
  const today = getLocalDateIso();
  if (today === lastKnownDateIso) return;

  const dateEl = document.getElementById('inpTarikh');
  if (dateEl && (!dateEl.value || dateEl.value === lastKnownDateIso)) {
    dateEl.value = today;
    updateSummaryFromInputs();
  }
  lastKnownDateIso = today;

  if (isStaffLoggedIn() && navigator.onLine && !isSyncing) {
    syncAll();
  }
}

/* ==================== PENGENDALI ACARA & KEKUNCI ENTER ==================== */
function setupKeyboardShortcuts() {
  const bindEnter = (id, handler) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handler();
      }
    });
  };

  bindEnter('loginPasscodeInput', () => attemptLogin());
  bindEnter('loginUrlInput', () => attemptLogin());

  bindEnter('inpFrom', () => {
    const toEl = document.getElementById('inpTo');
    if (toEl && !toEl.value.trim()) toEl.focus();
    else generateRange();
  });
  bindEnter('inpTo', () => generateRange());

  bindEnter('inpSingleRoll', () => {
    const lenEl = document.getElementById('inpSingleLen');
    const defLen = document.getElementById('inpDefaultLen').value.trim();
    if (lenEl && !lenEl.value.trim() && !defLen) {
      lenEl.focus();
    } else {
      addSingleRoll(true);
    }
  });
  bindEnter('inpSingleLen', () => addSingleRoll(true));
}

function setupDelegatedEvents() {
  const modalLotList = document.getElementById('modalLotList');
  if (modalLotList) {
    modalLotList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      if (act === 'pick-lot') {
        selectActiveLot(btn.dataset.lotKey || '', true);
        closeLotSwitcherModal();
      } else if (act === 'load-more-modal') {
        loadMoreModalLots();
      }
    });
  }

  const articleDropdown = document.getElementById('articleDropdown');
  if (articleDropdown) {
    articleDropdown.addEventListener('click', (e) => {
      const item = e.target.closest('[data-action="pick-article"]');
      if (!item) return;
      selectMasterArticle(item.dataset.article || '');
    });
  }

  const masterListBox = document.getElementById('masterListBox');
  if (masterListBox) {
    masterListBox.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      const art = btn.dataset.article || '';
      if (act === 'use-master') useMasterInInput(art);
      else if (act === 'edit-master') editMasterItem(art);
      else if (act === 'delete-master') deleteMasterItem(art);
      else if (act === 'load-more-master') loadMoreMaster();
    });
  }

  const lotMonitorList = document.getElementById('lotMonitorList');
  if (lotMonitorList) {
    lotMonitorList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const act = btn.dataset.action;
      if (act === 'archive-lot') {
        archiveLot(btn.dataset.article || '', btn.dataset.lotNo || '', btn);
      } else if (act === 'print-lot') {
        printLotA4(btn.dataset.lotKey || '', btn);
      } else if (act === 'select-lot') {
        selectActiveLot(btn.dataset.lotKey || '', true);
      } else if (act === 'toggle-rolls') {
        toggleLotRolls(Number(btn.dataset.idx), btn.dataset.lotKey || '');
      } else if (act === 'load-more-monitor') {
        loadMoreMonitor();
      }
    });
  }

  const stagingList = document.getElementById('stagingList');
  if (stagingList) {
    stagingList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="remove-staging"]');
      if (!btn) return;
      removeStaging(btn.dataset.draftId || '');
    });
    stagingList.addEventListener('change', (e) => {
      const inp = e.target.closest('[data-action="staging-len"]');
      if (!inp) return;
      updateRollLength(inp.dataset.draftId || '', inp.value);
    });
  }
}

async function bootApp() {
  if (hasBooted) return;
  hasBooted = true;

  try {
    lastKnownDateIso = getLocalDateIso();
    const dateEl = document.getElementById('inpTarikh');
    if (dateEl) dateEl.value = lastKnownDateIso;

    setupDelegatedEvents();
    setupKeyboardShortcuts();
    updateNetworkBadge();

    window.addEventListener('online', () => {
      updateNetworkBadge();
      syncTodayDateIfRolledOver();
      if (isStaffLoggedIn()) syncPendingQueue(false);
    });
    window.addEventListener('offline', updateNetworkBadge);
    window.addEventListener('focus', syncTodayDateIfRolledOver);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncTodayDateIfRolledOver();
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.ac-wrap')) {
        const dd = document.getElementById('articleDropdown');
        if (dd) dd.style.display = 'none';
      }
    });

    // Paparkan skrin dahulu supaya UI sentiasa muncul serta-merta walaupun IndexedDB perlahan
    const loggedIn = isStaffLoggedIn();
    if (!loggedIn) {
      showLoginGate('');
    } else {
      unlockAppShell();
    }
    markAppBooted();

    localStatePromise = loadLocalState().catch(() => {});
    await localStatePromise;

    if (loggedIn) {
      if (navigator.onLine && offlineQueue.length > 0) {
        await syncPendingQueue(false);
      }
      syncAll();
    }
  } catch (err) {
    if (typeof window.__showBootError === 'function') {
      window.__showBootError('⚠️ Ralat permulaan: ' + (err && err.message ? err.message : String(err)));
    }
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootApp);
} else {
  bootApp();
}

async function loadLocalState() {
  const hdr = document.getElementById('hdrStaff');
  if (hdr) hdr.textContent = safeLsGet(LS_STAFF, '-');

  const rawMaster = await storeGet(LS_MASTER, []);
  const rawStaging = await storeGet(LS_DRAF, []);
  const rawQueue = await storeGet(LS_QUEUE, []);

  // Sanitasi defensif supaya data cache lama/rosak tidak mematikan paparan
  masterData = (Array.isArray(rawMaster) ? rawMaster : [])
    .filter(m => m && typeof m === 'object' && m.article !== undefined && m.article !== null)
    .map(m => ({
      article: String(m.article || '').trim(),
      itemMaster: String(m.itemMaster || '').trim(),
      length: String(m.length === null || m.length === undefined ? '' : m.length).trim()
    }))
    .filter(m => m.article);

  staging = (Array.isArray(rawStaging) ? rawStaging : [])
    .filter(item => item && typeof item === 'object')
    .map(item => Object.assign({}, item, {
      _draftId: item._draftId || makeDraftId(),
      article: String(item.article || ''),
      itemMaster: String(item.itemMaster || ''),
      lotNo: String(item.lotNo || ''),
      rollNo: String(item.rollNo || ''),
      length: String(item.length === null || item.length === undefined ? '' : item.length)
    }));

  offlineQueue = (Array.isArray(rawQueue) ? rawQueue : []).filter(b => Array.isArray(b) && b.length > 0);

  updateMasterCounters();
  renderMasterList(false);
  renderActiveLotChips();
  renderStaging();
  updateQueueCounter();
}

function saveDraftLocal() {
  return storeSet(LS_DRAF, staging);
}
function saveQueueLocal() {
  updateQueueCounter();
  return storeSet(LS_QUEUE, offlineQueue);
}

function updateNetworkBadge() {
  const el = document.getElementById('netBadge');
  if (!el) return;
  el.textContent = navigator.onLine ? 'Online' : 'Offline';
  el.className = navigator.onLine ? 'badge-online' : 'badge-offline';
}

function showToast(msg, duration = 3500) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => { t.style.display = 'none'; }, duration);
}

function switchMainTab(tab) {
  document.getElementById('navInput').classList.toggle('active', tab === 'input');
  document.getElementById('navMonitor').classList.toggle('active', tab === 'monitor');
  document.getElementById('navMaster').classList.toggle('active', tab === 'master');
  document.getElementById('viewInput').style.display = (tab === 'input') ? 'block' : 'none';
  document.getElementById('viewMonitor').style.display = (tab === 'monitor') ? 'block' : 'none';
  document.getElementById('viewMaster').style.display = (tab === 'master') ? 'block' : 'none';

  const dock = document.getElementById('bottomDock');
  if (dock) dock.style.display = (tab === 'input') ? 'block' : 'none';
  const subBar = document.getElementById('bottomSubmitBar');
  if (subBar) subBar.style.display = (tab === 'input') ? 'block' : 'none';
  const swBar = document.getElementById('lotSwitcherBar');
  if (swBar) swBar.style.display = (tab === 'input') ? 'block' : 'none';

  if (tab === 'monitor') renderMonitorLots(false);
  if (tab === 'master') renderMasterList(false);
}

function openSettings() {
  document.getElementById('setStaff').value = safeLsGet(LS_STAFF, '');
  document.getElementById('setUrl').value = getGasUrl();
  document.getElementById('settingsModal').style.display = 'flex';
}
function closeSettings() { document.getElementById('settingsModal').style.display = 'none'; }
function saveSettings() {
  const url = document.getElementById('setUrl').value.trim();
  if (url) safeLsSet(LS_URL, url);
  else safeLsRemove(LS_URL);

  closeSettings();
  showToast('Tetapan disimpan.');
  syncAll();
}

function extractLengthSmart(text) {
  if (!text) return '';
  const s = String(text).trim();
  const mx = s.match(/x\s*(\d+(?:\.\d+)?)/i);
  if (mx) return String(Number(mx[1]));
  const mEnd = s.match(/\s(\d{2,4})$/);
  if (mEnd) return String(Number(mEnd[1]));
  return '';
}

function updateMasterCounters() {
  document.getElementById('masterCount').textContent = masterData.length + ' Artikel';
  document.getElementById('navMasterCount').textContent = masterData.length;
  document.getElementById('mstListCount').textContent = masterData.length + ' Artikel';
}

function renderActiveLotChips() {
  const cntEl = document.getElementById('btnActiveLotCount');
  if (cntEl) cntEl.textContent = activeLots.length;

  const btnCenter = document.getElementById('btnCenterLot');
  if (!btnCenter) return;

  if (activeLots.length === 0) {
    btnCenter.textContent = '🔍 Pilih / Tukar Lot Aktif (0) ▲';
    btnCenter.classList.add('is-new');
    return;
  }

  const idx = activeLots.findIndex(l => l.lotKey === selectedLotKey);
  if (idx === -1) {
    btnCenter.textContent = `🔍 Pilih / Tukar Lot Aktif (${activeLots.length} Lot) ▲`;
    btnCenter.classList.add('is-new');
  } else {
    const cur = activeLots[idx];
    btnCenter.textContent = `✅ Lot Aktif: ${cur.lotNo} (${cur.totalRolls} roll) ▲`;
    btnCenter.classList.remove('is-new');
  }
}

function openLotSwitcherModal() {
  document.getElementById('modalLotSearch').value = '';
  modalLotLimit = 40;
  renderLotSwitcherModal(false);
  document.getElementById('lotSwitcherModal').style.display = 'flex';
}

function closeLotSwitcherModal() {
  document.getElementById('lotSwitcherModal').style.display = 'none';
}

function loadMoreModalLots() {
  const prevLimit = modalLotLimit;
  modalLotLimit += 40;
  renderLotSwitcherModal(true, prevLimit);
}

function buildModalLotCardHtml(lot) {
  const isAct = (lot.lotKey === selectedLotKey);
  const statusBadge = lot.isComplete
    ? `<span style="color:var(--success); font-size:0.72rem; font-weight:800;">✓ LENGKAP</span>`
    : `<span style="color:var(--primary); font-size:0.72rem; font-weight:700;">Excel: ${lot.excelCount}/${lot.totalRolls}</span>`;

  return `
    <div class="lot-pick-card ${isAct ? 'active-pick' : ''}" data-action="pick-lot" data-lot-key="${escapeHtml(lot.lotKey)}">
      <div class="lot-pick-left">
        <div class="lot-pick-badges">
          <span class="art-pill">${escapeHtml(lot.article)}</span>
          ${statusBadge}
        </div>
        <div class="lot-pick-meta">${lot.totalRolls} roll (${lot.totalLength} m) • ${escapeHtml(lot.tarikh)}</div>
        <div class="lot-pick-action ${isAct ? 'is-active' : ''}">${isAct ? '• AKTIF' : 'Pilih →'}</div>
      </div>
      <div class="lot-pick-no">${escapeHtml(lot.lotNo)}</div>
    </div>
  `;
}

function renderLotSwitcherModal(appendOnly = false, prevLimit = 0) {
  const box = document.getElementById('modalLotList');
  if (!box) return;
  const q = (document.getElementById('modalLotSearch').value || '').trim().toLowerCase();

  const filtered = activeLots.filter(lot =>
    !q ||
    String(lot.lotNo || '').toLowerCase().includes(q) ||
    String(lot.article || '').toLowerCase().includes(q) ||
    String(lot.itemMaster || '').toLowerCase().includes(q)
  );

  if (filtered.length === 0) {
    box.innerHTML = '<div style="text-align:center; color:var(--muted); padding:20px; font-size:0.84rem;">Tiada Lot ditemui. Tekan <strong>+ Lot Baru</strong> di atas.</div>';
    return;
  }

  const startIdx = appendOnly ? prevLimit : 0;
  const slice = filtered.slice(startIdx, modalLotLimit);
  let html = slice.map(buildModalLotCardHtml).join('');

  if (filtered.length > modalLotLimit) {
    html += `<button class="btn btn-ghost btn-sm" style="width:100%;" data-action="load-more-modal">+ Muat Lagi (${filtered.length - modalLotLimit} baki)</button>`;
  }

  if (appendOnly) {
    const oldBtn = box.querySelector('[data-action="load-more-modal"]');
    if (oldBtn) oldBtn.remove();
    if (html) box.insertAdjacentHTML('beforeend', html);
  } else {
    box.innerHTML = html;
  }
}

function selectActiveLot(lotKey, jumpToInput = false) {
  const lot = activeLots.find(l => l.lotKey === lotKey);
  if (!lot) return;

  selectedLotKey = lot.lotKey;
  document.getElementById('inpLot').value = lot.lotNo;
  document.getElementById('inpArticle').value = lot.article;

  const foundMaster = masterData.find(m => m.article.toLowerCase() === lot.article.toLowerCase());
  const itemMasterText = lot.itemMaster || (foundMaster ? foundMaster.itemMaster : '');
  document.getElementById('inpItemMaster').value = itemMasterText;

  let stdLen = '';
  if (lot.lastLength) {
    stdLen = lot.lastLength;
  } else if (foundMaster && foundMaster.length) {
    stdLen = foundMaster.length;
  } else {
    stdLen = extractLengthSmart(itemMasterText);
  }
  document.getElementById('inpDefaultLen').value = stdLen;
  document.getElementById('inpSingleLen').value = stdLen;

  const nextRollNum = (parseInt(lot.maxRollNo, 10) || 0) + 1;
  document.getElementById('inpFrom').value = nextRollNum;
  document.getElementById('inpTo').value = '';
  document.getElementById('inpSingleRoll').value = nextRollNum;

  updateSummaryBox(lot.totalRolls);
  document.getElementById('batchSummaryBox').style.display = 'block';
  document.getElementById('batchFormBox').style.display = 'none';
  setArticleHint('', '');
  document.getElementById('lotHint').style.display = 'none';

  renderActiveLotChips();
  if (jumpToInput) {
    switchMainTab('input');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  showToast(`Lot ${lot.lotNo} (${lot.article}) dipilih • Sambung Roll ${padRoll(nextRollNum)}`);
}

function startNewLotMode() {
  syncTodayDateIfRolledOver();
  selectedLotKey = null;
  document.getElementById('inpLot').value = '';
  document.getElementById('inpArticle').value = '';
  document.getElementById('inpItemMaster').value = '';
  document.getElementById('inpDefaultLen').value = '';
  document.getElementById('inpSingleLen').value = '';
  document.getElementById('inpFrom').value = '';
  document.getElementById('inpTo').value = '';
  document.getElementById('inpSingleRoll').value = '';

  document.getElementById('batchSummaryBox').style.display = 'none';
  document.getElementById('batchFormBox').style.display = 'block';
  setArticleHint('', '');
  document.getElementById('lotHint').style.display = 'none';
  renderActiveLotChips();
}

function toggleEditBatchForm() {
  const form = document.getElementById('batchFormBox');
  form.style.display = (form.style.display === 'none') ? 'block' : 'none';
}

function updateSummaryBox(sheetRollsCount) {
  const art = document.getElementById('inpArticle').value.trim() || '-';
  const lot = document.getElementById('inpLot').value.trim() || '-';
  const im = document.getElementById('inpItemMaster').value.trim() || '(Tiada Item Master)';
  const dt = document.getElementById('inpTarikh').value || '-';
  const len = document.getElementById('inpDefaultLen').value.trim() || '-';

  document.getElementById('sumTitle').textContent = `${art} — Lot ${lot}`;
  document.getElementById('sumItemMaster').textContent = im;
  document.getElementById('sumDate').textContent = dt;
  document.getElementById('sumLen').textContent = len;
  if (sheetRollsCount !== undefined) {
    document.getElementById('sumSheetRolls').textContent = sheetRollsCount;
  }
}

function updateSummaryFromInputs() {
  if (selectedLotKey !== null) updateSummaryBox();
}

function showArticleDropdown() {
  renderArticleDropdown(document.getElementById('inpArticle').value.trim());
}

function renderArticleDropdown(query) {
  const dd = document.getElementById('articleDropdown');
  const q = (query || '').toLowerCase();
  const matches = masterData.filter(m =>
    !q || m.article.toLowerCase().includes(q) || (m.itemMaster || '').toLowerCase().includes(q)
  ).slice(0, 30);

  if (matches.length === 0) {
    dd.style.display = 'none';
    return;
  }

  dd.innerHTML = matches.map(m => {
    const len = m.length || extractLengthSmart(m.itemMaster);
    return `
      <div class="ac-item" data-action="pick-article" data-article="${escapeHtml(m.article)}">
        <div>
          <strong>${escapeHtml(m.article)}</strong>
          <small>${escapeHtml(m.itemMaster || '-')}</small>
        </div>
        <span class="badge badge-sheet">${len ? escapeHtml(len) + 'm' : '-'}</span>
      </div>
    `;
  }).join('');
  dd.style.display = 'block';
}

function selectMasterArticle(articleName) {
  const found = masterData.find(m => m.article.toLowerCase() === articleName.toLowerCase());
  document.getElementById('inpArticle').value = found ? found.article : articleName;
  document.getElementById('articleDropdown').style.display = 'none';

  if (found) {
    document.getElementById('inpItemMaster').value = found.itemMaster || '';
    const len = found.length || extractLengthSmart(found.itemMaster);
    if (len) {
      document.getElementById('inpDefaultLen').value = len;
      document.getElementById('inpSingleLen').value = len;
    }
    setArticleHint('match', `✅ Dipadankan dari Master (${found.article} • ${len ? len + 'm' : 'Panjang manual'})`);
  }
  updateSummaryFromInputs();
  checkExistingLotHint();
}

function onArticleInput() {
  const val = document.getElementById('inpArticle').value.trim();
  renderArticleDropdown(val);

  if (!val) {
    setArticleHint('', '');
    checkExistingLotHint();
    return;
  }

  const found = masterData.find(m => m.article.toLowerCase() === val.toLowerCase());
  if (found) {
    document.getElementById('inpItemMaster').value = found.itemMaster || '';
    const len = found.length || extractLengthSmart(found.itemMaster);
    if (len) {
      document.getElementById('inpDefaultLen').value = len;
      document.getElementById('inpSingleLen').value = len;
    }
    setArticleHint('match', `✅ Dipadankan dari Master (${found.article})`);
  } else {
    setArticleHint('new', `✨ Artikel baharu "${val}" — isi Item Master & Length, ia akan auto-simpan ke Master apabila dihantar.`);
  }
  updateSummaryFromInputs();
  checkExistingLotHint();
}

function setArticleHint(type, text) {
  const el = document.getElementById('articleHint');
  if (!text) { el.style.display = 'none'; return; }
  el.className = 'smart-hint ' + (type === 'match' ? 'hint-match' : 'hint-new');
  el.textContent = text;
  el.style.display = 'block';
}

function onItemMasterManualInput() {
  const text = document.getElementById('inpItemMaster').value.trim();
  const autoLen = extractLengthSmart(text);
  if (autoLen) {
    document.getElementById('inpDefaultLen').value = autoLen;
    document.getElementById('inpSingleLen').value = autoLen;
  }
}

function checkExistingLotHint() {
  const art = document.getElementById('inpArticle').value.trim().toLowerCase();
  const lot = document.getElementById('inpLot').value.trim().toLowerCase();
  const el = document.getElementById('lotHint');
  if (!art || !lot) { el.style.display = 'none'; return; }

  const foundLot = activeLots.find(l => l.article.toLowerCase() === art && l.lotNo.toLowerCase() === lot);
  if (foundLot && foundLot.totalRolls > 0) {
    const maxRoll = parseInt(foundLot.maxRollNo, 10) || 0;
    el.innerHTML = `ℹ️ Lot ini sudah ada <strong>${foundLot.totalRolls} rolls</strong> di Sheet (Roll terakhir: <strong>${escapeHtml(padRoll(maxRoll))}</strong>). Cadangan mula: <strong>${escapeHtml(padRoll(maxRoll + 1))}</strong>`;
    el.style.display = 'block';
  } else {
    el.style.display = 'none';
  }
}

function onMasterFormItemInput() {
  const text = document.getElementById('mstItemMaster').value.trim();
  const autoLen = extractLengthSmart(text);
  if (autoLen && !document.getElementById('mstLength').value) {
    document.getElementById('mstLength').value = autoLen;
  }
}

function loadMoreMaster() {
  const prevLimit = masterLimit;
  masterLimit += 40;
  renderMasterList(true, prevLimit);
}

function buildMasterCardHtml(m) {
  const len = m.length || extractLengthSmart(m.itemMaster);
  return `
    <div class="master-item">
      <div class="master-top">
        <div class="roll-info">
          <strong>${escapeHtml(m.article)}</strong>
          <span class="meta">${escapeHtml(m.itemMaster || '(Tiada Item Master)')}</span>
        </div>
        <span class="badge badge-sheet">${len ? escapeHtml(len) + ' m' : '-'}</span>
      </div>
      <div class="master-actions">
        <button class="btn btn-primary btn-xs" style="flex:1;" data-action="use-master" data-article="${escapeHtml(m.article)}">📝 Guna di Input</button>
        <button class="btn btn-ghost btn-xs" data-action="edit-master" data-article="${escapeHtml(m.article)}">✏️ Edit</button>
        <button class="btn btn-danger btn-xs" data-action="delete-master" data-article="${escapeHtml(m.article)}">🗑️</button>
      </div>
    </div>
  `;
}

function renderMasterList(appendOnly = false, prevLimit = 0) {
  const box = document.getElementById('masterListBox');
  if (!box) return;
  const q = (document.getElementById('searchMaster')?.value || '').trim().toLowerCase();
  const filtered = masterData.filter(m =>
    !q || m.article.toLowerCase().includes(q) || (m.itemMaster || '').toLowerCase().includes(q)
  );
  if (filtered.length === 0) {
    box.innerHTML = '<div style="text-align:center; color:var(--muted); padding:16px; font-size:0.84rem;">Tiada data Master ditemui.</div>';
    return;
  }

  const startIdx = appendOnly ? prevLimit : 0;
  const slice = filtered.slice(startIdx, masterLimit);
  let html = slice.map(buildMasterCardHtml).join('');

  if (filtered.length > masterLimit) {
    html += `<button class="btn btn-ghost btn-sm" style="width:100%;" data-action="load-more-master">+ Muat Lagi (${filtered.length - masterLimit} baki)</button>`;
  }

  if (appendOnly) {
    const oldBtn = box.querySelector('[data-action="load-more-master"]');
    if (oldBtn) oldBtn.remove();
    if (html) box.insertAdjacentHTML('beforeend', html);
  } else {
    box.innerHTML = html;
  }
}

function useMasterInInput(articleName) {
  startNewLotMode();
  selectMasterArticle(articleName);
  switchMainTab('input');
  document.getElementById('inpLot').focus();
  showToast(`Artikel ${articleName} sedia untuk Lot Baharu.`);
}

function editMasterItem(articleName) {
  const found = masterData.find(m => m.article.toLowerCase() === articleName.toLowerCase());
  if (!found) return;
  document.getElementById('mstArticle').value = found.article;
  document.getElementById('mstItemMaster').value = found.itemMaster || '';
  document.getElementById('mstLength').value = found.length || extractLengthSmart(found.itemMaster) || '';
  window.scrollTo({ top: 0, behavior: 'smooth' });
  showToast(`Edit ${found.article} dan tekan Simpan.`);
}

async function saveMasterArticle() {
  const article = document.getElementById('mstArticle').value.trim();
  const itemMaster = document.getElementById('mstItemMaster').value.trim();
  const rawLen = document.getElementById('mstLength').value.trim();
  let length = '';

  if (rawLen) {
    const validLen = parseValidPositiveLength(rawLen);
    if (!validLen) return showToast('Length Standard mesti nombor lebih daripada 0.');
    length = validLen;
  } else {
    length = extractLengthSmart(itemMaster);
  }

  if (!article) return showToast('Sila isi nama Article.');
  const url = getGasUrl();
  if (!url || !navigator.onLine) return showToast('Perlukan sambungan internet untuk simpan Master.');

  const btn = document.getElementById('btnAddMaster');
  btn.disabled = true;
  btn.textContent = 'Menyimpan...';

  try {
    const res = await fetchT(url, {
      method: 'POST',
      body: JSON.stringify({
        action: 'addMaster',
        staff: safeLsGet(LS_STAFF, ''),
        passcode: getStaffPasscode(),
        article,
        itemMaster,
        length
      })
    });
    const result = await res.json();
    if (result.status === 'ok') {
      document.getElementById('mstArticle').value = '';
      document.getElementById('mstItemMaster').value = '';
      document.getElementById('mstLength').value = '';
      showToast('✅ ' + (result.message || 'Master disimpan!'));
      syncAll();
    } else if (isStaffAuthError(result)) {
      forceLogout(result.message);
    } else {
      showToast('Gagal: ' + (result.message || 'Ralat pelayan'));
    }
  } catch (e) {
    showToast('Ralat sambungan semasa menyimpan Master.');
  } finally {
    btn.disabled = false;
    btn.textContent = '+ Simpan ke Master Sheet';
  }
}

async function deleteMasterItem(articleName) {
  if (!confirm(`Padam "${articleName}" daripada Master_Article?`)) return;
  const url = getGasUrl();
  if (!url || !navigator.onLine) return showToast('Perlukan sambungan internet.');

  try {
    const res = await fetchT(url, {
      method: 'POST',
      body: JSON.stringify({
        action: 'deleteMaster',
        staff: safeLsGet(LS_STAFF, ''),
        passcode: getStaffPasscode(),
        article: articleName
      })
    });
    const result = await res.json();
    if (result.status === 'ok') {
      showToast(`🗑️ ${articleName} dipadam dari Master.`);
      syncAll();
    } else if (isStaffAuthError(result)) {
      forceLogout(result.message);
    } else {
      showToast('Gagal padam: ' + (result.message || 'Ralat'));
    }
  } catch (e) {
    showToast('Ralat sambungan semasa memadam.');
  }
}

function switchInputMode(mode) {
  document.getElementById('tabRange').classList.toggle('active', mode === 'range');
  document.getElementById('tabSingle').classList.toggle('active', mode === 'single');
  document.getElementById('boxRange').style.display = mode === 'range' ? 'block' : 'none';
  document.getElementById('boxSingle').style.display = mode === 'single' ? 'block' : 'none';
}

function padRoll(num) { return String(num).trim().padStart(3, '0'); }

function getBatchHeader() {
  syncTodayDateIfRolledOver();
  const tarikh = document.getElementById('inpTarikh').value;
  const article = document.getElementById('inpArticle').value.trim();
  const itemMaster = document.getElementById('inpItemMaster').value.trim();
  const lotNo = document.getElementById('inpLot').value.trim();
  const defLen = document.getElementById('inpDefaultLen').value.trim();
  if (!tarikh) { showToast('Sila pilih Tarikh.'); return null; }
  if (!article) { showToast('Sila pilih atau taip Article.'); return null; }
  if (!lotNo) { showToast('Sila masukkan Lot No.'); return null; }
  return { tarikh, article, itemMaster, lotNo, defLen };
}

function generateRange() {
  const h = getBatchHeader();
  if (!h) return;

  const validLen = parseValidPositiveLength(h.defLen);
  if (!validLen) {
    document.getElementById('batchFormBox').style.display = 'block';
    document.getElementById('inpDefaultLen').focus();
    return showToast('Sila masukkan Length Standard yang sah (> 0 m).');
  }

  const from = parseInt(document.getElementById('inpFrom').value, 10);
  const to = parseInt(document.getElementById('inpTo').value, 10);
  if (isNaN(from) || isNaN(to) || from < 0 || to < from) return showToast('Julat Roll tidak sah.');
  if (to - from > 200) return showToast('Had maksimum 200 roll sekali jana.');

  let added = 0, skipped = 0;
  const staff = safeLsGet(LS_STAFF, 'Unknown');
  for (let r = from; r <= to; r++) {
    const rollNo = padRoll(r);
    const exists = staging.some(s =>
      s.article.toLowerCase() === h.article.toLowerCase() &&
      s.lotNo.toLowerCase() === h.lotNo.toLowerCase() &&
      s.rollNo === rollNo
    );
    if (exists) { skipped++; }
    else {
      staging.push({
        _draftId: makeDraftId(),
        tarikh: h.tarikh, article: h.article, itemMaster: h.itemMaster,
        lotNo: h.lotNo, rollNo: rollNo, length: validLen, staff: staff, status: 'Draf'
      });
      added++;
    }
  }
  document.getElementById('inpFrom').value = '';
  document.getElementById('inpTo').value = '';
  saveDraftLocal();
  renderStaging();
  showToast(`Ditambah ke Draf: ${added} roll` + (skipped ? ` (${skipped} duplikasi)` : ''));
}

function addSingleRoll(autoInc) {
  const h = getBatchHeader();
  if (!h) return;
  const rollInp = document.getElementById('inpSingleRoll');
  const rawNum = parseInt(rollInp.value, 10);
  if (isNaN(rawNum) || rawNum < 0) return showToast('Masukkan nombor roll yang sah.');

  const rawLen = document.getElementById('inpSingleLen').value.trim() || h.defLen;
  const validLen = parseValidPositiveLength(rawLen);
  if (!validLen) {
    document.getElementById('inpSingleLen').focus();
    return showToast('Sila masukkan Length yang sah (> 0 m).');
  }

  const rollNo = padRoll(rawNum);
  const staff = safeLsGet(LS_STAFF, 'Unknown');
  const exists = staging.some(s =>
    s.article.toLowerCase() === h.article.toLowerCase() &&
    s.lotNo.toLowerCase() === h.lotNo.toLowerCase() &&
    s.rollNo === rollNo
  );
  if (exists) return showToast(`Roll ${rollNo} sudah ada dalam Draf.`);

  staging.push({
    _draftId: makeDraftId(),
    tarikh: h.tarikh, article: h.article, itemMaster: h.itemMaster,
    lotNo: h.lotNo, rollNo: rollNo, length: validLen, staff: staff, status: 'Draf'
  });
  rollInp.value = autoInc ? (rawNum + 1) : '';
  saveDraftLocal();
  renderStaging();
}

function renderStaging() {
  const list = document.getElementById('stagingList');
  if (!list) return;
  document.getElementById('stagingCount').textContent = staging.length;
  if (!isSubmitting) {
    document.getElementById('btnSubmit').textContent = `Hantar ke Sheet (${staging.length} Rolls)`;
  }

  if (staging.length === 0) {
    list.innerHTML = '<div style="text-align:center; color:var(--muted); padding:18px; font-size:0.84rem;">Belum ada roll dalam senarai Draf.</div>';
    return;
  }

  list.innerHTML = staging.map((item) => {
    if (!item._draftId) item._draftId = makeDraftId();
    const locked = inFlightDraftIds.has(item._draftId);
    const badgeText = locked ? 'Menghantar...' : 'Draf';
    return `
      <div class="roll-item" style="${locked ? 'opacity:0.65;' : ''}">
        <div class="roll-info">
          <strong>Roll ${escapeHtml(item.rollNo)}</strong> • ${escapeHtml(item.article)} <span class="badge badge-draf">${badgeText}</span>
          <span class="meta">Lot: ${escapeHtml(item.lotNo)} | ${escapeHtml(item.itemMaster || '-')}</span>
        </div>
        <input type="number" class="roll-len-input" inputmode="decimal" min="0.1" step="any"
          value="${escapeHtml(item.length)}"
          data-action="staging-len" data-draft-id="${escapeHtml(item._draftId)}"
          ${locked ? 'disabled' : ''} placeholder="Len" />
        <button class="del-btn" data-action="remove-staging" data-draft-id="${escapeHtml(item._draftId)}" ${locked ? 'disabled' : ''}>✕</button>
      </div>
    `;
  }).join('');
}

function updateRollLength(draftId, val) {
  if (inFlightDraftIds.has(draftId)) {
    showToast('Roll ini sedang dihantar ke Sheet, tunggu sebentar.');
    renderStaging();
    return;
  }
  const item = staging.find(s => s._draftId === draftId);
  if (!item) return;

  const validLen = parseValidPositiveLength(val);
  if (!validLen) {
    showToast('Length mesti nombor lebih daripada 0.');
    renderStaging();
    return;
  }
  item.length = validLen;
  saveDraftLocal();
}

function removeStaging(draftId) {
  if (inFlightDraftIds.has(draftId)) {
    return showToast('Roll ini sedang dihantar ke Sheet, tunggu sebentar.');
  }
  const idx = staging.findIndex(s => s._draftId === draftId);
  if (idx === -1) return;
  staging.splice(idx, 1);
  saveDraftLocal();
  renderStaging();
}

function clearStaging() {
  if (staging.length === 0) return;
  const removableCount = staging.filter(s => !inFlightDraftIds.has(s._draftId)).length;
  if (removableCount === 0) {
    return showToast('Semua roll dalam Draf sedang dihantar ke Sheet.');
  }
  if (confirm('Kosongkan semua roll dalam senarai Draf?')) {
    staging = staging.filter(s => inFlightDraftIds.has(s._draftId));
    saveDraftLocal();
    renderStaging();
  }
}

function setSyncButtonState(syncing) {
  const btn = document.getElementById('btnSync');
  if (!btn) return;
  const txt = btn.querySelector('.sync-txt');
  btn.classList.toggle('syncing', syncing);
  btn.disabled = syncing;
  if (txt) txt.textContent = syncing ? 'Syncing...' : 'Sync';
}

async function syncAll() {
  if (!isStaffLoggedIn()) { showLoginGate(''); return; }
  const url = getGasUrl();
  if (!url) return showToast('Sila masukkan URL Apps Script dahulu.');
  if (!navigator.onLine) return showToast('Offline: Tidak dapat sync buat masa ini.');
  if (isSyncing) return;

  isSyncing = true;
  setSyncButtonState(true);

  try {
    const res = await fetchRead({ action: 'init' });
    const data = await res.json();
    if (data.status === 'ok') {
      masterData = Array.isArray(data.master) ? data.master : [];
      activeLots = Array.isArray(data.activeLots) ? data.activeLots : [];
      lotRollsCache = {};
      archiveHistoryLoaded = false;

      await storeSet(LS_MASTER, masterData);
      updateMasterCounters();
      renderMasterList(false);
      renderActiveLotChips();
      renderMonitorLots(false);

      if (selectedLotKey) {
        const updatedLot = activeLots.find(l => l.lotKey === selectedLotKey);
        if (updatedLot) {
          updateSummaryBox(updatedLot.totalRolls);
        } else {
          startNewLotMode();
        }
      }

      if (data.stats) {
        document.getElementById('statArticles').textContent = data.stats.todayArticles || 0;
        document.getElementById('statRolls').textContent = data.stats.todayRolls || 0;
        document.getElementById('statReady').textContent = data.stats.readyToArchiveCount || 0;
        document.getElementById('navLotCount').textContent = data.stats.activeLotsCount || 0;
      }
      showToast('Data Sheet, Master & Lot Aktif dikemas kini (V4.2.1).');
    } else if (isStaffAuthError(data)) {
      forceLogout(data.message);
    } else {
      showToast('Gagal sync: ' + (data.message || 'Ralat pelayan'));
    }
  } catch (e) {
    showToast('Gagal sync dari Sheet. Guna data cache.');
  } finally {
    isSyncing = false;
    setSyncButtonState(false);
  }
}

/* ==================== LAZY-LOAD ROLLS & SEJARAH ARKIB ==================== */
async function fetchLotRolls(lotKey) {
  if (lotRollsCache[lotKey]) return lotRollsCache[lotKey];
  if (!navigator.onLine) {
    showToast('Perlukan sambungan internet untuk memuat turun senarai roll.');
    return null;
  }
  try {
    const res = await fetchRead({ action: 'getLotRolls', lotKey: lotKey });
    const data = await res.json();
    if (data.status === 'ok') {
      lotRollsCache[lotKey] = data.rolls || [];
      return lotRollsCache[lotKey];
    }
    if (isStaffAuthError(data)) {
      forceLogout(data.message);
      return null;
    }
    showToast('Gagal muat turun rolls: ' + (data.message || 'Ralat'));
    return null;
  } catch (e) {
    showToast('Ralat sambungan semasa memuat turun rolls.');
    return null;
  }
}

async function fetchArchiveHistory(force = false) {
  if (archiveHistoryLoaded && !force) return;
  if (!navigator.onLine) {
    showToast('Offline: Tidak dapat memuat turun sejarah arkib.');
    return;
  }
  const container = document.getElementById('lotMonitorList');
  container.innerHTML = '<div class="card" style="text-align:center; color:var(--muted); font-size:0.85rem;">⏳ Memuat turun Sejarah Arkib...</div>';
  try {
    const res = await fetchRead({ action: 'getArchiveSummary', limit: 150 });
    const data = await res.json();
    if (data.status === 'ok') {
      archiveHistory = data.archives || [];
      archiveHistoryLoaded = true;
    } else if (isStaffAuthError(data)) {
      forceLogout(data.message);
    } else {
      showToast('Gagal muat turun arkib: ' + (data.message || 'Ralat'));
    }
  } catch (e) {
    showToast('Ralat sambungan semasa memuat turun sejarah arkib.');
  }
}

async function setLotFilter(flt) {
  lotFilter = flt;
  monitorLimit = 30;
  document.getElementById('fltAll').classList.toggle('active', flt === 'all');
  document.getElementById('fltReady').classList.toggle('active', flt === 'ready');
  document.getElementById('fltSheet').classList.toggle('active', flt === 'sheet');
  document.getElementById('fltHistory').classList.toggle('active', flt === 'history');

  if (flt === 'history') {
    await fetchArchiveHistory(false);
  }
  renderMonitorLots(false);
}

function loadMoreMonitor() {
  const prevLimit = monitorLimit;
  monitorLimit += 30;
  renderMonitorLots(true, prevLimit);
}

function buildArchiveCardHtml(a) {
  return `
    <div class="lot-card complete">
      <div class="lot-header">
        <div>
          <div class="lot-title">${escapeHtml(a.article)} — Lot ${escapeHtml(a.lotNo)}</div>
          <div class="lot-sub">${escapeHtml(a.itemMaster || '-')} • Dicatat: ${escapeHtml(a.tarikhDicatat)}</div>
        </div>
        <span class="badge badge-excel">📦 Diarkib</span>
      </div>
      <div class="lot-progress">
        <span><strong>${a.rollCount} rolls</strong> (${escapeHtml(a.rollRange)}) • <strong>${a.totalLength} m</strong></span>
        <span style="color:var(--muted);">${escapeHtml(a.staff)}</span>
      </div>
      <div style="font-size:0.72rem; color:var(--muted); display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <span>📁 ${escapeHtml(a.fileName)} → ${escapeHtml(a.tabName)}</span>
        <span>🕒 ${escapeHtml(a.tarikhArkib)}</span>
      </div>
    </div>
  `;
}

function buildActiveLotCardHtml(lot, idx) {
  const badgeHtml = lot.isComplete
    ? `<span class="badge badge-excel">✓ Excel (Sempurna)</span>`
    : `<span class="badge badge-sheet">Sheet (${lot.excelCount}/${lot.totalRolls} Excel)</span>`;

  const archiveBtn = lot.isComplete
    ? `<button class="btn btn-success btn-sm" style="flex:1;" data-action="archive-lot" data-article="${escapeHtml(lot.article)}" data-lot-no="${escapeHtml(lot.lotNo)}">📦 Pindah ke Arkib</button>`
    : `<button class="btn btn-ghost btn-sm" style="flex:1;" disabled>⏳ Belum Lengkap Excel</button>`;

  return `
    <div class="lot-card ${lot.isComplete ? 'complete' : ''}">
      <div class="lot-header">
        <div>
          <div class="lot-title">${escapeHtml(lot.article)} — Lot ${escapeHtml(lot.lotNo)}</div>
          <div class="lot-sub">${escapeHtml(lot.itemMaster || '-')} • Tarikh: ${escapeHtml(lot.tarikh)}</div>
        </div>
        <div class="lot-hdr-right">
          <button class="print-chip" data-action="print-lot" data-lot-key="${escapeHtml(lot.lotKey)}" title="Cetak Laporan A4 Landscape">🖨️ A4</button>
          ${badgeHtml}
        </div>
      </div>

      <div class="lot-progress">
        <span>Jumlah: <strong>${lot.totalRolls} rolls</strong> (${lot.totalLength} m)</span>
        <span>Excel: <strong style="color:${lot.isComplete ? 'var(--success)' : 'var(--primary)'};">${lot.excelCount}/${lot.totalRolls}</strong></span>
      </div>

      <div class="lot-actions">
        <button class="btn btn-primary btn-sm" data-action="select-lot" data-lot-key="${escapeHtml(lot.lotKey)}">➕ Tambah Roll</button>
        <button class="btn btn-ghost btn-sm" data-action="toggle-rolls" data-idx="${idx}" data-lot-key="${escapeHtml(lot.lotKey)}">👁️ Rolls</button>
        ${archiveBtn}
      </div>

      <div class="lot-rolls-box" id="lotRolls_${idx}"></div>
    </div>
  `;
}

function renderMonitorLots(appendOnly = false, prevLimit = 0) {
  const container = document.getElementById('lotMonitorList');
  if (!container) return;
  const q = (document.getElementById('searchLot').value || '').trim().toLowerCase();

  if (lotFilter === 'history') {
    const filteredArc = archiveHistory.filter(a =>
      !q ||
      String(a.article || '').toLowerCase().includes(q) ||
      String(a.lotNo || '').toLowerCase().includes(q) ||
      String(a.itemMaster || '').toLowerCase().includes(q) ||
      String(a.tabName || '').toLowerCase().includes(q)
    );

    if (filteredArc.length === 0) {
      container.innerHTML = '<div class="card" style="text-align:center; color:var(--muted); font-size:0.85rem;">Tiada rekod Sejarah Arkib ditemui.</div>';
      return;
    }

    const startIdx = appendOnly ? prevLimit : 0;
    const sliceArc = filteredArc.slice(startIdx, monitorLimit);
    let html = sliceArc.map(buildArchiveCardHtml).join('');

    if (filteredArc.length > monitorLimit) {
      html += `<button class="btn btn-ghost btn-sm" style="width:100%;" data-action="load-more-monitor">+ Muat Lagi (${filteredArc.length - monitorLimit} baki)</button>`;
    }

    if (appendOnly) {
      const oldBtn = container.querySelector('[data-action="load-more-monitor"]');
      if (oldBtn) oldBtn.remove();
      if (html) container.insertAdjacentHTML('beforeend', html);
    } else {
      container.innerHTML = html;
    }
    return;
  }

  const filtered = activeLots.filter(lot => {
    if (lotFilter === 'ready' && !lot.isComplete) return false;
    if (lotFilter === 'sheet' && lot.isComplete) return false;
    if (q) {
      return String(lot.article || '').toLowerCase().includes(q) ||
        String(lot.lotNo || '').toLowerCase().includes(q) ||
        String(lot.itemMaster || '').toLowerCase().includes(q);
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="card" style="text-align:center; color:var(--muted); font-size:0.85rem;">Tiada Lot ditemui bagi tapisan ini.</div>';
    return;
  }

  const startIdx = appendOnly ? prevLimit : 0;
  const slice = filtered.slice(startIdx, monitorLimit);
  let html = slice.map((lot, offset) => buildActiveLotCardHtml(lot, startIdx + offset)).join('');

  if (filtered.length > monitorLimit) {
    html += `<button class="btn btn-ghost btn-sm" style="width:100%;" data-action="load-more-monitor">+ Muat Lagi (${filtered.length - monitorLimit} baki)</button>`;
  }

  if (appendOnly) {
    const oldBtn = container.querySelector('[data-action="load-more-monitor"]');
    if (oldBtn) oldBtn.remove();
    if (html) container.insertAdjacentHTML('beforeend', html);
  } else {
    container.innerHTML = html;
  }
}

async function toggleLotRolls(idx, lotKey) {
  const el = document.getElementById('lotRolls_' + idx);
  if (!el) return;
  if (el.style.display === 'block') {
    el.style.display = 'none';
    return;
  }

  el.style.display = 'block';
  el.innerHTML = '<div style="text-align:center; color:var(--muted); padding:10px; font-size:0.78rem;">⏳ Memuat turun senarai roll...</div>';

  const rolls = await fetchLotRolls(lotKey);
  if (!rolls) {
    el.innerHTML = '<div style="text-align:center; color:var(--danger); padding:10px; font-size:0.78rem;">Gagal memuat turun rolls.</div>';
    return;
  }
  if (rolls.length === 0) {
    el.innerHTML = '<div style="text-align:center; color:var(--muted); padding:10px; font-size:0.78rem;">Tiada roll ditemui.</div>';
    return;
  }

  el.innerHTML = rolls.map(r => `
    <div class="lot-roll-row">
      <span><strong>Roll ${escapeHtml(r.rollNo)}</strong> • ${escapeHtml(r.length)}m <span style="color:var(--muted);">(${escapeHtml(r.staff)})</span></span>
      <span class="badge ${r.status === 'Excel' ? 'badge-excel' : 'badge-sheet'}">${escapeHtml(r.status)}</span>
    </div>
  `).join('');
}

// ==================== CETAK A4 LANDSCAPE (25 KIRI / 25 KANAN) ====================
function formatRollListCompact(rollNums) {
  if (!rollNums || rollNums.length === 0) return '-';
  const sorted = [...rollNums].sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0));

  const ranges = [];
  let start = sorted[0], prev = sorted[0], prevNum = parseInt(sorted[0], 10);
  let runLen = 1;

  const pushRun = () => {
    if (runLen >= 3) ranges.push(`${start}-${prev}`);
    else if (runLen === 2) ranges.push(`${start}, ${prev}`);
    else ranges.push(start);
  };

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const curNum = parseInt(cur, 10);
    if (!isNaN(prevNum) && !isNaN(curNum) && curNum === prevNum + 1) {
      prev = cur;
      prevNum = curNum;
      runLen++;
    } else {
      pushRun();
      start = cur;
      prev = cur;
      prevNum = curNum;
      runLen = 1;
    }
  }
  pushRun();
  return ranges.join(', ');
}

function splitRollTextForA4(rollText, maxChars = 34) {
  if (!rollText || rollText.length <= maxChars) return [rollText || '-'];
  const tokens = rollText.split(', ');
  const lines = [];
  let current = '';

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!current) {
      current = tok;
    } else if ((current.length + 2 + tok.length) <= maxChars) {
      current += ', ' + tok;
    } else {
      lines.push(current);
      current = tok;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function printLotA4(lotKey, btnEl) {
  const lot = activeLots.find(l => l.lotKey === lotKey);
  if (!lot) return showToast('Data Lot tidak dijumpai.');

  let win = null;
  try {
    win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write('<!DOCTYPE html><html lang="ms"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Menjana Laporan A4...</title><style>body{margin:0;font-family:sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:20px;}</style></head><body><div>⏳ Memuat turun senarai roll & menjana laporan A4...</div></body></html>');
      win.document.close();
    }
  } catch (e) {
    win = null;
  }

  const origText = btnEl ? btnEl.textContent : '';
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳...'; }

  const fetchedRolls = await fetchLotRolls(lotKey);

  if (btnEl) { btnEl.disabled = false; btnEl.textContent = origText; }
  if (!fetchedRolls) {
    if (win && !win.closed) { try { win.close(); } catch (e) {} }
    return;
  }

  const rolls = [...fetchedRolls].sort((a, b) => (parseInt(a.rollNo, 10) || 0) - (parseInt(b.rollNo, 10) || 0));
  const totalRolls = rolls.length;
  const excelCount = rolls.filter(r => r.status === 'Excel').length;
  const isLotComplete = totalRolls > 0 && excelCount === totalRolls;
  const totalLen = Math.round(rolls.reduce((s, r) => s + (parseFloat(r.length) || 0), 0) * 100) / 100;

  const dateCounts = {};
  rolls.forEach(r => {
    const d = r.tarikh || lot.tarikh || '-';
    dateCounts[d] = (dateCounts[d] || 0) + 1;
  });
  const dateSummaryHtml = Object.entries(dateCounts)
    .map(([d, c]) => `<span class="date-pill">📅 ${escapeHtml(d)}: <strong>${c} roll</strong></span>`)
    .join(' ');

  const groupedMap = new Map();
  rolls.forEach(r => {
    const tarikh = r.tarikh || lot.tarikh || '-';
    const unitLen = String(r.length || '-').trim();
    const staff = r.staff || '-';
    const status = r.status || 'Sheet';
    const key = `${tarikh}|${unitLen}|${staff}|${status}`;
    if (!groupedMap.has(key)) {
      groupedMap.set(key, { tarikh, unitLen, staff, status, rollNums: [], totalGroupLen: 0 });
    }
    const grp = groupedMap.get(key);
    grp.rollNums.push(r.rollNo);
    grp.totalGroupLen += (parseFloat(r.length) || 0);
  });

  const groupedRows = [];
  groupedMap.forEach(g => {
    const compactText = formatRollListCompact(g.rollNums);
    const rollLines = splitRollTextForA4(compactText, 34);
    const lenHtml = g.rollNums.length > 1
      ? `${Math.round(g.totalGroupLen * 100) / 100} <span class="len-sub">(${escapeHtml(g.unitLen)}×${g.rollNums.length})</span>`
      : `${escapeHtml(g.unitLen)}`;

    rollLines.forEach((lineText, lineIdx) => {
      groupedRows.push({
        tarikh: lineIdx === 0 ? g.tarikh : '↳',
        rollDisplay: lineText,
        lenDisplay: lineIdx === 0 ? lenHtml : '<span class="len-sub">(samb.)</span>',
        staff: lineIdx === 0 ? g.staff : '',
        status: lineIdx === 0 ? g.status : '',
        isCont: lineIdx > 0
      });
    });
  });

  const nowStr = new Date().toLocaleString('ms-MY', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
  const staffName = safeLsGet(LS_STAFF, '-');

  const perHalf = 25;
  const perPage = perHalf * 2;
  const totalPages = Math.max(1, Math.ceil(groupedRows.length / perPage));

  function buildTableRows(startIdx) {
    let rowsHtml = '';
    for (let i = 0; i < perHalf; i++) {
      const idx = startIdx + i;
      const g = groupedRows[idx];
      if (g) {
        const stClass = g.status === 'Excel' ? 'st-excel' : 'st-sheet';
        rowsHtml += `
          <tr class="${g.isCont ? 'cont-row' : ''}">
            <td class="c-no">${idx + 1}</td>
            <td class="c-date">${escapeHtml(g.tarikh)}</td>
            <td class="c-roll"><strong>${escapeHtml(g.rollDisplay)}</strong></td>
            <td class="c-len">${g.lenDisplay}</td>
            <td class="c-staff">${escapeHtml(g.staff)}</td>
            <td class="c-st">${g.status ? `<span class="${stClass}">${escapeHtml(g.status)}</span>` : ''}</td>
          </tr>`;
      } else {
        rowsHtml += `
          <tr class="empty-row">
            <td class="c-no">${idx + 1}</td>
            <td></td><td></td><td></td><td></td><td></td>
          </tr>`;
      }
    }
    return rowsHtml;
  }

  let pagesHtml = '';
  for (let p = 0; p < totalPages; p++) {
    const leftStart = p * perPage;
    const rightStart = leftStart + perHalf;

    pagesHtml += `
      <div class="a4-page">
        <div class="rpt-header">
          <div class="rpt-title-row">
            <div>
              <div class="rpt-org">SHAH ALAM LOGISTICS — REKOD ROLL LOT</div>
              <div class="rpt-main-title">${escapeHtml(lot.article)}  |  LOT: ${escapeHtml(lot.lotNo)}</div>
              <div class="rpt-item-master">Item Master: <strong>${escapeHtml(lot.itemMaster || '-')}</strong></div>
            </div>
            <div class="rpt-right-meta">
              <div class="rpt-badge ${isLotComplete ? 'b-ok' : 'b-pending'}">
                ${isLotComplete ? '✓ EXCEL LENGKAP' : `EXCEL: ${excelCount}/${totalRolls}`}
              </div>
              <div class="rpt-page-num">Muka Surat ${p + 1} / ${totalPages}</div>
            </div>
          </div>

          <div class="rpt-summary-bar">
            <div><strong>Jumlah Roll:</strong> ${totalRolls} rolls</div>
            <div><strong>Jumlah Panjang:</strong> ${totalLen} m</div>
            <div class="date-pills-wrap"><strong>Tarikh & Roll:</strong> ${dateSummaryHtml}</div>
          </div>
        </div>

        <div class="split-grid">
          <table class="roll-tbl">
            <thead>
              <tr>
                <th style="width:24px;">No</th>
                <th style="width:62px;">Tarikh</th>
                <th>Roll No</th>
                <th style="width:66px;">Length (m)</th>
                <th style="width:50px;">Staf</th>
                <th style="width:42px;">Status</th>
              </tr>
            </thead>
            <tbody>${buildTableRows(leftStart)}</tbody>
          </table>

          <table class="roll-tbl">
            <thead>
              <tr>
                <th style="width:24px;">No</th>
                <th style="width:62px;">Tarikh</th>
                <th>Roll No</th>
                <th style="width:66px;">Length (m)</th>
                <th style="width:50px;">Staf</th>
                <th style="width:42px;">Status</th>
              </tr>
            </thead>
            <tbody>${buildTableRows(rightStart)}</tbody>
          </table>
        </div>

        <div class="rpt-footer">
          <div class="sig-block">
            <div class="sig-label">Disediakan oleh:</div>
            <div class="sig-space"></div>
            <div class="sig-line">Tandatangan & Nama (${escapeHtml(staffName)})  |  Tarikh: ____________</div>
          </div>
          <div class="sig-block">
            <div class="sig-label">Disemak / Disahkan oleh:</div>
            <div class="sig-space"></div>
            <div class="sig-line">Tandatangan & Nama             |  Tarikh: ____________</div>
          </div>
          <div class="print-meta">Dicetak: ${escapeHtml(nowStr)}</div>
        </div>
      </div>
    `;
  }

  const printHtml = `<!DOCTYPE html>
<html lang="ms">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Print Lot ${escapeHtml(lot.lotNo)} (${escapeHtml(lot.article)})</title>
  <style>
    @page { size: A4 landscape; margin: 7mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #0f172a; background: #e2e8f0; }
    .no-print {
      position: sticky; top: 0; background: #0f172a; color: #fff;
      padding: 10px 16px; display: flex; justify-content: space-between;
      align-items: center; gap: 10px; z-index: 10; flex-wrap: wrap;
    }
    .no-print button { padding: 8px 16px; border: none; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .btn-prt { background: #22c55e; color: #052e16; }
    .btn-cls { background: #334155; color: #fff; }
    .a4-page {
      width: 283mm; min-height: 196mm; margin: 10px auto; background: #fff;
      padding: 5mm 6mm; box-shadow: 0 4px 18px rgba(0,0,0,0.18);
      display: flex; flex-direction: column; justify-content: space-between; page-break-after: always;
    }
    .a4-page:last-child { page-break-after: auto; }
    .rpt-header { border-bottom: 2px solid #0f172a; padding-bottom: 4px; margin-bottom: 5px; }
    .rpt-title-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
    .rpt-org { font-size: 9px; font-weight: 700; letter-spacing: 0.8px; color: #475569; }
    .rpt-main-title { font-size: 15px; font-weight: 900; color: #0f172a; margin: 1px 0; }
    .rpt-item-master { font-size: 10.5px; color: #1e293b; }
    .rpt-right-meta { text-align: right; }
    .rpt-badge { display: inline-block; padding: 3px 9px; border-radius: 6px; font-size: 9.5px; font-weight: 800; }
    .b-ok { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
    .b-pending { background: #e0f2fe; color: #075985; border: 1px solid #7dd3fc; }
    .rpt-page-num { font-size: 9.5px; color: #475569; margin-top: 2px; }
    .rpt-summary-bar {
      display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-top: 4px;
      padding: 3.5px 8px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 10px;
    }
    .date-pill { display: inline-block; background: #fff; border: 1px solid #cbd5e1; padding: 1px 6px; border-radius: 4px; margin-right: 4px; }
    .split-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; flex: 1; align-items: start; }
    .roll-tbl { width: 100%; border-collapse: collapse; font-size: 8.6px; table-layout: fixed; }
    .roll-tbl th { background: #0f172a; color: #fff; padding: 3px 4px; text-align: center; border: 1px solid #334155; font-size: 8.4px; }
    .roll-tbl td { border: 1px solid #cbd5e1; padding: 1.6px 4px; height: 5.0mm; text-align: center; line-height: 1.12; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .roll-tbl tr:nth-child(even) td { background: #f8fafc; }
    .roll-tbl tr.empty-row td { color: #94a3b8; }
    .roll-tbl tr.cont-row td.c-date { color: #64748b; }
    .c-roll { text-align: left !important; }
    .c-staff { text-align: left !important; }
    .len-sub { font-size: 7.4px; color: #475569; }
    .st-excel { color: #15803d; font-weight: 800; }
    .st-sheet { color: #0369a1; font-weight: 700; }
    .rpt-footer {
      margin-top: 8px; padding-top: 6px; border-top: 1.5px solid #64748b;
      display: grid; grid-template-columns: 1fr 1fr auto; gap: 14mm; align-items: end;
      font-size: 9.5px; color: #1e293b;
    }
    .sig-block { display: flex; flex-direction: column; }
    .sig-label { font-weight: 700; font-size: 9.5px; color: #0f172a; }
    .sig-space { height: 15mm; border-bottom: 1px solid #334155; margin-bottom: 3px; }
    .sig-line { font-size: 8.5px; color: #475569; }
    .print-meta { font-size: 8.5px; color: #64748b; text-align: right; white-space: nowrap; padding-bottom: 2px; }
    @media print {
      body { background: #fff; }
      .no-print { display: none !important; }
      .a4-page { margin: 0; box-shadow: none; width: 100%; min-height: auto; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <div><strong>Pratonton Cetak A4 Landscape</strong> — ${escapeHtml(lot.article)} (Lot ${escapeHtml(lot.lotNo)}) • ${totalRolls} rolls</div>
    <div style="display:flex; gap:8px;">
      <button class="btn-prt" onclick="window.print()">🖨️ Cetak / Simpan PDF</button>
      <button class="btn-cls" onclick="if(window.frameElement){window.frameElement.remove();}else{window.close();}">Tutup</button>
    </div>
  </div>
  ${pagesHtml}
</body>
</html>`;

  if (win && !win.closed) {
    win.document.open();
    win.document.write(printHtml);
    win.document.close();
    return;
  }

  const existingFrame = document.getElementById('saPrintFrame');
  if (existingFrame) existingFrame.remove();
  const iframe = document.createElement('iframe');
  iframe.id = 'saPrintFrame';
  iframe.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:none;z-index:9999;background:#e2e8f0;';
  document.body.appendChild(iframe);
  const fdoc = iframe.contentWindow.document;
  fdoc.open();
  fdoc.write(printHtml);
  fdoc.close();
}

async function archiveLot(article, lotNo, btnEl) {
  if (!confirm(`Pindahkan semua roll bagi ${article} (Lot ${lotNo}) ke Fail Arkib Tahunan dan hantar notifikasi Telegram & Email?`)) return;
  const url = getGasUrl();
  if (!url || !navigator.onLine) return showToast('Perlukan sambungan internet untuk mengarkib.');

  const staff = safeLsGet(LS_STAFF, 'Unknown');
  btnEl.disabled = true;
  btnEl.textContent = 'Mengarkib...';

  try {
    const res = await fetchT(url, {
      method: 'POST',
      body: JSON.stringify({
        action: 'archiveLot',
        staff,
        passcode: getStaffPasscode(),
        article,
        lotNo
      })
    });
    const result = await res.json();
    if (result.status === 'ok') {
      let extra = '';
      if (result.notifStatus && result.notifStatus.telegram && result.notifStatus.telegram.startsWith('failed')) {
        extra = ' (Amaran Telegram gagal)';
      }
      showToast(`✅ Lot ${lotNo} (${result.archivedCount} rolls) diarkib ke ${result.archiveTab}!${extra}`, 5000);
      syncAll();
    } else if (isStaffAuthError(result)) {
      btnEl.disabled = false;
      btnEl.textContent = '📦 Pindah ke Arkib';
      forceLogout(result.message);
    } else {
      showToast('Gagal arkib: ' + (result.message || 'Ralat'), 4500);
      btnEl.disabled = false;
      btnEl.textContent = '📦 Pindah ke Arkib';
    }
  } catch (e) {
    showToast('Sambungan tamat masa/terputus. Semak senarai lot sebelum cuba arkib semula.', 5000);
    btnEl.disabled = false;
    btnEl.textContent = '📦 Pindah ke Arkib';
  }
}

function updateQueueCounter() {
  const el = document.getElementById('statQueue');
  if (el) {
    el.textContent = offlineQueue.reduce((sum, b) => sum + (Array.isArray(b) ? b.length : 0), 0);
  }
}

async function submitBatch() {
  if (isSubmitting) return showToast('Penghantaran sedang berjalan, tunggu sebentar...');
  if (staging.length === 0) return showToast('Senarai Draf masih kosong.');

  const invalidItem = staging.find(item => !parseValidPositiveLength(item.length));
  if (invalidItem) {
    return showToast(`Roll ${invalidItem.rollNo} (${invalidItem.article}) tidak mempunyai Length yang sah (> 0 m).`);
  }

  const url = getGasUrl();
  if (!url) { openSettings(); return showToast('Sila masukkan URL Apps Script dahulu.'); }

  isSubmitting = true;
  const btn = document.getElementById('btnSubmit');
  btn.disabled = true;
  btn.textContent = 'Menghantar ke Sheet...';

  staging.forEach(item => {
    if (!item._draftId) item._draftId = makeDraftId();
    item.length = parseValidPositiveLength(item.length);
  });
  const snapshot = staging.map(item => ({ ...item }));
  const sentIds = new Set(snapshot.map(item => item._draftId));
  inFlightDraftIds = new Set(sentIds);
  const payloadItems = snapshot.map(({ _draftId, ...rest }) => rest);
  renderStaging();

  const removeSentFromStaging = async () => {
    staging = staging.filter(item => !sentIds.has(item._draftId));
    await saveDraftLocal();
  };

  if (!navigator.onLine) {
    offlineQueue.push(payloadItems);
    await saveQueueLocal();
    await removeSentFromStaging();
    inFlightDraftIds = new Set();
    isSubmitting = false;
    btn.disabled = false;
    renderStaging();
    return showToast('Offline: Disimpan dalam Draf Offline (IndexedDB).');
  }

  try {
    const res = await fetchT(url, {
      method: 'POST',
      body: JSON.stringify({
        action: 'saveBatch',
        staff: safeLsGet(LS_STAFF, ''),
        passcode: getStaffPasscode(),
        items: payloadItems
      })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const result = await res.json();

    if (result.status === 'ok') {
      await removeSentFromStaging();
      let msg = result.insertedCount > 0
        ? `✅ ${result.insertedCount} roll dihantar ke Sheet.`
        : `✅ Data sudah ada di Sheet.`;
      if (result.autoLearnedCount > 0) {
        const names = (result.autoLearnedArticles || []).slice(0, 5).join(', ');
        msg += ` (${result.autoLearnedCount} Artikel baharu auto-simpan ke Master${names ? ': ' + names : ''} — semak ejaan!)`;
      }
      if (Array.isArray(result.similarArticles) && result.similarArticles.length > 0) {
        const sim = result.similarArticles.slice(0, 3).map(x => `${x.entered} ≈ ${x.existing}`).join('; ');
        msg += ` ⚠️ Nama serupa Master sedia ada (tidak ditambah ke Master): ${sim}.`;
      }
      if (result.duplicateCount > 0) {
        const dupList = result.duplicates.map(d => d.rollNo).join(', ');
        msg += ` ℹ️ ${result.duplicateCount} roll sudah wujud di Sheet (tidak digandakan): ${dupList}.`;
      }
      showToast(msg, 5000);
      syncAll();
    } else if (result.code === 'BUSY') {
      offlineQueue.push(payloadItems);
      await saveQueueLocal();
      await removeSentFromStaging();
      showToast('Pelayan sibuk seketika. Disimpan ke Draf Offline untuk penghantaran semula.', 4500);
    } else if (isStaffAuthError(result)) {
      forceLogout(result.message);
    } else {
      showToast('Ditolak pelayan: ' + (result.message || 'Sila semak data anda.'), 5000);
    }
  } catch (err) {
    offlineQueue.push(payloadItems);
    await saveQueueLocal();
    await removeSentFromStaging();
    showToast('Sambungan terganggu. Disimpan dalam Draf Offline.', 4000);
  } finally {
    inFlightDraftIds = new Set();
    isSubmitting = false;
    btn.disabled = false;
    renderStaging();
  }
}

async function syncPendingQueue(manualTrigger = false) {
  const url = getGasUrl();
  if (!url || !navigator.onLine || offlineQueue.length === 0 || isSyncingQueue) {
    if (manualTrigger && offlineQueue.length === 0) showToast('Tiada Draf Offline menunggu penghantaran.');
    return;
  }

  isSyncingQueue = true;
  const currentStaffUpper = safeLsGet(LS_STAFF, '').trim().toUpperCase();
  const hasOtherStaffItems = offlineQueue.some(b =>
    Array.isArray(b) && b.some(it => it && it.staff && String(it.staff).trim().toUpperCase() !== currentStaffUpper)
  );
  showToast(
    hasOtherStaffItems
      ? 'Menghantar Draf Offline ke Sheet (termasuk rekod staf terdahulu)...'
      : 'Menghantar Draf Offline ke Sheet...'
  );

  const snapshot = [...offlineQueue];
  offlineQueue = [];
  const remaining = [];
  let totalSent = 0;
  let totalDup = 0;
  let droppedInvalid = 0;
  let staffAuthErrorMsg = '';
  let rejectedCount = 0;

  for (let i = 0; i < snapshot.length; i++) {
    const batch = snapshot[i];
    if (!Array.isArray(batch) || batch.length === 0) {
      droppedInvalid++;
      continue;
    }
    try {
      const res = await fetchT(url, {
        method: 'POST',
        body: JSON.stringify({
          action: 'saveBatch',
          staff: safeLsGet(LS_STAFF, ''),
          passcode: getStaffPasscode(),
          items: batch
        })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const result = await res.json();
      if (result.status === 'ok') {
        totalSent += (result.insertedCount || 0);
        totalDup += (result.duplicateCount || 0);
      } else if (isStaffAuthError(result)) {
        remaining.push(...snapshot.slice(i));
        staffAuthErrorMsg = result.message || 'Akses staf tidak disahkan.';
        break;
      } else if (result.code === 'BUSY') {
        remaining.push(...snapshot.slice(i));
        break;
      } else {
        remaining.push(batch);
        rejectedCount++;
      }
    } catch (e) {
      remaining.push(...snapshot.slice(i));
      break;
    }
  }

  offlineQueue = remaining.concat(offlineQueue);
  await storeSet(LS_QUEUE, offlineQueue);
  updateQueueCounter();
  isSyncingQueue = false;

  if (staffAuthErrorMsg) {
    forceLogout(staffAuthErrorMsg);
  } else if (totalSent > 0 || totalDup > 0) {
    const extra = remaining.length > 0 ? ` (${remaining.length} batch masih menunggu)` : '';
    const dupNote = totalDup > 0 ? ` ℹ️ ${totalDup} roll sudah wujud di Sheet — tidak digandakan.` : '';
    showToast(`✅ Draf Offline selesai: ${totalSent} roll baharu dipindah ke Sheet.${dupNote}${extra}`, 6000);
    syncAll();
  } else if (manualTrigger && remaining.length > 0) {
    const reason = rejectedCount > 0 ? 'Sebahagian Draf Offline ditolak pelayan. Sila semak data.' : 'Sebahagian Draf Offline belum dapat dihantar. Cuba lagi sebentar.';
    showToast(reason, 4500);
  } else if (droppedInvalid > 0 && remaining.length === 0 && manualTrigger) {
    showToast('Draf Offline kosong telah dibersihkan.');
  }
}

// Daftar Service Worker (PWA) & kesan kemas kini versi baharu
if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) {
      showToast('✨ Versi baharu aplikasi sedia — muat semula halaman untuk guna versi terkini.', 7000);
    }
    hadController = true;
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}