/**
 * THE EYE IN THE ABYSS: the sound of the epilogue, synthesised in Web Audio (no sample files).
 *
 *   beds    wind, sub-rumble, torch crackle, an organic 27 Hz tremor, a slow breath: levels are pure functions of the sequence time `u`
 *   events  drips, stone creaks, falling grit, flame stutters, the eyelid, the impact, the growl: a sorted table of (u, synth) scheduled with a
 *           short look-ahead on the AudioContext clock
 *   room    one convolution reverb (generated impulse response: 5 s, darkening) shared by everything; the reveal opens its send for a moment
 *
 * The sequence clock is the AUDIO clock whenever the context is running (so picture and sound can never drift, even if frames stall); until
 * the visitor's first click or key press (browsers keep audio suspended) the picture runs on frame time and the sound simply joins in.
 */
const S = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mulberry = (a) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** the reveal, in sequence seconds: the lid twitches at T_LID, the eye is open by T_OPEN */
export const T_LID = 47.0; // the first twitch of the lid
export const T_BANG = 47.82; // the lid is more than half open: the pupil, the sound, the shake

/** how loud each bed is at sequence time u */
function levels(u) {
  const tension = S(30, 43, u);
  const hush = S(43.6, 44.8, u) * (1 - S(47.1, 47.45, u)); // the pause before the eye: almost nothing
  const after = S(47.8, 51, u);
  const out = 1 - S(70.5, 75.5, u);
  const wind = (0.085 * S(0.6, 7, u) * (1 + 0.45 * tension) * (1 - 0.8 * hush) * (1 - 0.35 * after) + 0.0) * out;
  const rumble = (0.1 * S(1, 9, u) + 0.12 * tension) * (1 - 0.88 * hush) * (1 - S(47.2, 47.55, u) * (1 - S(47.78, 47.95, u))) * out + 0.11 * after * out;
  const crackle = 0.05 * S(1.5, 5, u) * (1 - 0.5 * S(40.5, 44, u)) * (1 - 0.75 * hush) * out;
  const organic = (0.09 * S(33, 46, u) * (1 - hush * 0.7) + 0.075 * after) * out;
  const breath = 0.3 * S(49.5, 56, u) * out;
  return { wind, rumble, crackle, organic, breath };
}

function buildEvents() {
  const ev = [];
  const add = (u, k, a) => ev.push({ u, k, a });
  const r = mulberry(4417);
  // water: sparse, far, never regular
  let t = 3.2;
  while (t < 70) {
    add(t, 'drip', { f: 1300 + r() * 1500, pan: r() * 2 - 1, g: 0.5 + r() * 0.5, far: r() });
    t += 2.6 + r() * 6.5;
  }
  // an echo of two drips right in the hush: they make the silence audible
  add(44.9, 'drip', { f: 1850, pan: -0.5, g: 0.55, far: 0.9 });
  add(46.1, 'drip', { f: 1500, pan: 0.6, g: 0.4, far: 1 });
  // stone and rope: the bridge answers the weight on it
  for (const [u, g] of [[9.5, 0.45], [19.5, 0.5], [27.5, 0.55], [36.3, 0.8], [41.2, 0.95], [52.5, 0.6], [61.0, 0.5]]) add(u, 'creak', { g, f: 60 + r() * 22, dur: 1.1 + r() * 1.2 });
  // grit coming down from a ceiling that has not moved in ten thousand years
  for (const u of [33.6, 34.3, 34.9, 35.8, 36.4, 37.9, 39.3]) add(u, 'tick', { f: 2200 + r() * 2600, g: 0.4 + r() * 0.4, pan: r() * 2 - 1 });
  // flames that stutter as if something drew on them
  add(33.0, 'flameStutter', { g: 0.8 });
  add(38.2, 'flameStutter', { g: 0.9 });
  add(42.6, 'flameStutter', { g: 0.7 });
  add(41.6, 'throat', { g: 1 }); // the deep organic vibration, hardly there
  // THE REVEAL
  add(T_LID - 0.02, 'lidTwitch', { g: 0.8 });
  add(T_LID + 0.46, 'lidOpen', { g: 1 }); // the wet sweep of the lid, as the real opening starts
  add(T_BANG - 0.07, 'growl', { g: 1 });
  add(T_BANG, 'impact', { g: 1 });
  add(T_BANG, 'swell', {});
  add(T_BANG + 0.14, 'lidOpen', { g: 0.7 });
  // after: the creature breathes; one distant answer of the cave
  add(58.0, 'exhale', { g: 1 });
  add(66.0, 'exhale', { g: 0.85 });
  add(54.0, 'growlLow', { g: 0.55 });
  return ev.sort((a, b) => a.u - b.u);
}

