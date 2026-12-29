'use strict';

/* ================================================================== 기본 설정 */

// 웹소켓 전용 — HTTP 롱폴링 폴백은 트래픽이 몇 배라 쓰지 않는다 (서버도 막아 둠)
const socket = io({ transports: ['websocket'] });

const store = {
  get(k) {
    try {
      return localStorage.getItem('defense:' + k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('defense:' + k, v);
    } catch {
      /* 저장소가 막힌 브라우저 — 이번 접속에만 쓴다 */
    }
  },
};
function myId() {
  let id = store.get('playerId');
  if (!id) {
    id = 'p_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    store.set('playerId', id);
  }
  return id;
}
const ME = myId();

const { TPS, W, H, STRIKE } = SIM;
const TICK_MS = 1000 / TPS;

const $ = (sel) => document.querySelector(sel);
/** 글 속의 {cash} {life} 같은 표시를 아이콘으로 바꾼다 (모양은 style.css 의 .i-*) */
function rich(text) {
  const out = document.createDocumentFragment();
  String(text)
    .split(/\{(cash|life|dead|lead|up|strike|snd|mute|lock|bot|eye|send|tip)\}/)
    .forEach((s, i) => {
      if (i % 2) {
        const n = document.createElement('i');
        n.className = 'i i-' + s;
        out.append(n);
      } else if (s) out.append(s);
    });
  return out;
}
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.append(rich(text));
  return node;
};
/** 바뀐 글자만 갈아 끼운다 (초당 여러 번 불러도 DOM 을 건드리지 않게) */
const put = (node, text) => {
  if (node.dataset.v === text) return;
  node.dataset.v = text;
  node.replaceChildren(rich(text));
};
const fmt = (n) => Math.floor(n || 0).toLocaleString('ko-KR');
const mmss = (sec) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

let S = null; // 방 상태 (대기실·채팅)
let sim = null; // 게임 — 서버와 똑같이 계산하는 sim.js
let joined = false;
let mi = -1; // 내 번호 (관전이면 -1)
let target = -1; // 공격할 상대
let slot = null; // 고른 내 시설 자리 (null 이면 첫 빈자리)
let building = null; // 짓기를 누르고 기다리는 자리
let slotOrder = [0, 1, 2, 3, 4, 5]; // 지도에서 보이는 순서
let striking = false; // 포격할 곳을 고르는 중
let hover = null; // 마우스가 있는 곳 (규칙 좌표)
let resultClosed = false;

for (const ul of document.querySelectorAll('.rules-list')) {
  ul.innerHTML = [
    '<b>상대 본부를 부수면 승리</b>합니다. 내 본부가 무너지면 탈락입니다.',
    '<b>배는 바닷길로, 육군은 해안 도로로</b> 고른 상대에게 알아서 갑니다. 길에서 적을 만나면 자동으로 쏩니다. 조종은 필요 없습니다.',
    '<b>근거리</b>는 튼튼하고, <b>중거리</b>는 멀리 쏘고, <b>원거리</b>는 약하고 잘 빗나가지만 포대 밖에서 때립니다. 섞어 보내면 강합니다.',
    '<b>내 기지</b>에 공장(돈), 해안포(배만 쏨), 포탑(육군만 쏨)을 짓고 올립니다. 상대 방어가 약한 쪽으로 공격하세요.',
    '<b>시대 발전</b>: 범선부터 현대까지 다섯 시대. 배와 육군이 통째로 바뀌고, 수입과 본부가 커집니다.',
    `<b>포격</b>은 공짜입니다. ${STRIKE.cd}초마다 한 번, 누른 곳 둘레의 적 부대 체력을 크게 깎습니다.`,
    `마지막 ${SIM.FINAL_SEC / 60}분은 <b>총공세</b> — 기지가 받는 피해가 크게 늘어납니다. 시간이 다 되면 본부가 더 멀쩡하고 더 많이 부순 사람이 이깁니다.`,
  ]
    .map((t) => `<li>${t}</li>`)
    .join('');
}

/** 입장·대기실 뒤에 까는 전장 그림 — 한 번만 그린다 */
{
  const cv = $('#backdrop');
  const z = 60;
  cv.width = W * z;
  cv.height = H * z;
  const c = cv.getContext('2d');
  const L = SIM.layoutOf(2);
  c.drawImage(ART.ground(0, L, W, H, SIM.SEA, SIM.ROAD), 0, 0, cv.width, cv.height);
  ART.water(c, W, H, SIM.SEA, 4000, z);
  L.bases.forEach((b, i) => {
    b.slots.forEach(([x, y], j) => ART.building(c, ['coast', 'factory', 'tower'][j % 3], 4, x * z, y * z, z, { angle: i ? Math.PI : 0 }));
    ART.hq(c, 4, SIM.COLORS[i], b.x * z, b.y * z, z);
  });
  [[2, 9.4, 8, 0], [1, 11.6, 9.6, 0], [0, 13.6, 7.8, 0], [1, 10.4, 12, 0], [2, 22.8, 10.6, 1], [1, 20.6, 12.4, 1], [0, 18.6, 10.7, 1], [0, 21, 8, 1]].forEach(([k, x, y, o]) => {
    const a = o ? Math.PI : 0;
    ART.wake(c, x * z, y * z, z, a, 1.6, 0.7);
    ART.unit(c, k, 4, SIM.COLORS[o], x * z, y * z, z, { angle: a, aim: a + (o ? 0.2 : -0.15) });
  });
}

/* ================================================================== 입장 */

$('#join-name').value = store.get('name') || '';
$('#join-room').value = store.get('room') || '';

function join() {
  const name = $('#join-name').value.trim();
  const roomId = $('#join-room').value.trim();
  if (!name) return showJoinError('이름을 입력해 주세요.');
  if (!roomId) return showJoinError('방 코드를 입력해 주세요.');
  store.set('name', name);
  store.set('room', roomId);
  socket.emit('joinRoom', { roomId, name, playerId: ME }, (res) => {
    if (!res || !res.ok) return showJoinError(res ? res.error : '접속에 실패했습니다.');
    joined = { roomId, name };
    showJoinError('');
    render();
  });
}
function showJoinError(msg) {
  $('#join-error').textContent = msg || '';
}
$('#join-btn').addEventListener('click', join);
$('#join-room').addEventListener('keydown', (e) => e.key === 'Enter' && join());
$('#join-name').addEventListener('keydown', (e) => e.key === 'Enter' && join());

socket.on('connect', () => {
  if (joined) socket.emit('joinRoom', { ...joined, playerId: ME }, () => {});
});

/* 탭을 덮어 두면 20초 뒤 수신을 멈춰 트래픽을 아낀다. 돌아오면 서버가 전체 상태를 다시 준다. */
let bgTimer = null;
let inBg = false;
document.addEventListener('visibilitychange', () => {
  clearTimeout(bgTimer);
  if (document.hidden) {
    bgTimer = setTimeout(() => {
      inBg = true;
      socket.emit('bg');
    }, 20000);
  } else if (inBg) {
    inBg = false;
    socket.emit('fg');
  }
});

/* ================================================================== 방 상태 수신 (diff 패치) */

const PATCH_DEL = '\u0000~del~\u0000'; // 서버 src/diff.js 와 반드시 같은 값
let stateSeq = 0;

function applyPatch(t, patch) {
  for (const k of Object.keys(patch)) {
    if (k === '$len') continue;
    const v = patch[k];
    if (v === PATCH_DEL) {
      delete t[k];
      continue;
    }
    const cur = t[k];
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && cur !== null && typeof cur === 'object') applyPatch(cur, v);
    else t[k] = v;
  }
  if (patch.$len !== undefined && Array.isArray(t)) t.length = patch.$len;
}

socket.on('state', (msg) => {
  if (!msg) return;
  if (msg.f) S = msg.f;
  else if (msg.p) {
    if (!S || stateSeq !== msg.base) return resync();
    applyPatch(S, msg.p);
  } else return;
  stateSeq = msg.v;
  if (S.phase === 'lobby') sim = null;
  render();
});

let lastResync = 0;
function resync() {
  if (Date.now() - lastResync < 1000) return;
  lastResync = Date.now();
  socket.emit('resync');
}

function emit(event, payload, cb) {
  socket.emit(event, payload || {}, (res) => {
    if (res && !res.ok && res.error) toast(res.error);
    if (cb) cb(res);
  });
}

let toastTimer = null;
function toast(msg) {
  SOUND.play('no');
  // 게임 중에는 판도 단추도 가리지 않게 알림 줄에 띄운다
  if (sim && !$('#screen-game').classList.contains('hidden')) return notice(msg, 'bad', 1.8);
  let node = $('#toast');
  if (!node) {
    node = el('div');
    node.id = 'toast';
    document.body.appendChild(node);
  }
  node.textContent = msg;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'), 1800);
}

