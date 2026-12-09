// 尾牙抽獎機 App：名單、獎項、舞台、得獎名單。資料只存在 localStorage（luckydraw: 前綴）。
(() => {
  'use strict';
  // 不在別人的網頁框架裡執行（避免被嵌入誘導操作）。
  if (window.top !== window.self) {
    document.body.textContent = '';
    const a = document.createElement('a');
    a.href = location.href; a.target = '_top'; a.rel = 'noopener'; a.textContent = '請在新視窗開啟尾牙抽獎機';
    a.style.cssText = 'display:block;padding:40px;text-align:center;font-size:20px';
    document.body.append(a);
    return;
  }
  const L = self.LuckyDraw;
  const R = self.LuckyReel;
  const KEY = 'luckydraw:state';
  const THEME = 'luckydraw:theme';
  const SPEED_MS = { fast: 1500, normal: 3200, slow: 5500 };
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  const SAMPLE_NAMES = ['陳怡君, 行政部', '林志豪, 業務部', '黃雅婷, 業務部', '張家豪, 研發部', '李佳穎, 研發部', '王俊傑, 財務部', '吳宗翰, 研發部', '劉怡萱, 行銷部', '蔡承恩, 業務部', '楊子晴, 人資部', '許文彬, 研發部', '鄭雅雯, 客服部', '謝孟儒, 行銷部', '郭思妤, 業務部', '洪偉倫, 研發部', '曾筱涵, 客服部', '邱冠廷, 業務部', '廖芷婷, 財務部', '賴柏翰, 研發部', '周欣怡, 行政部'].join('\n');
  const SAMPLE_PRIZES = '參加獎 全聯禮券 500 元 ×8\n三獎 氣炸鍋 ×3\n二獎 掃地機器人 ×2\n頭獎 現金 66,666 元';

  // ---- 狀態 ----
  let state = load();
  let entries = [];
  let prizes = [];
  let parsedNames = { entries: [], dupes: [], skipped: 0, truncated: false };
  let parsedPrizes = { prizes: [], errors: [], truncated: false };
  let shownPrize = '';     // 舞台目前顯示的獎項 key
  let lastShown = [];      // 舞台上剛抽出的得獎者 id
  let spinning = null;     // 進行中的動畫
  let preState = null;     // 動畫播放中，畫面先顯示抽獎前的狀態（避免名單、剩餘名額先洩漏得獎者）
  let drawSeq = 0;         // 每次抽獎 / 重設都加一，動畫結束時用來判斷是否已過期
  let pendingSync = false; // 動畫期間收到其他分頁的更新，結束後再套用
  const view = () => (spinning && preState ? preState : state);
  let randInt = null;
  try { randInt = L.cryptoRandInt(); } catch { /* 下方顯示錯誤 */ }

  function load() {
    try { return L.sanitizeState(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return L.emptyState(); }
  }
  let saveTimer = 0;
  let savedTimer = 0;
  function save(now) {
    clearTimeout(saveTimer);
    const run = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
        $('saved').textContent = '已自動儲存';
        clearTimeout(savedTimer);
        savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 1800);
      } catch {
        $('saved').textContent = '無法存檔';
        toast('瀏覽器無法存檔（空間不足或無痕模式），重新整理後紀錄會消失。');
      }
    };
    if (now) run(); else saveTimer = setTimeout(run, 300);
  }
  function derive() {
    parsedNames = L.parseNames(state.namesText);
    parsedPrizes = L.parsePrizes(state.prizesText);
    entries = parsedNames.entries;
    prizes = parsedPrizes.prizes;
  }

  // ---- 共用 UI ----
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }
  function confirmBox(title, body, yes) {
    const d = $('dlg');
    $('dlgT').textContent = title;
    $('dlgP').textContent = body;
    $('dlgYes').textContent = yes || '確定';
    return new Promise((resolve) => {
      const close = (v) => { d.close(); $('dlgYes').onclick = null; $('dlgNo').onclick = null; d.oncancel = null; resolve(v); };
      $('dlgYes').onclick = () => close(true);
      $('dlgNo').onclick = () => close(false);
      d.oncancel = (e) => { e.preventDefault(); close(false); };
      if (typeof d.showModal === 'function') { d.showModal(); $('dlgNo').focus(); } else resolve(window.confirm(title + '\n' + body));
    });
  }
  const fmt = (n) => n.toLocaleString('zh-TW');

  // ---- 分頁 ----
  function setView(v) {
    document.body.dataset.view = v;
    document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  }
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    setView(b.dataset.view);
    if (matchMedia('(max-width: 1023px)').matches) window.scrollTo({ top: 0 });
  }));

  // ---- 名單 ----
  const namesEl = $('names');
  function renderNames() {
    const n = entries.length;
    $('nameCount').textContent = fmt(n) + ' 人';
    $('tabNames').textContent = fmt(n);
    const msgs = [];
    if (parsedNames.dupes.length) {
      const list = parsedNames.dupes.slice(0, 5).join('、') + (parsedNames.dupes.length > 5 ? ` 等 ${parsedNames.dupes.length} 個名字` : '');
      msgs.push(`有重複的名字：${list}。會當成不同的人；如果是重複貼上，請刪掉多的那一行。`);
    }
    if (parsedNames.truncated) msgs.push(`名單最多 ${fmt(L.LIMITS.entries)} 人，超過的部分沒有加入。`);
    // 抽獎途中改了名單：得獎者的名字或備註對不上時提醒（改回原樣即可恢復）。
    const keys = new Set(entries.map((e) => e.key));
    const lost = state.winners.filter((w) => !keys.has(w.key)).length + state.absent.filter((a) => !keys.has(a.key)).length;
    if (lost && entries.length) msgs.push(`有 ${lost} 位得獎或未到場的人在名單裡找不到了（名字或部門被改過）。他們的紀錄還在，但改過的那一行會被當成新的人，可能再被抽到；改回原樣即可恢復。`);
    if (parsedNames.skipped) msgs.push(`已略過 ${parsedNames.skipped} 行（表頭或 # 開頭的註解）。`);
    const m = $('nameMsg');
    m.textContent = msgs.join(' ');
    m.classList.toggle('warn', parsedNames.dupes.length > 0 || parsedNames.truncated || lost > 0);
  }
  let nameTimer = 0;
  namesEl.addEventListener('input', () => {
    clearTimeout(nameTimer);
    nameTimer = setTimeout(() => {
      state = { ...state, namesText: namesEl.value.slice(0, L.LIMITS.textLen) };
      derive(); renderAll(); save();
    }, 200);
  });
  $('sample').addEventListener('click', async () => {
    if (namesEl.value.trim() && !(await confirmBox('放入範例名單？', '目前的名單會被範例取代。', '放入範例'))) return;
    setNames(SAMPLE_NAMES);
    if (!state.prizesText.trim()) { state = { ...state, prizesText: SAMPLE_PRIZES }; $('prizes').value = SAMPLE_PRIZES; derive(); renderAll(); save(); }
    toast('已放入 20 人的範例名單');
  });
  $('clearNames').addEventListener('click', async () => {
    if (!namesEl.value.trim()) return;
    if (!(await confirmBox('清空名單？', '得獎紀錄會保留，但名單需要重新貼上。', '清空'))) return;
    setNames('');
    namesEl.focus();
  });
  function setNames(text) {
    namesEl.value = text;
    state = { ...state, namesText: text };
    derive(); renderAll(); save();
  }
  $('numToggle').addEventListener('click', () => {
    const box = $('numBox');
    box.hidden = !box.hidden;
    $('numToggle').setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) $('numFrom').focus();
  });
  $('numGo').addEventListener('click', async () => {
    const r = L.numberRange($('numFrom').value, $('numTo').value, $('numPrefix').value, $('numPad').checked);
    const msg = $('numMsg');
    if (r.error) { msg.textContent = r.error; msg.classList.add('warn'); return; }
    msg.classList.remove('warn');
    if (namesEl.value.trim() && !(await confirmBox(`產生 ${fmt(r.count)} 個號碼？`, '目前的名單會被號碼取代。', '產生號碼'))) return;
    setNames(r.text);
    msg.textContent = `已產生 ${fmt(r.count)} 個號碼`;
  });

  // ---- 獎項與規則 ----
  const prizesEl = $('prizes');
  function renderPrizes() {
    const state = view();
    const total = prizes.reduce((a, p) => a + p.count, 0);
    $('prizeCount').textContent = `${prizes.length} 項・${fmt(total)} 名`;
    $('tabPrizes').textContent = String(prizes.length);
    const msgs = parsedPrizes.errors.map((e) => `第 ${e.line} 行：${e.msg}`);
    if (parsedPrizes.truncated) msgs.push(`獎項最多 ${L.LIMITS.prizes} 項。`);
    const pkeys = new Set(prizes.map((p) => p.key));
    const orphan = state.winners.filter((w) => !pkeys.has(w.prize)).length;
    if (orphan) msgs.push(`有 ${orphan} 位得獎者的獎項名稱已不在清單裡（獎項被改名或刪除），改名後的獎項會從 0 名重新開始。把名稱改回原樣即可恢復。`);
    if (total > entries.length && entries.length) msgs.push(`獎項共 ${fmt(total)} 名，比名單的 ${fmt(entries.length)} 人還多${state.opts.unique ? '，有些名額會抽不出來' : ''}。`);
    const m = $('prizeMsg');
    m.textContent = msgs.join(' ');
    m.classList.toggle('warn', msgs.length > 0);

    const list = $('plist');
    list.textContent = '';
    const cur = L.currentPrize(state, prizes);
    for (const p of prizes) {
      const won = L.wonCount(state, p.key);
      const li = el('li', won >= p.count ? 'done' : (cur && cur.key === p.key ? 'now' : ''));
      const b = el('button', 'pitem');
      b.type = 'button';
      b.append(el('span', 'pname', p.name), el('span', 'pnum', `${won}/${p.count}`));
      b.setAttribute('aria-label', `${p.name}，已抽 ${won} 名，共 ${p.count} 名${won >= p.count ? '，已抽完' : ''}。點一下在舞台抽這個獎項`);
      b.addEventListener('click', () => { selectPrize(p.key); setView('stage'); });
      li.append(b);
      list.append(li);
    }
    if (!prizes.length) list.append(el('li', 'empty', '寫好獎項後，這裡會顯示每個獎項抽了幾名。'));
  }
  let prizeTimer = 0;
  prizesEl.addEventListener('input', () => {
    clearTimeout(prizeTimer);
    prizeTimer = setTimeout(() => {
      state = { ...state, prizesText: prizesEl.value.slice(0, L.LIMITS.prizeTextLen) };
      derive(); renderAll(); save();
    }, 200);
  });
  $('title').addEventListener('input', (e) => {
    state = { ...state, title: L.clean(e.target.value).slice(0, L.LIMITS.titleLen) };
    renderStage(); save();
  });
  $('optUnique').addEventListener('change', (e) => { state = { ...state, opts: { ...state.opts, unique: e.target.checked } }; renderAll(); save(); });
  $('optSound').addEventListener('change', (e) => { state = { ...state, opts: { ...state.opts, sound: e.target.checked } }; R.Sfx.on = e.target.checked; save(); });
  document.querySelectorAll('input[name="speed"]').forEach((r) => r.addEventListener('change', (e) => {
    if (e.target.checked) { state = { ...state, opts: { ...state.opts, speed: e.target.value } }; save(); }
  }));
  $('resetDraws').addEventListener('click', async () => {
    if (!state.winners.length && !state.absent.length) { toast('目前沒有得獎紀錄'); return; }
    if (!(await confirmBox('重新開始？', `會清除 ${state.winners.length} 筆得獎紀錄和未到場名單，名單與獎項保留。這個動作無法復原。`, '清除紀錄'))) return;
    stopSpin();
    state = L.resetDraws(state);
    shownPrize = ''; lastShown = [];
    resetReel();
    renderAll(); save(true);
    toast('已清除得獎紀錄，可以重新抽獎');
  });
  $('wipe').addEventListener('click', async () => {
    if (!(await confirmBox('全部清除？', '名單、獎項、得獎紀錄和設定都會從這台裝置刪除，無法復原。', '全部清除'))) return;
    stopSpin();
    state = L.emptyState();
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    shownPrize = ''; lastShown = [];
    fillInputs(); derive(); resetReel(); renderAll();
    setView('names');
    toast('已全部清除');
  });

  function fillInputs() {
    namesEl.value = state.namesText;
    prizesEl.value = state.prizesText;
    $('title').value = state.title;
    $('optUnique').checked = state.opts.unique;
    $('optSound').checked = state.opts.sound;
    R.Sfx.on = state.opts.sound;
    document.querySelectorAll('input[name="speed"]').forEach((r) => { r.checked = r.value === state.opts.speed; });
  }

  // ---- 舞台 ----
  const reel = $('reel');
  const stage = $('stage');
  function displayPrize(st) {
    return prizes.find((p) => p.key === shownPrize) || L.currentPrize(st || state, prizes) || null;
  }
  // 要抽的獎項：舞台上顯示的獎項還有名額就抽它，否則依順序下一個。
  function targetPrize(st) {
    const shown = displayPrize(st);
    if (shown && L.remainingOf(st, shown) > 0) return shown;
    return L.currentPrize(st, prizes);
  }
  function selectPrize(key) {
    if (spinning) return;
    shownPrize = key;
    state = { ...state, current: key };
    lastShown = [];
    resetReel();
    renderAll(); save();
  }
  function resetReel() {
    reel.classList.remove('won', 'tick');
    reel.querySelector('.prev').textContent = '';
    reel.querySelector('.cur').textContent = entries.length ? '準備好了嗎？' : '';
    reel.querySelector('.next').textContent = '';
    $('winNote').textContent = '';
    $('batch').hidden = true;
    reel.hidden = false;
  }
  function noteFor(w) {
    if (!w) return '';
    if (w.note) return w.note;
    const m = w.key.match(/#(\d+)$/);
    return m ? `同名第 ${m[1]} 位` : '';
  }
  function renderStage() {
    const state = view();
    const p = displayPrize(state);
    const cur = targetPrize(state);
    const pool = L.poolFor(state, entries, cur);
    $('stTitle').textContent = state.title;
    $('stPrize').textContent = p ? p.name : (prizes.length ? '所有獎項都抽完了' : '尚未設定獎項');
    const meta = $('stMeta');
    meta.textContent = '';
    if (p) {
      const left = L.remainingOf(state, p);
      meta.append(el('span', '', left ? `剩 ${left} / ${p.count} 名` : `已抽完 ${p.count} 名`), el('span', '', `可抽 ${fmt(pool.length)} 人`));
    }
    // 選單
    const sel = $('prizeSel');
    sel.textContent = '';
    for (const x of prizes) {
      const o = el('option', '', `${x.name}（${L.wonCount(state, x.key)}/${x.count}）`);
      o.value = x.key;
      if (p && x.key === p.key) o.selected = true;
      sel.append(o);
    }
    sel.hidden = prizes.length < 2;

    // 空狀態
    const empty = $('stEmpty');
    empty.textContent = '';
    let msg = null;
    if (!randInt) msg = ['這個瀏覽器不支援安全亂數，無法公平抽獎。請改用新版 Chrome、Edge、Safari 或 Firefox。', null];
    else if (!entries.length) msg = ['先貼上名單，就可以開始抽。', ['去貼名單', 'names']];
    else if (!prizes.length) msg = ['還沒有獎項。寫下獎項和名額，例如「頭獎 ×1」。', ['去寫獎項', 'prizes']];
    else if (!cur) msg = ['所有獎項都抽完了，辛苦了！', ['查看得獎名單', 'results']];
    else if (!pool.length) msg = [state.opts.unique ? '名單裡的人都已經中過獎了。可以加人，或在規則裡關掉「一人只能中一次」。' : '名單裡沒有可以抽的人了。', ['調整名單', 'names']];
    if (msg) {
      empty.append(el('p', '', msg[0]));
      if (msg[1]) {
        const b = el('button', 'btn sm', msg[1][0]);
        b.type = 'button';
        b.addEventListener('click', () => { setView(msg[1][1]); const t = { names: namesEl, prizes: prizesEl }[msg[1][1]]; if (t) t.focus(); });
        empty.append(b);
      }
    }
    empty.hidden = !msg;
    reel.hidden = (!entries.length || !prizes.length || !cur || !pool.length) && !lastShown.length;

    // 按鈕
    const go = $('go');
    const goAll = $('goAll');
    const pFull = p && L.remainingOf(state, p) === 0;
    const canDraw = !!(randInt && cur && pool.length);
    if (canDraw && pFull && cur.key !== p.key) {
      go.firstChild.textContent = `下一個：${cur.name} `;
      go.dataset.mode = 'next';
    } else {
      go.firstChild.textContent = spinning ? '直接揭曉 ' : '抽一位 ';
      go.dataset.mode = 'draw';
    }
    go.disabled = !canDraw && !spinning;
    const left = cur ? Math.min(L.remainingOf(state, cur), pool.length) : 0;
    goAll.textContent = `一次抽完 ${left} 名`;
    goAll.hidden = !canDraw || left < 2 || go.dataset.mode === 'next';
    goAll.disabled = !!spinning;
    // 一次抽多位時看不出要取消誰，改用得獎名單裡每個人旁邊的「沒到場」。
    const ab = $('absent');
    ab.disabled = !!spinning || lastShown.length !== 1 || !state.winners.some((w) => w.id === lastShown[0]);
    ab.title = lastShown.length > 1 ? '一次抽多位時，請在得獎名單中按該位的「沒到場」' : '';
    $('undo').disabled = !!spinning || !state.history.length;

    // 這個獎項的得獎者
    const chips = $('stWinners');
    chips.textContent = '';
    if (p) {
      for (const w of state.winners.filter((x) => x.prize === p.key)) {
        const li = el('li', lastShown.includes(w.id) ? 'new' : '', w.name);
        chips.append(li);
      }
    }
  }

  function stopSpin() {
    drawSeq++;
    if (spinning) { const s = spinning; spinning = null; preState = null; s.cancel(); }
  }

  // k：抽幾位；'all' 表示抽完這個獎項剩下的名額。
  async function go(k) {
    if (spinning) { spinning.cancel(); return; }
    if (!randInt) return;
    R.Sfx.unlock();
    const shown = displayPrize(state);
    const prize = targetPrize(state);
    if (!prize) return;
    // 目前顯示的獎項已抽完：第一次按只切換到下一個獎項，讓主持人先介紹獎品。
    if (k === 1 && shown && shown.key !== prize.key) {
      selectPrize(prize.key);
      return;
    }
    const n = k === 'all' ? L.remainingOf(state, prize) : k;
    const pool = L.poolFor(state, entries, prize).map((e) => e.name);
    const before = state;
    const r = L.draw(state, entries, prize, n, randInt);
    if (!r.drawn.length) {
      toast(r.reason === 'pool-empty' ? '名單裡沒有可以抽的人了' : '這個獎項已經抽完了');
      renderAll();
      return;
    }
    // 先存檔再播動畫：重新整理不能重抽。
    state = r.state;
    shownPrize = prize.key;
    lastShown = r.drawn.map((d) => d.id);
    save(true);
    if (r.reason === 'pool-short') toast(`名單只剩 ${r.drawn.length} 人可以抽`);
    $('winNote').textContent = '';
    $('announce').textContent = '';
    const token = ++drawSeq;
    if (r.drawn.length === 1) {
      $('batch').hidden = true;
      reel.hidden = false;
      const ms = SPEED_MS[state.opts.speed] || SPEED_MS.normal;
      preState = before;
      spinning = R.spin(reel, pool, r.drawn[0].name, ms, { onTick: () => R.Sfx.tick() });
      renderAll();
      await spinning.done;
      if (token !== drawSeq) return; // 動畫期間按了重新開始或全部清除
      spinning = null;
      preState = null;
      $('winNote').textContent = noteFor(r.drawn[0]);
    } else {
      showBatch(r.drawn);
    }
    const names = r.drawn.map((w) => w.name + (noteFor(w) ? '（' + noteFor(w) + '）' : ''));
    $('announce').textContent = `${prize.name}得獎：${names.slice(0, 20).join('、')}${names.length > 20 ? ` 等 ${names.length} 位` : ''}`;
    R.Sfx.win();
    R.confetti($('confetti'), r.drawn.length > 1 ? 90 : 60);
    if (pendingSync) { pendingSync = false; syncFromStorage(); }
    renderAll();
  }

  function showBatch(drawn) {
    reel.hidden = true;
    const box = $('batch');
    box.textContent = '';
    box.hidden = false;
    box.classList.toggle('dense', drawn.length > 12);
    const step = Math.min(120, 1800 / drawn.length);
    drawn.forEach((w, i) => {
      const li = el('li');
      li.append(el('b', '', w.name));
      const n = noteFor(w);
      if (n) li.append(el('small', '', n));
      li.style.animationDelay = (i * step).toFixed(0) + 'ms';
      box.append(li);
    });
  }

  $('go').addEventListener('click', () => go(1));
  $('goAll').addEventListener('click', () => go('all'));
  $('absent').addEventListener('click', async () => {
    if (lastShown.length !== 1) return;
    const w = state.winners.find((x) => x.id === lastShown[0]);
    if (!w) return;
    state = L.markAbsent(state, w.id);
    lastShown = [];
    toast(`${w.name} 沒到場，已取消得獎並重抽`);
    save(true);
    resetReel();
    shownPrize = w.prize;
    renderAll();
    const t = targetPrize(state);
    if (t && t.key === w.prize) go(1);
  });
  $('undo').addEventListener('click', undo);
  function undo() {
    if (spinning || !state.history.length) return;
    const last = state.history[state.history.length - 1];
    state = L.undo(state);
    lastShown = [];
    resetReel();
    renderAll(); save(true);
    toast(last.t === 'draw' ? `已復原：取消剛剛抽出的 ${last.ids.length} 位` : `已復原：${last.w.name} 恢復得獎`);
  }
  $('prizeSel').addEventListener('change', (e) => selectPrize(e.target.value));

  // 全螢幕：有 Fullscreen API 就用，否則（例如 iPhone Safari）用滿版樣式代替。
  const fsBtn = $('fs');
  function inFs() { return document.fullscreenElement === stage || stage.classList.contains('pseudo-fs'); }
  function toggleFs() {
    if (inFs()) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      stage.classList.remove('pseudo-fs');
      document.body.classList.remove('lock');
      syncFs();
      return;
    }
    R.Sfx.unlock();
    if (stage.requestFullscreen) stage.requestFullscreen().then(syncFs).catch(() => { stage.classList.add('pseudo-fs'); document.body.classList.add('lock'); syncFs(); });
    else { stage.classList.add('pseudo-fs'); document.body.classList.add('lock'); syncFs(); }
  }
  function syncFs() {
    const on = inFs();
    fsBtn.setAttribute('aria-pressed', String(on));
    fsBtn.textContent = on ? '離開全螢幕' : '全螢幕';
    stage.classList.toggle('is-fs', on);
    // 全螢幕時只有舞台看得到，提示訊息要搬進舞台裡。
    const t = $('toast');
    if (on && t.parentElement !== stage) stage.append(t);
    else if (!on && t.parentElement !== document.body) document.body.append(t);
  }
  fsBtn.addEventListener('click', toggleFs);
  document.addEventListener('fullscreenchange', syncFs);

  // 捕獲階段處理：舞台上的按鈕或選單有焦點時，空白鍵仍然是「抽獎」，不會誤按到全螢幕、復原或開啟選單。
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && stage.classList.contains('pseudo-fs')) { toggleFs(); return; }
    const t = e.target;
    const onStage = t.closest && t.closest('#stage') && !t.closest('input, textarea');
    if (e.key === ' ' && onStage) {
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat && !$('go').disabled) go(1);
      return;
    }
    if (e.repeat) return;
    if (t.closest && t.closest('input, textarea, select, button, a, [contenteditable]')) return;
    const view = document.body.dataset.view;
    const stageVisible = matchMedia('(min-width: 1024px)').matches || view === 'stage' || inFs();
    if (!stageVisible) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!$('go').disabled) go(1); }
    else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleFs(); }
    else if (e.key === 'z' || e.key === 'Z') { e.preventDefault(); undo(); }
  }, true);
  // 放開空白鍵時，焦點在按鈕上的瀏覽器會觸發 click：一併擋掉。
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ' && e.target.closest && e.target.closest('#stage') && !e.target.closest('input, textarea')) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // ---- 得獎名單 ----
  function renderResults() {
    const state = view();
    const list = $('resList');
    list.textContent = '';
    const n = state.winners.length;
    $('resCount').textContent = `${fmt(n)} 人`;
    $('tabResults').textContent = fmt(n);
    ['copyRes', 'csvRes', 'printRes'].forEach((id) => { $(id).disabled = !n && !state.absent.length; });
    if (!n && !state.absent.length) {
      list.append(el('p', 'empty', '還沒有人得獎。到舞台按「抽一位」，得獎者會依獎項列在這裡。'));
      return;
    }
    const known = new Set(prizes.map((p) => p.key));
    const groups = prizes.map((p) => [p.name, p.count, state.winners.filter((w) => w.prize === p.key)]);
    const orphans = state.winners.filter((w) => !known.has(w.prize));
    if (orphans.length) groups.push(['其他（獎項名稱已修改）', 0, orphans]);
    for (const [name, count, ws] of groups) {
      if (!ws.length) continue;
      const g = el('section', 'res-g');
      const h = el('h3', '', name);
      h.append(el('span', 'count', count ? `${ws.length}/${count}` : String(ws.length)));
      g.append(h);
      const ul = el('ul');
      for (const w of ws) {
        const li = el('li');
        const who = el('div', 'who');
        who.append(el('b', '', w.name));
        const note = noteFor(w);
        if (!count) who.append(el('small', '', L.prizeName(prizes, w.prize)));
        if (note) who.append(el('small', '', note));
        const time = el('time', '', L.fmtTime(w.at).slice(11, 16));
        time.dateTime = new Date(w.at).toISOString();
        const b = el('button', 'btn xs ghost', '沒到場');
        b.type = 'button';
        b.disabled = !!spinning;
        b.setAttribute('aria-label', `${w.name} 沒到場，取消得獎`);
        b.addEventListener('click', async () => {
          if (!(await confirmBox(`${w.name} 沒到場？`, '會取消這筆得獎、把名額空出來，他也不會再被抽到。可以用「復原」還原。', '取消得獎'))) return;
          state = L.markAbsent(state, w.id);
          lastShown = lastShown.filter((x) => x !== w.id);
          renderAll(); save(true);
          toast(`已取消 ${w.name} 的得獎，名額空出來了`);
        });
        li.append(who, time, b);
        ul.append(li);
      }
      g.append(ul);
      list.append(g);
    }
    if (state.absent.length) {
      const g = el('section', 'res-g absent');
      const h = el('h3', '', '未到場');
      h.append(el('span', 'count', String(state.absent.length)));
      g.append(h, el('p', 'hint', '這些人不會再被抽到。放回名單後可以參加之後的獎項。'));
      const ul = el('ul');
      for (const a of state.absent) {
        const li = el('li');
        const who = el('div', 'who');
        who.append(el('b', '', a.name), el('small', '', `原本抽中：${L.prizeName(prizes, a.prize)}`));
        const b = el('button', 'btn xs ghost', '放回名單');
        b.type = 'button';
        b.setAttribute('aria-label', `把 ${a.name} 放回名單`);
        b.addEventListener('click', () => { state = L.restoreAbsent(state, a.key); renderAll(); save(true); toast(`${a.name} 已放回名單`); });
        li.append(who, b);
        ul.append(li);
      }
      g.append(ul);
      list.append(g);
    }
  }
  $('copyRes').addEventListener('click', async () => {
    const text = L.toText(state, prizes);
    try { await navigator.clipboard.writeText(text); toast('已複製得獎名單'); } catch {
      const ta = el('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
      toast(ok ? '已複製得獎名單' : '無法自動複製，請改用下載 CSV');
    }
  });
  $('csvRes').addEventListener('click', () => {
    const blob = new Blob([L.toCSV(state, prizes)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = el('a');
    const d = new Date();
    const safe = (state.title || '抽獎結果').replace(/[\\/:*?"<>|]/g, '').slice(0, 30) || '抽獎結果';
    a.href = url;
    a.download = `${safe}-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.csv`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('已下載 CSV，可以用 Excel 開啟');
  });
  $('printRes').addEventListener('click', () => window.print());

  // ---- 其他 ----
  function renderAll() { renderNames(); renderPrizes(); renderStage(); renderResults(); }

  $('theme').addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem(THEME, root.dataset.theme); } catch { /* ignore */ }
  });

  let installEvt = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('install').hidden = false; });
  $('install').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    try { await installEvt.userChoice; } catch { /* ignore */ }
    installEvt = null; $('install').hidden = true;
  });
  addEventListener('appinstalled', () => { $('install').hidden = true; toast('已安裝，沒有網路也能開啟'); });

  // 另一個分頁改了資料（例如一個分頁投影、一個分頁編輯）：同步過來。
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    if (spinning) { pendingSync = true; return; }
    syncFromStorage();
  });
  function syncFromStorage() {
    state = load();
    const active = document.activeElement;
    if (active !== namesEl) namesEl.value = state.namesText;
    if (active !== prizesEl) prizesEl.value = state.prizesText;
    if (active !== $('title')) $('title').value = state.title;
    derive(); renderAll();
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    addEventListener('load', () => navigator.serviceWorker.register('/lucky-draw/sw.js', { scope: '/lucky-draw/' }).catch(() => {}));
  }

  // 啟動：有名單和獎項就直接到舞台。
  fillInputs();
  derive();
  resetReel();
  if (state.winners.length) {
    const last = state.winners[state.winners.length - 1];
    shownPrize = last.prize;
  }
  renderAll();
  if (entries.length && prizes.length) setView('stage');
  else if (entries.length) setView('prizes');
})();