export function createAbyssAudio() {
  let ctx = null;
  let g = null; // the graph
  let t0 = 0;
  let synced = false;
  let muted = false;
  let evIdx = 0;
  const events = buildEvents();
  const listeners = [];

  const ensure = () => {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC({ latencyHint: 'playback' });
    return ctx;
  };

  const noiseBuf = (c, sec, kind) => {
    const n = Math.floor(sec * c.sampleRate);
    const b = c.createBuffer(1, n, c.sampleRate);
    const d = b.getChannelData(0);
    const r = mulberry(kind === 'pink' ? 11 : kind === 'brown' ? 23 : kind === 'crackle' ? 37 : 5);
    if (kind === 'white') for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
    else if (kind === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < n; i++) {
        const w = r() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    } else if (kind === 'brown') {
      let last = 0;
      for (let i = 0; i < n; i++) {
        last = (last + 0.02 * (r() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
    } else {
      // torch crackle: sparse little pops with tails
      for (let i = 0; i < n; i++) d[i] = 0;
      let i = 0;
      while (i < n) {
        i += Math.floor((0.004 + r() * r() * 0.16) * c.sampleRate);
        const len = Math.floor((0.0008 + r() * 0.004) * c.sampleRate);
        const amp = (0.2 + r() * 0.8) * (r() < 0.12 ? 1 : 0.4);
        for (let k = 0; k < len && i + k < n; k++) d[i + k] += (r() * 2 - 1) * amp * Math.exp(-k / (len * 0.35));
      }
    }
    return b;
  };

  const impulse = (c, sec, damp) => {
    const n = Math.floor(sec * c.sampleRate);
    const b = c.createBuffer(2, n, c.sampleRate);
    const r = mulberry(901);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const tt = i / c.sampleRate;
        const k = Math.min(0.97, 0.15 + tt * 0.16); // the tail darkens as it decays
        lp = lp * k + (r() * 2 - 1) * (1 - k);
        d[i] = lp * Math.exp(-tt * damp) * (tt < 0.045 ? tt / 0.045 : 1);
      }
    }
    return b;
  };

  const softClip = (k) => {
    const cv = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) {
      const x = (i / 1023.5) - 1;
      cv[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return cv;
  };

  function build() {
    const c = ctx;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.012;
    comp.release.value = 0.35;
    const master = c.createGain();
    master.gain.value = 0;
    comp.connect(master);
    const muteG = c.createGain();
    muteG.gain.value = muted ? 0 : 1;
    master.connect(muteG);
    muteG.connect(c.destination);
    const dry = c.createGain();
    dry.connect(comp);
    const conv = c.createConvolver();
    conv.buffer = impulse(c, 5.2, 1.5);
    const revIn = c.createGain();
    revIn.gain.value = 0.4;
    revIn.connect(conv);
    const revOut = c.createGain();
    revOut.gain.value = 0.95;
    conv.connect(revOut);
    revOut.connect(comp);
    const bus = (node, wet = 0.3, pan = 0) => {
      let src = node;
      if (pan !== 0 && c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = pan;
        node.connect(p);
        src = p;
      }
      src.connect(dry);
      if (wet > 0) {
        const s = c.createGain();
        s.gain.value = wet;
        src.connect(s);
        s.connect(revIn);
      }
    };
    const white = noiseBuf(c, 3, 'white');
    const pink = noiseBuf(c, 9, 'pink');
    const brown = noiseBuf(c, 9, 'brown');
    const crack = noiseBuf(c, 4.3, 'crackle');
    const loop = (buf, rate = 1) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start();
      return s;
    };
    const filt = (type, f, q = 0.7) => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    const gain = (v = 0) => {
      const n = c.createGain();
      n.gain.value = v;
      return n;
    };

    // ---- beds
    const windG = gain();
    const wbp = filt('bandpass', 290, 0.9);
    const wlfo = c.createOscillator();
    wlfo.frequency.value = 0.055;
    const wlg = gain(120);
    wlfo.connect(wlg);
    wlg.connect(wbp.frequency);
    wlfo.start();
    loop(pink).connect(wbp);
    wbp.connect(filt('lowpass', 1100, 0.5)).connect(windG);
    bus(windG, 0.55);

    const rumG = gain();
    loop(brown).connect(filt('lowpass', 95, 0.7)).connect(rumG);
    for (const f of [36.8, 39.1, 55.4]) {
      const o = c.createOscillator();
      o.frequency.value = f;
      const og = gain(f > 50 ? 0.12 : 0.45);
      o.connect(og);
      og.connect(rumG);
      o.start();
    }
    bus(rumG, 0.18);

    const crkG = gain();
    for (const [rate, pan] of [[1, -0.5], [0.83, 0.55]]) {
      const s = loop(crack, rate);
      s.connect(filt('highpass', 1500, 0.6)).connect(crkG);
      void pan;
    }
    bus(crkG, 0.12);

    const orgG = gain();
    const oo = c.createOscillator();
    oo.frequency.value = 27;
    const trem = c.createOscillator();
    trem.frequency.value = 0.37;
    const tremG = gain(0.5);
    const base = gain(0.5);
    trem.connect(tremG);
    oo.connect(base);
    tremG.connect(base.gain);
    base.connect(orgG);
    oo.start();
    trem.start();
    bus(orgG, 0.3);

    const brG = gain();
    const brMod = gain(0.5);
    const brLfo = c.createOscillator();
    brLfo.frequency.value = 0.15;
    const brLfoG = gain(0.5);
    brLfo.connect(brLfoG);
    brLfoG.connect(brMod.gain);
    brLfo.start();
    loop(brown, 0.8).connect(filt('lowpass', 210, 0.8)).connect(brMod);
    brMod.connect(brG);
    bus(brG, 0.4);

    // ---- one-shot voices (all take the context time t)
    const burst = (t, { buf = white, type = 'bandpass', f = 2000, f2 = 0, q = 1, a = 0.003, d = 0.05, peak = 0.3, pan = 0, wet = 0.3 }) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      const fl = filt(type, f, q);
      if (f2) {
        fl.frequency.setValueAtTime(f, t);
        fl.frequency.exponentialRampToValueAtTime(f2, t + a + d);
      }
      const e = gain();
      e.gain.setValueAtTime(0.0001, t);
      e.gain.linearRampToValueAtTime(peak, t + a);
      e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
      s.connect(fl);
      fl.connect(e);
      bus(e, wet, pan);
      s.start(t, Math.random() * 1.5);
      s.stop(t + a + d + 0.05);
    };
    const tone = (t, { type = 'sine', f0, f1, dur, a = 0.004, peak = 0.3, pan = 0, wet = 0.3 }) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const e = gain();
      e.gain.setValueAtTime(0.0001, t);
      e.gain.linearRampToValueAtTime(peak, t + a);
      e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(e);
      bus(e, wet, pan);
      o.start(t);
      o.stop(t + dur + 0.05);
    };

    const voices = {
      drip: (t, a) => {
        tone(t, { f0: a.f, f1: a.f * 0.55, dur: 0.11, peak: 0.05 * a.g, pan: a.pan, wet: 0.6 + 0.4 * a.far });
        tone(t + 0.012, { f0: a.f * 2.1, f1: a.f * 1.2, dur: 0.05, peak: 0.012 * a.g, pan: a.pan, wet: 0.8 });
      },
      tick: (t, a) => {
        burst(t, { f: a.f, q: 3, a: 0.001, d: 0.03, peak: 0.07 * a.g, pan: a.pan, wet: 0.5 });
        tone(t + 0.003, { f0: a.f * 0.35, f1: a.f * 0.2, dur: 0.05, peak: 0.012 * a.g, pan: a.pan, wet: 0.5 });
      },
      creak: (t, a) => {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(a.f * 1.4, t);
        o.frequency.exponentialRampToValueAtTime(a.f * 0.8, t + a.dur);
        const wob = c.createOscillator();
        wob.frequency.value = 9 + Math.random() * 5;
        const wg = gain(a.f * 0.12);
        wob.connect(wg);
        wg.connect(o.frequency);
        const bp = filt('bandpass', 170 + Math.random() * 90, 9);
        const e = gain();
        e.gain.setValueAtTime(0.0001, t);
        e.gain.linearRampToValueAtTime(0.16 * a.g, t + a.dur * 0.45);
        e.gain.exponentialRampToValueAtTime(0.0001, t + a.dur);
        o.connect(bp);
        bp.connect(filt('lowpass', 700, 0.5)).connect(e);
        bus(e, 0.5);
        o.start(t);
        wob.start(t);
        o.stop(t + a.dur + 0.1);
        wob.stop(t + a.dur + 0.1);
        burst(t + a.dur * 0.2, { buf: brown, type: 'lowpass', f: 400, a: 0.1, d: a.dur * 0.6, peak: 0.08 * a.g, wet: 0.4 });
      },
      flameStutter: (t, a) => {
        for (let i = 0; i < 5; i++) burst(t + i * 0.08, { buf: crack, type: 'highpass', f: 2400, q: 0.5, a: 0.002, d: 0.06, peak: 0.1 * a.g, pan: i % 2 ? 0.4 : -0.4, wet: 0.2 });
        burst(t, { buf: pink, type: 'bandpass', f: 600, f2: 160, q: 1.2, a: 0.02, d: 0.5, peak: 0.05 * a.g, wet: 0.5 });
      },
      throat: (t) => {
        tone(t, { f0: 31, f1: 27, dur: 4.5, a: 1.8, peak: 0.16, wet: 0.5 });
        tone(t + 0.2, { type: 'triangle', f0: 62, f1: 53, dur: 4, a: 2, peak: 0.03, wet: 0.5 });
      },
      lidTwitch: (t, a) => {
        burst(t, { f: 1700, q: 4, a: 0.002, d: 0.045, peak: 0.16 * a.g, wet: 0.6 });
        tone(t, { f0: 120, f1: 80, dur: 0.14, peak: 0.1 * a.g, wet: 0.5 });
      },
      lidOpen: (t, a) => {
        burst(t, { buf: pink, f: 600, f2: 2300, q: 4.5, a: 0.03, d: 0.5, peak: 0.34 * a.g, wet: 0.45 });
        for (let i = 0; i < 6; i++) burst(t + 0.05 + i * (0.06 + 0.02 * ((i * 7) % 3)), { type: 'highpass', f: 2800 + i * 300, q: 0.7, a: 0.001, d: 0.012 + 0.01 * (i % 2), peak: 0.18 * a.g, pan: (i % 3) - 1, wet: 0.5 });
        tone(t, { f0: 96, f1: 52, dur: 0.55, peak: 0.34 * a.g, wet: 0.5 });
      },
      impact: (t, a) => {
        tone(t, { f0: 78, f1: 22, dur: 1.7, a: 0.004, peak: 0.95 * a.g, wet: 0.35 });
        burst(t, { buf: brown, type: 'lowpass', f: 170, q: 0.7, a: 0.004, d: 0.7, peak: 0.6 * a.g, wet: 0.5 });
        burst(t, { buf: pink, type: 'bandpass', f: 900, f2: 120, q: 1.2, a: 0.003, d: 0.4, peak: 0.12 * a.g, wet: 0.8 });
      },
      growl: (t, a) => {
        const o1 = c.createOscillator();
        o1.type = 'sawtooth';
        o1.frequency.setValueAtTime(58, t);
        o1.frequency.exponentialRampToValueAtTime(33, t + 4.4);
        const o2 = c.createOscillator();
        o2.type = 'square';
        o2.frequency.setValueAtTime(29, t);
        o2.frequency.exponentialRampToValueAtTime(21, t + 4.6);
        const fm = c.createOscillator();
        fm.frequency.value = 11;
        const fmg = gain(7);
        fm.connect(fmg);
        fmg.connect(o1.frequency);
        const rough = c.createOscillator();
        rough.frequency.value = 23;
        const roughG = gain(0.25);
        const amp = gain(0.75);
        rough.connect(roughG);
        roughG.connect(amp.gain);
        const mix = gain(1);
        o1.connect(mix);
        const o2g = gain(0.6);
        o2.connect(o2g);
        o2g.connect(mix);
        const ws = c.createWaveShaper();
        ws.curve = softClip(3);
        mix.connect(ws);
        const f1 = filt('bandpass', 120, 2.2);
        const f2 = filt('bandpass', 230, 3);
        f2.frequency.setValueAtTime(230, t);
        f2.frequency.linearRampToValueAtTime(340, t + 2.6);
        const sum = gain(1);
        ws.connect(f1);
        ws.connect(f2);
        f1.connect(sum);
        f2.connect(sum);
        sum.connect(amp);
        const e = gain();
        e.gain.setValueAtTime(0.0001, t);
        e.gain.linearRampToValueAtTime(0.78 * a.g, t + 0.55);
        e.gain.setTargetAtTime(0.0001, t + 2.3, 1.15);
        amp.connect(e);
        bus(e, 0.5);
        burst(t + 0.1, { buf: brown, type: 'lowpass', f: 380, a: 0.5, d: 3.2, peak: 0.3 * a.g, wet: 0.45 });
        for (const n of [o1, o2, fm, rough]) {
          n.start(t);
          n.stop(t + 8);
        }
      },
      growlLow: (t, a) => {
        tone(t, { type: 'sawtooth', f0: 44, f1: 30, dur: 5, a: 1.4, peak: 0.12 * a.g, wet: 0.6 });
        tone(t, { f0: 23, f1: 19, dur: 5, a: 1.4, peak: 0.2 * a.g, wet: 0.4 });
      },
      exhale: (t, a) => {
        burst(t, { buf: pink, type: 'bandpass', f: 180, f2: 90, q: 0.8, a: 1.3, d: 3.2, peak: 0.16 * a.g, wet: 0.7 });
      },
      swell: (t) => {
        // the room opens up for the bang: a bigger send for a few seconds, then it settles
        revIn.gain.cancelScheduledValues(t);
        revIn.gain.setValueAtTime(0.4, t);
        revIn.gain.linearRampToValueAtTime(1.15, t + 0.4);
        revIn.gain.setTargetAtTime(0.5, t + 1.2, 2.2);
      },
    };

    g = { master, muteG, windG, rumG, crkG, orgG, brG, revIn, voices };
  }

  const api = {
    /** call from a user gesture (pointerdown / keydown / touchend) */
    unlock() {
      const c = ensure();
      if (!c) return;
      if (c.state !== 'running') c.resume().then(() => listeners.forEach((f) => f())).catch(() => {});
      else listeners.forEach((f) => f());
    },
    onUnlock(f) {
      listeners.push(f);
    },
    get running() {
      return !!ctx && ctx.state === 'running';
    },
    get synced() {
      return synced;
    },
    /** the audio clock stopped (the context was suspended): the picture carries on by frame time until it runs again */
    desync() {
      synced = false;
    },
    setMuted(m) {
      muted = m;
      if (g && ctx) g.muteG.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.04);
    },
    /** sequence time on the audio clock */
    uNow() {
      return ctx.currentTime - t0;
    },
    /** the sound joins the picture at sequence time u (the very start, or later if the visitor only now allowed audio) */
    begin(u) {
      if (!this.running) return;
      if (!g) build();
      const now = ctx.currentTime;
      t0 = now - u;
      evIdx = 0;
      while (evIdx < events.length && events[evIdx].u < u - 0.05) evIdx++;
      g.master.gain.cancelScheduledValues(now);
      g.master.gain.setValueAtTime(g.master.gain.value, now);
      g.master.gain.linearRampToValueAtTime(0.9, now + 1.6);
      synced = true;
    },
    /** per frame: the beds follow the sequence, and the events that are about to happen are queued on the audio clock */
    update(u) {
      if (!synced || !g) return;
      const c = ctx;
      const now = c.currentTime;
      const L = levels(u);
      const set = (gn, v, tc = 0.25) => gn.gain.setTargetAtTime(v, now, tc);
      set(g.windG, L.wind);
      set(g.rumG, L.rumble);
      set(g.crkG, L.crackle, 0.12);
      set(g.orgG, L.organic);
      set(g.brG, L.breath, 0.6);
      while (evIdx < events.length && events[evIdx].u <= u + 1.4) {
        const e = events[evIdx++];
        if (e.u < u - 0.05) continue;
        g.voices[e.k](now + Math.max(0, e.u - u), e.a);
      }
    },
    /** fade out (the sequence ended, or the visitor started the film again) */
    stop(sec = 1.2) {
      synced = false;
      if (!g || !ctx) return;
      const now = ctx.currentTime;
      g.master.gain.cancelScheduledValues(now);
      g.master.gain.setValueAtTime(g.master.gain.value, now);
      g.master.gain.linearRampToValueAtTime(0, now + sec);
      for (const gn of [g.windG, g.rumG, g.crkG, g.orgG, g.brG]) gn.gain.setTargetAtTime(0, now, sec * 0.4);
    },
  };
  return api;
}
