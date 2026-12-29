'use strict';

/* 밸런스 확인: node test/balance.js [판수] [인원] [분]
 *               node test/balance.js novice [난이도] [인원] [판수] — 처음 하는 사람의 승률
 * 봇끼리 붙여 언제 끝나는지, 시대가 언제 오르는지, 어떤 성격·유닛이 이기는지 본다. duel() 은 같은 돈어치 유닛끼리의 정면 승부. */

const G = require('../public/sim');
const { think, persona } = require('../src/bot');

function rng(seed) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 봇 n 명이 한 판. tweak(mem, i) 로 성격을 바꿔 볼 수 있다 */
function play(n, seed, { time = 12, tweak, every = 20, level = 1 } = {}) {
  const rand = rng(seed);
  const sim = G.Sim.create(Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'b' + i })), { time, level, seed });
  const mem = sim.s.ps.map((_, i) => {
    const m = persona(rand);
    if (tweak) tweak(m, i);
    return m;
  });
  const s = sim.s;
  const eras = {};
  let lead = 0;
  let top = -1;
  let units = 0;
  while (!s.ended) {
    sim.step();
    for (let i = 0; i < n; i++) {
      if ((s.tick + i * 7) % every) continue;
      const a = think(sim, i, mem[i], rand);
      if (a) sim.apply([s.tick, i, ...a]);
    }
    if (s.tick % 200 === 0) {
      units += s.us.length;
      for (const p of s.ps) if (p.alive) eras[p.era] = Math.min(eras[p.era] || 1e9, s.tick);
      const t = s.ps.map((p, i) => [p.alive ? sim.scoreOf(p) + p.st.spent / 1e6 : -1, i]).sort((a, b) => b[0] - a[0])[0][1];
      if (top >= 0 && t !== top) lead++;
      top = t;
    }
  }
  return { sim, mem, eras, lead, units: units / (s.tick / 200) };
}

/** 같은 돈어치끼리 정면 승부. 이긴 쪽에 남은 체력 비율 (양수면 a 승) */
function duel(a, b, money = 900, t = 1, games = 6) {
  let sum = 0;
  for (let g = 1; g <= games; g++) {
    const sim = G.Sim.create([{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }], { seed: g * 77 });
    const s = sim.s;
    const wallet = [money, money];
    const total = [0, 0];
    s.ps.forEach((p) => {
      p.up = [t, t];
      p.hq = 1e9;
    });
    while (s.tick < 90 * 20) {
      sim.step();
      if (s.tick % 14 === 0) {
        [a, b].forEach((k, i) => {
          const c = G.unitCost(k, t);
          if (wallet[i] < c) return;
          wallet[i] -= c;
          s.ps[i].money = c;
          sim.apply([s.tick, i, 'n', k, 1 - i]);
          total[i] += G.statOf(k, t).hp;
        });
      }
      const n = [0, 1].map((i) => s.us.filter((u) => u.o === i).length);
      if (s.tick > 400 && (!n[0] || !n[1])) break;
    }
    const left = [0, 1].map((i) => s.us.filter((u) => u.o === i).reduce((v, u) => v + u.hp, 0) / total[i]);
    sum += left[0] - left[1];
  }
  return sum / games;
}

