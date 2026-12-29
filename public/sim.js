'use strict';

/**
 * 디펜스 — 바다와 육지로 싸우는 기지 공방전의 규칙 엔진. 서버와 브라우저가 이 파일을 똑같이 돌린다.
 *
 * 유닛 위치를 매번 보내면 트래픽이 감당이 안 되므로, 서버는 "누가 몇 번째 틱에 무엇을 했다" 만 보내고
 * 양쪽이 같은 계산을 한다. 그래서 여기서는 결과가 기기마다 달라질 수 있는 것을 쓰면 안 된다:
 *   - Math.random / Date 금지 (난수는 상태 안의 r 로만)
 *   - Math.pow·sin·cos·atan2 금지 (브라우저마다 끝자리가 다를 수 있다). 사칙연산과 Math.sqrt·floor·round·imul 만 쓴다
 * 상태 s 는 통째로 JSON 이 되는 평범한 객체다 — 중간 입장·어긋남 복구는 s 를 그대로 보내면 끝난다.
 *
 * 규칙: 가운데는 바다, 둘레는 육지. 기지는 해안에 있다. 배는 바닷길로, 육군은 해안 도로로 고른 상대의 기지까지
 * 스스로 가면서 마주치는 적과 싸운다(조종 없음). 돈으로 유닛을 보내고, 기지에 공장·방어 시설을 짓고,
 * 해군·육군을 강화하고, 시대를 발전시킨다. 본부가 부서지면 탈락, 마지막까지 남으면 승리.
 */
