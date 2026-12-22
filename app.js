/* Rolig · EMDR – bilateral stimulation
   Bold, bilateral lyd og binaural baggrund. Ingen afhængigheder. */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ================= Indstillinger ================= */
  const STORE = 'rolig-emdr-v1';
  const DEFAULTS = {
    speed: 1.1,          // skift pr. sekund (side til side)
    motion: 'sine',      // sine | linear
    ballSize: 8,         // % af korteste skærmside
    ballColor: '#f4c59a',
    glow: true,
    bgColor: '#000000',
    bilType: 'tone',     // off | tone | chime | drop | glide
    bilPitch: 330,
    bilVol: 0.6,
    beat: 'off',         // off | delta | theta | alpha
    tones: [],
    noise: false,
    bgVol: 0.45,
    setMode: 'endless',  // endless | timed
    setLen: 30,          // sekunder pr. sæt
    pauseOn: false,      // pause med vejrtrækning mellem sæt
    pauseLen: 30,        // sekunder
    breathGuide: true,
    setsTotal: 0,        // 0 = uendeligt mange sæt
    vibrate: false,
    vibStrength: 35,     // millisekunder pr. vibration
  };

  let S = load();
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE) || '{}');
      const s = { ...DEFAULTS };
      for (const k in DEFAULTS) if (k in raw && typeof raw[k] === typeof DEFAULTS[k]) s[k] = raw[k];
      if (!Array.isArray(s.tones)) s.tones = [];
      // fra den første version: "duration" blev til timede sæt
      if (typeof raw.duration === 'number' && raw.duration > 0 && !('setMode' in raw)) {
        s.setMode = 'timed'; s.setLen = raw.duration;
      }
      return s;
    } catch { return { ...DEFAULTS }; }
  }
  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {}
    }, 150);
  }

  const BEATS = {
    delta: { carrier: 136.1, beat: 2.5, hint: '2,5 Hz · dyb afslapning' },
    theta: { carrier: 174, beat: 6, hint: '6 Hz · ro og indre fokus' },
    alpha: { carrier: 200, beat: 10, hint: '10 Hz · afslappet nærvær' },
    off: { hint: '' },
  };

  /* ================= Lyd ================= */
  const A = {
    ctx: null,
    init() {
      if (this.ctx) return;
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
      const c = this.ctx = new C({ latencyHint: 'playback' });

      this.master = c.createGain();
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -4; comp.knee.value = 4; comp.ratio.value = 20;
      comp.attack.value = 0.004; comp.release.value = 0.35;
      this.master.connect(comp).connect(c.destination);

      this.bil = c.createGain();
      this.bil.connect(this.master);

      // Lille, blød rumklang – kun en antydning, så venstre/højre forbliver tydeligt
      this.verbIn = c.createGain();
      this.verbIn.gain.value = 0.13;
      const echo = c.createDelay(0.5); echo.delayTime.value = 0.085;
      const soft = c.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 1800;
      this.verbIn.connect(echo).connect(soft).connect(this.bil);

      this.bg = c.createGain();
      this.bg.gain.value = 0;
      this.bg.connect(this.master);

      this.setVolumes();
    },
    resume() {
      this.init();
      if (this.ctx && this.ctx.state !== 'running') this.ctx.resume();
    },
    impulse(sec) {
      const c = this.ctx, len = Math.floor(c.sampleRate * sec);
      const buf = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      return buf;
    },
    get latency() {
      const c = this.ctx;
      return Math.min(0.12, (c.outputLatency || 0) || (c.baseLatency || 0));
    },
    setVolumes() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this.bil.gain.setTargetAtTime(S.bilVol * S.bilVol * 1.5, t, 0.05);
      if (this.bgOn) this.bg.gain.setTargetAtTime(S.bgVol * S.bgVol * 1.2, t, 0.1);
    },
    panner(side) {
      const c = this.ctx;
      if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = side; return p; }
      const p = c.createPanner(); p.panningModel = 'equalpower';
      p.setPosition(side, 0, 1 - Math.abs(side)); return p;
    },

    /* Ét bilateralt anslag. side: -1 venstre, 1 højre. delay: sek. til bolden rammer kanten */
    hit(side, delay = 0) {
      if (!this.ctx || S.bilType === 'off' || S.bilType === 'glide') return;
      const c = this.ctx;
      const t = Math.max(c.currentTime + 0.005, c.currentTime + delay - this.latency);
      const f = S.bilPitch;
      const pan = this.panner(side * 0.92);
      const out = c.createGain();
      out.gain.value = 0;
      out.connect(pan);
      pan.connect(this.bil);
      pan.connect(this.verbIn);
      const oscs = [];
      const osc = (type, freq, gain) => {
        const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
        const g = c.createGain(); g.gain.value = gain;
        o.connect(g).connect(out); oscs.push(o); return o;
      };
      let end;
      if (S.bilType === 'tone') {
        osc('sine', f, 1); osc('sine', f * 2, 0.08); osc('triangle', f, 0.12);
        out.gain.setValueAtTime(0, t);
        out.gain.linearRampToValueAtTime(0.42, t + 0.018);
        out.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        end = t + 0.6;
      } else if (S.bilType === 'chime') {
        // Blød, klokkeagtig – inharmoniske partialer med hver sit henfald
        const parts = [[1, 1, 1.6], [2.76, 0.28, 0.9], [5.4, 0.09, 0.45], [2, 0.12, 1.1]];
        for (const [m, g, d] of parts) {
          const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f * m;
          const e = c.createGain(); e.gain.setValueAtTime(0, t);
          e.gain.linearRampToValueAtTime(g * 0.34, t + 0.004);
          e.gain.exponentialRampToValueAtTime(0.0001, t + d);
          o.connect(e).connect(out); oscs.push(o);
        }
        out.gain.setValueAtTime(1, t);
        end = t + 1.7;
      } else if (S.bilType === 'drop') {
        const o = osc('sine', f * 2.4, 1);
        o.frequency.setValueAtTime(f * 2.4, t);
        o.frequency.exponentialRampToValueAtTime(f * 1.05, t + 0.09);
        out.gain.setValueAtTime(0, t);
        out.gain.linearRampToValueAtTime(0.5, t + 0.006);
        out.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        end = t + 0.32;
      }
      oscs.forEach(o => { o.start(t); o.stop(end); });
      oscs[0].onended = () => { try { out.disconnect(); pan.disconnect(); } catch {} };
    },

    /* Blød klokke i midten – markerer pause og afslutning */
    cue() {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime + 0.02;
      const out = c.createGain(); out.gain.value = 0.5;
      out.connect(this.bil); out.connect(this.verbIn);
      const base = 523.25;
      [[1, 0.22, 2.6], [2.01, 0.07, 1.6], [3, 0.03, 1.0], [1.5, 0.08, 2.2]].forEach(([m, gv, d]) => {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = base * m;
        const e = c.createGain(); e.gain.setValueAtTime(0, t);
        e.gain.linearRampToValueAtTime(gv, t + 0.01);
        e.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(e).connect(out); o.start(t); o.stop(t + d + 0.05);
      });
      setTimeout(() => { try { out.disconnect(); } catch {} }, 3000);
    },

    /* Glid: en vedvarende blød tone, der følger bolden */
    startGlide() {
      if (!this.ctx || this.glide) return;
      const c = this.ctx, t = c.currentTime, f = S.bilPitch;
      const pan = this.panner(0);
      const g = c.createGain(); g.gain.value = 0;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.3;
      const mk = (freq, gain, type = 'sine') => {
        const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
        const og = c.createGain(); og.gain.value = gain; o.connect(og).connect(lp); o.start(); return o;
      };
      const oscs = [mk(f, 1), mk(f * 1.5, 0.18), mk(f * 2, 0.1, 'triangle'), mk(f * 1.003, 0.5)];
      lp.connect(g).connect(pan);
      pan.connect(this.bil);
      g.gain.setTargetAtTime(0.16, t, 0.25);
      this.glide = { pan, g, oscs };
    },
    stopGlide() {
      if (!this.glide) return;
      const { g, oscs, pan } = this.glide, t = this.ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, 0.15);
      oscs.forEach(o => o.stop(t + 1));
      setTimeout(() => { try { pan.disconnect(); } catch {} }, 1200);
      this.glide = null;
    },
    updateGlide(x) {
      if (!this.glide) return;
      const p = this.glide.pan;
      const v = x * 0.92, t = this.ctx.currentTime;
      if (p.pan) p.pan.setTargetAtTime(v, t, 0.012);
      else p.setPosition(v, 0, 1 - Math.abs(v));
    },
    setGlidePitch() {
      if (!this.glide) return;
      const f = S.bilPitch, t = this.ctx.currentTime, m = [1, 1.5, 2, 1.003];
      this.glide.oscs.forEach((o, i) => o.frequency.setTargetAtTime(f * m[i], t, 0.05));
    },

    /* Baggrund: binaurale beats + tonelag + brun støj */
    buildBg() {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime;
      if (this.layer) {
        const { gain, nodes } = this.layer;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setTargetAtTime(0, t, 0.5);
        setTimeout(() => { nodes.forEach(n => { try { n.stop(); } catch {} }); try { gain.disconnect(); } catch {} }, 3500);
        this.layer = null;
      }
      const wantBeat = S.beat !== 'off', wantTones = S.tones.length > 0, wantNoise = S.noise;
      if (!wantBeat && !wantTones && !wantNoise) return;

      const gain = c.createGain(); gain.gain.value = 0;
      gain.connect(this.bg);
      gain.gain.setTargetAtTime(1, t, 0.8);
      const nodes = [];

      if (wantBeat) {
        const b = BEATS[S.beat];
        const merger = c.createChannelMerger(2);
        const bg = c.createGain(); bg.gain.value = 0.2;
        [b.carrier - b.beat / 2, b.carrier + b.beat / 2].forEach((freq, ch) => {
          const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
          o.connect(merger, 0, ch); o.start(); nodes.push(o);
        });
        merger.connect(bg).connect(gain);
      }

      if (wantTones) {
        const per = 0.16 / Math.sqrt(S.tones.length);
        S.tones.forEach((f, i) => {
          const g = c.createGain(); g.gain.value = per;
          // langsom "åndedræt"-bevægelse i styrken
          const lfo = c.createOscillator(); lfo.frequency.value = 0.05 + i * 0.023;
          const lg = c.createGain(); lg.gain.value = per * 0.45;
          lfo.connect(lg).connect(g.gain); lfo.start(); nodes.push(lfo);
          const pan = this.panner(((i % 2) ? 1 : -1) * 0.25);
          [[f, 1], [f * 1.0025, 0.6], [f / 2, 0.25]].forEach(([freq, gg]) => {
            const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
            const og = c.createGain(); og.gain.value = gg;
            o.connect(og).connect(g); o.start(); nodes.push(o);
          });
          g.connect(pan).connect(gain);
        });
      }

      if (wantNoise) {
        const len = c.sampleRate * 6;
        const buf = c.createBuffer(2, len, c.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const d = buf.getChannelData(ch); let last = 0;
          for (let i = 0; i < len; i++) {
            last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
            d[i] = last * 3.2;
          }
          // bløde overgange ved loop
          const fade = c.sampleRate * 0.5;
          for (let i = 0; i < fade; i++) { const k = i / fade; d[i] *= k; d[len - 1 - i] *= k; }
        }
        const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
        const ng = c.createGain(); ng.gain.value = 0.55;
        // langsomme bølger
        const lfo = c.createOscillator(); lfo.frequency.value = 0.08;
        const lg = c.createGain(); lg.gain.value = 0.2;
        lfo.connect(lg).connect(ng.gain); lfo.start(); nodes.push(lfo);
        src.connect(lp).connect(ng).connect(gain); src.start(); nodes.push(src);
      }
      this.layer = { gain, nodes };
    },
    startBg() {
      if (!this.ctx) return;
      this.bgOn = true;
      this.buildBg();
      this.bg.gain.cancelScheduledValues(this.ctx.currentTime);
      this.bg.gain.setTargetAtTime(S.bgVol * S.bgVol * 1.2, this.ctx.currentTime, 0.6);
    },
    stopBg() {
      if (!this.ctx) return;
      this.bgOn = false;
      const t = this.ctx.currentTime;
      this.bg.gain.cancelScheduledValues(t);
      this.bg.gain.setTargetAtTime(0, t, 0.5);
      const layer = this.layer; this.layer = null;
      if (layer) setTimeout(() => { if (!this.bgOn || this.layer !== layer) { layer.nodes.forEach(n => { try { n.stop(); } catch {} }); try { layer.gain.disconnect(); } catch {} } }, 3500);
    },
  };

  /* ================= Bolden ================= */
  const canvas = $('#stage');
  const g = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();

  // Fase i "skift": heltal = bolden er ved en kant (lige = venstre, ulige = højre)
  let phase = 0.5, schedEdge = 1, playing = false, lastT = null;
  let elapsed = 0, passes = 0, displayX = 0;
  // mode: 'idle' | 'set' (bolden bevæger sig) | 'pause' (vejrtrækning mellem sæt)
  let mode = 'idle', setsDone = 0, pauseT = 0, ballScale = 1, totalPasses = 0;

  function posAt(p) {
    const sine = -Math.cos(Math.PI * p);
    if (S.motion === 'sine') return sine;
    const f = ((p % 2) + 2) % 2;
    const tri = f < 1 ? -1 + 2 * f : 3 - 2 * f;
    return 0.86 * tri + 0.14 * sine;
  }

  function hexToRgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const luminance = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

  function draw() {
    g.clearRect(0, 0, W, H);
    const short = Math.min(W, H);
    const r0 = Math.max(6, short * S.ballSize / 200);
    const r = r0 * ballScale;
    const pad = Math.max(r0 * 1.25, Math.min(W * 0.05, 48) + r0);
    const left = pad, right = W - pad;
    const cx = left + (displayX + 1) / 2 * (right - left);
    const cy = H / 2;
    const col = hexToRgb(S.ballColor);
    const lightBg = document.body.classList.contains('light');

    if (S.glow) {
      const R = r * 4.2;
      const halo = g.createRadialGradient(cx, cy, r * 0.6, cx, cy, R);
      const a = (lightBg ? 0.22 : 0.3) * (0.85 + 0.15 * ballScale);
      halo.addColorStop(0, rgba(col, a));
      halo.addColorStop(0.35, rgba(col, a * 0.32));
      halo.addColorStop(0.7, rgba(col, a * 0.08));
      halo.addColorStop(1, rgba(col, 0));
      g.fillStyle = halo;
      g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    }

    const hi = mix(col, [255, 255, 255], 0.55);
    const lo = mix(col, [60, 40, 30], 0.28);
    const grad = g.createRadialGradient(cx - r * 0.38, cy - r * 0.42, r * 0.05, cx, cy, r * 1.02);
    grad.addColorStop(0, rgba(hi));
    grad.addColorStop(0.5, rgba(col));
    grad.addColorStop(1, rgba(lo));
    g.fillStyle = grad;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  }

  /* ---------- Vibration ---------- */
  const canVibrate = typeof navigator.vibrate === 'function';
  let vibTimers = [];
  function vibrateAt(delaySec) {
    if (!S.vibrate || !canVibrate) return;
    const id = setTimeout(() => {
      vibTimers = vibTimers.filter(x => x !== id);
      try { navigator.vibrate(Math.round(S.vibStrength)); } catch {}
    }, Math.max(0, delaySec * 1000));
    vibTimers.push(id);
  }
  function clearVib() {
    vibTimers.forEach(clearTimeout); vibTimers = [];
    if (canVibrate) try { navigator.vibrate(0); } catch {}
  }

  function frame(now) {
    const dt = lastT == null ? 0 : Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    let targetScale = 1;

    if (mode === 'set') {
      phase += S.speed * dt;
      elapsed += dt;

      // planlæg lyd og vibration lidt frem, så de rammer præcist når bolden når kanten
      const look = 0.18 + (A.ctx ? A.latency : 0);
      while ((schedEdge - phase) / S.speed < look) {
        const side = (schedEdge % 2 === 0) ? -1 : 1;
        const delay = (schedEdge - phase) / S.speed;
        if (A.ctx) A.hit(side, delay);
        vibrateAt(delay);
        schedEdge++;
      }
      while (passes < Math.floor(phase) - Math.floor(startPhase)) { passes++; totalPasses++; }

      if (S.setMode === 'timed' && elapsed >= S.setLen) endSet();
      updateStatus();
    } else if (mode === 'pause') {
      pauseT += dt;
      targetScale = updatePause();
      if (pauseT >= S.pauseLen) startSet();
      updateStatus();
    }

    ballScale += (targetScale - ballScale) * Math.min(1, dt * 7);
    displayX = posAt(phase);
    if (S.bilType === 'glide') A.updateGlide(displayX);
    draw();
    requestAnimationFrame(frame);
  }

  /* ================= Afspilning ================= */
  let startPhase = phase, wakeLock = null;

  function play() {
    if (playing) return;
    A.resume();
    playing = true;
    setsDone = 0; totalPasses = 0;
    document.body.classList.add('playing');
    $('.play-text').textContent = 'Stop';
    A.startBg();
    requestWake();
    startSet();
    wake();
  }

  function startSet() {
    mode = 'set';
    elapsed = 0; passes = 0; startPhase = phase;
    schedEdge = Math.floor(phase) + 1;
    hideBreath();
    if (S.bilType === 'glide') A.startGlide();
    updateStatus();
  }

  function endSet() {
    setsDone++;
    const more = S.pauseOn && (S.setsTotal === 0 || setsDone < S.setsTotal);
    if (more) startPause();
    else stop(true);
  }

  /* ---------- Pause med vejrtrækningsguide ---------- */
  const INHALE = 4, EXHALE = 6, CYCLE = INHALE + EXHALE, COUNTDOWN = 3;
  let breathEnd = 0, lastBreathText = '';

  function startPause() {
    mode = 'pause';
    pauseT = 0;
    clearVib();
    A.stopGlide();
    A.cue();
    easeToCenter();
    const room = S.pauseLen - COUNTDOWN - 5;
    breathEnd = S.breathGuide ? Math.max(0, Math.floor(room / CYCLE)) * CYCLE + 1.2 : 0;
    if (breathEnd > S.pauseLen - COUNTDOWN) breathEnd = 0;
    lastBreathText = '';
    $('#breath').hidden = false;
    requestAnimationFrame(() => document.body.classList.add('pausing'));
    updatePause();
  }

  let hideT;
  function hideBreath() {
    document.body.classList.remove('pausing');
    clearTimeout(hideT);
    hideT = setTimeout(() => { if (mode !== 'pause') $('#breath').hidden = true; }, 900);
  }

  function breathText(main, sub) {
    const key = main + '|' + sub;
    if (key === lastBreathText) return;
    lastBreathText = key;
    const m = $('#breathText'), s = $('#breathSub');
    m.classList.remove('in'); s.classList.remove('in');
    // lille fade mellem teksterne
    clearTimeout(breathText.t);
    breathText.t = setTimeout(() => {
      m.textContent = main; s.textContent = sub;
      m.classList.add('in'); if (sub) s.classList.add('in');
    }, 260);
  }

  // returnerer boldens ønskede skala
  function updatePause() {
    const t = pauseT, P = S.pauseLen;
    const left = P - t;
    if (left <= COUNTDOWN) {
      breathText(`Næste sæt om ${Math.max(1, Math.ceil(left))}`, 'Vend blidt tilbage til det, der dukkede op');
      return 1;
    }
    if (t < 1.2) {
      breathText(S.breathGuide && breathEnd > 0 ? 'Slip billedet et øjeblik' : 'Pause', '');
      return 1;
    }
    if (t < breathEnd) {
      const c = (t - 1.2) % CYCLE;
      if (c < INHALE) {
        const k = c / INHALE;
        breathText('Træk vejret dybt ind', 'gennem næsen');
        return 1 + 0.75 * (0.5 - 0.5 * Math.cos(Math.PI * k));
      }
      const k = (c - INHALE) / EXHALE;
      breathText('… og pust langsomt ud', 'lad skuldrene falde');
      return 1 + 0.75 * (0.5 + 0.5 * Math.cos(Math.PI * k));
    }
    breathText('Hvad lægger du mærke til nu?', 'Bare læg mærke til det – uden at analysere');
    return 1;
  }

  function stop(finished = false) {
    if (!playing) return;
    const wasPause = mode === 'pause';
    playing = false;
    mode = 'idle';
    clearVib();
    document.body.classList.remove('playing');
    hideBreath();
    $('.play-text').textContent = 'Start session';
    clearTimeout(idleTimer);
    document.body.classList.remove('idle');
    A.stopGlide();
    A.stopBg();
    releaseWake();
    if (finished) {
      toast(setsDone > 1 ? `${setsDone} sæt færdige · tag en dyb indånding` : 'Sættet er færdigt · tag en dyb indånding');
      A.cue();
    }
    if (finished || wasPause) easeToCenter();
    updateStatus();
  }

  function easeToCenter() {
    // find nærmeste fase hvor bolden står i midten (x = 0 ved p = n + 0.5)
    const target = Math.round(phase - 0.5) + 0.5;
    const from = phase, t0 = performance.now(), dur = 1100;
    const step = (t) => {
      if (mode === 'set') return;
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      phase = from + (target - from) * e;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  const fmtTime = (s) => {
    s = Math.floor(s);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  let lastStatus = '';
  function updateStatus() {
    let txt = '';
    const setInfo = S.pauseOn && S.setMode === 'timed'
      ? `Sæt ${Math.min(setsDone + 1, S.setsTotal || Infinity)}${S.setsTotal ? ' af ' + S.setsTotal : ''} · ` : '';
    if (mode === 'set') {
      txt = S.setMode === 'timed'
        ? `${setInfo}${fmtTime(Math.max(0, S.setLen - elapsed))} tilbage · ${passes} skift`
        : `${fmtTime(elapsed)} · ${passes} skift`;
    } else if (mode === 'pause') {
      txt = `Pause · ${fmtTime(Math.max(0, S.pauseLen - pauseT))} · ${setsDone}${S.setsTotal ? ' af ' + S.setsTotal : ''} sæt færdige`;
    } else if (elapsed > 0) {
      txt = setsDone > 1 ? `Sidste session: ${setsDone} sæt · ${totalPasses} skift` : `Sidste sæt: ${fmtTime(elapsed)} · ${passes} skift`;
    } else {
      txt = '';
    }
    if (txt !== lastStatus) { $('#status').textContent = txt; lastStatus = txt; }
  }

  async function requestWake() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch {}
  }
  function releaseWake() { try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });

  /* ================= Fuld skærm ================= */
  const fsEl = document.documentElement;
  const fsActive = () => document.fullscreenElement || document.webkitFullscreenElement;
  function enterZen() {
    document.body.classList.add('zen');
    document.body.classList.remove('panel-open');
    const req = fsEl.requestFullscreen || fsEl.webkitRequestFullscreen;
    if (req) { try { const p = req.call(fsEl, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch {} }
    try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch {}
    if (!playing) play();
    toastSoft('Tryk på skærmen for at vise knapperne');
  }
  function exitZen() {
    document.body.classList.remove('zen', 'peek');
    if (fsActive()) {
      const ex = document.exitFullscreen || document.webkitExitFullscreen;
      try { const p = ex.call(document); if (p && p.catch) p.catch(() => {}); } catch {}
    }
  }
  const onFsChange = () => { if (!fsActive() && document.body.classList.contains('zen')) document.body.classList.remove('zen', 'peek'); };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);

  // Under en session gemmer knapperne sig efter lidt tid uden berøring
  let idleTimer;
  function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    if (playing && !document.body.classList.contains('panel-open')) {
      idleTimer = setTimeout(() => { if (!document.body.classList.contains('panel-open')) document.body.classList.add('idle'); }, 2800);
    }
  }
  ['pointerdown', 'pointermove', 'keydown'].forEach(ev => window.addEventListener(ev, e => {
    if (ev === 'pointermove' && e.pointerType !== 'mouse') return;
    wake();
  }, { passive: true }));

  let peekTimer;
  function peek() {
    document.body.classList.add('peek');
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => document.body.classList.remove('peek'), 3200);
  }

  /* ================= UI-binding ================= */
  const fmt = {
    speed: v => `${Math.round(v * 60)} / min`,
    ballSize: v => `${Math.round(v * 10) / 10}`,
    bilPitch: v => `${Math.round(v)} Hz`,
    bilVol: v => `${Math.round(v * 100)} %`,
    bgVol: v => `${Math.round(v * 100)} %`,
    setLen: v => v < 60 ? `${v} s` : `${Math.floor(v / 60)} min${v % 60 ? ' ' + (v % 60) + ' s' : ''}`,
    pauseLen: v => `${v} s`,
    vibStrength: v => v < 25 ? 'Let' : v < 50 ? 'Mellem' : 'Kraftig',
  };

  function set(k, v) {
    S[k] = v;
    save();
    reflect();
    apply(k);
  }

  function reflect() {
    $$('[data-key]').forEach(el => {
      const k = el.dataset.key, v = S[k];
      if (el.type === 'range') {
        if (document.activeElement !== el || +el.value !== v) el.value = v;
        const p = (v - el.min) / (el.max - el.min) * 100;
        el.style.setProperty('--p', p + '%');
      } else if (el.classList.contains('toggle')) {
        el.classList.toggle('on', !!v);
        el.setAttribute('aria-checked', String(!!v));
      } else {
        const multi = el.hasAttribute('data-multi');
        const num = el.dataset.type === 'num';
        let matched = false;
        $$('[data-v]', el).forEach(b => {
          const bv = num ? parseFloat(b.dataset.v) : b.dataset.v;
          const on = multi ? v.includes(bv) : (typeof v === 'string' ? bv.toLowerCase() === v.toLowerCase() : bv === v);
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
          if (on) matched = true;
        });
        const custom = $('.custom', el);
        if (custom) {
          custom.classList.toggle('on', !matched);
          $('input', custom).value = v;
          if (!matched) custom.style.background = v;
          else custom.style.background = '';
        }
      }
    });
    $$('[data-out]').forEach(o => { const k = o.dataset.out; o.textContent = fmt[k] ? fmt[k](S[k]) : S[k]; });
    $('#beatHint').textContent = BEATS[S.beat].hint;
    $$('.timed-only').forEach(el => { el.hidden = S.setMode !== 'timed'; });
    $$('.pause-only').forEach(el => { el.hidden = !S.pauseOn; });
    $$('.vib-only').forEach(el => { el.hidden = !S.vibrate; });
    $$('.bil-only').forEach(el => { el.hidden = S.bilType === 'off'; });
    $$('.bg-only').forEach(el => { el.hidden = S.beat === 'off' && !S.tones.length && !S.noise; });
    $$('.pause-only').forEach(el => { el.hidden = !S.pauseOn || S.setMode !== 'timed'; });
    if (!canVibrate) $$('.vib-supported').forEach(el => { el.hidden = true; });
  }

  function applyColors() {
    const bg = hexToRgb(S.bgColor);
    document.body.style.backgroundColor = S.bgColor;
    document.documentElement.style.backgroundColor = S.bgColor;
    document.body.classList.toggle('light', luminance(bg) > 0.55);
    $('meta[name=theme-color]').setAttribute('content', S.bgColor);
    document.documentElement.style.setProperty('--accent', S.ballColor);
  }

  let previewSide = 1;
  function apply(k) {
    switch (k) {
      case 'bgColor': case 'ballColor': applyColors(); break;
      case 'bilVol': case 'bgVol': A.setVolumes(); break;
      case 'beat': case 'tones': case 'noise':
        if (playing) A.buildBg();
        break;
      case 'bilType':
        if (mode === 'set') { S.bilType === 'glide' ? A.startGlide() : A.stopGlide(); }
        else preview();
        break;
      case 'vibrate':
        if (S.vibrate && !canVibrate) toast('Din enhed understøtter ikke vibration');
        else if (S.vibrate) navigator.vibrate([S.vibStrength, 160, S.vibStrength]);
        if (!S.vibrate) clearVib();
        break;
      case 'vibStrength':
        clearTimeout(apply.vt);
        apply.vt = setTimeout(() => { if (canVibrate) navigator.vibrate(S.vibStrength); }, 120);
        break;
      case 'setMode':
        if (S.setMode === 'endless' && mode === 'pause') startSet();
        break;
      case 'bilPitch':
        A.setGlidePitch();
        if (!playing) previewSoon();
        break;
    }
  }

  function preview() {
    if (S.bilType === 'off' || S.bilType === 'glide') return;
    A.resume();
    previewSide = -previewSide;
    A.hit(previewSide, 0.03);
  }
  let pvTimer;
  function previewSoon() { clearTimeout(pvTimer); pvTimer = setTimeout(preview, 180); }

  function bind() {
    $$('[data-key]').forEach(el => {
      const k = el.dataset.key;
      if (el.type === 'range') {
        el.addEventListener('input', () => set(k, parseFloat(el.value)));
      } else if (el.classList.contains('toggle')) {
        el.addEventListener('click', () => set(k, !S[k]));
      } else {
        el.addEventListener('click', e => {
          const b = e.target.closest('[data-v]');
          if (!b) return;
          let v = el.dataset.type === 'num' ? parseFloat(b.dataset.v) : b.dataset.v;
          if (el.hasAttribute('data-multi')) {
            const arr = [...S[k]];
            const i = arr.indexOf(v);
            i >= 0 ? arr.splice(i, 1) : arr.push(v);
            set(k, arr);
          } else set(k, v);
        });
        const ci = $('input[type=color]', el);
        if (ci) ci.addEventListener('input', () => set(k, ci.value));
      }
    });

    $('#btnPlay').addEventListener('click', () => (playing ? stop() : play()));
    $('#btnSkip').addEventListener('click', e => { e.stopPropagation(); if (mode === 'pause') startSet(); });
    $('#btnSettings').addEventListener('click', () => {
      A.init();
      document.body.classList.toggle('panel-open');
    });
    $('#btnClose').addEventListener('click', () => document.body.classList.remove('panel-open'));
    $('#btnFull').addEventListener('click', () => {
      document.body.classList.contains('zen') ? exitZen() : enterZen();
    });
    $('#btnReset').addEventListener('click', () => {
      S = { ...DEFAULTS, tones: [] };
      save(); reflect(); applyColors(); A.setVolumes();
      if (playing) { A.buildBg(); A.stopGlide(); if (S.bilType === 'glide' && mode === 'set') A.startGlide(); }
      toast('Indstillinger nulstillet');
    });

    canvas.addEventListener('click', () => {
      if (document.body.classList.contains('zen')) {
        document.body.classList.contains('peek') ? document.body.classList.remove('peek') : peek();
      } else if (document.body.classList.contains('panel-open')) {
        document.body.classList.remove('panel-open');
      }
    });
    $('#ui').addEventListener('pointerdown', () => { if (document.body.classList.contains('peek')) peek(); });

    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
      if (e.code === 'Space') { e.preventDefault(); playing ? stop() : play(); }
      else if (e.key === 'f' || e.key === 'F') { document.body.classList.contains('zen') ? exitZen() : enterZen(); }
      else if (e.key === 'Escape') { document.body.classList.remove('panel-open'); if (document.body.classList.contains('zen') && !fsActive()) exitZen(); }
      else if (e.target.type !== 'range' && (e.key === 'ArrowRight' || e.key === 'ArrowUp')) set('speed', Math.min(2.5, Math.round((S.speed + 0.05) * 100) / 100));
      else if (e.target.type !== 'range' && (e.key === 'ArrowLeft' || e.key === 'ArrowDown')) set('speed', Math.max(0.3, Math.round((S.speed - 0.05) * 100) / 100));
    });
  }

  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }
  let shownZenHint = false;
  function toastSoft(msg) { if (!shownZenHint) { shownZenHint = true; toast(msg, 2400); } }

  /* ================= Start ================= */
  bind();
  reflect();
  applyColors();
  updateStatus();
  requestAnimationFrame(frame);

  if ('serviceWorker' in navigator && window.isSecureContext) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded && !playing) { reloaded = true; location.reload(); }
    });
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js')
      .then(r => r.update && r.update()).catch(() => {}));
  }
})();
