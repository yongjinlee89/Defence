'use strict';

/** 효과음 — 파일 없이 브라우저가 그 자리에서 만든다 (내려받을 것 0). 첫 클릭 뒤부터 난다 */
const SOUND = (() => {
  let ac = null;
  let out = null;
  let on = true;
  const last = {};
  try {
    on = localStorage.getItem('defense:sound') !== 'off';
  } catch {
    /* 저장소가 막힌 브라우저 — 켠 채로 둔다 */
  }

  function wake() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      out = ac.createGain();
      out.gain.value = 0.22;
      out.connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
  }
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);

  function tone(freq, at, len, type = 'triangle', vol = 1, to = freq) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    const t = ac.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + len);
  }
  function noise(at, len, freq, vol = 1) {
    const n = Math.floor(ac.sampleRate * len);
    const buf = ac.createBuffer(1, n, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ac.createBufferSource();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    f.type = 'lowpass';
    f.frequency.value = freq;
    g.gain.value = vol;
    s.buffer = buf;
    s.connect(f).connect(g).connect(out);
    s.start(ac.currentTime + at);
  }

  // [최소 간격(ms), 소리]
  const FX = {
    mg: [70, () => noise(0, 0.035, 2600, 0.16)],
    cannon: [120, () => noise(0, 0.2, 480, 0.34)],
    aa: [110, () => tone(700, 0, 0.12, 'sawtooth', 0.1, 220)],
    musket: [80, () => noise(0, 0.07, 1500, 0.14)],
    heavy: [140, () => (noise(0, 0.34, 360, 0.6), tone(90, 0, 0.22, 'sine', 0.4, 38))],
    hit: [160, () => noise(0, 0.16, 700, 0.35)],
    kill: [90, () => tone(520, 0, 0.06, 'square', 0.07, 760)],
    boom: [120, () => (noise(0, 0.5, 560, 1.1), tone(110, 0, 0.4, 'sine', 0.8, 34))],
    build: [0, () => (tone(300, 0, 0.07, 'square', 0.3), tone(450, 0.06, 0.09, 'square', 0.3))],
    up: [0, () => [440, 554, 659].forEach((f, i) => tone(f, i * 0.06, 0.12, 'triangle', 0.6))],
    sell: [0, () => (tone(880, 0, 0.06, 'square', 0.2), tone(1175, 0.06, 0.12, 'square', 0.2))],
    bomb: [0, () => (noise(0, 0.7, 700, 1.6), tone(130, 0, 0.6, 'sine', 1.2, 35))],
    era: [0, () => [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.11, 0.3, 'triangle', 0.7))],
    alarm: [0, () => [0, 0.3, 0.6].forEach((t) => tone(420, t, 0.26, 'sawtooth', 0.35, 640))],
    raid: [600, () => (tone(660, 0, 0.12, 'square', 0.3), tone(495, 0.13, 0.12, 'square', 0.3), tone(660, 0.26, 0.12, 'square', 0.3))],
    send: [0, () => tone(260, 0, 0.16, 'triangle', 0.45, 520)],
    dead: [0, () => [392, 330, 262, 196].forEach((f, i) => tone(f, i * 0.16, 0.24, 'triangle', 0.7))],
    win: [0, () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.26, 'triangle', 0.7))],
    no: [150, () => tone(180, 0, 0.12, 'square', 0.25)],
  };

  return {
    play(name) {
      if (!on || !ac || ac.state !== 'running' || document.hidden) return;
      const now = performance.now();
      const [gap, fn] = FX[name];
      if (now - (last[name] || -1e9) < gap) return;
      last[name] = now;
      fn();
    },
    get on() {
      return on;
    },
    toggle() {
      on = !on;
      try {
        localStorage.setItem('defense:sound', on ? 'on' : 'off');
      } catch {
        /* 저장이 안 되면 이번 접속에만 적용 */
      }
      if (on) wake();
      return on;
    },
  };
})();
