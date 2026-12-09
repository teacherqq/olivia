/* ============================================================
   Olivia 學習樂園 · 全樂園積分與貼紙存檔 (park-api.js)
   ------------------------------------------------------------
   所有子站都引用這一份腳本，共用同一個 localStorage 存檔。
   - 完成任務／答對一題加 1 分（同一題當天只加一次，避免刷新重複）
   - 5 分可兌換 1 張貼紙（貼紙與記憶島共用）
   - 只增不刪、向後兼容：日後更新網站不會清掉原有記錄
   ============================================================ */
(function (global) {
  'use strict';

  var KEY = 'oliviaPark_v1';      // 全樂園統一存檔
  var BRAIN_KEY = 'brainIsland_v4';// 記憶島存檔（貼紙同步用）
  var COST = 5;                    // 5 分 = 1 張貼紙
  var PER_TASK = 1;                // 每次完成任務／答對一題 +1 分

  function blank() {
    return { v: 1, points: 0, earned: 0, stickers: [], log: [], claimDays: {} };
  }

  /* 讀取：容錯 + 向後兼容，缺欄位補預設，绝不覆蓋已有資料 */
  function read() {
    var d;
    try {
      var raw = localStorage.getItem(KEY);
      d = raw ? JSON.parse(raw) : null;
    } catch (e) { d = null; }
    if (!d || typeof d !== 'object') d = blank();
    var b = blank();
    if (typeof d.points !== 'number' || d.points < 0) d.points = b.points;
    if (typeof d.earned !== 'number' || d.earned < 0) d.earned = b.earned;
    if (!Array.isArray(d.stickers)) d.stickers = [];
    if (!Array.isArray(d.log)) d.log = [];
    if (!d.claimDays || typeof d.claimDays !== 'object') d.claimDays = {};
    d.v = 1;
    return d;
  }

  function save(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {}
    try {
      global.dispatchEvent && global.dispatchEvent(new CustomEvent('park:change', { detail: d }));
    } catch (e) {}
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  /* 把貼紙同步回記憶島存檔，讓記憶島貼紙托盤也能顯示。
     記憶島存檔不存在時建立一份（結構與記憶島 loadSave 預設一致），
     回傳合併後的貼紙 id 陣列，供記憶島載入時吸收到記憶體。 */
  function syncBrain(stickers) {
    var out = [];
    try {
      var raw = localStorage.getItem(BRAIN_KEY);
      var b = raw ? JSON.parse(raw) : null;
      if (!b || typeof b !== 'object') b = { stars: 0, stickers: [], lang: 'zh', voice: true };
      if (!Array.isArray(b.stickers)) b.stickers = [];
      var changed = false;
      (stickers || []).forEach(function (id) {
        if (b.stickers.indexOf(id) < 0) { b.stickers.push(id); changed = true; }
      });
      if (changed || !raw) localStorage.setItem(BRAIN_KEY, JSON.stringify(b));
      out = b.stickers.slice();
    } catch (e) {}
    return out;
  }

  /* 從記憶島存檔吸收既有貼紙（首次啟用時不遺失舊收藏） */
  function absorbBrain() {
    var d = read();
    var added = false;
    try {
      var raw = localStorage.getItem(BRAIN_KEY);
      if (!raw) return d;
      var b = JSON.parse(raw);
      if (b && Array.isArray(b.stickers)) {
        b.stickers.forEach(function (id) {
          if (d.stickers.indexOf(id) < 0) { d.stickers.push(id); added = true; }
        });
      }
    } catch (e) {}
    if (added) save(d);
    return d;
  }

  var api = {
    KEY: KEY,
    COST: COST,
    PER_TASK: PER_TASK,
    get: read,
    today: today,

    /* 當前可用積分 */
    points: function () { return read().points; },

    /* 已兌換貼紙數 */
    stickerCount: function () { return read().stickers.length; },

    /* 是否已有某貼紙 */
    has: function (id) { return read().stickers.indexOf(id) >= 0; },

    /* 完成任務加 5 分。
       taskKey: 任務唯一標記（如 'math-d5'、'brain-picnic'、'dict-u2'）
       同一 taskKey 當天只計一次，避免刷新／重玩刷分。
       回傳 {added:bool, points:int, reason} */
    award: function (taskKey, label) {
      var d = absorbBrain();
      var day = today();
      var k = String(taskKey || 'task');
      if (!d.claimDays[k]) d.claimDays[k] = {};
      if (d.claimDays[k][day]) {
        save(d);
        return { added: false, points: d.points, reason: 'today' };
      }
      d.claimDays[k][day] = true;
      d.points += PER_TASK;
      d.earned += PER_TASK;
      d.log.unshift({ t: Date.now(), type: 'earn', key: k, label: label || k, pts: PER_TASK });
      if (d.log.length > 500) d.log.length = 500;   // 保留最近 500 筆，足够且避免無限膨脹
      save(d);
      return { added: true, points: d.points, reason: 'ok' };
    },

    /* 兌換貼紙：扣 5 分，寫入貼紙清單並同步記憶島。
       回傳 {ok:bool, points:int, reason} */
    redeem: function (id, label) {
      var d = absorbBrain();
      if (d.stickers.indexOf(id) >= 0) return { ok: false, points: d.points, reason: 'owned' };
      if (d.points < COST) return { ok: false, points: d.points, reason: 'poor' };
      d.points -= COST;
      d.stickers.push(id);
      d.log.unshift({ t: Date.now(), type: 'spend', key: String(id), label: label || id, pts: -COST });
      if (d.log.length > 500) d.log.length = 500;
      save(d);
      syncBrain(d.stickers);
      return { ok: true, points: d.points, reason: 'ok', count: d.stickers.length };
    },

    /* 記憶島 → 全樂園：把記憶島舊貼紙吸收進統一存檔（防遺失舊記錄） */
    syncToPark: function () { return absorbBrain(); },

    /* 全樂園 → 記憶島：把統一存檔貼紙寫回記憶島，回傳貼紙 id 陣列 */
    syncToBrain: function () { return syncBrain(read().stickers); },

    /* 監聽積分變動（同一瀏覽器不同分頁同步） */
    onChange: function (fn) {
      if (typeof fn !== 'function') return;
      try { global.addEventListener('park:change', fn); } catch (e) {}
      try {
        global.addEventListener('storage', function (e) {
          if (e.key === KEY || e.key === BRAIN_KEY) {
            try { fn({ detail: read() }); } catch (err) {}
          }
        });
      } catch (e) {}
    }
  };

  global.OliviaPark = api;
})(window);
