'use strict';

/* 규칙 엔진 테스트: node test/sim.test.js */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../public/sim');
const { duel } = require('./balance');

const copy = (o) => JSON.parse(JSON.stringify(o));
const make = (n = 2, o = {}) => G.Sim.create(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), { seed: 7, ...o });
const run = (sim, sec) => {
  for (let i = 0; i < sec * G.TPS && !sim.s.ended; i++) sim.step();
};
const act = (sim, pi, op, a, b = 0) => {
  const err = sim.check(pi, op, a, b);
  if (!err) sim.apply([sim.s.tick, pi, op, a, b]);
  return err;
};

{
  // 기기마다 결과가 다를 수 있는 함수가 규칙에 섞이면 화면끼리 어긋난다
  const code = fs.readFileSync(path.join(__dirname, '../public/sim.js'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const bad = code.match(/Math\.(random|pow|sin|cos|tan|atan2?|exp|log\w*|hypot|cbrt)|\bDate\b|\*\*/g);
  assert.strictEqual(bad, null, '금지된 함수: ' + bad);
  console.log('✓ 어디서나 같은 계산만 쓴다');
}
{
  for (let n = 2; n <= 6; n++) {
    const L = G.layoutOf(n);
    assert.strictEqual(L.bases.length, n);
    L.bases.forEach((b, i) => {
      assert.strictEqual(b.slots.length, G.SLOTS);
      for (const [x, y] of [...b.slots, [b.x, b.y], b.port]) assert.ok(x > 0.8 && x < G.W - 0.8 && y > 0.8 && y < G.H - 0.8, `${n}명 ${i}번 기지가 판 밖`);
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const sea = G.pathOf(L, i, j, 0);
        const land = G.pathOf(L, i, j, 1);
        assert.ok(sea.len > 5 && land.len > 8, '길이 너무 짧지 않다');
        // 바닷길은 바다 안, 육로는 육지 위
        const inSea = (q) => ((q.x - G.W / 2) / G.SEA[0]) ** 2 + ((q.y - G.H / 2) / G.SEA[1]) ** 2 < 1;
        for (let d = 0; d <= sea.len; d += 0.5) assert.ok(inSea(G.posAt(sea, d)), '배가 육지로 간다');
        for (let d = 0; d <= land.len; d += 0.5) assert.ok(!inSea(G.posAt(land, d)), '육군이 바다로 간다');
        assert.ok(Math.abs(land.len - G.pathOf(L, j, i, 1).len) < 0.7, '오가는 길이가 같다');
      }
    });
  }
  console.log('✓ 2~6명 지도: 바닷길은 바다로, 육로는 육지로');
}
{
  const sim = make(3);
  const s = sim.s;
  assert.ok(sim.check(9, 'n', 0, 1), '참가자만');
  assert.ok(sim.check(0, 'n', 6, 1) && sim.check(0, 'n', -1, 1) && sim.check(0, 'n', 1.5, 1) && sim.check(0, 'n', 0, 'x'));
  assert.ok(sim.check(0, 'zz', 0, 0) && sim.check(0, 'b', 6, 0) && sim.check(0, 'b', 1, 9) && sim.check(0, 'l', 1, 0) && sim.check(0, 'u', 2, 0));
  assert.ok(sim.check(0, 'b', 0, 0), '처음부터 있는 해안포 자리');
  const money = s.ps[0].money;
  assert.strictEqual(act(sim, 0, 'n', 0, 0), null, '나를 고르면 다음 사람에게 간다');
  assert.strictEqual(s.us[0].g, 1);
  assert.strictEqual(s.ps[0].money, money - G.unitCost(0, 1));
  assert.ok(/준비/.test(act(sim, 0, 'n', 0, 1)), '연달아 누르면 잠깐 쉰다');
  s.ps[0].money = 0;
  run(sim, 0.6);
  assert.ok(/돈/.test(act(sim, 0, 'n', 5, 1)));
  s.ps[0].money = 1e5;
  for (let i = 0; i < 60; i++) {
    act(sim, 0, 'n', 5, 1);
    s.tick += 10;
  }
  assert.strictEqual(s.us.filter((u) => u.o === 0).length, G.UNIT_CAP, '유닛 수 제한');
  console.log('✓ 행동 검사');
}
{
  const sim = make();
  const p = sim.s.ps[0];
  p.money = 1e5;
  assert.strictEqual(act(sim, 0, 'b', 1, 0), null);
  assert.ok(/시대/.test(act(sim, 0, 'l', 1)), '시설 레벨은 시대까지만');
  const before = sim.incomeOf(p);
  assert.strictEqual(act(sim, 0, 'u', 0), null);
  assert.strictEqual(act(sim, 0, 'u', 0), null);
  assert.ok(/시대/.test(act(sim, 0, 'u', 0)), '강화도 시대까지만');
  p.hq *= 0.5;
  assert.strictEqual(act(sim, 0, 'e', 0), null);
  assert.deepStrictEqual(p.up, [4, 4], '시대가 오르면 해군·육군 모두 새 시대로');
  assert.ok(Math.abs(p.hq / G.hqHp(2) - 0.5) < 0.01, '본부 체력 비율은 그대로');
  assert.strictEqual(act(sim, 0, 'l', 1), null);
  assert.ok(sim.incomeOf(p) > before * 1.4, '수입이 는다');
  const back = sim.refund(p.b[1]);
  const m = p.money;
  assert.strictEqual(act(sim, 0, 's', 1), null);
  assert.strictEqual(p.money, m + back);
  for (let i = 0; i < 3; i++) act(sim, 0, 'e', 0);
  assert.strictEqual(p.era, 5);
  assert.ok(act(sim, 0, 'e', 0), '마지막 시대');
  console.log('✓ 시설·강화·시대');
}
{
  // 해안포는 배만, 포탑은 육군만
  for (const [k, m] of [['coast', 0], ['tower', 1]]) {
    for (const lane of [0, 1]) {
      const sim = make();
      const s = sim.s;
      s.ps[1].b = s.ps[1].b.map(() => null);
      s.ps[1].b[m ? 3 : 0] = { k, lv: 1, hp: 1e9, cd: 0, sp: 0, hit: -9999 };
      s.ps[0].money = 1e4;
      act(sim, 0, 'n', 1 + lane * 3, 1);
      sim.fx = [];
      run(sim, 40);
      const shots = sim.fx.filter((e) => e.e === 'fire' && e.o === 1 && e.k === 6 + m).length;
      assert.strictEqual(shots > 0, lane === m, `${k} 이 ${lane ? '육군' : '배'} 를 ${shots}번 쐈다`);
    }
  }
  console.log('✓ 해안포는 배만, 포탑은 육군만 쏜다');
}
{
  // 같은 돈이면 근거리와 중거리는 비슷하고, 원거리는 정면 승부에 약하다. 대신 멀리서 쏜다
  for (const o of [0, 3]) {
    const nm = duel(o, 1 + o, 900, 1, 4);
    assert.ok(Math.abs(nm) < 0.42, `근·중거리 균형 (${nm.toFixed(2)})`);
    assert.ok(duel(o, 2 + o, 900, 1, 4) > 0.1 && duel(1 + o, 2 + o, 900, 1, 4) > -0.15, '원거리가 정면 승부까지 이기지는 않는다');
  }
  const [near, mid, long] = G.CLS;
  assert.ok(near.range < mid.range && mid.range < long.range);
  assert.ok(near.spread < mid.spread && mid.spread < long.spread, '멀리 쏠수록 잘 빗나간다');
  assert.ok(G.statOf(2, 1).dps < G.statOf(1, 1).dps && G.statOf(1, 1).dps < G.statOf(0, 1).dps);
  console.log('✓ 근·중·원거리 균형');
}
{
  const sim = make(3);
  const s = sim.s;
  s.ps[0].money = 1e4;
  act(sim, 0, 'n', 0, 1);
  act(sim, 2, 'n', 3, 1);
  const was = s.ps[2].money;
  s.ps[1].hq = 1;
  sim.hitBase({ a: sim.map.bases[1].x, b: sim.map.bases[1].y, dmg: 50, o: 0, k: 0, t: 1 });
  assert.ok(!s.ps[1].alive && s.us.length === 0 && s.ps[2].money > was, '목표가 사라지면 부대 값 일부를 돌려받는다');
  assert.strictEqual(sim.targetOf(0, 1), 2, '다음 상대로 넘어간다');
  sim.step();
  assert.ok(!s.ended);
  s.ps[2].hq = 1;
  sim.hitBase({ a: sim.map.bases[2].x, b: sim.map.bases[2].y, dmg: 50, o: 0, k: 0, t: 1 });
  sim.step();
  assert.ok(s.ended);
  assert.deepStrictEqual(s.ranking.map((r) => r.i), [0, 2, 1], '나중에 탈락할수록 높은 순위');
  console.log('✓ 탈락과 승리');
}
{
  // 아무도 못 부수면 시간이 다 됐을 때 점수로. 총공세 때는 기지가 더 아프다
  const sim = make(2, { time: 8 });
  const s = sim.s;
  s.ps[1].hq *= 0.8;
  const q = { a: sim.map.bases[1].x, b: sim.map.bases[1].y, dmg: 100, o: 0, k: 0, t: 1 };
  let h = s.ps[1].hq;
  sim.hitBase(q);
  const soft = h - s.ps[1].hq;
  s.tick = s.end - G.FINAL_SEC * G.TPS;
  sim.step();
  assert.ok(s.final);
  h = s.ps[1].hq;
  sim.hitBase(q);
  assert.ok(h - s.ps[1].hq > soft * 2);
  s.tick = s.end - 2;
  run(sim, 1);
  assert.ok(s.ended && s.ranking[0].i === 0);
  console.log('✓ 총공세와 시간 종료');
}
{
  const sim = make();
  const s = sim.s;
  s.ps[0].money = 1e4;
  for (let i = 0; i < 6; i++) {
    act(sim, 0, 'n', 4, 1);
    s.tick += 10;
  }
  s.us.forEach((u) => ((u.x = 5), (u.y = 5)));
  s.tick = 400;
  assert.ok(sim.check(1, 'x', 999, 0));
  assert.strictEqual(act(sim, 1, 'x', 50, 50), null);
  assert.ok(s.us.every((u) => Math.abs(u.hp - u.mx * (1 - G.STRIKE.part)) < 1));
  assert.ok(/준비/.test(act(sim, 1, 'x', 50, 50)));
  assert.strictEqual(act(sim, 0, 'x', 50, 50), null);
  assert.ok(s.us.every((u) => u.hp > 0), '내 포격에 내 부대는 안 맞는다');
  console.log('✓ 포격 지원');
}
{
  // 중간 상태를 JSON 으로 옮겨도 이어지는 계산이 같다
  const a = make(4);
  for (let t = 0; t < 1200; t++) {
    a.step();
    if (t % 25 === 0) a.s.ps.forEach((p, i) => ((p.money += 60), act(a, i, 'n', (t / 25 + i) % 6, i + 1)));
  }
  const b = new G.Sim(copy(a.s));
  run(a, 60);
  run(b, 60);
  assert.deepStrictEqual(copy(a.s), copy(b.s));
  assert.strictEqual(a.checksum(), b.checksum());
  console.log('✓ 상태를 옮겨도 똑같이 이어진다');
}
console.log('sim.test.js 통과');
