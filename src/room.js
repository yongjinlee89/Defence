'use strict';

const { Sim, TPS } = require('../public/sim');
const { think: botThink, persona } = require('./bot');

const MIN_PLAYERS = 1; // 혼자 시작하면 컴퓨터가 하나 들어온다
const MAX_PLAYERS = 6;

const BOT_NAMES = ['알파', '베타', '감마', '델타', '엡실론'];

const TICK_MS = 1000 / TPS;
// 행동은 몇 틱 뒤로 예약해서 뿌린다 — 모든 브라우저가 그 틱에 닿기 전에 받아 똑같은 순간에 실행하도록 (0.2초)
const ACT_DELAY = 4;
// 2초마다 "지금 몇 틱, 검산값 얼마" 를 보낸다. 시계를 맞추고, 어긋난 브라우저를 찾아낸다
const BEAT_EVERY = 40;
// 난이도별 컴퓨터의 판단 간격(틱)과 수입 배수. 손 빠르기만으로는 처음 하는 사람이 쉬움도 못 이겼다
const BOT_THINK = [70, 34, 18];
const BOT_RATE = [0.55, 0.75, 1];

const DEFAULT_SETTINGS = {
  time: 12, // 제한 시간(분)
  level: 1, // 컴퓨터 실력: 0 쉬움 / 1 보통 / 2 어려움
};

const SETTING_CHOICES = {
  time: [8, 12, 16],
  level: [0, 1, 2],
};

/**
 * 방 하나. 대기실 상태와 실시간 게임 루프를 관리한다.
 * 게임 안의 일은 state() 에 싣지 않는다 — 브라우저가 sim.js 로 똑같이 계산하므로 행동(onAct)과 박자(onBeat)만 보낸다.
 * phase: 'lobby' | 'playing' | 'ended'
 */
class Room {
  constructor(id, { onChange, onAct, onBeat } = {}) {
    this.id = id;
    this.onChange = onChange || (() => {});
    this.onAct = onAct || (() => {});
    this.onBeat = onBeat || (() => {});
    this.phase = 'lobby';
    this.settings = { ...DEFAULT_SETTINGS };
    this.players = [];
    this.hostId = null;
    this.sim = null;
    this.chat = [];
    this._chatSeq = 0;
    this.updatedAt = Date.now();
    this._loop = null;
    this._t0 = 0; // 게임을 시작한 시각 (틱을 실제 시간에 맞춘다)
    this._done = 0; // 그 뒤로 돌린 틱 수
    this._bots = [];
    // 서버가 diff 브로드캐스트에 쓰는 "마지막으로 보낸 스냅샷" (server.js 가 관리)
    this._snap = null;
    this._seq = 0;
  }

  touch() {
    this.updatedAt = Date.now();
  }

  player(id) {
    return this.players.find((p) => p.id === id) || null;
  }

  /** 봇만 남은 방은 빈 방으로 본다 (그렇지 않으면 영원히 정리되지 않는다) */
  isEmpty() {
    return !this.players.some((p) => p.connected && !p.isBot);
  }

  reassignHost() {
    const next = this.players.find((p) => !p.isBot) || null;
    this.hostId = next ? next.id : null;
  }

  /* ---------------------------------------------------------------- 입장/퇴장 */

  join(playerId, name, socketId) {
    this.touch();
    const existing = this.player(playerId);
    if (existing) {
      existing.socketId = socketId;
      existing.connected = true;
      existing.name = name || existing.name;
      this.pushLog(`${existing.name} 님이 다시 접속했습니다.`);
      return { ok: true };
    }
    if (this.phase !== 'lobby') return { ok: false, error: '이미 게임이 진행 중인 방입니다.' };
    if (this.players.length >= MAX_PLAYERS) return { ok: false, error: `최대 ${MAX_PLAYERS}명까지 입장할 수 있습니다.` };
    if (this.players.some((p) => p.name === name)) return { ok: false, error: '같은 이름이 이미 방에 있습니다.' };
    this.players.push({ id: playerId, name, socketId, connected: true });
    if (!this.hostId) this.hostId = playerId;
    this.pushLog(`${name} 님이 입장했습니다.`);
    return { ok: true };
  }

  leave(playerId) {
    this.touch();
    const p = this.player(playerId);
    if (!p) return { ok: true };
    if (this.phase === 'lobby') {
      this.players = this.players.filter((x) => x.id !== playerId);
      this.pushLog(`${p.name} 님이 나갔습니다.`);
      if (this.hostId === playerId) this.reassignHost();
    } else {
      p.connected = false;
      p.socketId = null;
      this.pushLog(`${p.name} 님이 자리를 비웠습니다.`);
    }
    return { ok: true };
  }

