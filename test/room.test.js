'use strict';

/* 방/실시간 루프 테스트: node test/room.test.js */

const assert = require('assert');
const { Room, MAX_PLAYERS } = require('../src/room');
const G = require('../public/sim');

const copy = (o) => JSON.parse(JSON.stringify(o));
const newRoom = (on) => new Room('test', on);

{
  const room = newRoom();
  assert.ok(room.join('a', '갑', 's1').ok);
  assert.ok(room.join('b', '을', 's2').ok);
  assert.strictEqual(room.hostId, 'a');
  assert.ok(!room.join('c', '갑', 's3').ok, '같은 이름은 거부');
  for (let i = 0; i < MAX_PLAYERS; i++) room.join('x' + i, '손님' + i, 'sx' + i);
  assert.ok(room.players.length <= MAX_PLAYERS);
  room.leave('a');
  assert.strictEqual(room.hostId, 'b', '방장이 넘어간다');
  console.log('✓ 입장/퇴장');
}

{
  const room = newRoom();
  room.join('a', '갑', 's1');
  assert.ok(!room.addBot('zzz').ok, '방장만 봇 추가');
  assert.ok(room.addBot('a').ok);
  assert.ok(room.updateSettings('a', { time: 8, level: 0 }).ok);
  assert.ok(!room.updateSettings('a', { time: 77 }).ok);
  assert.ok(room.start('a').ok);
  room.stopLoop();
  assert.strictEqual(room.phase, 'playing');
  assert.strictEqual(room.sim.s.ps.length, 2);
  assert.strictEqual(room.sim.s.end, 8 * 60 * G.TPS);
  assert.strictEqual(room.sim.s.level, 0);
  assert.ok(!room.join('z', '난입', 'sz').ok, '게임 중 새 입장 거부');
  assert.ok(room.join('a', '갑', 's1-new').ok, '재접속 허용');
  // 이상한 행동은 퍼지지 않는다
  for (const bad of [null, 'b', [], ['b'], ['b', '3', 0], ['b', 1, {}], ['zz', 1, 1], [{}, 1, 1], ['b', 1e9, 0], ['b', 1, 99], ['n', 0, null], ['n', 9, 1]]) {
    assert.ok(!room.playerAct('a', bad).ok, JSON.stringify(bad));
  }
  assert.ok(!room.playerAct('z', ['b', 1, 0]).ok, '참가자만');
  assert.strictEqual(room.sim.s.pend.length, 0);
  assert.ok(room.playerAct('a', ['b', 1, 0]).ok);
  console.log('✓ 설정/시작/행동 검사');
}

{
  // 브라우저 흉내: 처음 상태와 행동만 받아 따라가도 서버와 똑같은지. 한 명은 중간에 들어온다
  let bytes = 0;
  let beats = 0;
  const clients = [];
  const wire = (o) => {
    const s = JSON.stringify(o);
    bytes += s.length + 12;
    return JSON.parse(s);
  };
  const room = newRoom({
    onAct: (r, x) => {
      const m = wire(x);
      for (const c of clients) {
        assert.ok(m[0] > c.s.tick, '행동이 실행 시각보다 먼저 도착한다');
        c.s.pend.push(copy(m));
      }
    },
    onBeat: (r, b) => {
      const m = wire(b);
      beats++;
      for (const c of clients) {
        while (c.s.tick < m.t) c.step();
        assert.strictEqual(c.checksum(), m.h, `${m.t}틱에 어긋남`);
      }
    },
  });
  room.join('a', '갑', 's1');
  for (let i = 0; i < 5; i++) assert.ok(room.addBot('a').ok);
  room.updateSettings('a', { time: 12, level: 2 });
  room.start('a');
  room.stopLoop();
  clients.push(new G.Sim(copy(room.sim.s)));
  let full = 0;
  for (let i = 0; i < 60 * 13 && room.phase === 'playing'; i++) {
    room.advance(G.TPS);
    if (i === 150) {
      full = JSON.stringify(room.sim.s).length;
      clients.push(new G.Sim(copy(room.sim.s)));
    }
  }
  assert.strictEqual(room.phase, 'ended', '제한 시간 안에 끝난다');
  const sec = room.sim.s.tick / G.TPS;
  assert.ok(clients.every((c) => c.s.ended), '브라우저 쪽도 끝난다');
  assert.deepStrictEqual(clients[0].s, copy(room.sim.s), '처음부터 본 화면이 서버와 완전히 같다');
  assert.deepStrictEqual(clients[1].s, copy(room.sim.s), '중간에 들어온 화면도 같다');
  const rate = bytes / sec;
  assert.ok(rate < 200, `초당 트래픽이 작다 (${rate.toFixed(0)}B/s)`);
  console.log(`✓ 서버와 브라우저가 똑같이 계산 (6명, ${Math.round(sec)}초, 검산 ${beats}회, 평균 ${rate.toFixed(0)}B/s 미압축, 중간 입장 ${full}B)`);
}

{
  const room = newRoom();
  room.join('a', '갑', 's1');
  assert.ok(room.start('a').ok);
  room.stopLoop();
  assert.strictEqual(room.sim.s.ps.length, 2, '혼자 시작하면 컴퓨터가 들어온다');
  assert.strictEqual(room._bots.length, 1);
  console.log('✓ 혼자 시작');
}

{
  const room = newRoom();
  room.join('a', '갑', 's1');
  room.addBot('a');
  room.start('a');
  room.stopLoop();
  assert.ok(!room.restart('a').ok, '진행 중에는 다시 하기 불가');
  room.sim.eliminate(room.sim.s.ps[1], 1, 0);
  room.advance(1);
  assert.strictEqual(room.phase, 'ended');
  assert.strictEqual(room.sim.s.ranking[0].id, 'a');
  assert.ok(!room.restart('bot').ok);
  assert.ok(room.restart('a').ok);
  assert.strictEqual(room.phase, 'lobby');
  assert.strictEqual(room.sim, null);
  assert.ok(room.players.some((p) => p.isBot), '봇은 대기실에 남는다');
  assert.ok(!room.isEmpty());
  room.disconnect('s1');
  assert.ok(room.isEmpty(), '봇만 남으면 빈 방');
  console.log('✓ 종료/재시작/빈 방');
}

console.log('room.test.js 통과');
