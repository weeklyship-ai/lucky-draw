const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/core.js');

// 可重現的假亂數：線性同餘。
function seeded(seed) {
  let s = seed >>> 0;
  return L.makeRandInt(() => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s; });
}

test('parseNames：一行一人、備註、表頭、註解、空行', () => {
  const r = L.parseNames('姓名,部門\n王小明, 業務部\n\n# 這行略過\n陳怡君\t行政部\n林志豪｜研發\n  黃雅婷  ');
  assert.deepEqual(r.entries.map((e) => [e.name, e.note]), [['王小明', '業務部'], ['陳怡君', '行政部'], ['林志豪', '研發'], ['黃雅婷', '']]);
  assert.equal(r.skipped, 2);
  assert.equal(r.truncated, false);
});

test('parseNames：同名同備註的人都保留，key 不同，回報重複', () => {
  const r = L.parseNames('王小明\n王小明\n王小明,業務部');
  assert.equal(r.entries.length, 3);
  assert.equal(new Set(r.entries.map((e) => e.key)).size, 3);
  assert.deepEqual(r.dupes, ['王小明']);
  assert.equal(r.entries[1].dup, 2);
});

test('parseNames：控制字元與零寬字元清掉、長度截斷、上限', () => {
  const r = L.parseNames('王\u200b小明\u0007\n' + 'x'.repeat(100));
  assert.equal(r.entries[0].name, '王 小明');
  assert.equal(Array.from(r.entries[1].name).length, L.LIMITS.nameLen);
  const big = Array.from({ length: L.LIMITS.entries + 5 }, (_, i) => 'p' + i).join('\n');
  const rb = L.parseNames(big);
  assert.equal(rb.entries.length, L.LIMITS.entries);
  assert.equal(rb.truncated, true);
});

test('parseNames：只有表頭字但不是第一行時照常當名字', () => {
  const r = L.parseNames('王小明\n編號');
  assert.equal(r.entries.length, 2);
});

test('numberRange：補零、前綴、反向、上限、錯誤', () => {
  assert.equal(L.numberRange(1, 3, '', true).text, '1\n2\n3');
  assert.equal(L.numberRange(8, 10, 'A', true).text, 'A08\nA09\nA10');
  assert.equal(L.numberRange(3, 1, '', false).count, 3);
  assert.ok(L.numberRange(1, L.LIMITS.entries + 1).error);
  assert.ok(L.numberRange('a', 3).error);
  assert.ok(L.numberRange(-1, 3).error);
});

test('parsePrizes：各種數量寫法', () => {
  const r = L.parsePrizes('參加獎 全聯禮券 100元 ×20\n三獎 x5\n二獎 氣炸鍋 3名\n頭獎 iPhone\n普獎 ＊１０\n加碼 2台\n# 備註');
  assert.deepEqual(r.prizes.map((p) => [p.name, p.count]), [
    ['參加獎 全聯禮券 100元', 20], ['三獎', 5], ['二獎 氣炸鍋', 3], ['頭獎 iPhone', 1], ['普獎', 10], ['加碼', 2],
  ]);
});

test('parsePrizes：名稱裡的數字不會被當成數量；只有數字的行當名稱', () => {
  const r = L.parsePrizes('禮券 1000元\n2027');
  assert.deepEqual(r.prizes.map((p) => [p.name, p.count]), [['禮券 1000元', 1], ['2027', 1]]);
});

test('parsePrizes：0 名報錯、超過上限截到上限、同名獎項 key 不同', () => {
  const r = L.parsePrizes('A ×0\nB ×99999\nC\nC');
  assert.equal(r.errors.length, 2);
  assert.equal(r.prizes.find((p) => p.name === 'B').count, L.LIMITS.perPrize);
  const cs = r.prizes.filter((p) => p.name === 'C');
  assert.notEqual(cs[0].key, cs[1].key);
});