  disconnect(socketId) {
    if (!socketId) return;
    const p = this.players.find((x) => x.socketId === socketId);
    if (!p) return;
    this.touch();
    p.socketId = null;
    p.connected = false;
    if (this.phase === 'lobby') {
      this.players = this.players.filter((x) => x.id !== p.id);
      if (this.hostId === p.id) this.reassignHost();
      this.pushLog(`${p.name} 님이 나갔습니다.`);
    } else {
      this.pushLog(`${p.name} 님의 연결이 끊겼습니다.`);
    }
  }

  /* ---------------------------------------------------------------- 컴퓨터 */

  addBot(playerId) {
    if (this.phase !== 'lobby') return { ok: false, error: '게임 중에는 추가할 수 없습니다.' };
    if (playerId !== this.hostId) return { ok: false, error: '방장만 컴퓨터를 추가할 수 있습니다.' };
    if (this.players.length >= MAX_PLAYERS) return { ok: false, error: `최대 ${MAX_PLAYERS}명까지 참가할 수 있습니다.` };
    const used = new Set(this.players.map((p) => p.name));
    const label = BOT_NAMES.map((n) => '컴퓨터 ' + n).find((n) => !used.has(n));
    if (!label) return { ok: false, error: '더 추가할 수 없습니다.' };
    this.players.push({ id: 'bot_' + Math.random().toString(36).slice(2, 10), name: label, socketId: null, connected: true, isBot: true });
    this.pushLog(`${label} 님이 참가했습니다.`);
    this.touch();
    return { ok: true };
  }

  removeBot(playerId) {
    if (this.phase !== 'lobby') return { ok: false, error: '게임 중에는 뺄 수 없습니다.' };
    if (playerId !== this.hostId) return { ok: false, error: '방장만 컴퓨터를 뺄 수 있습니다.' };
    for (let i = this.players.length - 1; i >= 0; i--) {
      if (this.players[i].isBot) {
        const [removed] = this.players.splice(i, 1);
        this.pushLog(`${removed.name} 님이 나갔습니다.`);
        this.touch();
        return { ok: true };
      }
    }
    return { ok: false, error: '뺄 컴퓨터가 없습니다.' };
  }

  /* ---------------------------------------------------------------- 설정/시작 */

  updateSettings(playerId, patch) {
    if (this.phase !== 'lobby') return { ok: false, error: '게임 중에는 설정을 바꿀 수 없습니다.' };
    if (playerId !== this.hostId) return { ok: false, error: '방장만 설정을 바꿀 수 있습니다.' };
    for (const [key, choices] of Object.entries(SETTING_CHOICES)) {
      if (patch[key] !== undefined) {
        const v = Number(patch[key]);
        if (!choices.includes(v)) return { ok: false, error: '잘못된 설정 값입니다.' };
        this.settings[key] = v;
      }
    }
    this.touch();
    return { ok: true };
  }

  start(playerId) {
    if (this.phase !== 'lobby') return { ok: false, error: '이미 시작했습니다.' };
    if (playerId !== this.hostId) return { ok: false, error: '방장만 시작할 수 있습니다.' };
    const connected = this.players.filter((p) => p.connected);
    if (connected.length < MIN_PLAYERS) return { ok: false, error: `최소 ${MIN_PLAYERS}명이 필요합니다.` };
    // 상대가 있어야 하는 게임이라, 혼자면 컴퓨터 하나를 넣어 준다
    if (connected.length === 1) {
      this.addBot(playerId);
      connected.push(this.players[this.players.length - 1]);
    }
    this.phase = 'playing';
    this.sim = Sim.create(
      connected.map((p) => ({ id: p.id, name: p.name, rate: p.isBot ? BOT_RATE[this.settings.level] : 1 })),
      { ...this.settings, seed: (Math.random() * 0xffffffff) >>> 0 }
    );
    this._bots = connected.map((p, i) => (p.isBot ? { i, mem: persona(Math.random) } : null)).filter(Boolean);
    this.startLoop();
    this.touch();
    return { ok: true };
  }

  resetToLobby() {
    this.stopLoop();
    this.phase = 'lobby';
    this.sim = null;
    this.players = this.players.filter((p) => p.connected || p.isBot);
    if (!this.player(this.hostId)) this.reassignHost();
    this.touch();
  }

