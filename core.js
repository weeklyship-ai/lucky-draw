// 尾牙抽獎機：純邏輯（名單／獎項解析、公平亂數、抽獎、匯出、狀態驗證）。瀏覽器與 Node 共用。
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LuckyDraw = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = {
    entries: 5000,      // 名單最多幾人
    nameLen: 40,        // 名字最長
    noteLen: 40,        // 備註（部門）最長
    prizes: 100,        // 獎項最多幾項
    prizeLen: 60,       // 獎項名稱最長
    perPrize: 1000,     // 單一獎項最多幾名
    textLen: 200000,    // 名單原始文字上限
    prizeTextLen: 8000,
    history: 300,       // 可復原的步數
    titleLen: 40,
  };

  const HEADER_WORDS = new Set(['姓名', '名字', '名單', '員工', '員工姓名', 'name', 'names', '編號', '工號']);

  function clip(s, n) {
    const arr = Array.from(s);
    return arr.length > n ? arr.slice(0, n).join('') : s;
  }
  // 去掉控制字元與零寬字元，合併空白。
  function clean(s) {
    return String(s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // 名單：一行一人。Tab、逗號（, ，）或「｜」之後的內容當備註（例如部門）。
  // 回傳 entries（key 唯一：同名同備註的第二人加上 #2）、重複的名字、略過的行數、是否超過上限。
  function parseNames(text) {
    const src = String(text || '').slice(0, LIMITS.textLen);
    const lines = src.split(/\r\n|\r|\n/);
    const entries = [];
    const seen = new Map();
    const dupes = new Set();
    let skipped = 0;
    let truncated = false;
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const parts = raw.split(/\t|,|，|｜|\|/).map(clean).filter(Boolean);
      if (!parts.length) continue;
      if (/^[#＃]/.test(parts[0])) { skipped++; continue; }
      if (entries.length === 0 && HEADER_WORDS.has(parts[0].toLowerCase())) { skipped++; continue; }
      if (entries.length >= LIMITS.entries) { truncated = true; break; }
      const name = clip(parts[0], LIMITS.nameLen);
      const note = clip(parts.slice(1).join(' '), LIMITS.noteLen);
      const base = name + '\u241f' + note;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      if (n > 1) dupes.add(name);
      entries.push({ key: n > 1 ? base + '#' + n : base, name, note, dup: n > 1 ? n : 0 });
    }
    return { entries, dupes: [...dupes], skipped, truncated };
  }

  // 摸彩券號碼：from～to，可加前綴、補零。回傳一行一個的文字。
  function numberRange(from, to, prefix, pad) {
    let a = Math.floor(Number(from));
    let b = Math.floor(Number(to));
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return { text: '', count: 0, error: '請輸入整數' };
    if (a < 0 || b < 0) return { text: '', count: 0, error: '號碼不能是負數' };
    if (a > b) [a, b] = [b, a];
    const count = b - a + 1;
    if (count > LIMITS.entries) return { text: '', count: 0, error: `一次最多 ${LIMITS.entries} 個號碼` };
    const p = clip(clean(prefix || ''), 10);
    const width = pad ? String(b).length : 0;
    const out = [];
    for (let n = a; n <= b; n++) out.push(p + String(n).padStart(width, '0'));
    return { text: out.join('\n'), count, error: '' };
  }

  // 獎項：一行一項，數量寫在最後，例如「三獎 全聯禮券 ×5」「頭獎 iPhone 1名」。沒寫數量就是 1 名。
  const COUNT_RE = /^(.*?)\s*(?:[x×X＊*]\s*([0-9０-９]+)|([0-9０-９]+)\s*(?:名|位|個|份|人|組|台|支|張))$/;
  function toAsciiDigits(s) { return s.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)); }
  function parsePrizes(text) {
    const lines = String(text || '').slice(0, LIMITS.prizeTextLen).split(/\r\n|\r|\n/);
    const prizes = [];
    const seen = new Map();
    const errors = [];
    let truncated = false;
    for (let i = 0; i < lines.length; i++) {
      let line = clean(lines[i]);
      if (!line || /^[#＃]/.test(line)) continue;
      if (prizes.length >= LIMITS.prizes) { truncated = true; break; }
      let count = 1;
      const m = line.match(COUNT_RE);
      if (m && m[1].trim()) {
        count = Number(toAsciiDigits(m[2] || m[3]));
        line = m[1].trim();
      }
      if (!Number.isSafeInteger(count) || count < 1) { errors.push({ line: i + 1, msg: '數量至少 1 名' }); continue; }
      if (count > LIMITS.perPrize) { errors.push({ line: i + 1, msg: `單一獎項最多 ${LIMITS.perPrize} 名，已改為 ${LIMITS.perPrize}` }); count = LIMITS.perPrize; }
      const name = clip(line, LIMITS.prizeLen);
      const n = (seen.get(name) || 0) + 1;
      seen.set(name, n);
      prizes.push({ key: n > 1 ? name + '#' + n : name, name, count });
    }
    return { prizes, errors, truncated };
  }

  // 均勻亂數整數 [0, n)：用 32-bit 亂數做拒絕取樣，避免取餘數造成偏差。
  function makeRandInt(next32) {
    return function randInt(n) {
      if (!Number.isSafeInteger(n) || n <= 0 || n > 0x100000000) throw new RangeError('bad range');
      const limit = 0x100000000 - (0x100000000 % n);
      for (let guard = 0; guard < 1000; guard++) {
        const x = next32() >>> 0;
        if (x < limit) return x % n;
      }
      throw new Error('rng failure');
    };
  }
  function cryptoRandInt(cryptoObj) {
    const c = cryptoObj || (typeof crypto !== 'undefined' ? crypto : null);
    if (!c || typeof c.getRandomValues !== 'function') throw new Error('此瀏覽器不支援安全亂數');
    const buf = new Uint32Array(1);
    return makeRandInt(() => { c.getRandomValues(buf); return buf[0]; });
  }

  // 從 pool 不重複抽出 k 個（部分 Fisher–Yates）。不改動原陣列。
  function pick(pool, k, randInt) {
    const arr = pool.slice();
    const n = Math.min(Math.max(0, Math.floor(k)), arr.length);
    for (let i = 0; i < n; i++) {
      const j = i + randInt(arr.length - i);
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr.slice(0, n);
  }

  // ---- 抽獎狀態 ----
  function emptyState() {
    return {
      v: 1,
      title: '',
      namesText: '',
      prizesText: '',
      opts: { unique: true, speed: 'normal', sound: true },
      winners: [],   // { id, prize, key, name, note, at }
      absent: [],    // { key, name, note, prize, at }
      history: [],   // { t: 'draw', ids: [] } | { t: 'absent', w: winner }
      seq: 0,
      current: '',   // 選定的獎項 key
    };
  }

  function wonCount(state, prizeKey) {
    let n = 0;
    for (const w of state.winners) if (w.prize === prizeKey) n++;
    return n;
  }
  function remainingOf(state, prize) { return Math.max(0, prize.count - wonCount(state, prize.key)); }

  // 目前要抽的獎項：使用者選定且還有名額 → 它；否則依清單順序第一個還有名額的。
  function currentPrize(state, prizes) {
    const sel = prizes.find((p) => p.key === state.current);
    if (sel && remainingOf(state, sel) > 0) return sel;
    return prizes.find((p) => remainingOf(state, p) > 0) || null;
  }

  // 可以抽的人：不在缺席名單；若「一人只能中一次」則排除已得獎者。
  function eligible(state, entries) {
    const out = new Set(state.absent.map((a) => a.key));
    if (state.opts.unique) for (const w of state.winners) out.add(w.key);
    return entries.filter((e) => !out.has(e.key));
  }

  // 抽 k 名給 prize。回傳 { state, drawn }；不改動傳入的 state。
  // 這個獎項可以抽的人：允許重複中獎時，同一獎項內仍不重複。
  function poolFor(state, entries, prize) {
    let pool = eligible(state, entries);
    if (prize && !state.opts.unique) {
      const inPrize = new Set(state.winners.filter((w) => w.prize === prize.key).map((w) => w.key));
      pool = pool.filter((e) => !inPrize.has(e.key));
    }
    return pool;
  }

  function draw(state, entries, prize, k, randInt, now) {
    if (!prize) return { state, drawn: [], reason: 'no-prize' };
    const room = remainingOf(state, prize);
    const pool = poolFor(state, entries, prize);
    const want = Math.min(Math.max(1, Math.floor(k) || 1), room);
    if (room <= 0) return { state, drawn: [], reason: 'prize-full' };
    if (!pool.length) return { state, drawn: [], reason: 'pool-empty' };
    const chosen = pick(pool, want, randInt);
    let seq = state.seq;
    const at = Number.isFinite(now) ? now : Date.now();
    const drawn = chosen.map((e) => ({ id: ++seq, prize: prize.key, key: e.key, name: e.name, note: e.note, at }));
    const history = state.history.concat({ t: 'draw', ids: drawn.map((d) => d.id) }).slice(-LIMITS.history);
    return { state: { ...state, seq, winners: state.winners.concat(drawn), history, current: prize.key }, drawn, reason: chosen.length < want ? 'pool-short' : '' };
  }

  // 得獎者沒到場：取消這筆得獎、把他排除在之後的抽獎外，名額空出來可以重抽。
  function markAbsent(state, winnerId, now) {
    const w = state.winners.find((x) => x.id === winnerId);
    if (!w) return state;
    const at = Number.isFinite(now) ? now : Date.now();
    return {
      ...state,
      winners: state.winners.filter((x) => x.id !== winnerId),
      absent: state.absent.filter((a) => a.key !== w.key).concat({ key: w.key, name: w.name, note: w.note, prize: w.prize, at }),
      history: state.history.concat({ t: 'absent', w }).slice(-LIMITS.history),
      current: w.prize,
    };
  }

  // 把缺席的人放回名單（不恢復原本的得獎）。
  // 放回後，之前對此人的「沒到場」紀錄就不再參與復原。
  function restoreAbsent(state, key) {
    return { ...state, absent: state.absent.filter((a) => a.key !== key), history: state.history.filter((h) => !(h.t === 'absent' && h.w.key === key)) };
  }

  function undo(state) {
    const last = state.history[state.history.length - 1];
    if (!last) return state;
    const history = state.history.slice(0, -1);
    if (last.t === 'draw') {
      const ids = new Set(last.ids);
      return { ...state, winners: state.winners.filter((w) => !ids.has(w.id)), history };
    }
    if (last.t === 'absent') {
      const w = last.w;
      const winners = state.winners.concat(w).sort((a, b) => a.id - b.id);
      // 同一人可能在不同獎項都被標記沒到場（允許重複中獎時）：還有其他紀錄就保留缺席。
      const stillAbsent = history.some((h) => h.t === 'absent' && h.w.key === w.key);
      return { ...state, winners, absent: stillAbsent ? state.absent : state.absent.filter((a) => a.key !== w.key), history, current: w.prize };
    }
    return { ...state, history };
  }

  function resetDraws(state) {
    return { ...state, winners: [], absent: [], history: [], seq: 0, current: '' };
  }

  // ---- 滾輪動畫用的名字序列（只是畫面，結果已由 draw() 決定）----
  function reelSequence(names, finalName, length, rnd) {
    const r = rnd || Math.random;
    const n = Math.max(3, Math.min(200, Math.floor(length) || 30));
    const out = [];
    for (let i = 0; i < n - 1; i++) {
      let s = names.length ? names[Math.floor(r() * names.length)] : finalName;
      if (names.length > 1 && s === out[out.length - 1]) s = names[(names.indexOf(s) + 1) % names.length];
      out.push(s);
    }
    out.push(finalName);
    return out;
  }
  // 減速曲線：第 i 格的停留時間（毫秒），總長約 total。
  function reelTimings(steps, total) {
    const w = [];
    let sum = 0;
    for (let i = 0; i < steps; i++) { const t = i / Math.max(1, steps - 1); const x = 1 + 9 * t * t * t; w.push(x); sum += x; }
    return w.map((x) => (x / sum) * total);
  }

  // ---- 匯出 ----
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    // 防公式注入：開頭是 = + - @ Tab CR 的儲存格前面加單引號。
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function fmtTime(ms) {
    const d = new Date(ms);
    if (isNaN(d)) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }
  function prizeName(prizes, key) {
    const p = prizes.find((x) => x.key === key);
    return p ? p.name : key.replace(/#\d+$/, '');
  }
  function toCSV(state, prizes) {
    const rows = [['獎項', '姓名', '備註', '抽出時間', '狀態']];
    const order = new Map(prizes.map((p, i) => [p.key, i]));
    const ws = state.winners.slice().sort((a, b) => (order.get(a.prize) ?? 1e9) - (order.get(b.prize) ?? 1e9) || a.id - b.id);
    for (const w of ws) rows.push([prizeName(prizes, w.prize), w.name, w.note, fmtTime(w.at), '得獎']);
    for (const a of state.absent) rows.push([prizeName(prizes, a.prize), a.name, a.note, fmtTime(a.at), '未到場']);
    return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
  function toText(state, prizes) {
    const lines = [];
    if (state.title) lines.push(`【${state.title}】得獎名單`, '');
    for (const p of prizes) {
      const ws = state.winners.filter((w) => w.prize === p.key);
      if (!ws.length) continue;
      lines.push(`${p.name}（${ws.length}/${p.count}）`);
      for (const w of ws) lines.push(`  ${w.name}${w.note ? '（' + w.note + '）' : ''}`);
    }
    // 獎項清單改過名稱後，原本抽出的人仍要列出來。
    const known = new Set(prizes.map((p) => p.key));
    const orphans = state.winners.filter((w) => !known.has(w.prize));
    if (orphans.length) {
      lines.push('其他（獎項名稱已修改）');
      for (const w of orphans) lines.push(`  ${prizeName(prizes, w.prize)}：${w.name}${w.note ? '（' + w.note + '）' : ''}`);
    }
    return lines.join('\n').trim();
  }

  // ---- 讀回 localStorage 的資料：逐欄驗證，壞資料一律丟掉 ----
  const MAX_FUTURE = 24 * 3600 * 1000;
  function str(v, n) { return typeof v === 'string' ? clip(v, n) : ''; }
  function okTime(v, now) { return Number.isFinite(v) && v >= 0 && v <= now + MAX_FUTURE ? v : now; }
  function okId(v) { return Number.isSafeInteger(v) && v > 0 ? v : 0; }
  function sanitizeWinner(w, now) {
    if (!w || typeof w !== 'object') return null;
    const id = okId(w.id);
    const key = str(w.key, 200);
    const prize = str(w.prize, 200);
    if (!id || !key || !prize) return null;
    return { id, prize, key, name: str(w.name, LIMITS.nameLen), note: str(w.note, LIMITS.noteLen), at: okTime(w.at, now) };
  }
  function sanitizeState(obj, now) {
    const t = Number.isFinite(now) ? now : Date.now();
    const s = emptyState();
    if (!obj || typeof obj !== 'object' || obj.v !== 1) return s;
    s.title = str(obj.title, LIMITS.titleLen);
    s.namesText = str(obj.namesText, LIMITS.textLen);
    s.prizesText = str(obj.prizesText, LIMITS.prizeTextLen);
    const o = obj.opts && typeof obj.opts === 'object' ? obj.opts : {};
    s.opts = { unique: o.unique !== false, speed: ['fast', 'normal', 'slow'].includes(o.speed) ? o.speed : 'normal', sound: o.sound !== false };
    const cap = LIMITS.prizes * LIMITS.perPrize;
    const ids = new Set();
    for (const w of Array.isArray(obj.winners) ? obj.winners.slice(0, cap) : []) {
      const x = sanitizeWinner(w, t);
      if (x && !ids.has(x.id)) { ids.add(x.id); s.winners.push(x); }
    }
    for (const a of Array.isArray(obj.absent) ? obj.absent.slice(0, LIMITS.entries) : []) {
      if (!a || typeof a !== 'object' || !str(a.key, 200)) continue;
      s.absent.push({ key: str(a.key, 200), name: str(a.name, LIMITS.nameLen), note: str(a.note, LIMITS.noteLen), prize: str(a.prize, 200), at: okTime(a.at, t) });
    }
    const rawHist = Array.isArray(obj.history) ? obj.history.slice(-LIMITS.history) : [];
    // 抽出後被標記沒到場的人，仍屬於那一次抽獎的復原紀錄。
    const absentIds = new Set();
    for (const h of rawHist) if (h && h.t === 'absent' && h.w && okId(h.w.id)) absentIds.add(h.w.id);
    for (const h of rawHist) {
      if (h && h.t === 'draw' && Array.isArray(h.ids)) {
        const hid = h.ids.slice(0, LIMITS.perPrize).filter((id) => ids.has(id) || absentIds.has(id));
        if (hid.length) s.history.push({ t: 'draw', ids: hid });
      } else if (h && h.t === 'absent') {
        const w = sanitizeWinner(h.w, t);
        if (w && !ids.has(w.id)) s.history.push({ t: 'absent', w });
      }
    }
    let maxId = 0;
    for (const w of s.winners) maxId = Math.max(maxId, w.id);
    for (const h of s.history) if (h.t === 'absent') maxId = Math.max(maxId, h.w.id);
    s.seq = Math.max(maxId, Number.isSafeInteger(obj.seq) && obj.seq >= 0 && obj.seq <= 1e9 ? obj.seq : 0);
    s.current = str(obj.current, 200);
    return s;
  }

  return {
    LIMITS, clean, parseNames, numberRange, parsePrizes,
    makeRandInt, cryptoRandInt, pick,
    emptyState, wonCount, remainingOf, currentPrize, eligible, poolFor, draw, markAbsent, restoreAbsent, undo, resetDraws,
    reelSequence, reelTimings, csvCell, toCSV, toText, fmtTime, prizeName, sanitizeState,
  };
});
