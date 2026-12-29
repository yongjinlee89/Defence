'use strict';

/* 봇 테스트: node test/bot.test.js — 인원마다 봇끼리 끝까지 오류 없이 싸우고, 판이 심심하지 않은지 */

const assert = require('assert');
const G = require('../public/sim');
const { play, noviceWins } = require('./balance');

let early = 0;
let dead = 0;
for (const n of [2, 3, 4, 6]) {
  const { sim, lead } = play(n, n * 13);
  const s = sim.s;
  assert.ok(s.ended && s.ranking.length === n);
  assert.ok(s.ps.every((p) => p.st.sent >= 5), '부대를 보낸다');
  assert.ok(s.ps.some((p) => p.era >= 3), '시대를 올린다');
  assert.ok(s.ps.some((p) => p.st.dealt > 0.5), '본부를 부순다');
  assert.ok(s.tick > 3 * 60 * G.TPS, '초반에 끝나 버리지 않는다');
  for (const p of s.ps) {
    if (p.alive) continue;
    dead++;
    if (p.diedAt < 3 * 60 * G.TPS) early++;
  }
  console.log(`✓ ${n}명: ${(s.tick / G.TPS / 60).toFixed(1)}분, 본부 ${s.ps.map((p) => Math.round((p.hq / G.hqHp(p.era)) * 100) + '%').join('/')}, 시대 ${s.ps.map((p) => p.era).join('/')}, 1위 교체 ${lead}회`);
}
assert.ok(early / Math.max(1, dead) <= 0.15, '3분 안에 탈락하는 일은 드물다');
{
  const easy = noviceWins(0, 2, 14);
  const hard = noviceWins(2, 2, 14);
  assert.ok(easy >= 0.5, `처음 하는 사람도 쉬움은 이길 만하다 (${easy.toFixed(2)})`);
  assert.ok(hard <= 0.3 && hard < easy, `어려움은 어렵다 (${hard.toFixed(2)})`);
  console.log(`✓ 난이도: 처음 하는 사람 승률 쉬움 ${Math.round(easy * 100)}%, 어려움 ${Math.round(hard * 100)}%`);
}
console.log('bot.test.js 통과');
