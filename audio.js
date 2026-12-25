// Procedural Web Audio SFX (no external audio assets required)
window.SFX = (() => {
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, endFreq, duration, type = "sine", gainVal = 0.14) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function noise(duration, filterFreq = 800, gainVal = 0.22) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const len = Math.floor(c.sampleRate * duration);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.frequency.exponentialRampToValueAtTime(80, now + duration);
    const g = c.createGain();
    g.gain.setValueAtTime(gainVal, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(c.destination);
    src.start(now);
  }

  return {
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    throwGrenade() {
      tone(420, 190, 0.13, "triangle", 0.12);
    },
    bounce() {
      tone(220, 140, 0.06, "square", 0.05);
    },
    explode() {
      noise(0.42, 650, 0.34);
      tone(130, 32, 0.34, "sawtooth", 0.22);
    },
    concrete() {
      noise(0.18, 420, 0.18);
      tone(170, 75, 0.16, "triangle", 0.15);
    },
    shove() {
      tone(210, 95, 0.12, "square", 0.12);
    },
    dash() {
      tone(300, 620, 0.11, "sine", 0.1);
    },
    hit() {
      tone(155, 65, 0.1, "sawtooth", 0.14);
    },
    ko() {
      tone(280, 90, 0.18, "triangle", 0.11);
    },
    spawnGroup() {
      tone(520, 680, 0.1, "square", 0.08);
      setTimeout(() => tone(680, 520, 0.12, "square", 0.08), 110);
    },
    waveClear() {
      [440, 554, 659, 880].forEach((f, idx) => {
        setTimeout(() => tone(f, f * 1.02, 0.18, "triangle", 0.12), idx * 95);
      });
    },
    victory() {
      [523, 659, 784, 1046].forEach((f, idx) => {
        setTimeout(() => tone(f, f, 0.28, "triangle", 0.15), idx * 120);
      });
    },
    gameOver() {
      [340, 290, 240, 175].forEach((f, idx) => {
        setTimeout(() => tone(f, f * 0.9, 0.25, "sawtooth", 0.12), idx * 140);
      });
    },
  };
})();