/** 처음 하는 사람 흉내: 2.5초에 한 번, 공장 두 개를 짓고 나면 되는 대로 보낸다. 시대 값이 반쯤 모이면 기다린다 */
function novice(sim, i, rand) {
  const p = sim.s.ps[i];
  if (!p.alive) return null;
  const ok = (op, a, b = 0) => sim.check(i, op, a, b) === null;
  const free = p.b.findIndex((b) => !b);
  if (free >= 0 && p.b.filter((b) => b && b.k === 'factory').length < 2) return ok('b', free, 0) ? ['b', free, 0] : null;
  if (ok('e', 0)) return ['e', 0, 0];
  if (G.ERAS[p.era] && p.money > G.ERAS[p.era].cost * 0.45 && !sim.s.us.some((u) => u.g === i && u.d > 5)) return null;
  if (rand() < 0.12) {
    const j = p.b.findIndex((b, k) => b && ok('l', k));
    if (j >= 0) return ['l', j, 0];
  }
  if (free >= 0 && rand() < 0.1) {
    const k = 1 + Math.floor(rand() * 2);
    if (ok('b', free, k)) return ['b', free, k];
  }
  const u = sim.s.us.find((q) => q.g === i);
  if (u && rand() < 0.1 && ok('x', Math.round(u.x * 10), Math.round(u.y * 10))) return ['x', Math.round(u.x * 10), Math.round(u.y * 10)];
  const k = Math.floor(rand() * 6);
  return rand() < 0.6 && ok('n', k, i + 1) ? ['n', k, i + 1] : null;
}
/** 처음 하는 사람이 난이도 level 컴퓨터 n-1 명을 이기는 비율 */
function noviceWins(level, n = 2, games = 20) {
  const { BOT_THINK, BOT_RATE } = require('../src/room');
  let w = 0;
  for (let g = 1; g <= games; g++) {
    const rand = rng(g * 31 + level);
    const me = g % n;
    const sim = G.Sim.create(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'p' + i, rate: i === me ? 1 : BOT_RATE[level] })), { time: 12, level, seed: g * 7 });
    const mem = sim.s.ps.map(() => persona(rand));
    while (!sim.s.ended) {
      sim.step();
      const t = sim.s.tick;
      for (let i = 0; i < n; i++) {
        if (i === me ? t % 50 : (t + i * 7) % BOT_THINK[level]) continue;
        const a = i === me ? novice(sim, i, rand) : think(sim, i, mem[i], rand);
        if (a) sim.apply([t, i, ...a]);
      }
    }
    if (sim.s.ranking[0].i === me) w++;
  }
  return w / games;
}

if (require.main === module && process.argv[2] === 'novice') {
  const [level, n, games] = [Number(process.argv[3]) || 0, Number(process.argv[4]) || 2, Number(process.argv[5]) || 40];
  console.log(`난이도 ${level}, ${n}명: 처음 하는 사람 승률 ${Math.round(noviceWins(level, n, games) * 100)}%`);
} else if (require.main === module) {
  const runs = Number(process.argv[2]) || 12;
  const n = Number(process.argv[3]) || 2;
  const time = Number(process.argv[4]) || 12;
  let sec = 0;
  let ko = 0;
  let lead = 0;
  let units = 0;
  const eras = {};
  const deaths = [];
  const win = { eco: [], tech: [], sea: [], wave: [] };
  const seat = Array(n).fill(0);
  for (let i = 1; i <= runs; i++) {
    const r = play(n, i, { time });
    const s = r.sim.s;
    sec += s.tick / G.TPS / runs;
    if (s.tick < s.end) ko++;
    lead += r.lead / runs;
    units += r.units / runs;
    for (const e in r.eras) (eras[e] = eras[e] || []).push(r.eras[e] / G.TPS / 60);
    s.ps.forEach((p) => p.diedAt && deaths.push((p.diedAt / G.TPS / 60).toFixed(1)));
    const w = s.ranking[0].i;
    seat[w]++;
    for (const k in win) win[k].push(r.mem[w][k]);
  }
  const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
  console.log(`■ ${n}명 ${time}분 ${runs}판: 평균 ${(sec / 60).toFixed(1)}분, 본부 파괴로 끝 ${ko}/${runs}, 1위 교체 ${lead.toFixed(1)}회, 평균 유닛 ${units.toFixed(1)}`);
  console.log('  첫 시대 도달(분): ' + Object.keys(eras).map((e) => `${e}:${avg(eras[e])}(${eras[e].length})`).join(' '));
  console.log('  탈락(분): ' + deaths.sort((a, b) => a - b).join(' '));
  console.log('  이긴 봇의 성격 평균: ' + Object.keys(win).map((k) => `${k} ${avg(win[k])}`).join(', ') + ' / 자리별 승 ' + seat.join(' '));
}
module.exports = { play, duel, rng, noviceWins };