test('makeRandInt：拒絕取樣、範圍檢查', () => {
  const vals = [0xffffffff, 5];
  const ri = L.makeRandInt(() => vals.shift());
  assert.equal(ri(3), 2); // 0xffffffff 超過 limit 被丟掉，用 5 % 3
  assert.throws(() => ri(0));
  assert.throws(() => ri(1.5));
});

test('cryptoRandInt：分布大致均勻', () => {
  const ri = L.cryptoRandInt(require('node:crypto').webcrypto);
  const c = [0, 0, 0, 0, 0];
  for (let i = 0; i < 50000; i++) c[ri(5)]++;
  for (const x of c) assert.ok(x > 9000 && x < 11000, `count ${x}`);
});

test('pick：不重複、不改原陣列、k 超過長度', () => {
  const pool = [1, 2, 3, 4, 5];
  const r = L.pick(pool, 3, seeded(1));
  assert.equal(r.length, 3);
  assert.equal(new Set(r).size, 3);
  assert.deepEqual(pool, [1, 2, 3, 4, 5]);
  assert.equal(L.pick(pool, 10, seeded(2)).length, 5);
});

function setup(names, prizes) {
  const s = L.emptyState();
  s.namesText = names; s.prizesText = prizes;
  return { s, entries: L.parseNames(names).entries, prizes: L.parsePrizes(prizes).prizes };
}

test('draw：依獎項順序、名額用完換下一個、一人只中一次', () => {
  let { s, entries, prizes } = setup('A\nB\nC\nD', '三獎 ×2\n頭獎');
  const ri = seeded(7);
  let p = L.currentPrize(s, prizes);
  assert.equal(p.name, '三獎');
  let r = L.draw(s, entries, p, 5, ri, 1000);
  assert.equal(r.drawn.length, 2);
  s = r.state;
  p = L.currentPrize(s, prizes);
  assert.equal(p.name, '頭獎');
  r = L.draw(s, entries, p, 1, ri, 2000);
  s = r.state;
  assert.equal(s.winners.length, 3);
  assert.equal(new Set(s.winners.map((w) => w.key)).size, 3);
  assert.equal(L.currentPrize(s, prizes), null);
  assert.equal(L.draw(s, entries, prizes[1], 1, ri).reason, 'prize-full');
});

test('draw：名單抽完、人數不足', () => {
  let { s, entries, prizes } = setup('A\nB', '獎 ×5');
  const r = L.draw(s, entries, prizes[0], 5, seeded(3));
  assert.equal(r.drawn.length, 2);
  assert.equal(r.reason, 'pool-short');
  assert.equal(L.draw(r.state, entries, prizes[0], 1, seeded(3)).reason, 'pool-empty');
});

test('draw：允許重複中獎時，不同獎項可再中，同獎項內不重複', () => {
  let { s, entries, prizes } = setup('A', '一 ×1\n二 ×1');
  s.opts = { ...s.opts, unique: false };
  s = L.draw(s, entries, prizes[0], 1, seeded(1)).state;
  const r = L.draw(s, entries, prizes[1], 1, seeded(1));
  assert.equal(r.drawn.length, 1);
  const { s: s2, entries: e2, prizes: p2 } = setup('A\nB', '一 ×3');
  s2.opts = { ...s2.opts, unique: false };
  const r2 = L.draw(s2, e2, p2[0], 3, seeded(1));
  assert.equal(r2.drawn.length, 2);
});