/* ================================================================== 게임 동기화
 * 서버는 행동('act')과 2초마다의 박자('beat': 틱 번호 + 검산값)만 보낸다. 나머지는 여기서 똑같이 계산한다.
 * 행동은 0.2초 뒤로 예약돼 오므로, 이쪽 시계를 서버보다 살짝(LAG) 늦게 돌리면 늘 실행 전에 도착한다. */

const LAG = 2; // 틱
let clock = null; // { t, at } — at(ms) 에 서버가 t 틱이었다
const sums = new Map(); // 내가 계산한 검산값 (틱 → 값)
const wants = new Map(); // 아직 거기까지 못 간 서버 검산값

const serverTick = () => clock.t + (performance.now() - clock.at) / TICK_MS;

socket.on('sim', (s) => {
  const first = !sim || sim.s.tick > s.tick;
  sim = new SIM.Sim(s);
  sim.fx = [];
  clock = { t: s.tick, at: performance.now() };
  sums.clear();
  wants.clear();
  mi = s.ps.findIndex((p) => p.id === ME);
  if (first) {
    target = -1;
    slot = building = null;
    striking = false;
    resultClosed = false;
    queue.length = fx.length = parts.length = scars.length = wrecks.length = 0;
    aims.clear();
    heads.clear();
    foeSig = '';
    // 시설 단추를 지도에서 보이는 순서로 늘어놓는다
    if (mi >= 0) {
      const q = sim.map.bases[mi].slots;
      const wide = Math.abs(q[2][0] - q[5][0]) > Math.abs(q[2][1] - q[5][1]) ? 0 : 1;
      slotOrder = [0, 1, 2, 3, 4, 5].sort((a, b) => q[a][wide] - q[b][wide]);
    }
    pan = Math.max(0, mi);
    if (s.tick < 200) notice(phone.matches ? '공장 짓고 출격! 지도는 옆으로 밀어 보세요' : '공장을 짓고, 상대 본부로 부대를 보내세요!', 'warn', 7);
    else notice('');
    window.scrollTo(0, 0);
  }
  render();
});

socket.on('act', (x) => {
  if (!sim) return;
  if (x[0] <= sim.s.tick) return resync(); // 너무 늦게 왔다 — 전체를 다시 받는다
  sim.s.pend.push(x);
});

socket.on('beat', ({ t, h }) => {
  if (!sim) return;
  const off = t - serverTick();
  if (Math.abs(off) > TPS) clock = { t, at: performance.now() };
  else clock.at -= off * TICK_MS * 0.2; // 조금씩 맞춘다 (화면이 튀지 않게)
  if (sums.has(t)) {
    if (sums.get(t) !== h) resync();
  } else if (t > sim.s.tick) wants.set(t, h);
});

/** 지금 시각까지 계산을 진행한다. 다음 틱까지의 비율(0~1)을 돌려준다 — 움직임을 부드럽게 그리는 데 쓴다 */
function advance() {
  const goal = serverTick() - LAG;
  const s = sim.s;
  if (goal - s.tick > 30 * TPS) {
    resync();
    return 0;
  }
  const late = goal - s.tick > TPS; // 탭을 덮었다 온 경우 — 밀린 소리·효과는 버린다
  while (!s.ended && s.tick + 1 <= goal) {
    sim.step();
    if (s.tick % 40 === 0) {
      const h = sim.checksum();
      sums.set(s.tick, h);
      sums.delete(s.tick - 400);
      if (wants.has(s.tick)) {
        if (wants.get(s.tick) !== h) resync();
        wants.delete(s.tick);
      }
    }
    if (sim.fx.length) {
      if (late) sim.fx.length = 0;
      else for (const e of sim.fx.splice(0)) onEvent(e);
    }
  }
  return s.ended ? 0 : Math.max(0, Math.min(1, goal - s.tick));
}

/* ================================================================== 사건 → 소리·효과·알림 */

const fx = []; // 화면 효과 { t0, len, draw(c, 비율, 크기) }
const parts = []; // 연기·불똥·파편·물보라
const scars = []; // 땅에 남는 그을음 { x, y, r, at, seed }
const wrecks = []; // 가라앉거나 불타는 잔해 { k, era, color, x, y, angle, at }
const aims = new Map(); // 유닛 번호(양수)·포대 번호(음수) → { angle: 겨눈 쪽, cur: 지금 향한 쪽, at: 쏜 시각 }
const heads = new Map(); // 유닛 번호 → 가는 쪽
const calls = {}; // 같은 알림이 줄줄이 뜨지 않게 — 마지막으로 알린 시각
let shake = 0;

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const addFx = (len, draw, wait = 0) => {
  if (fx.length < 260) fx.push({ t0: performance.now() + wait, len, draw });
};
const nameOf = (i) => (i === mi ? '나' : sim.s.ps[i].name);
const eraOfT = (t) => SIM.eraOf(t);
const unitName = (k, era) => SIM.NAMES[k][era - 1];
const onSea = (x, y) => ((x - W / 2) / SIM.SEA[0]) ** 2 + ((y - H / 2) / SIM.SEA[1]) ** 2 < 0.97;
/** key 알림을 sec 초에 한 번만 */
const once = (key, sec) => {
  const now = performance.now();
  if (now - (calls[key] || -1e9) < sec * 1000) return false;
  calls[key] = now;
  return true;
};

function onEvent(e) {
  const s = sim.s;
  const mine = e.p === mi;
  switch (e.e) {
    case 'act':
      if (!mine) break;
      if (e.err) {
        if (!(e.op === 'n' && /준비/.test(e.err))) toast(e.err);
      } else if (e.op === 'b') SOUND.play('build');
      else if (e.op === 'l' || e.op === 'u') SOUND.play('up');
      else if (e.op === 's') SOUND.play('sell');
      break;
    case 'fire':
      muzzle(e);
      break;
    case 'hit': {
      const size = [0.2, 0.3, 0.42, 0.18, 0.3, 0.42, 0.34, 0.34, 0.34][e.k] * (0.8 + eraOfT(Math.min(15, e.t)) * 0.07);
      spark(e.x, e.y, size);
      if (e.m === 2 && e.p === mi) {
        shake = Math.max(shake, 2.5);
        SOUND.play('hit');
      }
      break;
    }
    case 'miss':
      if (e.m === 0) splash(e.x, e.y, e.k % 3 === 2 ? 0.5 : 0.32);
      else dust(e.x, e.y);
      break;
    case 'down': {
      const era = eraOfT(e.t);
      const sea = e.k < 3;
      wrecks.push({ k: e.k, era, color: s.ps[e.o].color, x: e.x, y: e.y, angle: heads.get(e.id) || 0, at: performance.now() });
      if (wrecks.length > 30) wrecks.shift();
      if (sea) {
        explode(e.x, e.y, 0.75 + (e.k % 3) * 0.15);
        for (let i = 0; i < 4; i++) splash(e.x + rnd(-0.4, 0.4), e.y + rnd(-0.3, 0.3), 0.4, 200 + i * 160);
      } else if (e.k === 3 && era < 5) dust(e.x, e.y);
      else explode(e.x, e.y, 0.6);
      if (e.by === mi) {
        floatText(e.x, e.y, '+' + e.g, '#f0c667', 1);
        SOUND.play('kill');
      } else if (sea) SOUND.play('cannon');
      break;
    }
    case 'bdown':
      explode(...sim.map.bases[e.p].slots[e.i], 1.1);
      explode(...sim.map.bases[e.p].slots[e.i], 0.7, 160);
      if (mine) notice(`${SIM.BUILD[e.k].name}이(가) 파괴됐습니다!`.replace('공장이(가)', '공장이').replace('해안포이(가)', '해안포가').replace('포탑이(가)', '포탑이'), 'bad', 4);
      else if (e.by === mi) {
        notice(`${nameOf(e.p)}의 ${SIM.BUILD[e.k].name} 파괴! +${e.g}`, 'good', 3);
        floatText(...sim.map.bases[e.p].slots[e.i], '+' + e.g, '#f0c667', 1.2);
      }
      SOUND.play('boom');
      break;
    case 'sent':
      if (e.to === mi) {
        const lane = e.k < 3 ? '바다' : '육지';
        if (once(`in${e.p}${lane}`, 9)) {
          notice(`${nameOf(e.p)}의 공격! ${lane}에서 ${unitName(e.k, s.ps[e.p].era)} 접근 중`, 'bad', 3, true);
          SOUND.play('raid');
        }
      } else if (mine) SOUND.play('send');
      break;
    case 'alarm':
      if (mine && once('alarm', 6)) {
        notice('본부가 공격받고 있습니다!', 'bad', 4);
        SOUND.play('alarm');
      } else if (e.by === mi && once('siege' + e.p, 12)) notice(`${nameOf(e.p)}의 본부를 공격 중!`, 'good', 3);
      break;
    case 'era': {
      const b = sim.map.bases[e.p];
      shock(b.x, b.y, 2.6, '255,220,140', 900, 0.9);
      addFx(900, (c, r, z) => ART.glow(c, b.x * z, b.y * z, z * 2.4, '255,214,130', 0.9 * (1 - r)));
      const name = SIM.ERAS[e.n - 1].name;
      if (mine) {
        notice(`${name} 돌입! 배와 육군이 새로워지고 수입이 늘었습니다`, 'warn', 5);
        SOUND.play('era');
      } else notice(`${nameOf(e.p)}: ${name} 진입`, '', 3);
      break;
    }
    case 'strike':
      boom(e.x, e.y);
      if (mine && !e.n) notice('포격이 빗나갔습니다', '', 2);
      break;
    case 'final':
      notice('총공세! 이제 기지가 크게 부서집니다 — 막거나, 먼저 부수세요', 'warn', 8);
      SOUND.play('raid');
      break;
    case 'dead': {
      const b = sim.map.bases[e.p];
      for (let i = 0; i < 9; i++) explode(b.x + rnd(-0.9, 0.9), b.y + rnd(-0.9, 0.9), rnd(0.8, 1.5), i * 130);
      shock(b.x, b.y, 3.4, '255,190,110', 800, 0.9, 200);
      shake = 12;
      notice(mine ? '본부가 무너졌습니다. 남은 싸움을 지켜보세요' : `${nameOf(e.p)} 탈락!${e.by === mi && e.g ? ` 전리품 +${e.g}` : ''} (${s.ps.filter((p) => p.alive).length}명 남음)`, mine ? 'bad' : 'warn', 6);
      SOUND.play('bomb');
      SOUND.play('dead');
      if (mine) striking = false;
      break;
    }
    case 'end':
      SOUND.play(s.ranking[0].i === mi ? 'win' : 'dead');
      break;
  }
}