(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make();
  else root.SIM = make();
})(typeof self !== 'undefined' ? self : this, () => {
  /* ================================================================ 상수 */

  const TPS = 20; // 초당 틱
  const W = 32; // 세계 크기 — 컴퓨터 화면에 꽉 차는 가로로 긴 모양. 휴대폰은 옆으로 밀어 본다
  const H = 20;
  const START_MONEY = 260;
  const FINAL_SEC = 120; // 마지막 이만큼은 총공세 — 기지가 받는 피해가 크게 는다
  const UNIT_CAP = 22; // 한 사람이 동시에 보낼 수 있는 유닛
  const SEND_CD = 0.25; // 초 — 한꺼번에 겹쳐 나오지 않을 만큼만
  const SLOTS = 6;
  const REFUND = 0.6;
  const COLORS = ['#3f8ae0', '#d8483a', '#5aa845', '#e0a22c', '#9a62d0', '#2fb3b8'];

  const ERAS = [
    { name: '범선 시대', year: '1600년대', income: 8, cost: 0 },
    { name: '증기 시대', year: '1860년대', income: 15, cost: 340 },
    { name: '거함 시대', year: '1910년대', income: 26, cost: 680 },
    { name: '세계대전', year: '1940년대', income: 43, cost: 1250 },
    { name: '현대', year: '2020년대', income: 68, cost: 2200 },
  ];
  const STEPS = 3; // 한 시대 안에서 강화할 수 있는 단계
  const GROW = 1.13; // 강화 한 단계마다 체력·화력
  const COST_GROW = 1.1; // 강화 한 단계마다 유닛 값

  // 근·중·원거리. 바다와 육지가 같은 짜임이라 한 번 익히면 둘 다 안다. 원거리는 약하고 잘 빗나가는 대신 멀리서 쏜다
  const CLS = [
    { name: '근거리', cost: 45, hp: 176, dmg: 9.5, n: 2, cd: 24, range: 1.8, shell: 0.6, spread: 0.05, speed: 1.12 },
    { name: '중거리', cost: 50, hp: 135, dmg: 11.5, n: 2, cd: 36, range: 3.4, shell: 0.5, spread: 0.12, speed: 1 },
    { name: '원거리', cost: 50, hp: 112, dmg: 15, n: 2, cd: 58, range: 5.9, shell: 0.36, spread: 0.2, speed: 0.92 },
  ];
  // 유닛 6종: 0~2 바다, 3~5 육지. 시대별 이름
  const NAMES = [
    ['갤리선', '철갑함', '어뢰정', '구축함', '스텔스함'],
    ['프리깃', '증기선', '순양함', '중순양함', '이지스함'],
    ['박격포함', '포함', '드레드노트', '전함', '미사일함'],
    ['창병', '총검병', '돌격병', '기관단총병', '장갑차'],
    ['머스킷병', '개틀링', '마크 전차', '중전차', '주력 전차'],
    ['야포', '강선포', '곡사포', '로켓포', '다연장 로켓'],
  ];
  const SPEED = [1.15, 1.4]; // 바다, 육지 (초당)
  const HIT = [0.5, 0.42]; // 맞는 크기

  // 기지 시설. 시대가 오르면 그 시대까지 올릴 수 있다
  const BUILD = {
    factory: { name: '공장', cost: 120, more: 60, hp: 260, desc: '돈을 번다' },
    coast: { name: '해안포', cost: 100, hp: 420, dmg: 16, n: 2, cd: 44, range: 5, shell: 0.5, spread: 0.08, m: 0, desc: '배만 쏜다' },
    tower: { name: '포탑', cost: 100, hp: 420, dmg: 16, n: 2, cd: 44, range: 5, shell: 0.5, spread: 0.08, m: 1, desc: '육군만 쏜다' },
  };
  const BUILDS = Object.keys(BUILD);
  const FACTORY = [1.9, 4.3, 9.4, 19, 37]; // 레벨별 초당 수입
  const BUILD_UP = 2.15; // 올리는 값: 레벨마다 이만큼 비싸진다
  const BUILD_GROW = 1.5; // 레벨마다 체력·화력

  const SIEGE = [0.36, 0.85, 1.7]; // 기지가 받는 피해 배수: 시작, 총공세 직전(시간에 따라 서서히), 총공세 — 초반엔 버티고 뒤로 갈수록 결판이 난다
  const HQ = { hp: 4200, grow: 1.45, r: 1, dmg: 12, cd: 40, range: 3.6, shell: 0.5, spread: 0.08 };
  const STRIKE = { cd: 40, radius: 1.5, part: 0.45 }; // 포격 지원: 공짜, 범위 안 적 유닛의 체력을 이만큼

  const pow = (g, n) => {
    let v = 1;
    for (let i = 0; i < n; i++) v *= g;
    return v;
  };
  const round5 = (v) => Math.round(v / 5) * 5;
  const eraOf = (t) => Math.floor((t - 1) / STEPS) + 1; // 강화 단계 → 시대 (1~5)
  const unitCost = (k, t) => round5(CLS[k % 3].cost * pow(COST_GROW, t - 1));
  const upCost = (t) => round5(80 * pow(1.25, t - 1)); // t → t+1
  const buildCost = (k, lv) => round5(BUILD[k].cost * pow(BUILD_UP, lv - 1)); // lv 로 만드는 값
  const buildHp = (k, lv) => Math.round(BUILD[k].hp * pow(BUILD_GROW, lv - 1));
  const newBuild = (k, sp) => ({ k, lv: 1, hp: buildHp(k, 1), cd: 0, sp, hit: -9999 });
  const hqHp = (era) => Math.round(HQ.hp * pow(HQ.grow, era - 1));
  /** 유닛 능력치 (강화 단계 t) */
  function statOf(k, t) {
    const c = CLS[k % 3];
    const g = pow(GROW, t - 1);
    return { hp: Math.round(c.hp * g), dmg: c.dmg * g, dps: (c.dmg * g * c.n * TPS) / c.cd, range: c.range };
  }

  /* ================================================================ 지도 */

  // 원을 240 등분한 표 — 삼각함수 대신 곱셈만으로 돌려 만든다 (어느 기기에서나 끝자리까지 같다)
  const CIRCLE = [];
  {
    let c = 1;
    let s = 0;
    for (let i = 0; i < 240; i++) {
      CIRCLE.push([c, s]);
      const n = c * 0.9996573249755573 - s * 0.026176948307873153;
      s = s * 0.9996573249755573 + c * 0.026176948307873153;
      c = n;
    }
  }
  const SEA = [12.75, 6.9]; // 바다 타원의 반지름
  const ROAD = [14.6, 8.7]; // 본부와 도로가 놓인 타원
  const ring = (i, r) => {
    const [c, s] = CIRCLE[((i % 240) + 240) % 240];
    return [W / 2 + c * r[0], H / 2 + s * r[1]];
  };
  // 인원별 기지 자리 (0 = 오른쪽, 60 = 아래, 120 = 왼쪽, 180 = 위)
  // 타원이라 각도를 똑같이 나누면 이웃 거리가 들쭉날쭉하다. 도로 길이가 서로 같아지는 자리를 재서 적었다
  const SEATS = { 2: [120, 0], 3: [60, 145, 215], 4: [86, 155, 206, 35], 5: [60, 105, 160, 200, 16], 6: [120, 164, 197, 0, 44, 77] };

  const layouts = {};
  /** 인원별 기지·시설·항구 위치 */
  function layoutOf(n) {
    n = Math.max(2, n);
    if (layouts[n]) return layouts[n];
    const seats = SEATS[n];
    const bases = seats.map((a) => {
      const [x, y] = ring(a, ROAD);
      const slots = [];
      // 해안을 따라 여섯 자리. 타원이라 같은 각도라도 간격이 달라 실제 거리를 재며 벌린다
      const R = [(SEA[0] + ROAD[0]) / 2 - 0.12, (SEA[1] + ROAD[1]) / 2 - 0.12];
      for (const side of [-1, 1]) {
        let [px, py] = ring(a, R);
        let far = 0;
        let want = 0.98; // 가운데는 본부와 부두 자리로 비워 둔다
        for (let i = 1; i < 60 && want < 3; i++) {
          const [qx, qy] = ring(a + side * i, R);
          far += Math.sqrt((qx - px) * (qx - px) + (qy - py) * (qy - py));
          px = qx;
          py = qy;
          if (far >= want) {
            slots.push([qx, qy]);
            want += 0.92;
          }
        }
      }
      return { a, x, y, port: ring(a, [SEA[0] - 0.7, SEA[1] - 0.7]), slots };
    });
    return (layouts[n] = { n, bases, paths: {} });
  }

  function makePath(pts) {
    const seg = [];
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i][0] - pts[i - 1][0];
      const dy = pts[i][1] - pts[i - 1][1];
      const l = Math.sqrt(dx * dx + dy * dy);
      if (l < 1e-9) continue;
      seg.push({ x: pts[i - 1][0], y: pts[i - 1][1], dx: dx / l, dy: dy / l, d: len, l });
      len += l;
    }
    return { pts, seg, len };
  }
  /** 기지 i 에서 j 로 가는 길. m: 0 바다(곧장), 1 육지(해안 도로의 짧은 쪽, 같으면 위쪽) */
  function pathOf(L, i, j, m) {
    const key = i + '>' + j + ':' + m;
    if (L.paths[key]) return L.paths[key];
    const A = L.bases[i];
    const B = L.bases[j];
    let pts;
    if (m === 0) pts = [A.port, B.port];
    else {
      const cw = (((B.a - A.a) % 240) + 240) % 240; // 각이 커지는 쪽으로 몇 칸
      let dir = cw < 120 ? 1 : -1;
      if (cw === 120) dir = ring(A.a + 60, ROAD)[1] < H / 2 ? 1 : -1;
      const steps = dir > 0 ? cw : 240 - cw;
      pts = [];
      for (let k = 0; k < steps; k += 3) pts.push(ring(A.a + dir * k, ROAD));
      pts.push([B.x, B.y]);
    }
    return (L.paths[key] = makePath(pts));
  }
  function posAt(path, d) {
    let lo = 0;
    let hi = path.seg.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (path.seg[mid].d <= d) lo = mid;
      else hi = mid - 1;
    }
    const q = path.seg[lo];
    const t = Math.max(0, Math.min(q.l, d - q.d));
    return { x: q.x + q.dx * t, y: q.y + q.dy * t, dx: q.dx, dy: q.dy };
  }

  /* ================================================================ 시뮬레이션 */

  class Sim {
    /** 새 판. players: [{id, name, rate: 수입 배수(쉬운 컴퓨터는 1보다 작다)}], settings: {time(분), level, seed} */
    static create(players, settings = {}) {
      return new Sim({
        tick: 0,
        end: (settings.time || 12) * 60 * TPS,
        level: settings.level === undefined ? 1 : settings.level,
        r: (settings.seed | 0) || 1,
        look: (settings.seed >>> 0) % 3, // 땅 모습 (초원·사막·설원) — 보기만 다르다
        final: false,
        ended: false,
        ranking: null,
        seq: 0,
        pend: [], // 예약된 행동 [틱, 플레이어 번호, 종류, 값, 값]
        us: [], // 유닛 {id, o: 주인, g: 목표, k: 종류 0~5, t: 강화 단계, hp, mx, d: 간 거리, off: 옆으로 비킨 정도, v, x, y, cd, tg, w}
        sh: [], // 날아가는 포탄 {x, y, a, b(떨어질 곳), t0, t1, dmg, o, m: 0 바다 1 육지 2 기지}
        ps: players.map((p, i) => ({
          id: p.id,
          name: p.name,
          color: COLORS[i % COLORS.length],
          money: START_MONEY,
          rate: p.rate || 1,
          alive: true,
          diedAt: 0,
          era: 1,
          up: [1, 1], // 해군, 육군 강화 단계 (1~15)
          hq: hqHp(1),
          cd: 0,
          hit: -9999, // 마지막으로 기지가 맞은 틱
          send: 0,
          strike: 15 * TPS,
          // 시설 {k, lv, hp, cd, sp: 들인 돈, hit}. 해안포와 포탑 하나씩은 처음부터 있다 — 준비도 전에 무너지지 않게
          b: Array.from({ length: SLOTS }, (_, j) => (j === 0 ? newBuild('coast', 0) : j === 3 ? newBuild('tower', 0) : null)),
          st: { sent: 0, kill: 0, dealt: 0, spent: 0, broke: 0 },
        })),
      });
    }

    constructor(state) {
      this.s = state;
      this.fx = null; // 화면 연출용 사건 목록 — 브라우저만 배열을 넣어 받는다
      this.map = layoutOf(state.ps.length);
    }
    emit(e) {
      if (this.fx) this.fx.push(e);
    }
    /** 0 이상 1 미만. 상태 안의 정수로만 만들어 어디서나 같다 */
    rand() {
      let r = this.s.r;
      r ^= r << 13;
      r ^= r >>> 17;
      r ^= r << 5;
      this.s.r = r;
      return (r >>> 0) / 4294967296;
    }

    incomeOf(p) {
      let v = ERAS[p.era - 1].income;
      for (const b of p.b) if (b && b.k === 'factory') v += FACTORY[b.lv - 1];
      return v * p.rate;
    }
    /** 새로 짓는 값. 공장은 가진 만큼 다음 공장이 비싸진다 (공장만 짓는 게 정답이 되지 않게) */
    newCost(p, k) {
      return BUILD[k].cost + (BUILD[k].more || 0) * p.b.filter((b) => b && b.k === k).length;
    }
    /** 순위용 점수: 남은 본부 체력(%) + 상대 본부에 준 피해(%) */
    scoreOf(p) {
      return Math.round((Math.max(0, p.hq) / hqHp(p.era)) * 100) + Math.round(p.st.dealt * 100);
    }

    /* ------------------------------------------------------------ 행동 */

    /** 보낼 상대. 고른 사람이 나이거나 탈락했으면 다음 살아 있는 사람 */
    targetOf(pi, want) {
      const ps = this.s.ps;
      for (let k = 0; k < ps.length; k++) {
        const j = (((want | 0) + k) % ps.length + ps.length) % ps.length;
        if (j !== pi && ps[j].alive) return j;
      }
      return -1;
    }

    /** 할 수 있는지. 안 되면 이유, 되면 null */
    check(pi, op, a, b) {
      const s = this.s;
      const p = s.ps[pi];
      if (!p) return '게임 참가자가 아닙니다.';
      if (s.ended) return '게임이 끝났습니다.';
      if (!p.alive) return '탈락했습니다.';
      if (!Number.isInteger(a)) return '잘못된 값입니다.';
      const pay = (c) => (p.money < c ? `돈이 부족합니다. (${c})` : null);
      const slot = a >= 0 && a < SLOTS ? p.b[a] : undefined;
      switch (op) {
        case 'n':
          if (a < 0 || a > 5) return '없는 유닛입니다.';
          if (!Number.isInteger(b) || this.targetOf(pi, b) < 0) return '보낼 상대가 없습니다.';
          if (s.tick < p.send) return '출격 준비 중입니다.';
          if (s.us.filter((u) => u.o === pi).length >= UNIT_CAP) return `유닛은 ${UNIT_CAP}대까지 보낼 수 있습니다.`;
          return pay(unitCost(a, p.up[a < 3 ? 0 : 1]));
        case 'b':
          if (slot === undefined) return '지을 수 없는 자리입니다.';
          if (slot) return '이미 시설이 있습니다.';
          if (!BUILDS[b]) return '없는 시설입니다.';
          return pay(this.newCost(p, BUILDS[b]));
        case 'l':
          if (!slot) return '시설이 없습니다.';
          if (slot.lv >= ERAS.length) return '최고 레벨입니다.';
          if (slot.lv >= p.era) return '시대를 발전시켜야 더 올릴 수 있습니다.';
          return pay(buildCost(slot.k, slot.lv + 1));
        case 's':
          return slot ? null : '시설이 없습니다.';
        case 'u':
          if (a !== 0 && a !== 1) return '없는 강화입니다.';
          if (p.up[a] >= ERAS.length * STEPS) return '최고 단계입니다.';
          if (p.up[a] >= p.era * STEPS) return '시대를 발전시켜야 더 강화할 수 있습니다.';
          return pay(upCost(p.up[a]));
        case 'e':
          if (p.era >= ERAS.length) return '마지막 시대입니다.';
          return pay(ERAS[p.era].cost);
        case 'x':
          if (!Number.isInteger(b) || a < 0 || b < 0 || a > W * 10 || b > H * 10) return '판 밖입니다.';
          if (s.tick < p.strike) return `포격 준비 중입니다. (${Math.ceil((p.strike - s.tick) / TPS)}초)`;
          return null;
        default:
          return '알 수 없는 행동입니다.';
      }
    }

    apply([, pi, op, a, b]) {
      const s = this.s;
      const err = this.check(pi, op, a, b);
      const p = s.ps[pi];
      if (err) {
        this.emit({ e: 'act', p: pi, op, a, b, err });
        return;
      }
      const pay = (c) => {
        p.money -= c;
        p.st.spent += c;
      };
      if (op === 'n') {
        const m = a < 3 ? 0 : 1;
        const t = p.up[m];
        const g = this.targetOf(pi, b);
        pay(unitCost(a, t));
        p.send = s.tick + Math.round(SEND_CD * TPS);
        p.st.sent++;
        const hp = statOf(a, t).hp;
        const id = ++s.seq;
        // 겹쳐 다니지 않게 옆으로 비켜 선다
        const off = m === 0 ? (((id * 2) % 5) - 2) * 0.62 : (((id * 2) % 3) - 1) * 0.34;
        const u = { id, o: pi, g, k: a, t, hp, mx: hp, d: m === 0 ? 0 : 0.9, off, v: 0, x: 0, y: 0, cd: 10, tg: 0, w: 0 };
        this.place(u);
        s.us.push(u);
        this.emit({ e: 'sent', p: pi, to: g, k: a, x: u.x, y: u.y, id });
      } else if (op === 'b') {
        const k = BUILDS[b];
        const c = this.newCost(p, k);
        pay(c);
        p.b[a] = newBuild(k, c);
      } else if (op === 'l') {
        const q = p.b[a];
        const c = buildCost(q.k, q.lv + 1);
        const rate = q.hp / buildHp(q.k, q.lv);
        pay(c);
        q.sp += c;
        q.lv++;
        q.hp = Math.round(buildHp(q.k, q.lv) * rate);
      } else if (op === 's') {
        p.money += this.refund(p.b[a]);
        p.b[a] = null;
      } else if (op === 'u') {
        pay(upCost(p.up[a]));
        p.up[a]++;
      } else if (op === 'e') {
        const rate = p.hq / hqHp(p.era);
        pay(ERAS[p.era].cost);
        p.era++;
        p.hq = Math.round(hqHp(p.era) * rate);
        const base = (p.era - 1) * STEPS + 1;
        for (let i = 0; i < 2; i++) p.up[i] = Math.max(p.up[i], base);
        this.emit({ e: 'era', p: pi, n: p.era });
      } else if (op === 'x') {
        p.strike = s.tick + STRIKE.cd * TPS;
        let n = 0;
        for (const u of s.us) {
          if (u.o === pi) continue;
          const dx = u.x - a / 10;
          const dy = u.y - b / 10;
          if (dx * dx + dy * dy > STRIKE.radius * STRIKE.radius) continue;
          u.hp -= u.mx * STRIKE.part;
          n++;
          if (u.hp <= 0) this.down(u, pi);
        }
        s.us = s.us.filter((u) => u.hp > 0);
        this.emit({ e: 'strike', p: pi, x: a / 10, y: b / 10, n });
      }
      this.emit({ e: 'act', p: pi, op, a, b });
    }
    /** 팔 때 받는 돈 — 부서진 만큼 깎인다 */
    refund(b) {
      return Math.floor(b.sp * REFUND * (b.hp / buildHp(b.k, b.lv)));
    }

    /* ------------------------------------------------------------ 한 틱 */

    place(u) {
      const path = pathOf(this.map, u.o, u.g, u.k < 3 ? 0 : 1);
      const q = posAt(path, u.d);
      // 항구를 나설 때와 들어갈 때는 가운데로 모인다
      const side = u.off * Math.min(1, u.d / 2, Math.max(0.25, (path.len - u.d) / 2));
      u.x = q.x - q.dy * side;
      u.y = q.y + q.dx * side;
    }

    step() {
      const s = this.s;
      if (s.ended) return;
      s.tick++;
      if (s.pend.length) {
        const due = s.pend.filter((x) => x[0] <= s.tick);
        if (due.length) {
          s.pend = s.pend.filter((x) => x[0] > s.tick);
          for (const x of due) this.apply(x);
        }
      }
      if (!s.final && s.tick >= s.end - FINAL_SEC * TPS) {
        s.final = true;
        this.emit({ e: 'final' });
      }
      if (s.tick % TPS === 0) this.second();
      for (const u of s.us) this.unit(u);
      s.ps.forEach((p, i) => p.alive && this.guns(p, i));
      if (s.sh.length) this.shells();
      this.finish();
    }

    /** 1초마다: 수입과 수리 */
    second() {
      const s = this.s;
      for (const p of s.ps) {
        if (!p.alive) continue;
        p.money += this.incomeOf(p);
        if (s.final) continue;
        if (s.tick - p.hit > 10 * TPS) p.hq = Math.min(hqHp(p.era), p.hq + hqHp(p.era) * 0.002);
        for (const b of p.b) {
          if (b && s.tick - b.hit > 8 * TPS) b.hp = Math.min(buildHp(b.k, b.lv), b.hp + buildHp(b.k, b.lv) * 0.015);
        }
      }
    }

    /** 유닛이 쏠 상대를 고른다: 같은 길의 적 유닛이 먼저, 없으면 목표 기지의 시설·본부. 음수는 기지 -(주인*8 + 자리 + 1), 자리 6 은 본부 */
    aim(u) {
      const s = this.s;
      const range = CLS[u.k % 3].range;
      const sea = u.k < 3;
      let best = 0;
      let bd = range;
      for (const o of s.us) {
        if (o.o === u.o || o.k < 3 !== sea) continue;
        const d = this.dist(u, o.x, o.y);
        if (d <= bd) {
          bd = d;
          best = o.id;
        }
      }
      if (best) return best;
      const g = s.ps[u.g];
      const base = this.map.bases[u.g];
      if (!g.alive) return 0;
      bd = range;
      for (let i = 0; i < SLOTS; i++) {
        if (!g.b[i]) continue;
        // 가까운 것부터 — 방어 시설을 조금 더 먼저 노린다
        const d = this.dist(u, base.slots[i][0], base.slots[i][1]) - 0.4;
        const w = g.b[i].k === 'factory' ? d + 0.4 : d;
        if (d <= range && w <= bd) {
          bd = w;
          best = -(u.g * 8 + i + 1);
        }
      }
      if (this.dist(u, base.x, base.y) - HQ.r <= Math.min(range, bd)) best = -(u.g * 8 + 7);
      return best;
    }
    dist(u, x, y) {
      const dx = u.x - x;
      const dy = u.y - y;
      return Math.sqrt(dx * dx + dy * dy);
    }
    /** 노리는 것의 위치·속도. 사라졌으면 null */
    spot(tg) {
      if (tg > 0) {
        const o = this.s.us.find((q) => q.id === tg);
        return o ? { x: o.x, y: o.y, m: o.k < 3 ? 0 : 1, r: 0, u: o } : null;
      }
      const c = -tg - 1;
      const j = c >> 3;
      const i = c & 7;
      const p = this.s.ps[j];
      const base = this.map.bases[j];
      if (!p || !p.alive) return null;
      if (i === 6) return { x: base.x, y: base.y, m: 2, r: HQ.r };
      return p.b[i] ? { x: base.slots[i][0], y: base.slots[i][1], m: 2, r: 0.4 } : null;
    }

    unit(u) {
      const s = this.s;
      const c = CLS[u.k % 3];
      const sea = u.k < 3;
      if (u.cd > 0) u.cd--;
      if ((s.tick + u.id) % 4 === 0) {
        u.tg = this.aim(u);
        // 앞선 우리 편이 막혀 있으면 뒤에서 기다린다
        u.w = 0;
        for (const o of s.us) {
          if (o.o === u.o && o.g === u.g && o.k < 3 === sea && o.off === u.off && o.d > u.d && o.d - u.d < (sea ? 1.15 : 0.7)) u.w = 1;
        }
      }
      let want = ((SPEED[sea ? 0 : 1] * c.speed) / TPS) * (u.w ? 0.25 : 1);
      if (u.tg) {
        const q = this.spot(u.tg);
        if (!q) u.tg = 0;
        else {
          const d = this.dist(u, q.x, q.y) - q.r;
          if (d <= c.range + 0.3 && u.cd <= 0) {
            this.fire(u.x, u.y, q, d, c, statOf(u.k, u.t).dmg, u.o, u.k, u.t, u.id);
            u.cd = c.cd;
          }
          // 배는 천천히 다가가며 쏘고, 육군은 자리를 잡고 쏜다
          want = sea && d > c.range * 0.7 && !u.w ? want * 0.35 : 0;
        }
      }
      u.v += Math.max(-0.004, Math.min(0.0025, want - u.v));
      if (u.v > 0) {
        const path = pathOf(this.map, u.o, u.g, sea ? 0 : 1);
        u.d = Math.min(path.len - (sea ? 0 : 1.25), u.d + u.v);
        this.place(u);
      }
    }

    guns(p, pi) {
      const s = this.s;
      const base = this.map.bases[pi];
      for (let i = 0; i <= SLOTS; i++) {
        const b = i < SLOTS ? p.b[i] : p;
        if (!b || b.k === 'factory') continue;
        if (b.cd > 0) {
          b.cd--;
          continue;
        }
        const G = i < SLOTS ? BUILD[b.k] : HQ;
        const [x, y] = i < SLOTS ? base.slots[i] : [base.x, base.y];
        let best = null;
        let bd = G.range;
        for (const o of s.us) {
          if (o.o === pi || (G.m !== undefined && (o.k < 3 ? 0 : 1) !== G.m)) continue;
          const d = this.dist(o, x, y);
          if (d <= bd) {
            bd = d;
            best = o;
          }
        }
        if (!best) {
          b.cd = 4;
          continue;
        }
        const lv = i < SLOTS ? b.lv : p.era;
        const q = { x: best.x, y: best.y, m: best.k < 3 ? 0 : 1, u: best };
        this.fire(x, y, q, bd, G, G.dmg * pow(BUILD_GROW, lv - 1), pi, i < SLOTS ? (G.m === 0 ? 6 : 7) : 8, lv, -(pi * 8 + i + 1));
        b.cd = G.cd;
      }
    }

    /** 포탄을 쏜다. 가는 동안 상대가 움직일 자리를 어림하고, 멀수록 크게 빗나간다 */
    fire(x, y, q, d, w, dmg, o, k, t, from) {
      const s = this.s;
      const fly = Math.max(2, Math.round((d + (q.r || 0)) / w.shell));
      let ax = q.x;
      let ay = q.y;
      if (q.u && q.u.v > 0) {
        const f = posAt(pathOf(this.map, q.u.o, q.u.g, q.m), q.u.d);
        ax += f.dx * q.u.v * fly;
        ay += f.dy * q.u.v * fly;
      }
      const miss = w.spread * d;
      const shots = [];
      for (let i = 0; i < (w.n || 1); i++) {
        let rx;
        let ry;
        do {
          rx = this.rand() * 2 - 1;
          ry = this.rand() * 2 - 1;
        } while (rx * rx + ry * ry > 1);
        const c = { x, y, a: ax + rx * miss, b: ay + ry * miss, t0: s.tick + i * 3, t1: s.tick + i * 3 + fly, dmg, o, m: q.m, k, t };
        s.sh.push(c);
        shots.push(c);
      }
      this.emit({ e: 'fire', from, o, k, t, x, y, a: ax, b: ay, n: shots.length });
    }

    shells() {
      const s = this.s;
      let landed = false;
      for (const c of s.sh) {
        if (c.t1 > s.tick) continue;
        landed = true;
        if (c.m === 2) this.hitBase(c);
        else {
          let best = null;
          let bd = HIT[c.m];
          for (const u of s.us) {
            if (u.o === c.o || (u.k < 3 ? 0 : 1) !== c.m || u.hp <= 0) continue;
            const d = this.dist(u, c.a, c.b);
            if (d <= bd) {
              bd = d;
              best = u;
            }
          }
          if (best) {
            best.hp -= c.dmg;
            this.emit({ e: 'hit', x: c.a, y: c.b, m: c.m, k: c.k, t: c.t });
            if (best.hp <= 0) this.down(best, c.o);
          } else this.emit({ e: 'miss', x: c.a, y: c.b, m: c.m, k: c.k, t: c.t });
        }
      }
      if (landed) {
        s.sh = s.sh.filter((c) => c.t1 > s.tick);
        s.us = s.us.filter((u) => u.hp > 0);
      }
    }

    /** 유닛이 격파됐다 */
    down(u, by) {
      const p = this.s.ps[by];
      const g = Math.round(unitCost(u.k, u.t) * 0.35);
      if (p && p.alive) {
        p.money += g;
        p.st.kill++;
      }
      this.emit({ e: 'down', id: u.id, x: u.x, y: u.y, k: u.k, t: u.t, o: u.o, by, g });
    }

    hitBase(c) {
      const s = this.s;
      const dmg = c.dmg * (s.final ? SIEGE[2] : SIEGE[0] + ((SIEGE[1] - SIEGE[0]) * s.tick) / s.end);
      let best = null;
      let bd = 9;
      s.ps.forEach((p, j) => {
        if (j === c.o || !p.alive) return;
        const base = this.map.bases[j];
        for (let i = 0; i <= SLOTS; i++) {
          if (i < SLOTS && !p.b[i]) continue;
          const [x, y, r] = i < SLOTS ? [...base.slots[i], 0.5] : [base.x, base.y, HQ.r];
          const d = this.dist({ x: c.a, y: c.b }, x, y);
          if (d <= r && d / r < bd) {
            bd = d / r;
            best = [p, j, i];
          }
        }
      });
      if (!best) {
        this.emit({ e: 'miss', x: c.a, y: c.b, m: 1, k: c.k, t: c.t });
        return;
      }
      const [p, j, i] = best;
      this.emit({ e: 'hit', x: c.a, y: c.b, m: 2, k: c.k, t: c.t, p: j, i });
      const me = s.ps[c.o];
      if (i < SLOTS) {
        const b = p.b[i];
        b.hp -= dmg;
        b.hit = s.tick;
        if (b.hp <= 0) {
          p.b[i] = null;
          if (me.alive) {
            me.money += Math.round(b.sp * 0.4);
            me.st.broke++;
          }
          this.emit({ e: 'bdown', p: j, i, k: b.k, by: c.o, g: Math.round(b.sp * 0.4) });
        }
        return;
      }
      if (s.tick - p.hit > 6 * TPS) this.emit({ e: 'alarm', p: j, by: c.o });
      p.hit = s.tick;
      me.st.dealt += Math.min(dmg, Math.max(0, p.hq)) / hqHp(p.era);
      p.hq -= dmg;
      if (p.hq <= 0) this.eliminate(p, j, c.o);
    }

    eliminate(p, pi, by) {
      const s = this.s;
      p.hq = 0;
      p.alive = false;
      p.diedAt = s.tick;
      const me = s.ps[by];
      const g = me && me.alive ? 150 * p.era : 0;
      if (g) me.money += g;
      for (const u of s.us) {
        if (u.o === pi) u.hp = 0;
        else if (u.g === pi) {
          // 목표가 사라진 부대는 돌아오고 값의 일부를 돌려받는다
          s.ps[u.o].money += Math.round(unitCost(u.k, u.t) * 0.6);
          u.hp = 0;
        }
      }
      s.us = s.us.filter((u) => u.hp > 0);
      p.b = Array(SLOTS).fill(null);
      this.emit({ e: 'dead', p: pi, by, g });
    }

    finish() {
      const s = this.s;
      const alive = s.ps.filter((p) => p.alive);
      if (alive.length > 1 && s.tick < s.end) return;
      s.ended = true;
      s.ranking = s.ps
        .map((p, i) => ({ i, id: p.id, name: p.name, alive: p.alive, diedAt: p.diedAt, hq: Math.round((p.hq / hqHp(p.era)) * 100), score: this.scoreOf(p), era: p.era, st: { ...p.st }, worth: p.st.spent }))
        .sort((a, b) => b.alive - a.alive || (a.alive ? b.score - a.score : b.diedAt - a.diedAt) || b.worth - a.worth || a.i - b.i);
      this.emit({ e: 'end' });
    }

    /** 검산값 — 서버와 브라우저가 어긋났는지 싸게 확인한다 */
    checksum() {
      const s = this.s;
      let h = (s.tick * 31 + s.r) | 0;
      for (const p of s.ps) {
        h = (Math.imul(h, 31) + Math.round(p.money * 8) + Math.round(p.hq * 8) + p.era * 131 + p.up[0] * 7 + p.up[1]) | 0;
        for (const b of p.b) h = (Math.imul(h, 31) + (b ? Math.round(b.hp * 8) + b.lv : 1)) | 0;
      }
      for (const u of s.us) h = (Math.imul(h, 31) + u.id + Math.round(u.hp * 8) + Math.round(u.d * 512)) | 0;
      return (h + s.sh.length) | 0;
    }
  }

  return {
    Sim, TPS, W, H, FINAL_SEC, UNIT_CAP, SLOTS, COLORS, ERAS, STEPS, CLS, NAMES, BUILD, BUILDS, FACTORY, HQ, STRIKE, SEA, ROAD, CIRCLE, SPEED,
    eraOf, unitCost, upCost, buildCost, buildHp, hqHp, statOf, layoutOf, pathOf, posAt, ring,
  };
});