test('markAbsent → 名額空出、此人排除；undo 依序還原', () => {
  let { s, entries, prizes } = setup('A\nB\nC', '獎 ×1');
  s = L.draw(s, entries, prizes[0], 1, seeded(9), 1).state;
  const w = s.winners[0];
  s = L.markAbsent(s, w.id, 2);
  assert.equal(s.winners.length, 0);
  assert.equal(s.absent[0].key, w.key);
  assert.ok(!L.eligible(s, entries).some((e) => e.key === w.key));
  assert.equal(L.remainingOf(s, prizes[0]), 1);
  s = L.draw(s, entries, prizes[0], 1, seeded(9), 3).state;
  assert.notEqual(s.winners[0].key, w.key);
  s = L.undo(s); // 復原重抽
  assert.equal(s.winners.length, 0);
  s = L.undo(s); // 復原缺席
  assert.equal(s.winners[0].id, w.id);
  assert.equal(s.absent.length, 0);
  s = L.undo(s);
  assert.equal(s.winners.length, 0);
  assert.equal(L.undo(s), s);
});

test('restoreAbsent、resetDraws', () => {
  let { s, entries, prizes } = setup('A', '獎');
  s = L.draw(s, entries, prizes[0], 1, seeded(1)).state;
  s = L.markAbsent(s, s.winners[0].id);
  s = L.restoreAbsent(s, s.absent[0].key);
  assert.equal(L.eligible(s, entries).length, 1);
  s = L.resetDraws(s);
  assert.equal(s.winners.length + s.absent.length + s.history.length, 0);
});

test('currentPrize：選定的獎項優先，額滿則自動往下', () => {
  let { s, entries, prizes } = setup('A\nB\nC', '一\n二\n三');
  s.current = prizes[2].key;
  assert.equal(L.currentPrize(s, prizes).name, '三');
  s = L.draw(s, entries, prizes[2], 1, seeded(1)).state;
  assert.equal(L.currentPrize(s, prizes).name, '一');
});

test('reelSequence / reelTimings', () => {
  const seq = L.reelSequence(['A', 'B', 'C'], 'B', 20, () => 0.5);
  assert.equal(seq.length, 20);
  assert.equal(seq[19], 'B');
  for (let i = 1; i < 19; i++) assert.notEqual(seq[i], seq[i - 1]);
  const t = L.reelTimings(20, 3000);
  assert.ok(Math.abs(t.reduce((a, b) => a + b, 0) - 3000) < 1e-6);
  assert.ok(t[19] > t[0] * 5);
});

test('toCSV：BOM、公式注入防護、引號、缺席', () => {
  let { s, entries, prizes } = setup('=HYPERLINK("x"),業務\n"B",研發\nC', '獎 ×2');
  s = L.draw(s, entries, prizes[0], 2, seeded(4), Date.UTC(2027, 0, 15, 12)).state;
  s = L.markAbsent(s, s.winners[0].id, Date.UTC(2027, 0, 15, 12));
  const csv = L.toCSV(s, prizes);
  assert.ok(csv.startsWith('\ufeff獎項,姓名,備註,抽出時間,狀態'));
  assert.doesNotMatch(csv, /(^|,)=/m);
  assert.equal(L.csvCell('=1+1'), "'=1+1");
  assert.equal(L.csvCell('-5'), "'-5");
  assert.equal(L.csvCell('a"b'), '"a""b"');
  assert.equal(L.csvCell('a,b'), '"a,b"');
  assert.match(csv, /未到場/);
});

test('toText：依獎項列出，含已改名獎項的得獎者', () => {
  let { s, entries, prizes } = setup('A,業務\nB', '頭獎\n二獎');
  s.title = '2027 尾牙';
  s = L.draw(s, entries, prizes[0], 1, seeded(1)).state;
  const txt = L.toText(s, prizes);
  assert.match(txt, /【2027 尾牙】得獎名單/);
  assert.match(txt, /頭獎（1\/1）/);
  const renamed = L.parsePrizes('首獎\n二獎').prizes;
  assert.match(L.toText(s, renamed), /頭獎/);
});

