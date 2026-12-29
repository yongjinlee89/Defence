'use strict';

/**
 * 컴퓨터 플레이어 — 사람과 똑같은 행동([종류, 값, 값])만 낸다 (반칙 불가).
 * 한 번 부를 때 최대 한 가지 행동을 돌려준다. 판단 순서:
 *   1) 적이 몰린 곳에 포격 지원
 *   2) 내게 오는 바다·육지 위협이 내 방어보다 크면 그쪽에 포대나 맞불 유닛
 *   3) 공장 → 시대 → 강화 (성격마다 비중이 다르다)
 *   4) 돈을 모았다가 한꺼번에 공격 — 상대 방어가 약한 쪽으로
 */

const G = require('../public/sim');

const { TPS, SLOTS, BUILD, BUILDS, ERAS, STEPS } = G;

/** 성격 — 이름이 같아도 판마다 다르게. mix: 근·중·원 비중 */
function persona(rand) {
  const w = () => 0.5 + rand();
  return {
    eco: 1 + Math.floor(rand() * 3), // 처음에 짓고 싶은 공장 수
    tech: rand(), // 시대를 서두르는 정도
    wave: 2 + Math.floor(rand() * 4), // 한 번에 모아 보내는 수
    sea: 0.3 + rand() * 0.4, // 바다를 고르는 비율
    mix: [w(), w(), w() * 0.7],
    slip: 0.05 + rand() * 0.2, // 엉뚱한 선택을 하는 비율
    push: 0, // 이번 공격에서 더 보낼 수
    lane: 0,
    foe: -1,
  };
}

const powerOf = (u) => {
  const q = G.statOf(u.k, u.t);
  return Math.sqrt(q.dps * u.hp);
};

