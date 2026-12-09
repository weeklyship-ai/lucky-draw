// 滾輪動畫、音效、彩帶：首頁示範與 App 共用。只負責畫面，得獎者在呼叫前就已經用安全亂數決定。
(function () {
  'use strict';
  const L = self.LuckyDraw;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 音效：用 Web Audio 即時合成，不載入任何音檔。
  let ctx = null;
  function audio() {
    if (!ctx) {
      const AC = self.AudioContext || self.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function beep(freq, dur, type, gain, when) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + (when || 0);
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain || 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const Sfx = {
    on: true,
    unlock() { if (this.on) audio(); },
    tick() { if (this.on) beep(880, 0.04, 'square', 0.03); },
    win() {
      if (!this.on) return;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => beep(f, 0.5, 'triangle', 0.08, i * 0.09));
    },
  };

  // reel: 含 .slot.prev / .slot.cur / .slot.next 的容器。
  // 回傳 Promise，動畫結束時 resolve；cancel() 可立即跳到結果。
  function spin(reel, names, finalName, totalMs, opts) {
    const o = opts || {};
    const prev = reel.querySelector('.prev');
    const cur = reel.querySelector('.cur');
    const next = reel.querySelector('.next');
    reel.classList.remove('won');
    const pool = names.length ? names : [finalName];
    const others = pool.filter((n) => n !== finalName);
    const rnd = () => (others.length ? others : pool)[Math.floor(Math.random() * (others.length || pool.length))];
    let cancelled = false;
    let timer = 0;
    let resolveFn;
    const done = new Promise((r) => { resolveFn = r; });
    function finish() {
      clearTimeout(timer);
      prev.textContent = rnd();
      cur.textContent = finalName;
      next.textContent = rnd();
      reel.classList.remove('tick');
      reel.classList.add('won');
      resolveFn(!cancelled);
    }
    if (reduced() || totalMs <= 0 || pool.length < 2) {
      finish();
      return { done, cancel() {} };
    }
    const steps = Math.max(12, Math.min(60, Math.round(totalMs / 70)));
    const seq = L.reelSequence(pool, finalName, steps);
    const times = L.reelTimings(seq.length, totalMs);
    let i = 0;
    function step() {
      if (cancelled) return;
      prev.textContent = i > 0 ? seq[i - 1] : rnd();
      cur.textContent = seq[i];
      next.textContent = i + 1 < seq.length ? seq[i + 1] : rnd();
      reel.style.setProperty('--tick', Math.min(160, times[i]) + 'ms');
      reel.classList.remove('tick');
      void reel.offsetWidth;
      reel.classList.add('tick');
      if (o.onTick) o.onTick(i);
      i++;
      if (i >= seq.length) { timer = setTimeout(finish, Math.min(200, times[i - 1])); return; }
      timer = setTimeout(step, times[i - 1]);
    }
    step();
    return { done, cancel() { if (!cancelled) { cancelled = true; finish(); } } };
  }

  const COLORS = ['#f3c252', '#ffe7a3', '#ff8fa8', '#4fd1c5', '#ffffff'];
  function confetti(box, n) {
    if (!box || reduced()) return;
    box.textContent = '';
    const count = n || 60;
    for (let i = 0; i < count; i++) {
      const s = document.createElement('i');
      s.style.left = (Math.random() * 100).toFixed(1) + '%';
      s.style.background = COLORS[i % COLORS.length];
      s.style.setProperty('--dx', ((Math.random() - 0.5) * 160).toFixed(0) + 'px');
      s.style.setProperty('--r', (Math.random() * 720 - 360).toFixed(0) + 'deg');
      s.style.animationDelay = (Math.random() * 0.25).toFixed(2) + 's';
      s.style.animationDuration = (1.6 + Math.random() * 1.2).toFixed(2) + 's';
      if (i % 3 === 0) s.className = 'round';
      box.append(s);
    }
    clearTimeout(box._t);
    box._t = setTimeout(() => { box.textContent = ''; }, 3200);
  }

  self.LuckyReel = { spin, confetti, Sfx, reduced };
})();
