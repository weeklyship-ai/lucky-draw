// 首頁示範舞台：用和 App 相同的 core.js 與 reel.js 真的抽一次（名字是虛構的）。
(() => {
  'use strict';
  const L = self.LuckyDraw;
  const R = self.LuckyReel;
  const reel = document.getElementById('demoReel');
  const btn = document.getElementById('demoGo');
  if (!L || !R || !reel || !btn) return;
  R.Sfx.on = false; // 首頁不出聲
  const NAMES = ('陳怡君 林志豪 黃雅婷 張家豪 李佳穎 王俊傑 吳宗翰 劉怡萱 蔡承恩 楊子晴 許文彬 鄭雅雯 謝孟儒 郭思妤 洪偉倫 曾筱涵 '
    + '邱冠廷 廖芷婷 賴柏翰 周欣怡 徐明哲 葉詩涵 蘇建宏 莊惠如 呂政達 江佩珊 何承翰 羅郁婷 高士凱 簡宜蓁 宋品妍 傅俊宏 '
    + '方瑞祥 施美玲 沈家瑋 鍾雅琪 彭冠宇 游婉婷 詹宗憲 胡雅筑 盧志明 魏芳瑜 潘建志 戴語彤 范凱翔 余淑芬 杜承佑 孫詩婷').split(' ');
  const ROUNDS = [['三獎・百貨禮券 1,000 元', 3], ['二獎・氣炸鍋', 2], ['頭獎・現金 66,666 元', 1]];
  const entries = L.parseNames(NAMES.join('\n')).entries;
  const prizes = L.parsePrizes(ROUNDS.map(([n, c]) => `${n} ×${c}`).join('\n')).prizes;
  const prizeEl = document.getElementById('demoPrize');
  const leftEl = document.getElementById('demoLeft');
  const meta = leftEl.parentElement;
  const chips = document.getElementById('demoWinners');
  const box = document.createElement('div');
  box.className = 'confetti';
  box.setAttribute('aria-hidden', 'true');
  document.getElementById('demo').append(box);
  let randInt;
  try { randInt = L.cryptoRandInt(); } catch { btn.disabled = true; return; }
  let state = L.emptyState();
  let busy = false;

  function paint() {
    const p = L.currentPrize(state, prizes);
    if (!p) return;
    prizeEl.textContent = p.name;
    const won = state.winners.filter((w) => w.prize === p.key);
    meta.firstChild.textContent = '剩 ';
    leftEl.textContent = String(p.count - won.length);
    meta.lastChild.textContent = ` / ${p.count} 名`;
    chips.textContent = '';
    for (const w of won) { const li = document.createElement('li'); li.textContent = w.name; chips.append(li); }
  }

  async function go() {
    if (busy) return;
    if (!L.currentPrize(state, prizes)) state = L.emptyState();
    paint();
    const p = L.currentPrize(state, prizes);
    const r = L.draw(state, entries, p, 1, randInt);
    if (!r.drawn.length) return;
    busy = true;
    btn.disabled = true;
    const pool = L.eligible(state, entries).map((e) => e.name);
    await R.spin(reel, pool, r.drawn[0].name, 2200).done;
    state = r.state;
    R.confetti(box, 40);
    // 先顯示這一輪的結果，再換下一個獎項。
    const li = document.createElement('li'); li.textContent = r.drawn[0].name; li.className = 'new';
    const left = p.count - state.winners.filter((w) => w.prize === p.key).length;
    leftEl.textContent = String(left);
    chips.append(li);
    busy = false;
    btn.disabled = false;
    const next = L.currentPrize(state, prizes);
    if (!next) btn.textContent = '重新示範';
    else {
      btn.textContent = '再抽一位';
      if (next.key !== p.key) setTimeout(() => { if (!busy) paint(); }, 1600);
    }
  }
  btn.addEventListener('click', go);
  paint();
  if (!R.reduced() && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { io.disconnect(); setTimeout(go, 900); }
    }, { threshold: 0.6 });
    io.observe(reel);
  }
})();