let noticeUntil = 0;
function notice(text, cls = '', sec = 4, soft = false) {
  // 급한 알림(빨강·노랑)이 떠 있는 동안 평범한 알림이 덮지 않게
  const node = $('#notice');
  if (performance.now() < noticeUntil - 1500 && (node.className === 'bad' || node.className === 'warn') && (soft || (cls !== 'bad' && cls !== 'warn'))) return;
  node.textContent = text;
  node.className = cls;
  noticeUntil = performance.now() + sec * 1000;
}

/* ------------------------------------------------------------------ 효과 그림 */

const rnd = (a, b) => a + Math.random() * (b - a);
function part(kind, x, y, len, r, o = {}) {
  if (parts.length < 320) parts.push({ kind, x, y, len, r, vx: 0, vy: 0, grow: 0, ...o, age: -(o.wait || 0), seed: (Math.random() * 4) | 0 });
}
function smoke(x, y, r, n, wait = 0) {
  for (let i = 0; i < n; i++) part('smoke', x + rnd(-0.12, 0.12), y + rnd(-0.12, 0.12), rnd(600, 1300), r * rnd(0.6, 1), { vx: rnd(-0.25, 0.35), vy: rnd(-0.6, -0.15), grow: r * 1.1, wait: wait + i * 25 });
}
function sparks(x, y, n, speed, wait = 0) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * rnd(0.35, 1);
    part('spark', x, y, rnd(140, 380), 0.03, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, wait });
  }
}
/** 폭발 — 섬광, 불덩이, 불똥, 파편, 연기, 그을음 */
function explode(x, y, size, wait = 0) {
  addFx(130, (c, r, z) => ART.glow(c, x * z, y * z, size * z * 1.5, '255,235,190', 0.95 * (1 - r)), wait);
  addFx(420, (c, r, z) => {
    ART.glow(c, x * z, y * z, size * z * (0.55 + 0.6 * r), '255,130,35', 0.95 * (1 - r));
    ART.glow(c, x * z, y * z, size * z * (0.3 + 0.3 * r), '255,210,120', 0.9 * (1 - r) * (1 - r));
  }, wait);
  sparks(x, y, Math.round(4 + size * 7), 2 + size * 2.4, wait);
  smoke(x, y, size * 0.42, Math.round(2 + size * 3), wait + 50);
  if (size > 0.6) {
    for (let i = 0; i < size * 5; i++) {
      const a = Math.random() * Math.PI * 2;
      part('chunk', x, y, rnd(300, 620), rnd(0.03, 0.07), { vx: Math.cos(a) * rnd(0.6, 2.4), vy: Math.sin(a) * rnd(0.6, 2.4), wait });
    }
    scar(x, y, size * 0.6);
  }
}
function scar(x, y, r) {
  if (onSea(x, y)) return; // 바다에는 그을음이 남지 않는다
  scars.push({ x, y, r, at: performance.now(), seed: (Math.random() * 4) | 0 });
  if (scars.length > 40) scars.shift();
}
function dust(x, y) {
  sparks(x, y, 4, 1.6);
  for (let i = 0; i < 3; i++) part('dust', x + rnd(-0.1, 0.1), y + rnd(-0.1, 0.1), rnd(350, 650), 0.14, { vx: rnd(-0.3, 0.3), vy: rnd(-0.4, 0), grow: 0.2 });
}
/** 퍼져 나가는 충격파 */
function shock(x, y, size, rgb, len, alpha, wait = 0) {
  addFx(len, (c, r, z) => {
    const R = size * z * (0.25 + 0.75 * Math.sqrt(r));
    ART.glow(c, x * z, y * z, R * 1.15, rgb, alpha * 0.7 * (1 - r));
    c.strokeStyle = `rgba(${rgb},${alpha * (1 - r)})`;
    c.lineWidth = z * 0.05 * (1 - r) + 0.5;
    ART.disc(c, x * z, y * z, R);
    c.stroke();
  }, wait);
}

/** 물기둥 */
function splash(x, y, size, wait = 0) {
  addFx(520, (c, r, z) => {
    c.strokeStyle = `rgba(226,242,247,${0.75 * (1 - r)})`;
    c.lineWidth = z * 0.05 * (1 - r) + 0.4;
    c.beginPath();
    c.ellipse(x * z, y * z, size * z * (0.25 + 0.75 * r), size * z * (0.2 + 0.6 * r), 0, 0, Math.PI * 2);
    c.stroke();
  }, wait);
  for (let i = 0; i < 4; i++) part('spray', x + rnd(-0.06, 0.06), y, rnd(280, 520), size * rnd(0.3, 0.5), { vx: rnd(-0.25, 0.25), vy: rnd(-1.5, -0.6) * (0.6 + size), grow: size * 0.35, wait: wait + i * 15 });
}
/** 명중 — 작은 폭발 */
function spark(x, y, size) {
  addFx(200, (c, r, z) => {
    ART.glow(c, x * z, y * z, size * z * (0.9 + r), '255,150,50', 0.95 * (1 - r));
    ART.glow(c, x * z, y * z, size * z * 0.6, '255,236,190', 1 - r);
  });
  sparks(x, y, 3, 1.6 + size * 2);
  if (size > 0.24) smoke(x, y, size * 0.6, 1, 40);
}
/** 포구 섬광과 연기. e.k: 0~5 유닛, 6 해안포, 7 포탑, 8 본부 */
function muzzle(e) {
  const angle = Math.atan2(e.b - e.y, e.a - e.x);
  const g = aims.get(e.from);
  aims.set(e.from, { angle, cur: g ? g.cur : angle, at: performance.now() });
  const era = e.k < 6 ? eraOfT(e.t) : e.t;
  const cls = e.k < 6 ? e.k % 3 : 1;
  const size = [0.2, 0.34, 0.48][cls] * (e.k >= 3 && e.k < 6 ? 0.8 : 1);
  const reach = e.k < 3 ? 0.45 : 0.42;
  const x = e.x + Math.cos(angle) * reach;
  const y = e.y + Math.sin(angle) * reach;
  if (!(e.k === 3 && era === 1)) {
    addFx(110, (c, r, z) => {
      ART.glow(c, x * z, y * z, size * z, '255,170,70', 0.95 * (1 - r));
      ART.glow(c, x * z, y * z, size * z * 0.45, '255,244,214', 1 - r);
    });
    // 흑색 화약은 흰 연기가 자욱하다
    if (era <= 2) for (let i = 0; i < 2; i++) part('dust', x, y, rnd(600, 1100), size * 0.5, { vx: Math.cos(angle) * rnd(0.3, 0.9), vy: Math.sin(angle) * rnd(0.3, 0.9) - 0.1, grow: size * 0.7, tone: '214,212,204' });
    else if (cls) smoke(x, y, size * 0.4, 1);
  }
  SOUND.play(cls === 0 ? (era >= 4 ? 'mg' : 'musket') : cls === 1 ? 'cannon' : era === 5 ? 'aa' : 'heavy');
}
function boom(x, y) {
  const R = STRIKE.radius;
  shock(x, y, R * 1.2, '255,190,110', 560, 0.8, 60);
  const sea = onSea(x, y);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const d = i ? R * rnd(0.3, 0.85) : 0;
    const px = x + Math.cos(a) * d;
    const py = y + Math.sin(a) * d;
    explode(px, py, i ? rnd(0.7, 1) : 1.3, i * 55);
    if (sea) splash(px, py, 0.7, i * 55);
  }
  shake = Math.max(shake, 9);
  SOUND.play('bomb');
}