test('sanitizeState：壞資料、未來時間、重複 id、seq 不倒退', () => {
  const now = Date.UTC(2027, 0, 1);
  assert.deepEqual(L.sanitizeState(null, now), L.emptyState());
  assert.deepEqual(L.sanitizeState({ v: 2 }, now), L.emptyState());
  const s = L.sanitizeState({
    v: 1, title: 'x'.repeat(100), namesText: 'A', prizesText: '獎',
    opts: { unique: false, speed: 'warp', sound: 0 },
    winners: [
      { id: 1, prize: '獎', key: 'A\u241f', name: 'A', note: '', at: now + 1e12 },
      { id: 1, prize: '獎', key: 'B\u241f', name: 'B', note: '', at: 5 },
      { id: -3, prize: '獎', key: 'C', name: 'C' },
      'junk',
    ],
    absent: [{ key: 'D', name: 'D', prize: '獎', at: 1 }, { nope: 1 }],
    history: [{ t: 'draw', ids: [1, 99] }, { t: 'absent', w: { id: 7, prize: '獎', key: 'D', name: 'D' } }, { t: 'evil' }],
    seq: 3, current: '獎',
  }, now);
  assert.equal(Array.from(s.title).length, L.LIMITS.titleLen);
  assert.deepEqual(s.opts, { unique: false, speed: 'normal', sound: true });
  assert.equal(s.winners.length, 1);
  assert.equal(s.winners[0].at, now);
  assert.equal(s.absent.length, 1);
  assert.deepEqual(s.history[0], { t: 'draw', ids: [1] });
  assert.equal(s.history.length, 2);
  assert.equal(s.seq, 7);
});

test('重新整理後復原：抽出後標記沒到場的人仍算在那次抽獎裡', () => {
  let { s, entries, prizes } = setup('A\nB\nC\nD', '獎 ×3');
  s = L.draw(s, entries, prizes[0], 3, seeded(5), 1).state;
  s = L.markAbsent(s, s.winners[0].id, 2);
  const reloaded = L.sanitizeState(JSON.parse(JSON.stringify(s)), 10);
  assert.deepEqual(reloaded.history, s.history);
  const a = L.undo(L.undo(s));
  const b = L.undo(L.undo(reloaded));
  assert.equal(a.winners.length, 0);
  assert.equal(b.winners.length, 0);
});

test('允許重複中獎：同一人兩次沒到場，復原一次仍保持缺席', () => {
  let { s, entries, prizes } = setup('A\nB', '一\n二');
  s.opts = { ...s.opts, unique: false };
  const only = [entries[0]];
  s = L.draw(s, only, prizes[0], 1, seeded(1)).state;
  s = L.markAbsent(s, s.winners[0].id);
  s = L.restoreAbsent(s, entries[0].key);
  s = L.draw(s, only, prizes[1], 1, seeded(1)).state;
  s = L.markAbsent(s, s.winners[0].id);
  s = L.undo(s);
  assert.equal(s.absent.length, 0, '放回過一次，復原第二次標記後應可再抽');
  // 同時中兩個獎、兩個都標沒到場：復原其中一筆，仍維持缺席。
  let t = setup('A', '一' + String.fromCharCode(10) + '二');
  t.s.opts = { ...t.s.opts, unique: false };
  let st = L.draw(t.s, t.entries, t.prizes[0], 1, seeded(1)).state;
  st = L.draw(st, t.entries, t.prizes[1], 1, seeded(1)).state;
  st = L.markAbsent(st, st.winners[0].id);
  st = L.markAbsent(st, st.winners[0].id);
  st = L.undo(st);
  assert.equal(st.absent.length, 1);
  assert.equal(st.winners.length, 1);
});

test('poolFor：允許重複中獎時排除本獎項已中者', () => {
  let { s, entries, prizes } = setup('A\nB', '一 ×2\n二 ×2');
  s.opts = { ...s.opts, unique: false };
  s = L.draw(s, entries, prizes[0], 1, seeded(1)).state;
  assert.equal(L.poolFor(s, entries, prizes[0]).length, 1);
  assert.equal(L.poolFor(s, entries, prizes[1]).length, 2);
});