  restart(playerId) {
    if (this.phase === 'lobby') return { ok: true };
    if (this.phase !== 'ended') return { ok: false, error: '게임이 아직 진행 중입니다.' };
    if (playerId !== this.hostId) return { ok: false, error: '방장만 다시 시작할 수 있습니다.' };
    this.resetToLobby();
    this.pushLog('대기실로 돌아왔습니다. 설정을 바꾸고 다시 시작하세요.');
    return { ok: true };
  }

  /* ---------------------------------------------------------------- 실시간 루프 */

  startLoop() {
    this.stopLoop();
    this._t0 = Date.now();
    this._done = 0;
    this._loop = setInterval(() => this.catchUp(), TICK_MS);
  }

  stopLoop() {
    if (this._loop) {
      clearInterval(this._loop);
      this._loop = null;
    }
  }

  clearAutoTimer() {
    this.stopLoop();
  }

  /** 타이머가 늦게 불려도(윈도우는 15ms 단위) 실제 시간만큼 틱을 돌린다 */
  catchUp() {
    let n = Math.floor((Date.now() - this._t0) / TICK_MS) - this._done;
    if (n > 2 * TPS) {
      // 서버가 잠들었다 깬 경우 — 밀린 시간을 한꺼번에 돌리지 않고 버린다
      this._t0 += (n - 2 * TPS) * TICK_MS;
      n = 2 * TPS;
    }
    this._done += n;
    this.advance(n);
  }

  advance(n) {
    const sim = this.sim;
    for (let k = 0; k < n && this.phase === 'playing'; k++) {
      sim.step();
      const t = sim.s.tick;
      if (sim.s.ended) {
        this.phase = 'ended';
        this.stopLoop();
        this.touch();
        this.onBeat(this, { t, h: sim.checksum() });
        this.onChange(this);
        return;
      }
      if (t % BEAT_EVERY === 0) this.onBeat(this, { t, h: sim.checksum() });
      const every = BOT_THINK[sim.s.level];
      for (const b of this._bots) {
        if ((t + b.i * 7) % every) continue;
        try {
          const a = botThink(sim, b.i, b.mem);
          if (a) this.act(b.i, a);
        } catch (err) {
          console.error('[bot] 판단 중 오류', err);
        }
      }
    }
  }

  /** 행동을 예약하고 모두에게 알린다. 지금 안 되는 행동이면 보내지 않고 이유를 돌려준다 */
  act(pi, [op, a, b]) {
    const err = this.sim.check(pi, op, a, b);
    if (err) return { ok: false, error: err };
    const x = [this.sim.s.tick + ACT_DELAY, pi, op, a, b || 0];
    this.sim.s.pend.push(x);
    this.onAct(this, x);
    return { ok: true };
  }

  playerAct(playerId, a) {
    if (this.phase !== 'playing' || !this.sim) return { ok: false, error: '게임 중이 아닙니다.' };
    const pi = this.sim.s.ps.findIndex((p) => p.id === playerId);
    if (pi < 0) return { ok: false, error: '게임 참가자가 아닙니다.' };
    // 모두에게 그대로 퍼지는 값이므로 모양을 엄격하게 본다
    if (!Array.isArray(a) || typeof a[0] !== 'string' || !Number.isInteger(a[1]) || !Number.isInteger(a[2] || 0)) return { ok: false, error: '알 수 없는 행동입니다.' };
    this.touch();
    return this.act(pi, a);
  }

  /* ---------------------------------------------------------------- 로그/상태 */

  pushLog(text) {
    this.pushChat('알림', text);
  }

  pushChat(name, text) {
    this.chat.push({ id: ++this._chatSeq, t: Date.now(), name, text });
    if (this.chat.length > 100) this.chat.shift();
  }

  /** 방 전체에 뿌릴 완전한 상태. 숨은 정보가 없으므로 한 번만 만들어 모두에게 같은 것을 보낸다. */
  state() {
    return {
      roomId: this.id,
      phase: this.phase,
      hostId: this.hostId,
      settings: this.settings,
      settingChoices: SETTING_CHOICES,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      roomPlayers: this.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected, isBot: !!p.isBot })),
      // 배열이 아니라 id 키 객체 — 창이 밀릴 때 전체 재전송을 막는다
      chat: Object.fromEntries(this.chat.slice(-60).map((e) => [e.id, e])),
    };
  }
}

module.exports = { Room, BOT_THINK, BOT_RATE, MIN_PLAYERS, MAX_PLAYERS, DEFAULT_SETTINGS, SETTING_CHOICES, BEAT_EVERY, ACT_DELAY };