function think(sim, pi, mem, rand = Math.random) {
  const s = sim.s;
  const p = s.ps[pi];
  if (!p || !p.alive || s.ended) return null;
  const can = (op, a, b) => sim.check(pi, op, a, b) === null;
  const base = sim.map.bases[pi];
  const far = (u) => Math.sqrt((u.x - base.x) * (u.x - base.x) + (u.y - base.y) * (u.y - base.y));

  // 1) 포격
  if (s.tick >= p.strike) {
    let best = null;
    for (const u of s.us) {
      if (u.o === pi) continue;
      let v = 0;
      for (const o of s.us) {
        if (o.o === pi) continue;
        const dx = o.x - u.x;
        const dy = o.y - u.y;
        if (dx * dx + dy * dy < G.STRIKE.radius * G.STRIKE.radius) v += o.hp * (o.g === pi ? 1 : 0.3);
      }
      if (!best || v > best.v) best = { v, x: Math.round(u.x * 10), y: Math.round(u.y * 10) };
    }
    if (best && best.v > 330 * p.era && can('x', best.x, best.y)) return ['x', best.x, best.y];
  }

  // 2) 위협
  const threat = [0, 0];
  const guard = [0, 0];
  let closest = 99;
  const from = {};
  for (const u of s.us) {
    const m = u.k < 3 ? 0 : 1;
    if (u.o === pi) {
      if (far(u) < 6) guard[m] += powerOf(u);
    } else if (u.g === pi) {
      threat[m] += powerOf(u);
      from[u.o] = (from[u.o] || 0) + 1;
      closest = Math.min(closest, far(u));
    }
  }
  const free = p.b.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0);
  const count = (k) => p.b.filter((b) => b && b.k === k).length;
  for (const b of p.b) {
    if (!b || b.k === 'factory') continue;
    guard[b.k === 'coast' ? 0 : 1] += Math.sqrt(((BUILD[b.k].dmg * 2 * TPS) / BUILD[b.k].cd) * b.hp) * Math.pow(1.5, b.lv - 1);
  }
  const danger = threat[0] - guard[0] > threat[1] - guard[1] ? 0 : 1;
  if (threat[danger] > guard[danger] * 0.8) {
    const kind = danger === 0 ? 1 : 2;
    if (free.length && count(BUILDS[kind]) < 2 && can('b', free[0], kind)) return ['b', free[Math.floor(rand() * free.length)], kind];
    const i = p.b.findIndex((b) => b && b.k === BUILDS[kind] && b.lv < p.era);
    if (i >= 0 && can('l', i, 0) && rand() < 0.5) return ['l', i, 0];
    if (closest < 13) {
      const k = pick(mem.mix, rand) + danger * 3;
      const foe = Object.keys(from).sort((a, b) => from[b] - from[a])[0];
      if (can('n', k, Number(foe))) return ['n', k, Number(foe)];
      return null; // 막을 돈부터 모은다
    }
  }

  // 3) 성장
  const left = (s.end - s.tick) / TPS;
  const minute = s.tick / TPS / 60;
  const wantFactory = Math.min(4, mem.eco + Math.floor(minute / 2.5));
  if (left > 130 && count('factory') < wantFactory && free.length) {
    if (can('b', free[0], 0)) return ['b', free[Math.floor(rand() * free.length)], 0];
    if (rand() < 0.75) return null;
  }
  if (!mem.push) {
    // 돈 대비 가장 급한 것 하나를 정해 두고 모은다
    const plans = [];
    p.b.forEach((b, i) => {
      if (!b || b.lv >= p.era) return;
      const cost = G.buildCost(b.k, b.lv + 1);
      if (b.k === 'factory') {
        const gain = G.FACTORY[b.lv] - G.FACTORY[b.lv - 1];
        if (cost / gain < left * 0.6) plans.push([(gain * 100) / cost, 'l', i, cost]);
      } else if (rand() < 0.25) plans.push([0.6, 'l', i, cost]);
    });
    if (p.era < ERAS.length && left > 90) {
      // 시대는 수입과 전투력을 한꺼번에 올린다
      const { cost, income } = ERAS[p.era];
      plans.push([((income - ERAS[p.era - 1].income) * 100) / cost + mem.tech * 0.5, 'e', 0, cost]);
      // 어느 정도 모였고 당장 급하지 않으면 끝까지 모은다. 성급한 성격일수록 일찍부터
      if (p.money > cost * (0.75 - mem.tech * 0.45) && threat[0] + threat[1] < (guard[0] + guard[1]) * 0.6 && !can('e', 0, 0)) return null;
    }
    for (const m of [0, 1]) if (p.up[m] < p.era * STEPS) plans.push([0.45 + (m === 0 ? mem.sea : 1 - mem.sea) * 0.6, 'u', m, G.upCost(p.up[m])]);
    plans.sort((a, b) => b[0] - a[0]);
    const plan = plans[rand() < mem.slip && plans.length > 1 ? 1 : 0];
    // 성장과 공격을 번갈아 — 너무 오래 모으기만 하면 밀린다
    if (plan && (mem.turn || 0) % 2 === 0) {
      if (can(plan[1], plan[2], 0)) {
        mem.turn = (mem.turn || 0) + 1;
        return [plan[1], plan[2], 0];
      }
      if (plan[3] < p.money + sim.incomeOf(p) * 35) return null;
    }
    // 4) 공격 준비
    const need = G.unitCost(1, Math.max(p.up[0], p.up[1])) * mem.wave;
    if (p.money < need) return null;
    mem.turn = (mem.turn || 0) + 1;
    const foes = s.ps.map((q, i) => [q, i]).filter(([q, i]) => i !== pi && q.alive);
    if (!foes.length) return null;
    // 초반에는 아무나, 뒤로 갈수록 약한 상대를 노린다 (처음부터 한 명에게 몰리면 그 사람만 재미없다)
    const weak = foes.map(([q, i]) => [q.hq / G.hqHp(q.era) + rand() * 0.1, q, i]).sort((a, b) => a[0] - b[0]);
    mem.foe = rand() < minute / 14 ? weak[0][2] : foes[Math.floor(rand() * foes.length)][1];
    const D = [0, 0];
    for (const b of s.ps[mem.foe].b) if (b && b.k !== 'factory') D[b.k === 'coast' ? 0 : 1] += b.lv;
    mem.lane = D[0] === D[1] || rand() < 0.3 ? (rand() < mem.sea ? 0 : 1) : D[0] < D[1] ? 0 : 1;
    mem.push = mem.wave;
  }
  const k = pick(mem.mix, rand) + mem.lane * 3;
  if (can('n', k, mem.foe)) {
    mem.push--;
    return ['n', k, mem.foe];
  }
  if (p.money < G.unitCost(k, p.up[mem.lane]) || rand() < 0.2) mem.push = 0;
  return null;
}

function pick(weights, rand) {
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) <= 0) return i;
  return weights.length - 1;
}

module.exports = { think, persona };
