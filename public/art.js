'use strict';

/**
 * 그림 — 바다·육지·배·육군·기지·불꽃을 전부 코드로 그린다 (내려받을 이미지 0).
 * 명암·질감이 많아 매번 새로 그리면 무거우므로, 부품마다 한 번 그려 두고(스프라이트) 돌려 가며 찍는다.
 * 모두 "규칙의 거리 1 = 1" 좌표로 그린다. 빛은 왼쪽 위에서 온다.
 */
const ART = (() => {
  // 시설 종류를 구분하는 색 — 받침 테두리
  const RIM = { factory: '#d8b44a', coast: '#5fa8dc', tower: '#dd7a35' };

  /* ---------------------------------------------------------------- 도구 */

  const TAU = Math.PI * 2;
  function box(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function disc(c, x, y, r) {
    c.beginPath();
    c.arc(x, y, Math.max(0, r), 0, TAU);
  }
  function poly(c, pts) {
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
  }
  /** 위아래로 같은 모양 (탈것은 좌우 대칭) */
  const mirror = (pts) => pts.concat(pts.map(([x, y]) => [x, -y]).reverse());
  const octagon = (r, k) => [[-r + k, -r], [r - k, -r], [r, -r + k], [r, r - k], [r - k, r], [-r + k, r], [-r, r - k], [-r, -r + k]];
  function stops(g, list) {
    list.forEach((v, i) => g.addColorStop(i / (list.length - 1), v));
    return g;
  }
  const lin = (c, x0, y0, x1, y1, ...s) => stops(c.createLinearGradient(x0, y0, x1, y1), s);
  const rad = (c, x, y, r, ...s) => stops(c.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.05, x, y, r), s);
  function paint(c, fill, stroke, w = 0.018) {
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = w;
      c.stroke();
    }
  }

  // 정해진 무늬 (다시 그려도 같은 모양)
  function hash(x, y, s) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 11, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, s) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let u = x - x0;
    let v = y - y0;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const a = hash(x0, y0, s);
    const b = hash(x0 + 1, y0, s);
    const c = hash(x0, y0 + 1, s);
    const d = hash(x0 + 1, y0 + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, y, s) => noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 1) * 0.28 + noise(x * 4.3, y * 4.3, s + 2) * 0.17;
  const step = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  /* ---------------------------------------------------------------- 스프라이트 */

  const cache = new Map();
  /** key 그림을 한 칸 = px 크기로 한 번만 그려 둔다. W: 그림이 차지하는 칸 수 */
  function sprite(key, W, px, draw) {
    const id = key + '@' + px;
    let s = cache.get(id);
    if (s) return s;
    if (cache.size > 500) cache.clear(); // 창 크기를 계속 바꿔도 쌓이지 않게
    const n = Math.max(2, Math.ceil(W * px));
    s = document.createElement('canvas');
    s.width = s.height = n;
    s.W = n / px;
    const c = s.getContext('2d');
    c.translate(n / 2, n / 2);
    c.scale(px, px);
    c.lineJoin = 'round';
    draw(c);
    cache.set(id, s);
    return s;
  }
  /** 그림자용 — 같은 모양을 검게 */
  function shade(key, W, px, draw) {
    return sprite(key + '#', W, px, (c) => {
      draw(c);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = '#000';
      c.fillRect(-W, -W, W * 2, W * 2);
    });
  }
  function blit(c, s, x, y, size, angle, alpha) {
    c.save();
    c.translate(x, y);
    if (angle) c.rotate(angle);
    if (alpha !== undefined) c.globalAlpha *= alpha;
    const w = s.W * size;
    c.drawImage(s, -w / 2, -w / 2, w, w);
    c.restore();
  }
  const pxOf = (c, size) => Math.max(4, Math.round(size * c.getTransform().a));

  /* ---------------------------------------------------------------- 부품 */

  function barrel(c, x, y, len, w, dark) {
    c.beginPath();
    c.rect(x, y - w / 2, len, w);
    paint(c, lin(c, 0, y - w / 2, 0, y + w / 2, dark ? '#6b6f73' : '#a9aeb2', dark ? '#3a3d40' : '#5e6367', '#1a1c1e'), '#0c0d0e', 0.012);
  }

  function track(c, x, y, w, h) {
    box(c, x, y, w, h, 0.03);
    paint(c, lin(c, 0, y, 0, y + h, '#45484b', '#26282a', '#121314'), '#08090a', 0.014);
    c.fillStyle = 'rgba(150,152,150,0.28)';
    for (let i = x + 0.03; i < x + w - 0.02; i += 0.052) c.fillRect(i, y + 0.012, 0.018, h - 0.024);
  }

  /* ---------------------------------------------------------------- 색 */

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => {
    const A = rgb(a);
    const B = rgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };
  /** 둥근 면의 명암 (위가 밝고 아래가 어둡다) */
  const round = (c, h, base) => lin(c, 0, -h, 0, h, mix(base, '#ffffff', 0.38), base, mix(base, '#000000', 0.55));

  /* ---------------------------------------------------------------- 배 (오른쪽이 뱃머리) */

  function hull(c, L, B, bow, stern) {
    const h = L / 2;
    const b = B / 2;
    c.beginPath();
    c.moveTo(h, 0);
    c.quadraticCurveTo(h - L * bow * 0.5, -b * 0.92, h - L * bow, -b);
    c.lineTo(-h + L * 0.16, -b);
    c.quadraticCurveTo(-h + 0.01, -b * 0.96, -h, -b * stern);
    c.lineTo(-h, b * stern);
    c.quadraticCurveTo(-h + 0.01, b * 0.96, -h + L * 0.16, b);
    c.lineTo(h - L * bow, b);
    c.quadraticCurveTo(h - L * bow * 0.5, b * 0.92, h, 0);
    c.closePath();
  }
  /** 돛 — 앞으로 부푼 천. 가운데에 주인 색 띠 */
  function sail(c, x, w, team) {
    c.strokeStyle = '#2a180b';
    c.lineWidth = 0.022;
    c.beginPath();
    c.moveTo(x, -w);
    c.lineTo(x, w);
    c.stroke();
    const cloth = () => {
      c.beginPath();
      c.moveTo(x, -w * 0.96);
      c.quadraticCurveTo(x + w * 0.72, 0, x, w * 0.96);
      c.quadraticCurveTo(x + w * 0.14, 0, x, -w * 0.96);
      c.closePath();
    };
    cloth();
    paint(c, lin(c, 0, -w, w * 0.3, w, '#fdf8ea', '#dccdab', '#8d7f60'), '#3f3422', 0.012);
    c.save();
    cloth();
    c.clip();
    c.fillStyle = team;
    c.globalAlpha = 0.85;
    c.fillRect(x - w, -w * 0.3, w * 2, w * 0.6);
    c.globalAlpha = 0.25;
    c.fillStyle = '#000';
    c.fillRect(x - w, w * 0.12, w * 2, w * 0.18);
    c.restore();
    disc(c, x, 0, 0.022);
    paint(c, '#6b4320', '#1c0f06', 0.008);
  }
  function funnel(c, x, r, tone) {
    c.beginPath();
    c.ellipse(x, 0, r * 1.25, r, 0, 0, TAU);
    paint(c, round(c, r, tone), '#0b0c0d', 0.012);
    c.beginPath();
    c.ellipse(x, 0, r * 0.8, r * 0.6, 0, 0, TAU);
    c.fillStyle = '#0a0a0a';
    c.fill();
  }

  // 시대별·종류별 배. s: 돛 [x, 폭], f: 굴뚝 [x, 반지름], t: 포탑 [x, 크기, 포신 수], b: 상부 구조물 [x, 길이, 폭]
  const SHIP = [
    [
      { L: 1.12, B: 0.3, s: [[0.02, 0.27]], oars: 1 },
      { L: 1.4, B: 0.36, s: [[0.32, 0.24], [0.0, 0.31], [-0.36, 0.23]], guns: 5 },
      { L: 1.42, B: 0.47, s: [[-0.12, 0.33], [-0.46, 0.24]], guns: 3, t: [[0.3, 1.5, 1]] },
    ],
    [
      { L: 1.2, B: 0.36, ram: 1, f: [[-0.08, 0.055]], t: [[0.2, 0.95, 1], [-0.34, 0.8, 1]] },
      { L: 1.46, B: 0.36, f: [[0.1, 0.05], [-0.1, 0.05]], paddle: 1, y: [0.36, -0.36], guns: 4, t: [[0.52, 0.8, 1]] },
      { L: 1.4, B: 0.5, f: [[-0.22, 0.07]], t: [[0.24, 1.7, 1]], b: [[-0.42, 0.18, 0.24]] },
    ],
    [
      { L: 1.15, B: 0.22, f: [[0.1, 0.035], [-0.02, 0.035]], t: [[0.36, 0.55, 1], [-0.44, 0.55, 1]], b: [[0.23, 0.12, 0.12]], tube: 1 },
      { L: 1.52, B: 0.34, f: [[0.12, 0.05], [-0.03, 0.05], [-0.18, 0.05]], t: [[0.48, 0.9, 2], [-0.44, 0.9, 2]], b: [[0.27, 0.15, 0.18]] },
      { L: 1.74, B: 0.48, f: [[0.08, 0.06], [-0.16, 0.06]], t: [[0.56, 1.2, 2], [0.36, 1.2, 2], [-0.36, 1.2, 2], [-0.58, 1.2, 2]], b: [[0.18, 0.17, 0.26], [-0.04, 0.12, 0.3]] },
    ],
    [
      { L: 1.26, B: 0.25, f: [[0.08, 0.042], [-0.1, 0.042]], t: [[0.42, 0.7, 2], [-0.36, 0.7, 2], [-0.5, 0.7, 2]], b: [[0.23, 0.17, 0.15]], tube: 1, camo: 1 },
      { L: 1.6, B: 0.36, f: [[-0.02, 0.055], [-0.2, 0.055]], t: [[0.52, 1, 3], [0.34, 1, 3], [-0.5, 1, 3]], b: [[0.16, 0.18, 0.2], [-0.33, 0.1, 0.16]], camo: 1 },
      { L: 1.84, B: 0.5, f: [[-0.1, 0.075]], t: [[0.6, 1.45, 3], [0.36, 1.45, 3], [-0.54, 1.45, 3]], b: [[0.12, 0.2, 0.28], [-0.02, 0.3, 0.36], [-0.26, 0.14, 0.2]], camo: 1 },
    ],
    [
      { L: 1.26, B: 0.3, sharp: 1, t: [[0.32, 0.7, 1]], heli: 0.22 },
      { L: 1.6, B: 0.36, sharp: 1, t: [[0.5, 0.9, 1]], vls: [[0.32, 3], [-0.32, 2]], heli: 0.26 },
      { L: 1.78, B: 0.42, sharp: 1, t: [[0.58, 0.9, 1]], vls: [[0.37, 4], [-0.26, 4]], heli: 0.28 },
    ],
  ];
  const HULL = [null, ['#33363b', '#8d7350'], ['#6d767c', '#8f8468'], ['#4d5963', '#5f6a72'], ['#8b979f', '#59636b']];

  /** 갑판을 가로지르는 주인 색 띠 */
  function band(c, x, w, B, team) {
    c.fillStyle = round(c, B / 2, team);
    c.fillRect(x, -B / 2, w, B);
  }

  function ship(c, cls, era, team) {
    const q = SHIP[era - 1][cls];
    const { L, B } = q;
    if (era === 1) {
      if (q.oars) {
        c.strokeStyle = 'rgba(150,112,66,0.95)';
        c.lineWidth = 0.014;
        for (let i = 0; i < 9; i++) {
          const x = -0.36 + i * 0.085;
          for (const s of [-1, 1]) {
            c.beginPath();
            c.moveTo(x, s * B * 0.42);
            c.lineTo(x - 0.06, s * (B * 0.5 + 0.13));
            c.stroke();
          }
        }
      }
      // 옆구리 포문
      c.fillStyle = '#0f0d0b';
      for (let i = 0; i < (q.guns || 0); i++) {
        const x = -0.36 + (i * 0.66) / Math.max(1, q.guns - 1);
        c.fillRect(x, -B / 2 - 0.045, 0.036, B + 0.09);
      }
      hull(c, L, B, 0.42, 0.6);
      paint(c, round(c, B / 2, '#5e3b20'), '#1a0e06', 0.022);
      hull(c, L * 0.9, B * 0.72, 0.42, 0.6);
      paint(c, lin(c, 0, -B / 2, 0, B / 2, '#c39a66', '#9c7142', '#6d4925'), 'rgba(40,20,8,0.8)', 0.014);
      c.save();
      c.clip();
      c.strokeStyle = 'rgba(58,32,12,0.42)';
      c.lineWidth = 0.007;
      for (let y = -B / 2; y < B / 2; y += 0.034) {
        c.beginPath();
        c.moveTo(-L / 2, y);
        c.lineTo(L / 2, y);
        c.stroke();
      }
      c.fillStyle = 'rgba(35,20,8,0.6)';
      c.fillRect(-0.2, -0.045, 0.1, 0.09);
      c.restore();
      // 선미루와 깃발
      box(c, -L / 2 + 0.02, -B * 0.29, 0.15, B * 0.58, 0.02);
      paint(c, lin(c, 0, -B / 3, 0, B / 3, '#8a5c32', '#5b3819', '#33200e'), '#1a0e06', 0.012);
      c.fillStyle = team;
      c.fillRect(-L / 2 - 0.07, -0.04, 0.1, 0.08);
      // 뱃머리 활대
      c.strokeStyle = '#4a2d14';
      c.lineWidth = 0.022;
      c.beginPath();
      c.moveTo(L / 2 - 0.06, 0);
      c.lineTo(L / 2 + 0.12, 0);
      c.stroke();
      for (const [x, w] of q.s) sail(c, x, w, team);
      return;
    }
    const [side, deck] = HULL[era - 1];
    const bow = q.sharp ? 0.5 : q.ram ? 0.3 : 0.36;
    const stern = q.sharp ? 0.92 : 0.55;
    if (q.ram) {
      poly(c, [[L / 2 - 0.12, -0.06], [L / 2 + 0.12, 0], [L / 2 - 0.12, 0.06]]);
      paint(c, round(c, 0.06, '#6b5a35'), '#17120a', 0.014);
    }
    c.fillStyle = '#0f1011';
    for (let i = 0; i < (q.guns || 0); i++) c.fillRect(-0.42 + i * 0.13, -B / 2 - 0.04, 0.03, B + 0.08);
    if (q.paddle) {
      for (const s of [-1, 1]) {
        box(c, -0.13, s > 0 ? B * 0.42 : -B * 0.42 - 0.11, 0.26, 0.11, 0.045);
        paint(c, lin(c, 0, s * B * 0.42, 0, s * (B * 0.42 + 0.11), '#8b4a38', '#4b2219'), '#140805', 0.014);
      }
    }
    hull(c, L, B, bow, stern);
    paint(c, round(c, B / 2, side), '#0a0c0e', 0.022);
    c.save();
    hull(c, L * 0.94, B * 0.78, bow, stern);
    c.clip();
    c.fillStyle = lin(c, 0, -B / 2, 0, B / 2, mix(deck, '#ffffff', 0.2), deck, mix(deck, '#000000', 0.35));
    c.fillRect(-L, -B, L * 2, B * 2);
    if (era <= 3) {
      c.strokeStyle = 'rgba(30,22,10,0.35)';
      c.lineWidth = 0.006;
      for (let y = -B / 2; y < B / 2; y += 0.03) {
        c.beginPath();
        c.moveTo(-L / 2, y);
        c.lineTo(L / 2, y);
        c.stroke();
      }
    }
    if (q.camo) {
      c.fillStyle = 'rgba(24,32,40,0.4)';
      for (let i = 0; i < 5; i++) {
        const x = -L / 2 + (i + 0.3) * (L / 5);
        poly(c, [[x, -B], [x + 0.11, -B], [x + 0.02, B], [x - 0.09, B]]);
        c.fill();
      }
    }
    band(c, L * (q.sharp ? 0.2 : 0.31), L * (q.sharp ? 0.06 : 0.045), B, team);
    band(c, -L * 0.47, L * 0.07, B, team);
    c.restore();
    // 접은 돛대
    for (const x of q.y || []) {
      c.strokeStyle = '#d8ccae';
      c.lineWidth = 0.03;
      c.beginPath();
      c.moveTo(x, -B * 0.68);
      c.lineTo(x, B * 0.68);
      c.stroke();
      disc(c, x, 0, 0.024);
      paint(c, '#5b3a1c', '#150c04', 0.008);
    }
    if (q.heli) {
      const x = -L / 2 + 0.05 + q.heli / 2;
      box(c, x - q.heli / 2, -B * 0.36, q.heli, B * 0.72, 0.01);
      paint(c, '#3d464d', 'rgba(230,235,240,0.75)', 0.01);
      c.strokeStyle = 'rgba(240,244,246,0.85)';
      c.lineWidth = 0.012;
      disc(c, x, 0, B * 0.25);
      c.stroke();
      c.fillStyle = 'rgba(240,244,246,0.85)';
      c.fillRect(x - 0.035, -0.04, 0.014, 0.08);
      c.fillRect(x + 0.021, -0.04, 0.014, 0.08);
      c.fillRect(x - 0.03, -0.007, 0.06, 0.014);
      // 각진 상부 구조물
      const w = L * 0.17;
      const drop = (pts, a) => {
        c.fillStyle = `rgba(0,0,0,${a})`;
        poly(c, pts.map(([X, Y]) => [X + 0.012, Y + 0.022]));
        c.fill();
      };
      const base = mirror([[-w + 0.03, B * 0.34], [w * 0.55, B * 0.34], [w * 1.15, B * 0.13]]);
      drop(base, 0.4);
      poly(c, base);
      paint(c, round(c, B * 0.36, '#a5b0b8'), '#12161a', 0.014);
      c.fillStyle = round(c, B * 0.34, team);
      c.fillRect(-w + 0.05, -B * 0.33, 0.075, B * 0.66);
      const top = mirror([[-w * 0.55, B * 0.19], [w * 0.4, B * 0.19], [w * 0.75, B * 0.07]]);
      drop(top, 0.35);
      poly(c, top);
      paint(c, round(c, B * 0.2, '#c6cfd5'), '#1b2126', 0.012);
      c.fillStyle = '#10202c';
      poly(c, [[w * 0.78, -B * 0.11], [w * 1.0, -B * 0.05], [w * 1.0, B * 0.05], [w * 0.78, B * 0.11]]);
      c.fill();
      disc(c, -w * 0.1, 0, 0.034);
      paint(c, rad(c, -w * 0.1, 0, 0.034, '#ffffff', '#8b98a1'), '#20262b', 0.008);
    }
    for (const [x, n] of q.vls || []) {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < 3; j++) {
          c.fillStyle = '#20272d';
          c.fillRect(x - (n * 0.042) / 2 + i * 0.042, -0.062 + j * 0.043, 0.034, 0.035);
          c.fillStyle = 'rgba(190,60,45,0.9)';
          c.fillRect(x - (n * 0.042) / 2 + i * 0.042 + 0.01, -0.05 + j * 0.043, 0.012, 0.012);
        }
      }
    }
    if (q.tube) {
      c.fillStyle = '#23292e';
      for (const y of [-0.05, 0, 0.05]) c.fillRect(-0.3, y - 0.017, 0.15, 0.032);
    }
    (q.b || []).forEach(([x, l, w], i) => {
      c.fillStyle = 'rgba(0,0,0,0.4)';
      box(c, x - l / 2 + 0.015, -w / 2 + 0.03, l, w, 0.03);
      c.fill();
      box(c, x - l / 2, -w / 2, l, w, 0.03);
      paint(c, round(c, w / 2, mix(side, '#ffffff', 0.14 + i * 0.06)), '#0c0f11', 0.014);
      if (!i) {
        // 함교 창
        c.fillStyle = '#0e1a22';
        c.fillRect(x + l / 2 - 0.035, -w * 0.32, 0.018, w * 0.64);
        disc(c, x - l * 0.1, 0, w * 0.17);
        paint(c, rad(c, x - l * 0.1, 0, w * 0.17, '#cfd6da', '#4c565d'), '#0c0f11', 0.01);
      }
    });
    if (era === 4) {
      // 대공포
      for (const x of [0.2, 0.02, -0.16, -0.3]) {
        for (const s of [-1, 1]) {
          disc(c, x * (L / 1.6), s * B * 0.33, 0.021);
          paint(c, '#8b969d', '#101416', 0.008);
        }
      }
    }
    for (const [x, r] of q.f || []) funnel(c, x, r, era === 2 ? '#7b3a28' : side);
  }

  /** 포탑 (크기 1 = 반지름 약 0.09) */
  function mount(c, era, n) {
    if (era === 1) {
      // 박격포
      disc(c, 0, 0, 0.085);
      paint(c, rad(c, 0, 0, 0.085, '#8f6a3c', '#3f2812'), '#150c05', 0.012);
      disc(c, 0.01, 0, 0.05);
      paint(c, rad(c, 0.01, 0, 0.05, '#6d7276', '#17191b'), '#050505', 0.01);
      disc(c, 0.018, 0, 0.026);
      c.fillStyle = '#000';
      c.fill();
      return;
    }
    const len = era === 5 ? 0.2 : era === 2 ? 0.16 : 0.2;
    const w = era === 2 ? 0.045 : 0.024;
    for (let i = 0; i < n; i++) {
      const y = (i - (n - 1) / 2) * 0.042;
      barrel(c, 0.04, y, len, w, true);
    }
    if (era === 2) {
      disc(c, 0, 0, 0.09);
      paint(c, rad(c, 0, 0, 0.09, '#8b9095', '#2c2f33'), '#0a0b0c', 0.014);
      disc(c, -0.015, 0, 0.045);
      paint(c, rad(c, -0.015, 0, 0.045, '#6d7276', '#25282b'), '#0a0b0c', 0.01);
      return;
    }
    const tone = era === 3 ? '#7b858b' : era === 4 ? '#63707a' : '#b3bdc4';
    poly(c, era === 5 ? mirror([[-0.08, 0.045], [-0.02, 0.06], [0.08, 0.025]]) : mirror([[-0.09, 0.055], [-0.05, 0.085], [0.05, 0.08], [0.09, 0.045]]));
    paint(c, round(c, 0.09, tone), '#090b0d', 0.013);
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.fillRect(-0.05, -0.05, 0.07, 0.014);
  }

  /* ---------------------------------------------------------------- 육군 */

  /** 병사 하나. 주인 색 옷 */
  function soldier(c, x, y, era, frame, team, gun) {
    const s = [0, 0.04, 0, -0.04][frame & 3];
    const coat = mix(team, '#4a4436', 0.35);
    c.save();
    c.translate(x, y);
    c.fillStyle = '#17130e';
    for (const [d, k] of [[s, -0.034], [-s, 0.034]]) {
      c.beginPath();
      c.ellipse(d, k, 0.044, 0.021, 0, 0, TAU);
      c.fill();
    }
    if (era >= 2) {
      box(c, -0.1, -0.045, 0.065, 0.09, 0.015);
      paint(c, '#4f472f', '#100e09', 0.01);
    }
    c.beginPath();
    c.ellipse(-0.005, 0, 0.048, 0.092, 0, 0, TAU);
    paint(c, lin(c, 0, -0.09, 0, 0.09, mix(coat, '#ffffff', 0.35), coat, mix(coat, '#000000', 0.5)), '#0e0c09', 0.012);
    if (gun === 'spear') {
      c.strokeStyle = '#6b4a26';
      c.lineWidth = 0.018;
      c.beginPath();
      c.moveTo(-0.12, 0.055);
      c.lineTo(0.27, 0.035);
      c.stroke();
      poly(c, [[0.26, 0.012], [0.36, 0.031], [0.26, 0.058]]);
      paint(c, '#d6dbde', '#33383b', 0.006);
      disc(c, 0.055, -0.055, 0.058);
      paint(c, rad(c, 0.055, -0.055, 0.058, mix(team, '#ffffff', 0.3), mix(team, '#000000', 0.45)), '#0e0c09', 0.012);
      disc(c, 0.055, -0.055, 0.016);
      paint(c, '#cfd3d6', '#222', 0.005);
    } else {
      const L = gun === 'smg' ? 0.15 : 0.25;
      c.fillStyle = gun === 'smg' ? '#0d0e0f' : '#3d2815';
      c.fillRect(0.0, 0.018, 0.1, 0.024);
      c.fillStyle = '#15171a';
      c.fillRect(0.06, 0.022, L - 0.04, 0.015);
      if (gun === 'bayonet') {
        c.fillStyle = '#dfe4e7';
        c.fillRect(0.02 + L, 0.024, 0.075, 0.01);
      }
      if (gun === 'smg') c.fillRect(0.06, 0.03, 0.022, 0.04);
    }
    disc(c, 0.008, 0, 0.05);
    paint(c, era === 1 ? rad(c, 0.008, 0, 0.05, '#eef1f3', '#7a8186', '#2c3033') : era === 2 ? rad(c, 0.008, 0, 0.05, mix(team, '#ffffff', 0.35), mix(team, '#000000', 0.5)) : rad(c, 0.008, 0, 0.05, '#a3a684', '#5c6046', '#26291c'), '#0b0a08', 0.01);
    c.restore();
  }
  function wheel(c, x, y, r) {
    box(c, x - r, y - 0.022, r * 2, 0.044, 0.012);
    paint(c, lin(c, 0, y - 0.022, 0, y + 0.022, '#6e5232', '#2b1c0d'), '#0d0804', 0.01);
  }
  const crew = (c, era, frame, team, list) => list.forEach(([x, y], i) => soldier(c, x, y, era, frame + i, team, era >= 3 ? 'smg' : 'gun'));

  // 몸체. 탱크류는 포탑(TURRET)이 따로 돌아간다
  const LAND = [
    [
      (c, f, team) => [[0.17, -0.17], [0.17, 0.1], [-0.13, -0.05], [-0.13, 0.21]].forEach(([x, y], i) => soldier(c, x, y, 1, f + i, team, 'spear')),
      (c, f, team) => [[0.13, -0.18], [0.02, 0.02], [0.13, 0.2]].forEach(([x, y], i) => soldier(c, x, y, 1.5, f + i, team, 'gun')),
      (c, f, team) => {
        crew(c, 1.5, f, team, [[-0.25, -0.17], [-0.29, 0.14]]);
        poly(c, [[-0.3, -0.035], [0.06, -0.06], [0.06, 0.06], [-0.3, 0.035]]);
        paint(c, lin(c, 0, -0.06, 0, 0.06, '#96683a', '#5d3b1b', '#2e1c0b'), '#130a03', 0.012);
        wheel(c, 0.03, -0.12, 0.12);
        wheel(c, 0.03, 0.12, 0.12);
        c.fillStyle = '#2b1c0d';
        c.fillRect(0.01, -0.12, 0.035, 0.24);
        c.beginPath();
        c.moveTo(-0.13, -0.05);
        c.lineTo(0.3, -0.032);
        c.lineTo(0.3, 0.032);
        c.lineTo(-0.13, 0.05);
        c.closePath();
        paint(c, round(c, 0.05, '#a9813c'), '#1c1206', 0.012);
        c.fillStyle = 'rgba(40,24,4,0.6)';
        for (const x of [-0.08, 0.02, 0.2]) c.fillRect(x, -0.045, 0.014, 0.09);
      },
    ],
    [
      (c, f, team) => [[0.17, -0.17], [0.17, 0.1], [-0.13, -0.05], [-0.13, 0.21]].forEach(([x, y], i) => soldier(c, x, y, 2, f + i, team, 'bayonet')),
      (c, f, team) => {
        crew(c, 2, f, team, [[-0.2, -0.15], [-0.24, 0.13]]);
        wheel(c, 0.02, -0.14, 0.11);
        wheel(c, 0.02, 0.14, 0.11);
        c.fillStyle = '#2b1c0d';
        c.fillRect(0, -0.14, 0.035, 0.28);
        c.fillRect(-0.24, -0.018, 0.25, 0.036);
        for (const y of [-0.036, -0.012, 0.012, 0.036]) barrel(c, 0.02, y, 0.28, 0.018, true);
        box(c, -0.09, -0.06, 0.13, 0.12, 0.02);
        paint(c, round(c, 0.06, '#b08a42'), '#1c1206', 0.012);
        c.fillStyle = '#17191b';
        c.fillRect(0.26, -0.052, 0.022, 0.104);
      },
      (c, f, team) => {
        crew(c, 2, f, team, [[-0.27, -0.16], [-0.29, 0.16]]);
        c.fillStyle = '#2f353a';
        c.fillRect(-0.34, -0.03, 0.36, 0.06);
        wheel(c, 0.03, -0.14, 0.13);
        wheel(c, 0.03, 0.14, 0.13);
        c.fillStyle = '#23282c';
        c.fillRect(0.01, -0.14, 0.04, 0.28);
        barrel(c, -0.14, 0, 0.5, 0.062);
        barrel(c, -0.16, 0, 0.2, 0.095, true);
        c.fillStyle = team;
        c.fillRect(-0.12, -0.03, 0.03, 0.06);
      },
    ],
    [
      (c, f, team) => [[0.17, -0.17], [0.17, 0.1], [-0.13, -0.05], [-0.13, 0.21]].forEach(([x, y], i) => soldier(c, x, y, 3, f + i, team, 'bayonet')),
      (c, f, team) => {
        // 마름모꼴 초기 전차
        for (const y of [-0.25, 0.14]) track(c, -0.42, y, 0.84, 0.11);
        poly(c, mirror([[-0.32, 0.15], [0.24, 0.15], [0.36, 0.07]]));
        paint(c, round(c, 0.15, '#7b7550'), '#12110a', 0.016);
        for (const s of [-1, 1]) {
          box(c, -0.1, s > 0 ? 0.2 : -0.31, 0.22, 0.11, 0.02);
          paint(c, round(c, 0.3, '#6b6646'), '#12110a', 0.013);
          barrel(c, 0.1, s * 0.255, 0.18, 0.034, true);
        }
        box(c, 0.05, -0.08, 0.16, 0.16, 0.02);
        paint(c, round(c, 0.08, '#928b62'), '#12110a', 0.013);
        c.fillStyle = team;
        c.fillRect(-0.28, -0.14, 0.09, 0.28);
      },
      (c, f, team) => {
        crew(c, 3, f, team, [[-0.3, -0.17], [-0.32, 0.17]]);
        for (const s of [-1, 1]) {
          c.save();
          c.rotate(s * 0.22);
          c.fillStyle = '#4a4f38';
          c.fillRect(-0.44, -0.018 + s * 0.02, 0.42, 0.036);
          c.restore();
        }
        wheel(c, 0.0, -0.15, 0.11);
        wheel(c, 0.0, 0.15, 0.11);
        barrel(c, -0.1, 0, 0.42, 0.085);
        poly(c, [[0.03, -0.18], [0.09, -0.15], [0.09, 0.15], [0.03, 0.18]]);
        paint(c, round(c, 0.18, '#7d8160'), '#12140b', 0.014);
        c.fillStyle = team;
        c.fillRect(0.04, -0.15, 0.03, 0.09);
      },
    ],
    [
      (c, f, team) => [[0.17, -0.17], [0.17, 0.1], [-0.13, -0.05], [-0.13, 0.21]].forEach(([x, y], i) => soldier(c, x, y, 4, f + i, team, 'smg')),
      (c, f, team) => chassis(c, 0.86, 0.5, '#7d7c58', team),
      (c, f, team) => {
        // 로켓 트럭
        for (const x of [-0.3, -0.12, 0.26]) for (const y of [-0.17, 0.11]) track(c, x - 0.05, y, 0.11, 0.06);
        box(c, -0.42, -0.14, 0.84, 0.28, 0.02);
        paint(c, round(c, 0.14, '#5f6446'), '#0f110a', 0.014);
        box(c, 0.16, -0.15, 0.22, 0.3, 0.04);
        paint(c, round(c, 0.15, '#7c825c'), '#0f110a', 0.014);
        c.fillStyle = '#101c24';
        c.fillRect(0.3, -0.12, 0.035, 0.24);
        c.fillStyle = team;
        c.fillRect(0.18, -0.15, 0.06, 0.3);
      },
    ],
    [
      (c, f, team) => {
        // 장갑차
        for (const x of [-0.26, 0, 0.24]) for (const y of [-0.2, 0.13]) track(c, x - 0.07, y, 0.14, 0.07);
        poly(c, mirror([[-0.36, 0.14], [-0.3, 0.165], [0.2, 0.165], [0.4, 0.08]]));
        paint(c, round(c, 0.17, '#8d8a6a'), '#10110b', 0.016);
        c.fillStyle = team;
        c.fillRect(-0.32, -0.15, 0.07, 0.3);
        c.fillStyle = '#13212a';
        c.fillRect(0.22, -0.09, 0.03, 0.18);
      },
      (c, f, team) => chassis(c, 0.92, 0.52, '#8a8765', team),
      (c, f, team) => chassis(c, 0.9, 0.46, '#7f7d5d', team),
    ],
  ];
  function chassis(c, L, B, tone, team) {
    const h = L / 2;
    const b = B / 2;
    track(c, -h, -b, L, B * 0.26);
    track(c, -h, b - B * 0.26, L, B * 0.26);
    poly(c, mirror([[-h + 0.02, b * 0.62], [h * 0.68, b * 0.62], [h * 0.98, b * 0.36]]));
    paint(c, round(c, b, tone), '#101109', 0.018);
    c.fillStyle = 'rgba(0,0,0,0.4)';
    for (let i = 0; i < 4; i++) c.fillRect(-h + 0.12 + i * 0.03, -b * 0.4, 0.014, b * 0.8);
    c.fillStyle = team;
    c.fillRect(-h + 0.03, -b * 0.6, 0.06, b * 1.2);
  }
  /** 따로 도는 포탑: 종류별 그림. 없으면 몸 전체가 겨눈다 */
  const TURRET = {
    '4,1': (c, team) => tankTop(c, 0.42, 0.055, '#959370', team, 0.15),
    '4,2': (c, team) => rockets(c, 4, '#4d5238', team),
    '5,0': (c, team) => tankTop(c, 0.22, 0.03, '#a5a27e', team, 0.09),
    '5,1': (c, team) => tankTop(c, 0.46, 0.05, '#a19e7a', team, 0.17, 1),
    '5,2': (c, team) => rockets(c, 6, '#6e6d50', team),
  };
  function tankTop(c, len, w, tone, team, r, wedge) {
    c.fillStyle = 'rgba(0,0,0,0.35)';
    disc(c, 0.01, 0.025, r * 1.05);
    c.fill();
    barrel(c, r * 0.5, 0, len, w, true);
    if (len > 0.3) {
      box(c, r * 0.5 + len - 0.06, -w * 0.8, 0.08, w * 1.6, 0.01);
      paint(c, '#2b2d2f', '#090a0b', 0.01);
    }
    poly(c, wedge ? mirror([[-r * 1.3, r * 0.62], [-r * 0.6, r * 0.95], [r * 0.5, r * 0.85], [r * 1.2, r * 0.25]]) : mirror([[-r * 1.15, r * 0.55], [-r * 0.55, r * 0.95], [r * 0.45, r * 0.9], [r, r * 0.4]]));
    paint(c, round(c, r, tone), '#101109', 0.016);
    c.fillStyle = team;
    c.fillRect(-r * 0.95, -r * 0.5, r * 0.34, r);
    disc(c, -r * 0.1, -r * 0.35, r * 0.28);
    paint(c, rad(c, -r * 0.1, -r * 0.35, r * 0.28, mix(tone, '#ffffff', 0.4), mix(tone, '#000000', 0.45)), '#101109', 0.01);
  }
  function rockets(c, n, tone, team) {
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fillRect(-0.25, -0.12, 0.46, 0.29);
    box(c, -0.26, -0.15, 0.46, 0.3, 0.02);
    paint(c, round(c, 0.15, tone), '#0c0d08', 0.014);
    for (let i = 0; i < n; i++) {
      const y = (i - (n - 1) / 2) * (0.27 / n);
      const h = 0.19 / n;
      c.fillStyle = '#c9cfd2';
      c.fillRect(-0.22, y - h / 2, 0.42, h);
      c.fillStyle = '#a5362a';
      c.fillRect(0.17, y - h / 2, 0.06, h);
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillRect(-0.22, y + h * 0.15, 0.42, h * 0.35);
    }
    c.fillStyle = team;
    c.fillRect(-0.25, -0.15, 0.045, 0.3);
  }

  /** 유닛. o: { angle: 가는 쪽, aim: 겨눈 쪽, walk, kick: 쏜 직후 1→0, alpha } */
  function unit(c, k, era, team, x, y, size, o = {}) {
    const px = pxOf(c, size);
    const cls = k % 3;
    const kick = o.kick || 0;
    const aim = o.aim === undefined ? o.angle || 0 : o.aim;
    if (o.alpha !== undefined) {
      c.save();
      c.globalAlpha *= o.alpha;
    }
    if (k < 3) {
      const key = 's' + cls + era + team;
      const body = (q) => ship(q, cls, era, team);
      const a = o.angle || 0;
      blit(c, shade(key, 2.3, px, body), x + size * 0.05, y + size * 0.1, size, a, 0.34);
      blit(c, sprite(key, 2.3, px, body), x, y, size, a);
      for (const [d, s, n] of SHIP[era - 1][cls].t || []) {
        const tx = x + Math.cos(a) * d * size - Math.cos(aim) * kick * 0.04 * size;
        const ty = y + Math.sin(a) * d * size - Math.sin(aim) * kick * 0.04 * size;
        const gun = (q) => mount(q, era, n);
        const g = sprite('m' + era + n, 0.7, Math.round(px * s), gun);
        blit(c, shade('m' + era + n, 0.7, Math.round(px * s), gun), tx + size * 0.02, ty + size * 0.035, size * s, aim, 0.45);
        blit(c, g, tx, ty, size * s, aim);
      }
    } else {
      const f = Math.floor((o.walk || 0) * 6) & 3;
      const own = TURRET[era + ',' + cls];
      const men = cls === 0 ? era < 5 : (era <= 3 && cls === 2) || (cls === 1 && era <= 2);
      const frame = men ? f : 0;
      const a = own || (cls === 1 && era === 3) ? o.angle || 0 : aim;
      const key = 'l' + cls + era + team + frame;
      const body = (q) => LAND[era - 1][cls](q, frame, team);
      const back = own ? 0 : kick * 0.05 * size;
      const bx = x - Math.cos(a) * back;
      const by = y - Math.sin(a) * back;
      blit(c, shade(key, 1.2, px, body), bx + size * 0.03, by + size * 0.05, size, a, 0.42);
      blit(c, sprite(key, 1.2, px, body), bx, by, size, a);
      if (own) blit(c, sprite('t' + cls + era + team, 1.4, px, (q) => own(q, team)), x - Math.cos(aim) * kick * 0.05 * size, y - Math.sin(aim) * kick * 0.05 * size, size, aim);
    }
    if (o.alpha !== undefined) c.restore();
  }

  /* ---------------------------------------------------------------- 기지 시설 (한 칸 = 지름 약 0.9) */

  function slab(c, rim) {
    c.fillStyle = 'rgba(0,0,0,0.42)';
    poly(c, octagon(0.45, 0.13).map(([x, y]) => [x + 0.035, y + 0.055]));
    c.fill();
    poly(c, octagon(0.445, 0.13));
    paint(c, lin(c, -0.4, -0.45, 0.4, 0.45, '#8b8a82', '#605f58', '#393833'), '#1b1c1a', 0.022);
    poly(c, octagon(0.375, 0.11));
    paint(c, lin(c, -0.35, -0.35, 0.35, 0.35, '#43433d', '#55544d', '#66655d'), 'rgba(0,0,0,0.55)', 0.02);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = hash(i, 3, 5) > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.16)';
      c.fillRect((hash(i, 1, 5) - 0.5) * 0.82, (hash(i, 2, 5) - 0.5) * 0.82, 0.02 + hash(i, 4, 5) * 0.03, 0.014);
    }
    c.strokeStyle = rim;
    c.lineWidth = 0.034;
    for (let i = 0; i < 4; i++) {
      c.save();
      c.rotate((i * Math.PI) / 2);
      c.beginPath();
      c.moveTo(-0.2, -0.41);
      c.lineTo(0.2, -0.41);
      c.stroke();
      c.restore();
    }
  }
  /** 맞배지붕 */
  function roof(c, x, y, w, h, tone, ribs) {
    c.fillStyle = 'rgba(0,0,0,0.42)';
    c.fillRect(x + 0.03, y + 0.045, w, h);
    c.fillStyle = mix(tone, '#ffffff', 0.18);
    c.fillRect(x, y, w, h / 2);
    c.fillStyle = mix(tone, '#000000', 0.38);
    c.fillRect(x, y + h / 2, w, h / 2);
    c.strokeStyle = 'rgba(0,0,0,0.25)';
    c.lineWidth = 0.008;
    for (let i = 1; i < ribs; i++) {
      c.beginPath();
      c.moveTo(x + (w * i) / ribs, y);
      c.lineTo(x + (w * i) / ribs, y + h);
      c.stroke();
    }
    c.strokeStyle = '#14100c';
    c.lineWidth = 0.014;
    c.strokeRect(x, y, w, h);
    c.strokeStyle = mix(tone, '#ffffff', 0.45);
    c.beginPath();
    c.moveTo(x, y + h / 2);
    c.lineTo(x + w, y + h / 2);
    c.stroke();
  }
  function stack(c, x, y, r, tone) {
    c.fillStyle = 'rgba(0,0,0,0.4)';
    disc(c, x + 0.03, y + 0.05, r);
    c.fill();
    disc(c, x, y, r);
    paint(c, rad(c, x, y, r, mix(tone, '#ffffff', 0.4), mix(tone, '#000000', 0.5)), '#120c08', 0.012);
    disc(c, x, y, r * 0.55);
    c.fillStyle = '#0a0908';
    c.fill();
  }
  // 굴뚝 자리 — 화면에서 연기를 피울 때도 쓴다
  const CHIMNEY = [null, [0.21, -0.2], [0.23, -0.2], [0.25, -0.22], [0.25, -0.22], null];
  const FACTORY = [
    null,
    (c) => {
      roof(c, -0.3, -0.27, 0.42, 0.26, '#8a5f36', 7);
      roof(c, -0.13, 0.03, 0.42, 0.24, '#75502c', 7);
      stack(c, 0.21, -0.2, 0.05, '#8c857a');
      for (let i = 0; i < 4; i++) {
        disc(c, -0.26 + (i % 2) * 0.075, 0.1 + Math.floor(i / 2) * 0.09, 0.036);
        paint(c, rad(c, -0.26 + (i % 2) * 0.075, 0.1 + Math.floor(i / 2) * 0.09, 0.036, '#c59a62', '#4a2e14'), '#1c0f06', 0.01);
      }
    },
    (c) => {
      for (let i = 0; i < 3; i++) roof(c, -0.31, -0.26 + i * 0.18, 0.44, 0.17, '#8d4a36', 6);
      stack(c, 0.23, -0.2, 0.07, '#a35a42');
      roof(c, 0.16, 0.02, 0.15, 0.24, '#6f6a62', 3);
    },
    (c) => {
      for (let i = 0; i < 4; i++) {
        const x = -0.33 + i * 0.13;
        c.fillStyle = lin(c, x, 0, x + 0.13, 0, '#9fb4bf', '#4d5a62', '#2e363b');
        c.fillRect(x, -0.28, 0.125, 0.42);
      }
      c.strokeStyle = '#101214';
      c.lineWidth = 0.014;
      c.strokeRect(-0.33, -0.28, 0.515, 0.42);
      stack(c, 0.25, -0.22, 0.066, '#9b5a45');
      stack(c, 0.25, -0.05, 0.066, '#9b5a45');
      roof(c, -0.33, 0.18, 0.62, 0.14, '#5f676c', 8);
    },
    (c) => {
      roof(c, -0.33, -0.3, 0.5, 0.24, '#707a72', 9);
      roof(c, -0.33, -0.03, 0.5, 0.24, '#667068', 9);
      stack(c, 0.25, -0.22, 0.06, '#8a8f92');
      for (const [x, y] of [[0.24, 0.0], [0.24, 0.19]]) {
        disc(c, x, y, 0.085);
        paint(c, rad(c, x, y, 0.085, '#e8ecee', '#8b9498', '#3d4448'), '#14181a', 0.012);
      }
    },
    (c) => {
      box(c, -0.33, -0.31, 0.66, 0.38, 0.02);
      paint(c, lin(c, 0, -0.31, 0, 0.07, '#eef2f4', '#b7c0c5', '#7d878d'), '#1b2024', 0.014);
      for (let i = 0; i < 4; i++) {
        c.fillStyle = lin(c, -0.3 + i * 0.155, -0.28, -0.18 + i * 0.155, -0.08, '#3f74a8', '#16304c');
        c.fillRect(-0.3 + i * 0.155, -0.28, 0.135, 0.2);
        c.strokeStyle = 'rgba(200,225,245,0.45)';
        c.lineWidth = 0.007;
        c.strokeRect(-0.3 + i * 0.155, -0.28, 0.135, 0.2);
        c.beginPath();
        c.moveTo(-0.3 + i * 0.155, -0.18);
        c.lineTo(-0.165 + i * 0.155, -0.18);
        c.stroke();
      }
      for (let i = 0; i < 3; i++) {
        disc(c, -0.2 + i * 0.1, 0.0, 0.032);
        paint(c, rad(c, -0.2 + i * 0.1, 0.0, 0.032, '#ffffff', '#58636a'), '#1b2024', 0.008);
      }
      roof(c, -0.33, 0.12, 0.4, 0.2, '#8e99a0', 7);
      disc(c, 0.21, 0.21, 0.1);
      paint(c, rad(c, 0.21, 0.21, 0.1, '#ffffff', '#aab4ba', '#4d575d'), '#1b2024', 0.012);
    },
  ];
  // 포대의 포 (오른쪽을 본다)
  const BATTERY = [
    null,
    (c) => {
      box(c, -0.17, -0.09, 0.26, 0.18, 0.02);
      paint(c, round(c, 0.09, '#7a5128'), '#170c04', 0.014);
      wheel(c, -0.03, -0.11, 0.09);
      wheel(c, -0.03, 0.11, 0.09);
      barrel(c, -0.14, 0, 0.5, 0.085, true);
      barrel(c, -0.16, 0, 0.16, 0.12, true);
    },
    (c) => {
      disc(c, -0.02, 0, 0.17);
      paint(c, rad(c, -0.02, 0, 0.17, '#767c80', '#2a2e31'), '#0b0c0d', 0.016);
      barrel(c, -0.1, 0, 0.58, 0.09);
      barrel(c, -0.14, 0, 0.26, 0.15, true);
    },
    (c) => {
      barrel(c, 0.1, 0, 0.42, 0.08, true);
      poly(c, mirror([[-0.21, 0.13], [-0.12, 0.19], [0.1, 0.18], [0.19, 0.1]]));
      paint(c, round(c, 0.19, '#858b80'), '#10120e', 0.018);
      disc(c, -0.06, -0.06, 0.045);
      paint(c, rad(c, -0.06, -0.06, 0.045, '#c5cabf', '#474b42'), '#10120e', 0.01);
    },
    (c) => {
      for (const y of [-0.065, 0.065]) barrel(c, 0.1, y, 0.46, 0.066, true);
      poly(c, mirror([[-0.25, 0.14], [-0.15, 0.215], [0.11, 0.205], [0.22, 0.12]]));
      paint(c, round(c, 0.21, '#6d766f'), '#0d100d', 0.02);
      poly(c, mirror([[-0.18, 0.09], [-0.1, 0.13], [0.04, 0.12], [0.1, 0.06]]));
      paint(c, round(c, 0.13, '#87918a'), 'rgba(0,0,0,0.5)', 0.012);
    },
    (c) => {
      for (const y of [-0.11, 0.11]) {
        for (const s of [-0.045, 0.045]) {
          poly(c, [[0.18, y + s - 0.03], [0.28, y + s - 0.026], [0.36, y + s], [0.28, y + s + 0.026], [0.18, y + s + 0.03]]);
          paint(c, lin(c, 0, y + s - 0.03, 0, y + s + 0.03, '#ffffff', '#a9b2b9', '#5d666d'), '#1a1d20', 0.008);
          c.fillStyle = '#b5322a';
          c.fillRect(0.255, y + s - 0.026, 0.022, 0.052);
        }
        box(c, -0.22, y - 0.095, 0.42, 0.19, 0.02);
        paint(c, lin(c, 0, y - 0.095, 0, y + 0.095, '#93a0aa', '#56626c', '#272e34'), '#0c0f12', 0.016);
      }
      box(c, -0.25, -0.04, 0.3, 0.08, 0.02);
      paint(c, '#333b41', '#0c0f12', 0.012);
    },
  ];

  function pips(lv) {
    return (q) => {
      // 레벨 표시등 — 작은 칸에서도 개수가 세어지게
      const w = 0.1;
      const gap = 0.03;
      const total = lv * w + (lv - 1) * gap;
      box(q, -total / 2 - 0.035, 0.31, total + 0.07, 0.135, 0.02);
      paint(q, 'rgba(8,9,11,0.92)', 'rgba(160,165,170,0.5)', 0.012);
      for (let i = 0; i < lv; i++) {
        q.fillStyle = lin(q, 0, 0.33, 0, 0.425, ...(lv >= 5 ? ['#ffb199', '#ff4a24'] : ['#ffe9a8', '#e79a1c']));
        q.fillRect(-total / 2 + i * (w + gap), 0.335, w, 0.085);
      }
    };
  }

  /** 시설. o: { angle, kick } */
  function building(c, k, lv, x, y, size, o = {}) {
    const px = pxOf(c, size);
    blit(c, sprite('slab' + k, 1.05, px, (q) => slab(q, RIM[k])), x, y, size, 0);
    if (k === 'factory') blit(c, sprite('fac' + lv, 1, px, FACTORY[lv]), x, y, size, 0);
    else {
      const a = o.angle || 0;
      const back = (o.kick || 0) * 0.06 * size;
      const gx = x - Math.cos(a) * back;
      const gy = y - Math.sin(a) * back;
      blit(c, shade('bat' + lv, 1.25, px, BATTERY[lv]), gx + size * 0.04, gy + size * 0.06, size, a, 0.4);
      blit(c, sprite('bat' + lv, 1.25, px, BATTERY[lv]), gx, gy, size, a);
    }
    if (lv > 1) blit(c, sprite('pips' + lv, 1, px, pips(lv)), x, y, size, 0);
  }
  /** 비어 있는 자리 */
  function lot(c, x, y, size, mine) {
    blit(c, sprite('lot' + mine, 1.05, pxOf(c, size), (q) => {
      poly(q, octagon(0.4, 0.12));
      q.fillStyle = 'rgba(20,18,14,0.28)';
      q.fill();
      q.strokeStyle = mine ? 'rgba(255,240,205,0.75)' : 'rgba(235,225,205,0.28)';
      q.lineWidth = 0.03;
      q.setLineDash([0.12, 0.08]);
      q.stroke();
      if (mine) {
        q.fillStyle = 'rgba(255,240,205,0.85)';
        q.fillRect(-0.13, -0.025, 0.26, 0.05);
        q.fillRect(-0.025, -0.13, 0.05, 0.26);
      }
    }), x, y, size, 0);
  }

  /* ---------------------------------------------------------------- 본부 (반지름 약 1) */

  /** 뾰족한 보루가 n 개인 성형 요새 */
  function star(n, tip, neck, curtain, half) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.PI / n;
      for (const [d, r] of [[-half * 0.62, curtain], [-half, neck], [0, tip], [half, neck], [half * 0.62, curtain]]) pts.push([Math.cos(a + d) * r, Math.sin(a + d) * r]);
    }
    return pts;
  }
  function wall(c, pts, tone, thick) {
    c.fillStyle = 'rgba(0,0,0,0.5)';
    poly(c, pts.map(([x, y]) => [x + 0.06, y + 0.1]));
    c.fill();
    poly(c, pts);
    paint(c, lin(c, -0.8, -0.8, 0.8, 0.8, mix(tone, '#ffffff', 0.35), tone, mix(tone, '#000000', 0.45)), '#14120f', 0.028);
    const k = 1 - thick;
    poly(c, pts.map(([x, y]) => [x * k, y * k]));
    paint(c, lin(c, -0.7, -0.7, 0.7, 0.7, mix(tone, '#000000', 0.62), mix(tone, '#000000', 0.45), mix(tone, '#000000', 0.3)), 'rgba(0,0,0,0.6)', 0.02);
  }
  function crest(c, team, r) {
    disc(c, 0, 0, r);
    paint(c, rad(c, 0, 0, r, mix(team, '#ffffff', 0.45), team, mix(team, '#000000', 0.5)), '#0e0d0c', 0.03);
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = r * 0.12;
    disc(c, 0, 0, r * 0.72);
    c.stroke();
    // 별
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU - Math.PI / 2;
      const q = i % 2 ? r * 0.22 : r * 0.55;
      pts.push([Math.cos(a) * q, Math.sin(a) * q]);
    }
    poly(c, pts);
    c.fillStyle = '#fff';
    c.fill();
  }
  const HQS = [
    null,
    (c) => {
      wall(c, star(5, 0.98, 0.72, 0.66, 0.36), '#a89c84', 0.17);
      c.fillStyle = 'rgba(0,0,0,0.35)';
      for (let i = 0; i < 5; i++) {
        c.save();
        c.rotate((i / 5) * TAU + Math.PI / 5);
        barrel(c, 0.6, 0, 0.28, 0.06, true);
        c.restore();
      }
      roof(c, -0.44, -0.4, 0.4, 0.22, '#8a4b30', 6);
      roof(c, 0.06, 0.2, 0.38, 0.2, '#8a4b30', 6);
      roof(c, -0.46, 0.14, 0.26, 0.2, '#7a5c3a', 4);
      roof(c, 0.18, -0.36, 0.26, 0.2, '#7a5c3a', 4);
    },
    (c) => {
      wall(c, star(6, 0.98, 0.78, 0.74, 0.3), '#8f5a44', 0.15);
      for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate((i / 6) * TAU + Math.PI / 6);
        disc(c, 0.72, 0, 0.09);
        paint(c, rad(c, 0.72, 0, 0.09, '#8b9095', '#2c2f33'), '#0a0b0c', 0.016);
        barrel(c, 0.74, 0, 0.24, 0.06, true);
        c.restore();
      }
      roof(c, -0.48, -0.42, 0.42, 0.2, '#5c6268', 7);
      roof(c, 0.08, 0.24, 0.42, 0.2, '#5c6268', 7);
      stack(c, 0.34, -0.3, 0.09, '#a35a42');
      stack(c, -0.36, 0.32, 0.09, '#a35a42');
    },
    (c) => {
      wall(c, octagon(0.92, 0.3), '#8d918d', 0.13);
      for (const [x, y] of [[-0.62, -0.62], [0.62, -0.62], [0.62, 0.62], [-0.62, 0.62]]) {
        disc(c, x, y, 0.2);
        paint(c, rad(c, x, y, 0.2, '#b9bdb8', '#5d615d', '#2e312e'), '#111', 0.02);
        c.save();
        c.translate(x, y);
        c.rotate(Math.atan2(y, x));
        for (const s of [-0.04, 0.04]) barrel(c, 0.05, s, 0.26, 0.045, true);
        disc(c, 0, 0, 0.1);
        paint(c, rad(c, 0, 0, 0.1, '#8b9095', '#2c2f33'), '#0a0b0c', 0.014);
        c.restore();
      }
      roof(c, -0.3, -0.52, 0.6, 0.18, '#5e676c', 9);
      roof(c, -0.3, 0.36, 0.6, 0.18, '#5e676c', 9);
    },
    (c) => {
      wall(c, octagon(0.94, 0.24), '#7b817a', 0.2);
      c.fillStyle = 'rgba(40,46,34,0.55)';
      for (let i = 0; i < 9; i++) {
        c.beginPath();
        c.ellipse((hash(i, 1, 77) - 0.5) * 1.5, (hash(i, 2, 77) - 0.5) * 1.5, 0.2, 0.12, hash(i, 3, 77) * 3, 0, TAU);
        c.fill();
      }
      box(c, -0.6, -0.58, 0.42, 0.34, 0.03);
      paint(c, lin(c, -0.6, -0.58, -0.2, -0.24, '#9aa09a', '#4c514b'), '#111', 0.02);
      box(c, 0.2, 0.26, 0.4, 0.32, 0.03);
      paint(c, lin(c, 0.2, 0.26, 0.6, 0.58, '#9aa09a', '#4c514b'), '#111', 0.02);
      for (const [x, y] of [[0.42, -0.42], [-0.42, 0.42]]) {
        disc(c, x, y, 0.2);
        paint(c, rad(c, x, y, 0.2, '#8d948c', '#343833'), '#111', 0.018);
        c.save();
        c.translate(x, y);
        c.rotate(Math.atan2(y, x));
        for (const s of [-0.05, 0.05]) barrel(c, 0.04, s, 0.34, 0.05, true);
        disc(c, 0, 0, 0.12);
        paint(c, rad(c, 0, 0, 0.12, '#a7ada6', '#444943'), '#111', 0.014);
        c.restore();
      }
    },
    (c) => {
      wall(c, star(6, 0.96, 0.9, 0.82, 0.34), '#9aa6ae', 0.1);
      c.strokeStyle = 'rgba(120,200,255,0.55)';
      c.lineWidth = 0.02;
      disc(c, 0, 0, 0.62);
      c.stroke();
      box(c, -0.62, -0.42, 0.34, 0.3, 0.02);
      paint(c, lin(c, 0, -0.42, 0, -0.1, '#e6ebee', '#7f8a92'), '#14181b', 0.016);
      box(c, 0.28, -0.42, 0.34, 0.3, 0.02);
      paint(c, lin(c, 0, -0.42, 0, -0.1, '#e6ebee', '#7f8a92'), '#14181b', 0.016);
      for (const x of [-0.42, 0.42]) {
        disc(c, x, 0.4, 0.17);
        paint(c, rad(c, x, 0.4, 0.17, '#ffffff', '#c3ccd2', '#59646b'), '#14181b', 0.016);
      }
      c.fillStyle = '#39434a';
      disc(c, 0, -0.62, 0.17);
      c.fill();
      c.strokeStyle = '#e9eef1';
      c.lineWidth = 0.02;
      disc(c, 0, -0.62, 0.14);
      c.stroke();
      c.fillStyle = '#e9eef1';
      c.fillRect(-0.06, -0.69, 0.024, 0.14);
      c.fillRect(0.036, -0.69, 0.024, 0.14);
      c.fillRect(-0.05, -0.632, 0.1, 0.024);
    },
  ];
  function hq(c, era, team, x, y, size) {
    blit(c, sprite('hq' + era + team, 2.4, pxOf(c, size), (q) => {
      HQS[era](q);
      crest(q, team, 0.27);
    }), x, y, size, 0);
  }
  /** 무너진 본부 */
  function ruin(c, x, y, size) {
    blit(c, sprite('ruin', 2.6, pxOf(c, size), (q) => {
      for (let i = 0; i < 3; i++) puff(q, (i - 1) * 0.25, (i % 2) * 0.2 - 0.1, 1, '12,10,8', 0.9, i);
      for (let i = 0; i < 46; i++) {
        const a = hash(i, 1, 91) * TAU;
        const d = Math.sqrt(hash(i, 2, 91)) * 0.85;
        const r = 0.05 + hash(i, 3, 91) * 0.12;
        const X = Math.cos(a) * d;
        const Y = Math.sin(a) * d;
        const pts = [];
        for (let j = 0; j < 5; j++) pts.push([X + Math.cos((j / 5) * TAU + a) * r * (0.6 + hash(i, j, 92) * 0.6), Y + Math.sin((j / 5) * TAU + a) * r * (0.6 + hash(j, i, 92) * 0.6)]);
        q.fillStyle = 'rgba(0,0,0,0.4)';
        poly(q, pts.map(([u, v]) => [u + 0.02, v + 0.04]));
        q.fill();
        poly(q, pts);
        paint(q, lin(q, X - r, Y - r, X + r, Y + r, '#8b867d', '#57534c', '#2b2925'), '#100e0c', 0.012);
      }
    }), x, y, size, 0);
  }

  /* ---------------------------------------------------------------- 빛·연기 */

  function soft(key, draw) {
    let s = cache.get(key);
    if (!s) {
      s = document.createElement('canvas');
      s.width = s.height = 96;
      draw(s.getContext('2d'));
      cache.set(key, s);
    }
    return s;
  }
  /** 빛 번짐 — 더해지는 색 */
  function glow(c, x, y, r, rgb, alpha) {
    const s = soft('glow' + rgb, (q) => {
      q.fillStyle = stops(q.createRadialGradient(48, 48, 0, 48, 48, 48), [`rgba(${rgb},1)`, `rgba(${rgb},0.38)`, `rgba(${rgb},0.1)`, `rgba(${rgb},0)`]);
      q.fillRect(0, 0, 96, 96);
    });
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha *= Math.max(0, Math.min(1, alpha));
    c.drawImage(s, x - r, y - r, r * 2, r * 2);
    c.restore();
  }
  /** 몽글거리는 덩어리 (연기·그을음). seed 로 모양이 조금씩 다르다 */
  function puff(c, x, y, r, tone, alpha, seed = 0) {
    const n = seed & 3;
    const s = soft('puff' + tone + n, (q) => {
      for (let i = 0; i < 16; i++) {
        const a = hash(i, n, 21) * TAU;
        const d = hash(i, n, 22) * 24;
        const R = 12 + hash(i, n, 23) * 13;
        const px = 48 + Math.cos(a) * d;
        const py = 48 + Math.sin(a) * d;
        q.fillStyle = stops(q.createRadialGradient(px, py, 0, px, py, R), [`rgba(${tone},0.34)`, `rgba(${tone},0)`]);
        q.fillRect(0, 0, 96, 96);
      }
    });
    c.save();
    c.globalAlpha *= Math.max(0, Math.min(1, alpha));
    c.drawImage(s, x - r, y - r, r * 2, r * 2);
    c.restore();
  }

  /* ---------------------------------------------------------------- 지형 */

  // 땅 모습: 초원 / 사막 / 설원. [어두운 땅, 밝은 땅, 맨흙, 길, 모래, 바위 많은 정도]
  const THEME = [
    { a: [46, 56, 34], b: [88, 97, 58], dirt: [104, 90, 64], road: [142, 126, 98], sand: [186, 166, 122], rock: 0.25, tree: ['#5f7a3c', '#2f4422', '#141f0f'], trees: 0.62 },
    { a: [134, 109, 74], b: [172, 146, 104], dirt: [118, 95, 66], road: [104, 90, 74], sand: [204, 182, 136], rock: 0.5, tree: ['#8a8a4a', '#4d5228', '#23260f'], trees: 0.16 },
    { a: [130, 142, 154], b: [186, 197, 206], dirt: [122, 122, 122], road: [106, 97, 86], sand: [158, 158, 152], rock: 0.35, tree: ['#d9e3e8', '#4d6456', '#1b2822'], trees: 0.5 },
  ];
  const DEEP = [13, 42, 64];
  const MID = [24, 72, 96];
  const SHOAL = [74, 138, 138];

  /** 타원 둘레까지의 거리 (안쪽이 음수) */
  function toRing(X, Y, W, H, r) {
    const dx = X - W / 2;
    const dy = Y - H / 2;
    const q = Math.sqrt((dx * dx) / (r[0] * r[0]) + (dy * dy) / (r[1] * r[1])) || 1e-6;
    const gx = dx / (r[0] * r[0] * q);
    const gy = dy / (r[1] * r[1] * q);
    return (q - 1) / (Math.sqrt(gx * gx + gy * gy) || 1e-6);
  }

  const grounds = {};
  /** 바다·해안·땅·길을 통째로 그린 그림 (한 판에 한 번만 만든다). layout: SIM.layoutOf(인원) */
  function ground(look, layout, W, H, SEA, ROAD) {
    const key = look + ':' + layout.n;
    if (grounds.key === key) return grounds.cv;
    const M = THEME[look % THEME.length];
    const T = 30; // 1 단위당 점
    const w = W * T;
    const h = H * T;
    const high = new Float32Array(w * h);
    const col = new Float32Array(w * h * 3);
    const wet = new Uint8Array(w * h);
    const s0 = look * 10;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const X = (i + 0.5) / T;
        const Y = (j + 0.5) / T;
        const n1 = fbm(X * 0.7 + 9, Y * 0.7 + 9, s0 + 1);
        const n2 = fbm(X * 2.9 + 5, Y * 2.9 + 5, s0 + 4);
        const ds = toRing(X, Y, W, H, SEA) + (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.16;
        const k = j * w + i;
        const o = k * 3;
        if (ds < 0) {
          wet[k] = 1;
          const d = step(0.02, 1.0, -ds + (n2 - 0.5) * 0.35);
          const e = step(1.0, 3.6, -ds + (n1 - 0.5) * 1.6);
          for (let q = 0; q < 3; q++) {
            let v = SHOAL[q] + (MID[q] - SHOAL[q]) * d;
            v += (DEEP[q] - v) * e * 0.9;
            col[o + q] = v * (0.93 + n2 * 0.14);
          }
          high[k] = fbm(X * 2.2, Y * 4.4, 71) * 0.16;
          continue;
        }
        const g = step(0.28, 0.72, n1 * 0.6 + n2 * 0.4);
        const sand = 1 - step(0.18, 0.5, ds + (n2 - 0.5) * 0.25);
        const dr = Math.abs(toRing(X, Y, W, H, ROAD)) + (n2 - 0.5) * 0.12;
        const road = 1 - step(0.22, 0.32, dr);
        const verge = (1 - step(0.3, 0.62, dr)) * (1 - road);
        const rut = Math.exp(-(((dr - 0.1) / 0.035) ** 2)) * road;
        // 기지 둘레는 다져진 흙
        let near = 9;
        for (const b of layout.bases) {
          const d = Math.sqrt((X - b.x) * (X - b.x) + (Y - b.y) * (Y - b.y)) - 0.75;
          if (d < near) near = d;
          for (const [sx, sy] of b.slots) {
            const e = Math.sqrt((X - sx) * (X - sx) + (Y - sy) * (Y - sy)) - 0.3;
            if (e < near) near = e;
          }
        }
        const base = 1 - step(0.15, 0.75, near + (n2 - 0.5) * 0.6);
        const patch = step(0.56, 0.72, fbm(X * 1.1 + 40, Y * 1.1 + 3, s0 + 7)) * 0.5;
        for (let q = 0; q < 3; q++) {
          let v = M.a[q] + (M.b[q] - M.a[q]) * g;
          v += (M.dirt[q] - v) * Math.max(patch, verge * 0.8, base * 0.9);
          v += (M.sand[q] * (0.9 + n2 * 0.2) - v) * sand;
          v += (M.road[q] * (0.88 + n2 * 0.24) - v) * road;
          v *= 1 - rut * 0.28;
          if (ds < 0.1) v *= 0.66 + ds * 3.4; // 젖은 모래
          col[o + q] = v;
        }
        high[k] = 0.25 + n1 * 0.5 * (1 - sand) + n2 * 0.5 * (1 - sand * 0.6) - road * 0.16 - rut * 0.1 + step(0, 0.5, ds) * 0.3;
      }
    }
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const c = cv.getContext('2d');
    const img = c.createImageData(w, h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        // 왼쪽 위 빛 — 높이 차이로 음영을 만든다
        const up = high[Math.max(0, j - 1) * w + Math.max(0, i - 1)];
        const dn = high[Math.min(h - 1, j + 1) * w + Math.min(w - 1, i + 1)];
        const lit = 1 + Math.max(-0.4, Math.min(0.4, (dn - up) * T * (wet[k] ? 0.09 : 0.05)));
        const grain = (hash(i, j, 3) - 0.5) * (wet[k] ? 4 : 13);
        for (let q = 0; q < 3; q++) img.data[k * 4 + q] = col[k * 3 + q] * lit + grain;
        img.data[k * 4 + 3] = 255;
      }
    }
    c.putImageData(img, 0, 0);
    c.save();
    c.scale(T, T);
    // 나무·바위 — 길과 기지를 피해서
    for (let i = 0; i < 900; i++) {
      const X = hash(i, 1, 51 + look) * W;
      const Y = hash(i, 2, 51 + look) * H;
      const ds = toRing(X, Y, W, H, SEA);
      const dr = Math.abs(toRing(X, Y, W, H, ROAD));
      if (ds < 0.55 || dr < 0.55) continue;
      if (layout.bases.some((b) => (X - b.x) ** 2 + (Y - b.y) ** 2 < 2.4 || b.slots.some(([x, y]) => (X - x) ** 2 + (Y - y) ** 2 < 0.62))) continue;
      const r = hash(i, 3, 51);
      if (r < M.trees * (0.35 + step(0.4, 0.62, fbm(X * 0.6, Y * 0.6, 88)))) {
        const R = 0.14 + hash(i, 4, 51) * 0.13;
        c.fillStyle = 'rgba(0,0,0,0.4)';
        c.beginPath();
        c.ellipse(X + R * 0.45, Y + R * 0.65, R * 1.05, R * 0.95, 0, 0, TAU);
        c.fill();
        for (let a = 0; a < 7; a++) {
          const A = (a / 6) * TAU + r * 9;
          const d = a < 6 ? R * 0.52 : 0;
          const q = R * (a < 6 ? 0.5 : 0.6);
          const x = X + Math.cos(A) * d;
          const y = Y + Math.sin(A) * d;
          disc(c, x, y, q);
          c.fillStyle = rad(c, x, y, q, ...M.tree);
          c.fill();
        }
      } else if (r > 1 - M.rock * 0.5) {
        const R = 0.05 + hash(i, 5, 51) * 0.09;
        const pts = [];
        for (let a = 0; a < 7; a++) {
          const q = R * (0.75 + hash(a, i, 45) * 0.5);
          pts.push([X + Math.cos((a / 7) * TAU) * q, Y + Math.sin((a / 7) * TAU) * q * 0.8]);
        }
        c.fillStyle = 'rgba(0,0,0,0.35)';
        poly(c, pts.map(([a, b]) => [a + R * 0.35, b + R * 0.45]));
        c.fill();
        poly(c, pts);
        paint(c, lin(c, X - R, Y - R, X + R, Y + R, '#b0ada6', '#726f6a', '#3b3a38'), 'rgba(0,0,0,0.35)', 0.01);
      }
    }
    // 부두
    for (const b of layout.bases) {
      const dx = b.port[0] - b.x;
      const dy = b.port[1] - b.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      c.save();
      c.translate(b.x, b.y);
      c.rotate(Math.atan2(dy, dx));
      for (const [y, a, z] of [[-0.19, 1.3, len + 0.05], [0.19, 1.3, len + 0.05]]) {
        c.fillStyle = 'rgba(0,0,0,0.38)';
        c.fillRect(a + 0.05, y - 0.02, z - a, 0.16);
        c.fillStyle = lin(c, 0, y - 0.07, 0, y + 0.07, '#a79f90', '#7b7468', '#4c473e');
        c.fillRect(a, y - 0.07, z - a, 0.14);
        c.strokeStyle = 'rgba(20,16,10,0.55)';
        c.lineWidth = 0.012;
        for (let x = a; x < z; x += 0.1) {
          c.beginPath();
          c.moveTo(x, y - 0.07);
          c.lineTo(x, y + 0.07);
          c.stroke();
        }
      }
      c.restore();
    }
    // 가장자리를 어둡게
    const R = Math.max(W, H);
    c.fillStyle = stops(c.createRadialGradient(W / 2, H / 2, R * 0.34, W / 2, H / 2, R * 0.74), ['rgba(0,0,0,0)', 'rgba(0,0,0,0.1)', 'rgba(0,0,0,0.5)']);
    c.fillRect(0, 0, W, H);
    c.restore();
    grounds.key = key;
    grounds.cv = cv;
    return cv;
  }

  /** 물결 — 이음새 없는 무늬 한 장을 서로 다른 빠르기로 두 겹 흘린다 */
  let ripple = null;
  function water(c, W, H, SEA, now, size) {
    if (!ripple) {
      const N = 256;
      const P = 8;
      ripple = document.createElement('canvas');
      ripple.width = ripple.height = N;
      const q = ripple.getContext('2d');
      const img = q.createImageData(N, N);
      const wrap = (x, y, p, s) => {
        const x0 = Math.floor(x);
        const y0 = Math.floor(y);
        let u = x - x0;
        let v = y - y0;
        u = u * u * (3 - 2 * u);
        v = v * v * (3 - 2 * v);
        const g = (a, b) => hash(((a % p) + p) % p, ((b % p) + p) % p, s);
        const a = g(x0, y0);
        const b = g(x0 + 1, y0);
        const d = g(x0, y0 + 1);
        const e = g(x0 + 1, y0 + 1);
        return a + (b - a) * u + (d - a) * v + (a - b - d + e) * u * v;
      };
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const x = (i / N) * P;
          const y = (j / N) * P * 2;
          const n = wrap(x, y, P * 2, 5) * 0.62 + wrap(x * 2, y * 2, P * 4, 6) * 0.38;
          const r = 1 - Math.abs(2 * n - 1);
          const k = (j * N + i) * 4;
          img.data[k] = 214;
          img.data[k + 1] = 238;
          img.data[k + 2] = 244;
          img.data[k + 3] = Math.max(0, r - 0.86) * 7 * 190;
        }
      }
      q.putImageData(img, 0, 0);
    }
    c.save();
    c.beginPath();
    c.ellipse((W / 2) * size, (H / 2) * size, (SEA[0] - 0.12) * size, (SEA[1] - 0.12) * size, 0, 0, TAU);
    c.clip();
    const t = now / 1000;
    const k = (size * 5) / 256;
    for (const [vx, vy, a, z] of [[0.16, 0.05, 0.13, 1], [-0.1, 0.08, 0.1, 1.45]]) {
      const p = c.createPattern(ripple, 'repeat');
      p.setTransform(new DOMMatrix([k * z, 0, 0, k * z, t * vx * size, t * vy * size]));
      c.globalAlpha = a;
      c.fillStyle = p;
      c.fillRect(0, 0, W * size, H * size);
    }
    c.restore();
  }

  /** 배가 지나간 물살. v: 0~1 빠르기 */
  function wake(c, x, y, size, angle, L, v) {
    if (v < 0.05) return;
    const s = soft('wake', (q) => {
      q.fillStyle = 'rgba(0,0,0,0)';
      q.lineCap = 'round';
      for (let i = 0; i < 26; i++) {
        const k = i / 26;
        q.fillStyle = `rgba(228,244,248,${0.5 * (1 - k)})`;
        for (const m of [-1, 1]) {
          disc(q, 92 - k * 90, 48 + m * (6 + k * 30), 3.4 - k * 1.8);
          q.fill();
        }
        disc(q, 60 - k * 58, 48 + (hash(i, 1, 9) - 0.5) * 12, 4.5 - k * 2);
        q.fillStyle = `rgba(228,244,248,${0.3 * (1 - k)})`;
        q.fill();
      }
    });
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.globalAlpha *= Math.min(0.75, v);
    c.drawImage(s, -size * L * 1.15, -size * L * 0.42, size * L * 1.5, size * L * 0.84);
    c.restore();
  }

  /** 버튼·글 안에 넣는 작은 그림. kind: 0~5 유닛, 시설 이름, 'hq' */
  function icon(kind, px, lv = 1, team = '#8a949c') {
    const cv = document.createElement('canvas');
    const dpr = Math.max(2, window.devicePixelRatio || 1);
    const W = typeof kind === 'number' ? 1.62 : 1; // 배는 옆으로 길다
    cv.width = Math.round(px * W * dpr);
    cv.height = Math.round(px * dpr);
    cv.style.width = px * W + 'px';
    cv.style.height = px + 'px';
    cv.className = 'ic';
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    const x = (px * W) / 2;
    const y = px / 2;
    if (kind === 'hq') hq(c, lv, team, x, y, px * 0.47);
    else if (typeof kind === 'number') unit(c, kind, lv, team, x, y, kind < 3 ? (px * W * 0.94) / (SHIP[lv - 1][kind].L + (lv === 1 ? 0.24 : 0.05)) : px * (kind === 3 ? 1.35 : 1.16), { angle: 0 });
    else building(c, kind, lv, x, y, px * 0.98, { angle: -Math.PI / 4 });
    return cv;
  }

  const lengthOf = (cls, era) => SHIP[era - 1][cls].L;
  return { unit, building, lot, hq, ruin, ground, water, wake, icon, glow, puff, box, disc, mix, lengthOf, RIM, CHIMNEY };
})();