function floatText(x, y, text, color, size) {
  addFx(850, (c, r, z) => {
    c.save();
    c.globalAlpha = Math.min(1, 2 - r * 2);
    c.font = `700 ${Math.max(11, Math.min(20, z * 0.4 * size))}px 'Segoe UI', 'Malgun Gothic', sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0,0,0,0.95)';
    c.shadowBlur = 4;
    const py = Math.max(8, (y - 0.35 - r * 0.6) * z);
    c.fillStyle = color;
    c.fillText(text, x * z, py);
    c.fillText(text, x * z, py);
    c.restore();
  });
}
/** 연기·불똥·파편을 움직이고 그린다. ground: 땅에 깔리는 것(그을음)만 */
let partAt = 0;
function drawParts(c, z, now) {
  const dt = Math.min(60, now - partAt);
  partAt = now;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.age += dt;
    if (p.age < 0) continue;
    const r = p.age / p.len;
    if (r >= 1) {
      parts.splice(i, 1);
      continue;
    }
    const s = dt / 1000;
    const drag = p.kind === 'smoke' || p.kind === 'dust' ? 1 - s * 1.2 : 1 - s * 3.5;
    p.vx *= drag;
    p.vy *= drag;
    p.x += p.vx * s;
    p.y += p.vy * s;
    if (p.kind === 'smoke') ART.puff(c, p.x * z, p.y * z, (p.r + p.grow * r) * z, '62,58,55', 0.75 * (1 - r) * Math.min(1, r * 6), p.seed);
    else if (p.kind === 'dust') ART.puff(c, p.x * z, p.y * z, (p.r + p.grow * r) * z, p.tone || '168,146,112', 0.8 * (1 - r), p.seed);
    else if (p.kind === 'spray') ART.puff(c, p.x * z, p.y * z, (p.r + p.grow * r) * z, '226,240,246', 0.9 * (1 - r), p.seed);
    else if (p.kind === 'spark') {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = `rgba(255,${Math.round(210 - r * 110)},${Math.round(120 - r * 90)},${1 - r})`;
      c.lineWidth = Math.max(1, z * 0.028);
      c.beginPath();
      c.moveTo(p.x * z, p.y * z);
      c.lineTo((p.x - p.vx * 0.045) * z, (p.y - p.vy * 0.045) * z);
      c.stroke();
      c.restore();
    } else {
      c.fillStyle = `rgba(24,22,20,${1 - r * r})`;
      c.save();
      c.translate(p.x * z, p.y * z);
      c.rotate(p.age * 0.012 + p.seed);
      c.fillRect((-p.r * z) / 2, (-p.r * z) / 3, p.r * z, p.r * z * 0.66);
      c.restore();
    }
  }
}
function drawScars(c, z, now) {
  for (const q of scars) {
    const r = (now - q.at) / 16000;
    if (r < 1) ART.puff(c, q.x * z, q.y * z, q.r * z, '12,10,8', 0.8 * (1 - r), q.seed);
  }
}

/* ================================================================== 전장 그리기 */

const canvas = $('#board');
const ctx = canvas.getContext('2d');
let cell = 0; // 규칙의 거리 1 이 몇 CSS px 인가
let pan = -1; // 다음에 그릴 때 화면 가운데로 가져올 기지 (휴대폰처럼 지도가 화면보다 넓을 때)
const phone = matchMedia('(max-width: 820px) and (max-aspect-ratio: 1 / 1)');

function layout() {
  const wrap = $('#board-wrap');
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  if (!w || !h) return false;
  const pad = window.innerWidth > 820 ? 12 : 0;
  // 세로 화면에서는 폭에 맞추면 유닛이 깨알만 해진다 — 높이에 맞추고 옆으로 밀어 보게 한다
  cell = phone.matches ? h / H : Math.min((w - pad) / W, (h - pad) / H);
  const dpr = window.devicePixelRatio || 1;
  const cw = Math.round(cell * W * dpr);
  const ch = Math.round(cell * H * dpr);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
    canvas.style.width = cell * W + 'px';
    canvas.style.height = cell * H + 'px';
  }
  if (pan >= 0) {
    wrap.scrollTo({ left: sim.map.bases[pan].x * cell - w / 2, behavior: reduced.matches || !wrap.scrollLeft ? 'auto' : 'smooth' });
    pan = -1;
  }
  return dpr;
}
/** 겨눈 쪽을 부드럽게 따라가게 한다. { cur, kick } */
function aimOf(id, rest, now, slow = 160) {
  const g = aims.get(id);
  if (!g) return { cur: rest, kick: 0 };
  const to = now - g.at > 3500 ? rest : g.angle;
  g.cur += Math.atan2(Math.sin(to - g.cur), Math.cos(to - g.cur)) * 0.22;
  return { cur: g.cur, kick: Math.max(0, 1 - (now - g.at) / slow) };
}
function bar(c, x, y, w, h, r, color) {
  c.fillStyle = 'rgba(5,7,9,0.8)';
  c.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
  c.fillStyle = color;
  c.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, r)), h);
}

function drawBoard(alpha, now) {
  const dpr = layout();
  if (!dpr) return;
  const z = cell;
  const s = sim.s;
  const c = ctx;
  const small = z < 26;
  const amp = reduced.matches ? 0 : shake;
  shake = shake > 0.3 ? shake * 0.86 : 0;
  c.setTransform(dpr, 0, 0, dpr, (Math.random() - 0.5) * amp * dpr, (Math.random() - 0.5) * amp * dpr);
  c.imageSmoothingQuality = 'high';
  c.drawImage(ART.ground(s.look || 0, sim.map, W, H, SIM.SEA, SIM.ROAD), 0, 0, W * z, H * z);
  ART.water(c, W, H, SIM.SEA, reduced.matches ? 0 : now, z);

  const live = canPlay();
  target = live ? sim.targetOf(mi, target) : target;
  if (live && target >= 0) drawRoutes(c, z, now);
  drawScars(c, z, now);
  for (let i = wrecks.length - 1; i >= 0; i--) {
    const q = wrecks[i];
    const r = (now - q.at) / 2600;
    if (r >= 1) wrecks.splice(i, 1);
    else if (q.k < 3) ART.unit(c, q.k, q.era, q.color, q.x * z, q.y * z, z * (1 - r * 0.22), { angle: q.angle + r * 0.35, alpha: (1 - r) * 0.8 });
  }
  s.ps.forEach((p, i) => drawBase(c, p, i, z, now));

  const list = s.us.map((u) => {
    const sea = u.k < 3;
    const path = SIM.pathOf(sim.map, u.o, u.g, sea ? 0 : 1);
    const q = { ...u, d: Math.min(path.len, u.d + Math.max(0, u.v) * alpha) };
    if (u.v > 0) sim.place(q);
    const f = SIM.posAt(path, q.d);
    const angle = Math.atan2(f.dy, f.dx);
    heads.set(u.id, angle);
    return { u, x: q.x, y: q.y, angle, sea };
  });
  if (heads.size > 400) for (const id of [...heads.keys()].slice(0, 200)) heads.delete(id);
  const big = small ? 1.36 : 1.14; // 휴대폰에서는 조금 크게 그린다
  for (const q of list) if (q.sea) ART.wake(c, q.x * z, q.y * z, z * big, q.angle, ART.lengthOf(q.u.k, eraOfT(q.u.t)), q.u.v * TPS * 0.8);
  list.sort((a, b) => a.sea - b.sea || a.y - b.y);
  for (const q of list) {
    const { u } = q;
    const era = eraOfT(u.t);
    const g = aimOf(u.id, q.angle, now);
    const x = q.x * z;
    const y = (q.y + (q.sea ? Math.sin(now / 700 + u.id) * 0.018 : 0)) * z;
    if (!q.sea) {
      // 육군은 발밑에 주인 색을 깔아 구분한다
      c.fillStyle = s.ps[u.o].color;
      c.globalAlpha = 0.3;
      ART.disc(c, x, y, z * 0.42 * big);
      c.fill();
      c.globalAlpha = 0.85;
      c.strokeStyle = s.ps[u.o].color;
      c.lineWidth = Math.max(1, z * 0.035);
      c.stroke();
      c.globalAlpha = 1;
    }
    ART.unit(c, u.k, era, s.ps[u.o].color, x, y, z * big, { angle: q.angle, aim: g.cur, kick: g.kick, walk: u.v > 0.005 ? now / 1000 + u.id * 0.37 : 0 });
    if (u.hp < u.mx * 0.45 && (q.sea || era >= 3) && Math.random() < 0.06) smoke(q.x, q.y, 0.2, 1);
  }
  for (const q of list) {
    const w = z * (q.sea ? 0.95 : 0.7) * big;
    bar(c, q.x * z, (q.y - (q.sea ? 0.42 : 0.52) * big) * z, w, Math.max(2.5, z * 0.075), q.u.hp / q.u.mx, s.ps[q.u.o].color);
  }

  drawShells(c, z, alpha);
  drawParts(c, z, now);
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    const r = (now - f.t0) / f.len;
    if (r >= 1) fx.splice(i, 1);
    else if (r >= 0) f.draw(c, r, z);
  }
  s.ps.forEach((p, i) => drawPlate(c, p, i, z, now));

  if (striking && live) {
    if (hover) {
      ART.disc(c, hover.x * z, hover.y * z, STRIKE.radius * z);
      c.fillStyle = 'rgba(239,68,68,0.2)';
      c.fill();
      c.strokeStyle = '#ffb3a3';
      c.lineWidth = 2;
      c.stroke();
    }
    // 상태는 테두리로만 — 판을 가리지 않는다
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.strokeStyle = '#ef4444';
    c.lineWidth = 5;
    c.strokeRect(2, 2, z * W - 4, z * H - 4);
  }
}

/** 내 부대가 갈 길 — 바닷길과 육로를 흐르는 점선으로 */
function drawRoutes(c, z, now) {
  c.save();
  c.lineCap = 'round';
  c.lineWidth = Math.max(1.5, z * 0.07);
  c.setLineDash([z * 0.05, z * 0.38]);
  c.lineDashOffset = reduced.matches ? 0 : (-now / 1000) * z * 0.5;
  c.strokeStyle = 'rgba(255,238,200,0.6)';
  for (const m of [0, 1]) {
    const path = SIM.pathOf(sim.map, mi, target, m);
    c.beginPath();
    path.pts.forEach(([x, y], i) => (i ? c.lineTo(x * z, y * z) : c.moveTo(x * z, y * z)));
    c.stroke();
  }
  c.restore();
}

function drawBase(c, p, pi, z, now) {
  const b = sim.map.bases[pi];
  const mine = pi === mi && canPlay();
  if (!p.alive) {
    ART.ruin(c, b.x * z, b.y * z, z);
    if (Math.random() < 0.05) smoke(b.x + rnd(-0.5, 0.5), b.y + rnd(-0.5, 0.5), 0.4, 1);
    return;
  }
  const out = Math.atan2(H / 2 - b.y, W / 2 - b.x);
  b.slots.forEach(([x, y], i) => {
    const q = p.b[i];
    if (!q) ART.lot(c, x * z, y * z, z, mine);
    else {
      const g = aimOf(-(pi * 8 + i + 1), out, now);
      ART.building(c, q.k, q.lv, x * z, y * z, z, { angle: g.cur, kick: g.kick });
      const mx = SIM.buildHp(q.k, q.lv);
      if (q.hp < mx * 0.99) bar(c, x * z, (y - 0.52) * z, z * 0.76, Math.max(2.5, z * 0.07), q.hp / mx, '#9fd06a');
      const at = q.k === 'factory' && ART.CHIMNEY[q.lv];
      if (at && Math.random() < 0.025) part('smoke', x + at[0], y + at[1], rnd(1400, 2400), 0.07, { vx: rnd(0.08, 0.25), vy: rnd(-0.35, -0.15), grow: 0.26 });
      if (q.hp < mx * 0.4 && Math.random() < 0.05) smoke(x, y, 0.22, 1);
    }
    if (mine && i === slotNow()) {
      c.strokeStyle = 'rgba(0,0,0,0.6)';
      c.lineWidth = Math.max(3, z * 0.1);
      c.strokeRect((x - 0.5) * z, (y - 0.5) * z, z, z);
      c.strokeStyle = '#f0b84a';
      c.lineWidth = Math.max(1.5, z * 0.045);
      c.strokeRect((x - 0.5) * z, (y - 0.5) * z, z, z);
      if (slot !== null && !(q && q.k === 'factory')) {
        // 직접 고른 자리는 포대 사거리를 보여 준다 — 어느 쪽 길을 덮는지 알 수 있게
        c.save();
        c.setLineDash([z * 0.18, z * 0.14]);
        c.strokeStyle = 'rgba(240,184,74,0.6)';
        ART.disc(c, x * z, y * z, SIM.BUILD.coast.range * z);
        c.stroke();
        c.restore();
      }
    }
  });
  ART.hq(c, p.era, p.color, b.x * z, b.y * z, z * 0.92);
  const r = p.hq / SIM.hqHp(p.era);
  if (r < 0.6 && Math.random() < 0.1 * (1 - r)) smoke(b.x + rnd(-0.6, 0.6), b.y + rnd(-0.6, 0.6), 0.3, 1);
  if (r < 0.35) ART.glow(c, (b.x + 0.35) * z, (b.y - 0.3) * z, z * (0.5 + 0.08 * Math.sin(now / 90)), '255,120,30', 0.8);
  if (canPlay() && pi === target) {
    // 공격 목표
    c.save();
    c.translate(b.x * z, b.y * z);
    c.rotate(reduced.matches ? 0 : now / 1800);
    c.strokeStyle = '#ff5a45';
    c.lineWidth = Math.max(2, z * 0.08);
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.arc(0, 0, z * 1.16, (i * Math.PI) / 2 + 0.25, (i * Math.PI) / 2 + 1.1);
      c.stroke();
    }
    c.restore();
  }
}

/** 이름표와 본부 체력 */
function drawPlate(c, p, pi, z, now) {
  const b = sim.map.bases[pi];
  const font = Math.max(10, Math.min(14, z * 0.34));
  c.font = `700 ${font}px 'Segoe UI', 'Malgun Gothic', sans-serif`;
  c.textBaseline = 'middle';
  const r = p.hq / SIM.hqHp(p.era);
  const pct = p.alive ? `${Math.max(1, Math.round(r * 100))}%` : '탈락';
  let name = pi === mi ? '나' : p.name.replace(/^컴퓨터 /, '');
  const room = z * 4.6 - c.measureText(pct).width - font;
  while (name.length > 2 && c.measureText(name).width > room) name = name.slice(0, -1);
  const wn = c.measureText(name).width;
  const w = wn + c.measureText(pct).width + font * 1.3;
  const h = font * 1.4;
  // 양옆 끝의 기지는 이름표를 가장자리에 붙인다 — 바로 안쪽에 시설이 있다
  const x = b.x < 3 ? 2 : b.x > W - 3 ? W * z - w - 2 : b.x * z - w / 2;
  // 판 가장자리에서 잘리지 않게, 바다 반대쪽 끝에 붙인다
  const y = Math.max(2, Math.min(H * z - h - 5, (b.y + (b.y > H / 2 ? 0.72 : -0.72)) * z - h / 2));
  const hot = p.alive && sim.s.tick - p.hit < 12 && Math.floor(now / 110) % 2;
  c.fillStyle = hot ? 'rgba(130,24,14,0.94)' : 'rgba(9,11,13,0.84)';
  ART.box(c, x, y, w, h + 3, 2);
  c.fill();
  c.textAlign = 'left';
  c.fillStyle = p.alive ? ART.mix(p.color, '#ffffff', 0.45) : '#777';
  c.fillText(name, x + font * 0.4, y + h / 2);
  c.textAlign = 'right';
  c.fillStyle = r > 0.35 ? '#fff' : '#ff8b76';
  c.fillText(pct, x + w - font * 0.4, y + h / 2);
  if (p.alive) {
    c.fillStyle = 'rgba(255,255,255,0.16)';
    c.fillRect(x, y + h, w, 3);
    c.fillStyle = r > 0.35 ? p.color : '#ff4d36';
    c.fillRect(x, y + h, w * Math.max(0, r), 3);
  }
}

function drawShells(c, z, alpha) {
  const t = sim.s.tick + alpha;
  for (const q of sim.s.sh) {
    const r = (t - q.t0) / (q.t1 - q.t0);
    if (r < 0 || r > 1) continue;
    const dx = q.a - q.x;
    const dy = q.b - q.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const era = q.k < 6 ? eraOfT(q.t) : q.t;
    const cls = q.k < 6 ? q.k % 3 : 1;
    const lift = dist * [0.03, 0.09, 0.17][cls] * 4 * r * (1 - r);
    const x = (q.x + dx * r) * z;
    const y = (q.y + dy * r - lift) * z;
    if (cls) {
      c.fillStyle = 'rgba(0,0,0,0.28)';
      ART.disc(c, x, (q.y + dy * r) * z, z * 0.05);
      c.fill();
    }
    // 휘어 나는 길을 따라 머리가 향하게
    const a = Math.atan2(dy - dist * [0.03, 0.09, 0.17][cls] * 4 * (1 - 2 * r), dx);
    c.save();
    c.translate(x, y);
    c.rotate(a);
    if (q.k === 3 && era === 1) {
      c.fillStyle = '#8a6438';
      c.fillRect(-z * 0.18, -z * 0.015, z * 0.36, Math.max(1, z * 0.03));
      c.fillStyle = '#e3e7ea';
      c.fillRect(z * 0.16, -z * 0.025, z * 0.08, Math.max(1.5, z * 0.05));
    } else if (era === 5 && cls) {
      ART.glow(c, -z * 0.16, 0, z * 0.24, '255,160,70', 0.95);
      c.fillStyle = '#eef1f3';
      c.fillRect(-z * 0.12, -z * 0.03, z * 0.25, z * 0.06);
      if (Math.random() < 0.5) part('smoke', q.x + dx * r, q.y + dy * r - lift, 420, 0.06, { grow: 0.09 });
    } else if (era <= 2 && cls) {
      c.fillStyle = '#141414';
      ART.disc(c, 0, 0, Math.max(1.6, z * (0.05 + cls * 0.018)));
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.4)';
      ART.disc(c, -z * 0.015, -z * 0.02, z * 0.02);
      c.fill();
    } else {
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = 'rgba(255,214,130,0.95)';
      const L = z * [0.2, 0.26, 0.24][cls];
      c.fillRect(-L, -Math.max(0.6, z * 0.018 * (1 + cls * 0.5)), L, Math.max(1.2, z * 0.036 * (1 + cls * 0.5)));
      if (cls) ART.glow(c, 0, 0, z * 0.13, '255,190,100', 0.9);
    }
    c.restore();
  }
}

/* ================================================================== 조작 */

const at = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / cell, y: (e.clientY - r.top) / cell };
};
const canPlay = () => sim && mi >= 0 && sim.s.ps[mi].alive && !sim.s.ended;
/** 지금 고른 자리. 따로 고르지 않았으면 첫 빈자리 (없으면 null) */
function slotNow() {
  if (slot !== null) return slot;
  const i = slotOrder.find((j) => !sim.s.ps[mi].b[j]);
  return i === undefined ? null : i;
}

/** 행동 보내기. 여기서 먼저 확인해 안 되는 건 바로 알려 준다 (최종 판정은 서버) */
function act(op, a = 0, b = 0) {
  if (!canPlay()) return false;
  const err = sim.check(mi, op, a, b);
  if (err) {
    toast(err);
    return false;
  }
  emit('act', { a: [op, a, b] });
  return true;
}

// 빠르게 여러 번 누르면 줄을 세워 차례로 내보낸다
const queue = [];
let lastSend = 0;
function send(k) {
  if (!canPlay()) return;
  if (sim.s.ps[mi].money < SIM.unitCost(k, sim.s.ps[mi].up[k < 3 ? 0 : 1])) return toast('돈이 부족합니다.');
  if (queue.length < 5) queue.push(k);
  pump(performance.now());
}
function pump(now) {
  if (!queue.length || now - lastSend < 520) return;
  if (!canPlay()) return void (queue.length = 0);
  const k = queue.shift();
  const err = sim.check(mi, 'n', k, target);
  if (err && /준비/.test(err)) return void queue.unshift(k);
  lastSend = now;
  if (!act('n', k, target)) queue.length = 0;
}
const STRIKE_TIP = '포격할 곳을 누르세요 — 적 부대가 몰린 곳이 좋습니다';
/** 포격 고르기를 끝낸다 (쐈거나 그만뒀을 때). 안내도 함께 지운다 */
function endStrike() {
  striking = false;
  if ($('#notice').textContent === STRIKE_TIP) {
    noticeUntil = 0;
    notice('');
  }
}
function toggleStrike() {
  if (!canPlay()) return;
  const left = (sim.s.ps[mi].strike - sim.s.tick) / TPS;
  if (left > 0) return toast(`포격 준비 중입니다. (${Math.ceil(left)}초)`);
  if (striking) endStrike();
  else {
    striking = true;
    notice(STRIKE_TIP, 'warn', 6);
  }
  renderPanels();
}

canvas.addEventListener('pointermove', (e) => (hover = e.pointerType === 'mouse' ? at(e) : null));
canvas.addEventListener('pointerleave', () => (hover = null));
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  endStrike();
  renderPanels();
});
canvas.addEventListener('click', (e) => {
  if (!canPlay()) return;
  const q = at(e);
  if (striking) {
    if (act('x', Math.round(q.x * 10), Math.round(q.y * 10))) endStrike();
    return renderPanels();
  }
  // 가장 가까운 것: 내 시설 자리 또는 상대 기지
  let best = null;
  const near = (x, y, r, fn) => {
    const d = Math.hypot(q.x - x, q.y - y) / r;
    if (d < 1 && (!best || d < best.d)) best = { d, fn };
  };
  sim.map.bases.forEach((b, i) => {
    if (i === mi) b.slots.forEach(([x, y], j) => near(x, y, 0.85, () => (slot = j)));
    else if (sim.s.ps[i].alive) {
      near(b.x, b.y, 1.9, () => (target = i));
      b.slots.forEach(([x, y]) => near(x, y, 0.8, () => (target = i)));
    }
  });
  if (best) best.fn();
  renderPanels();
});

window.addEventListener('keydown', (e) => {
  if (!canPlay() || /INPUT|TEXTAREA/.test(document.activeElement.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  const n = Number(e.key);
  if (e.key >= '1' && e.key <= '6') send(n - 1);
  else if (e.key === '7' || e.key === '8') act('u', n - 7);
  else if (e.key === '9') act('e');
  else if (e.key === '0') toggleStrike();
  else if (e.key === 'Escape') {
    endStrike();
    slot = null;
    renderPanels();
  }
});

/* ================================================================== 패널 */

function render() {
  const phase = S ? S.phase : null;
  const inGame = joined && S && phase !== 'lobby' && sim;
  $('#screen-join').classList.toggle('hidden', !!joined);
  $('#backdrop').classList.toggle('hidden', !!inGame);
  $('#screen-lobby').classList.toggle('hidden', !joined || !S || phase !== 'lobby');
  $('#screen-game').classList.toggle('hidden', !inGame);
  if (!joined || !S) return;
  if (phase === 'lobby') renderLobby();
  else if (inGame) {
    renderChat();
    renderPanels();
  }
}

/* ------------------------------------------------------------------ 대기실 */

const SETTING_LABELS = { time: '제한 시간', level: '컴퓨터' };
const LEVELS = ['쉬움', '보통', '어려움'];
const settingText = (key, v) => (key === 'time' ? `${v}분` : LEVELS[v]);

function renderLobby() {
  $('#lobby-room-code').textContent = '#' + S.roomId;
  const list = $('#lobby-players');
  list.innerHTML = '';
  for (const p of S.roomPlayers) {
    const li = el('li', p.connected ? '' : 'off', (p.isBot ? '{bot} ' : '') + p.name + (p.id === S.hostId ? ' {lead}' : ''));
    if (p.id === ME) li.classList.add('me');
    list.appendChild(li);
  }
  for (let i = S.roomPlayers.length; i < S.maxPlayers; i++) list.appendChild(el('li', 'empty', '빈 자리'));

  const isHost = ME === S.hostId;
  const wrap = $('#lobby-settings');
  wrap.innerHTML = '';
  for (const [key, choices] of Object.entries(S.settingChoices)) {
    const row = el('div', 'setting-row');
    row.appendChild(el('span', 'setting-label', SETTING_LABELS[key] || key));
    const group = el('div', 'setting-choices');
    for (const c of choices) {
      const btn = el('button', 'chip' + (S.settings[key] === c ? ' on' : ''), settingText(key, c));
      btn.disabled = !isHost;
      btn.addEventListener('click', () => emit('updateSettings', { [key]: c }));
      group.appendChild(btn);
    }
    row.appendChild(group);
    wrap.appendChild(row);
  }
  $('#lobby-add-bot').disabled = !isHost;
  $('#lobby-remove-bot').disabled = !isHost;
  $('#lobby-start').disabled = !isHost;
  $('#lobby-hint').textContent = isHost ? `${S.minPlayers}~${S.maxPlayers}명. 혼자 시작하면 컴퓨터 하나가 상대로 들어옵니다. 처음이면 "쉬움"을 권합니다.` : '방장이 시작하기를 기다리는 중...';
}
$('#lobby-add-bot').addEventListener('click', () => emit('addBot'));
$('#lobby-remove-bot').addEventListener('click', () => emit('removeBot'));
$('#lobby-start').addEventListener('click', () => emit('startGame'));
$('#lobby-leave').addEventListener('click', () => {
  emit('leaveRoom');
  joined = false;
  S = null;
  sim = null;
  render();
});

/* ------------------------------------------------------------------ 상단 */

function renderHud() {
  const s = sim.s;
  const p = mi >= 0 ? s.ps[mi] : null;
  put($('#hud-era b'), p ? SIM.ERAS[p.era - 1].name : '관전');
  put($('#hud-era span'), p ? SIM.ERAS[p.era - 1].year : '');
  const left = (s.end - s.tick) / TPS;
  const calm = left - SIM.FINAL_SEC;
  put($('#hud-time'), s.ended ? '끝' : s.final ? `총공세 ${mmss(left)}` : `총공세까지 ${mmss(calm)}`);
  $('#hud-time').classList.toggle('hot', s.final && !s.ended);
  $('#time-fill').style.width = `${s.ended ? 0 : Math.max(0, Math.min(100, s.final ? (left / SIM.FINAL_SEC) * 100 : (calm / (s.end / TPS - SIM.FINAL_SEC)) * 100))}%`;
  const inc = p ? Math.round(sim.incomeOf(p) * 10) / 10 : 0;
  const money = $('#hud-money');
  const text = p ? `{cash} ${fmt(p.money)}` : '';
  if (money.dataset.v !== text + inc) {
    money.dataset.v = text + inc;
    money.replaceChildren(rich(text));
    if (p) money.appendChild(el('small', '', ` +${inc}/초`));
  }
}
const sndBtn = $('#snd-btn');
put(sndBtn, SOUND.on ? '{snd}' : '{mute}');
sndBtn.addEventListener('click', () => put(sndBtn, SOUND.toggle() ? '{snd}' : '{mute}'));

/* ------------------------------------------------------------------ 명령 줄: 출격 6 · 강화 2 · 시대 · 포격 */

const cmd = $('#cmd');
function cmdButton(cls, title, onClick) {
  const b = el('button', cls);
  b.title = title;
  const pic = el('span', 'pic');
  const nm = el('span', 'nm');
  const price = el('span', 'price');
  b.append(pic, nm, price);
  b.addEventListener('click', onClick);
  cmd.appendChild(b);
  return { b, pic, nm, price };
}
const unitBtns = [];
const upBtns = [];
let eraBtn = null;
let strikeBtn = null;
for (const m of [0, 1]) {
  for (let i = 0; i < 3; i++) {
    const k = m * 3 + i;
    const q = cmdButton(m ? 'land' : 'sea', `${m ? '육지' : '바다'} ${SIM.CLS[i].name} — ${['튼튼하고 가까이서 세게 때린다', '적당히 멀리서 쏜다', '약하고 잘 빗나가지만 포대 밖에서 쏜다'][i]} (단축키 ${k + 1})`, () => send(k));
    q.b.appendChild(el('span', 'tag', ['근', '중', '원'][i]));
    unitBtns.push(q);
  }
  const up = cmdButton('up', `${m ? '육군' : '해군'}의 체력과 화력을 올린다 (단축키 ${7 + m})`, () => act('u', m));
  put(up.pic, '{up}');
  put(up.nm, m ? '육군 강화' : '해군 강화');
  upBtns.push(up);
  if (!m) {
    eraBtn = cmdButton('era', '다음 시대로 — 배·육군·본부가 바뀌고 수입이 는다 (단축키 9)', () => act('e'));
    put(eraBtn.pic, '{lead}');
  } else {
    strikeBtn = cmdButton('bomb', `누른 곳 둘레의 적 부대 체력을 크게 깎는다. 공짜, ${STRIKE.cd}초마다 (단축키 0)`, toggleStrike);
    put(strikeBtn.pic, '{strike}');
    put(strikeBtn.nm, '포격');
    strikeBtn.cool = el('div', 'cool');
    strikeBtn.b.appendChild(strikeBtn.cool);
  }
}
let cmdSig = '';
function renderCmd() {
  const s = sim.s;
  const p = s.ps[mi >= 0 ? mi : 0];
  const ok = canPlay();
  if (cmdSig !== p.era + p.color) {
    // 시대가 바뀌면 배와 육군 그림을 통째로 바꾼다
    cmdSig = p.era + p.color;
    unitBtns.forEach((q, k) => {
      q.pic.replaceChildren(ART.icon(k, 34, p.era, p.color));
      put(q.nm, unitName(k, p.era));
    });
  }
  const set = (q, price, cost, locked) => {
    put(q.price, price);
    q.b.disabled = !ok || !!locked;
    q.b.classList.toggle('poor', ok && !locked && p.money < cost);
  };
  unitBtns.forEach((q, k) => {
    const c = SIM.unitCost(k, p.up[k < 3 ? 0 : 1]);
    set(q, `{cash}${fmt(c)}`, c);
  });
  upBtns.forEach((q, m) => {
    const t = p.up[m];
    const top = t >= SIM.ERAS.length * SIM.STEPS;
    const wall = t >= p.era * SIM.STEPS;
    const c = SIM.upCost(t);
    set(q, top ? '최고' : wall ? '{lock}다음 시대' : `{cash}${fmt(c)}`, c, top || wall);
    q.b.dataset.lv = ((t - 1) % SIM.STEPS) + 1;
  });
  const next = SIM.ERAS[p.era];
  put(eraBtn.nm, next ? next.name : '최고 시대');
  set(eraBtn, next ? `{cash}${fmt(next.cost)}` : '-', next ? next.cost : 0, !next);
  eraBtn.b.classList.toggle('ready', ok && !!next && p.money >= next.cost);
  const left = Math.max(0, (p.strike - s.tick) / TPS);
  strikeBtn.b.disabled = !ok;
  strikeBtn.b.classList.toggle('on', striking);
  put(strikeBtn.price, left > 0 ? `${Math.ceil(left)}초` : '준비됨');
  strikeBtn.cool.style.height = `${Math.min(100, (left / STRIKE.cd) * 100)}%`;
}

/* ------------------------------------------------------------------ 상대 고르기 */

let foeSig = '';
let foeBoxes = [];
function renderFoes() {
  const s = sim.s;
  const sig = s.ps.map((p) => p.id).join() + mi;
  const wrap = $('#foes');
  if (sig !== foeSig) {
    foeSig = sig;
    wrap.innerHTML = '';
    const n = s.ps.length - (mi >= 0 ? 1 : 0);
    wrap.className = n === 1 ? 'one' : n > 2 ? 'many' : '';
    foeBoxes = s.ps.map((p, i) => {
      if (i === mi) return null;
      const box = el('button', 'foe-box');
      box.style.setProperty('--c', p.color);
      const who = el('div', 'who');
      const nm = el('span', 'nm', p.name.replace(/^컴퓨터 /, ''));
      const hp = el('span');
      who.append(nm, hp);
      const track = el('div', 'track');
      const fill = el('div');
      track.appendChild(fill);
      const info = el('div', 'info');
      const era = el('span', 'er');
      const guns = el('span');
      info.append(era, guns);
      box.append(who, track, info);
      box.addEventListener('click', () => {
        if (canPlay() && s.ps[i].alive) target = i;
        pan = i;
        renderPanels();
      });
      wrap.appendChild(box);
      return { box, hp, fill, era, guns };
    });
  }
  foeBoxes.forEach((f, i) => {
    if (!f) return;
    const p = s.ps[i];
    const r = Math.max(0, p.hq / SIM.hqHp(p.era));
    f.box.classList.toggle('target', canPlay() && i === target);
    f.box.classList.toggle('out', !p.alive);
    put(f.hp, p.alive ? `{life}${Math.max(1, Math.round(r * 100))}%` : '{dead} 탈락');
    f.fill.style.width = `${r * 100}%`;
    const n = (k) => p.b.filter((b) => b && b.k === k).length;
    put(f.era, p.alive ? `${SIM.ERAS[p.era - 1].name.replace(' 시대', '')} · ` : '');
    put(f.guns, p.alive ? `해안포${n('coast')} 포탑${n('tower')}` : `${mmss(p.diedAt / TPS)}에 무너짐`);
  });
}

/* ------------------------------------------------------------------ 내 기지 */

const baseCard = $('#base-card');
const slotBtns = [0, 1, 2, 3, 4, 5].map((n) => {
  const b = el('button', 'slot');
  const pic = el('span', 'pic');
  const track = el('div', 'track');
  const fill = el('div');
  track.appendChild(fill);
  b.append(pic, track);
  b.addEventListener('click', () => {
    slot = slotOrder[n];
    pan = mi;
    renderPanels();
  });
  $('#slots').appendChild(b);
  return { b, pic, track, fill, sig: null };
});
let actSig = '';
let actLive = null; // 돈이 모이면 버튼이 켜지도록 갱신할 함수
function renderBase() {
  const s = sim.s;
  const ok = canPlay();
  baseCard.classList.toggle('hidden', !ok);
  if (!ok) return;
  const p = s.ps[mi];
  if (building !== null && p.b[building]) {
    // 다 지어졌으면 다음 빈자리로 넘어가 이어서 지을 수 있게
    if (slot === building) slot = null;
    building = null;
  }
  const now = slotNow();
  put($('#base-title'), `내 기지 {life}${Math.max(1, Math.round((p.hq / SIM.hqHp(p.era)) * 100))}%`);
  put($('#base-sub'), `부대 ${s.us.filter((u) => u.o === mi).length}/${SIM.UNIT_CAP}`);
  slotBtns.forEach((q, n) => {
    const i = slotOrder[n];
    const b = p.b[i];
    const sig = b ? b.k + b.lv : '';
    if (q.sig !== sig) {
      q.sig = sig;
      q.pic.replaceChildren(b ? ART.icon(b.k, 38, b.lv) : rich('+'));
    }
    q.b.classList.toggle('empty', !b);
    q.b.classList.toggle('on', i === now);
    const r = b ? b.hp / SIM.buildHp(b.k, b.lv) : 1;
    q.track.classList.toggle('hidden', !b || r > 0.99);
    q.fill.style.width = `${r * 100}%`;
  });
  const b = now === null ? null : p.b[now];
  const sig = [now, b ? b.k + b.lv : '', p.era, p.b.filter((x) => x && x.k === 'factory').length].join('|');
  if (sig !== actSig) {
    actSig = sig;
    actLive = null;
    const box = $('#slot-acts');
    box.innerHTML = '';
    if (now === null) box.appendChild(el('p', 'dim', '자리가 다 찼습니다. 시설을 누르면 올리거나 팔 수 있습니다.'));
    else if (!b) {
      const btns = SIM.BUILDS.map((k, i) => {
        const c = sim.newCost(p, k);
        const btn = el('button', 'make');
        btn.append(ART.icon(k, 30), el('span', '', SIM.BUILD[k].name), el('span', 'price', `{cash}${c}`), el('span', 'gain', k === 'factory' ? `+${SIM.FACTORY[0]}/초` : SIM.BUILD[k].desc));
        btn.addEventListener('click', () => {
          if (act('b', now, i)) slot = building = now; // 지어질 때까지 같은 자리를 가리킨다
        });
        box.appendChild(btn);
        return [btn, c];
      });
      actLive = () => btns.forEach(([btn, c]) => btn.classList.toggle('poor', sim.s.ps[mi].money < c));
    } else {
      const max = b.lv >= SIM.ERAS.length;
      const wall = b.lv >= p.era;
      const more = (lv) => (b.k === 'factory' ? `+${SIM.FACTORY[lv - 1]}/초` : `화력 ${Math.round(((SIM.BUILD[b.k].dmg * SIM.BUILD[b.k].n * TPS) / SIM.BUILD[b.k].cd) * 1.5 ** (lv - 1))}/초`);
      const info = el('div', 'what');
      info.append(el('b', '', `${SIM.BUILD[b.k].name} Lv${b.lv}`), el('span', 'dim', more(b.lv)));
      if (!max) info.append(el('span', 'gain', `→ ${more(b.lv + 1)}`));
      const cost = max ? 0 : SIM.buildCost(b.k, b.lv + 1);
      const up = el('button', 'primary', max ? '최고 레벨' : wall ? '{lock}다음 시대에' : `{up}올리기 {cash}${fmt(cost)}`);
      up.addEventListener('click', () => act('l', now));
      // 확인창(confirm)은 앱 안 웹뷰에서 막히므로 두 번 누르기로 확인한다
      const sell = el('button', '', '판매');
      let armed = 0;
      sell.addEventListener('click', () => {
        if (armed) {
          clearTimeout(armed);
          act('s', now);
          return;
        }
        put(sell, `정말? {cash}${fmt(sim.refund(sim.s.ps[mi].b[now] || b))}`);
        sell.classList.add('danger');
        armed = setTimeout(() => {
          armed = 0;
          put(sell, '판매');
          sell.classList.remove('danger');
        }, 2500);
      });
      box.append(info, up, sell);
      actLive = () => (up.disabled = max || wall || sim.s.ps[mi].money < cost);
    }
  }
  if (actLive) actLive();
}

/* ------------------------------------------------------------------ 채팅 */

let chatSig = '';
function renderChat() {
  const list = $('#chat-list');
  const all = Object.values(S.chat || {}).sort((a, b) => a.id - b.id).slice(-40);
  const sig = all.map((e) => e.id).join();
  if (sig === chatSig) return;
  chatSig = sig;
  list.innerHTML = '';
  for (const e of all) {
    const sys = e.name === '알림';
    const line = el('div', sys ? 'sys' : '');
    if (!sys) line.appendChild(el('span', 'name', e.name));
    line.append(e.text);
    list.appendChild(line);
  }
  list.scrollTop = list.scrollHeight;
}
$('#chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text) return;
  emit('chat', { text });
  input.value = '';
});

/* ------------------------------------------------------------------ 결과 */

function renderResult() {
  const s = sim.s;
  const show = s.ended && !resultClosed;
  const overlay = $('#result-overlay');
  const was = !overlay.classList.contains('hidden');
  overlay.classList.toggle('hidden', !show);
  if (show && !was) {
    const r = s.ranking;
    const place = r.findIndex((x) => x.i === mi);
    $('#result-title').textContent = place === 0 ? '승리' : `${r[0].name} 승리`;
    const list = $('#result-list');
    list.innerHTML = '';
    for (const x of r) list.appendChild(el('li', x.i === mi ? 'me' : '', `${x.name} — ${x.alive ? `본부 ${x.hq}%, 점수 ${x.score}` : `${mmss(x.diedAt / TPS)}에 탈락`}, ${SIM.ERAS[x.era - 1].name}`));
    const aw = $('#result-awards');
    aw.innerHTML = '';
    for (const [key, icon, title, text] of [['dealt', '{strike}', '파괴왕', (v) => `본부 피해 ${Math.round(v * 100)}%`], ['kill', '{dead}', '격파왕', (v) => `${v}대 격파`], ['sent', '{send}', '물량왕', (v) => `${v}대 출격`], ['broke', '{up}', '철거왕', (v) => `시설 ${v}개 파괴`]]) {
      const best = [...r].sort((a, b) => b.st[key] - a.st[key])[0];
      if (best.st[key] < 0.01) continue;
      const li = el('li', '', `${icon} `);
      li.appendChild(el('b', '', title));
      li.append(` ${best.name} (${text(best.st[key])})`);
      aw.appendChild(li);
    }
  }
  if (show) {
    const isHost = ME === S.hostId;
    $('#result-restart').disabled = !isHost;
    put($('#result-hint'), isHost ? '다시 하기를 누르면 대기실로 돌아갑니다.' : '방장이 다시 시작하기를 기다리는 중...');
  }
}
$('#result-restart').addEventListener('click', () => emit('restart'));
$('#result-close').addEventListener('click', () => {
  resultClosed = true;
  renderPanels();
  // 닫은 뒤에도 돌아갈 길이 있게
  notice('판을 구경하는 중 — 여기를 누르면 결과로 돌아갑니다', 'warn', 1e6);
});
$('#notice').addEventListener('click', () => {
  if (sim && sim.s.ended) resultClosed = false;
});

function renderPanels() {
  if (!sim) return;
  renderHud();
  renderCmd();
  renderFoes();
  renderBase();
  renderResult();
}

/* ================================================================== 화면 루프 */

let lastPanels = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!sim || !S || S.phase === 'lobby' || !joined) return;
  const alpha = advance();
  drawBoard(alpha, now);
  pump(now);
  if (now - lastPanels > 150) {
    lastPanels = now;
    renderPanels();
    if (noticeUntil && now > noticeUntil) {
      noticeUntil = 0;
      const n = $('#notice');
      n.textContent = '';
      n.className = '';
    }
  }
}
requestAnimationFrame(frame);
