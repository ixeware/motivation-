'use strict';
// Procedural sound effects (WebAudio). Nothing is loaded from disk.
var GW = window.GW || (window.GW = {});

(function () {
  let ac = null, master = null, noiseBuf = null;
  let volume = 0.5, muted = false;
  const loops = {};
  let lastShot = 0;

  function ensure() {
    if (ac) {
      if (ac.state === 'suspended') ac.resume();
      return true;
    }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return false; }
    master = ac.createGain();
    master.gain.value = muted ? 0 : volume;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    master.connect(comp); comp.connect(ac.destination);
    const len = ac.sampleRate * 2;
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  function panOf(x) {
    const W = (GW.world && GW.world.L) ? GW.world.L.W : 480;
    return Math.max(-0.8, Math.min(0.8, (x / W) * 2 - 1)) * 0.7;
  }

  function out(node, pan) {
    if (ac.createStereoPanner && pan) {
      const p = ac.createStereoPanner();
      p.pan.value = pan;
      node.connect(p); p.connect(master);
    } else node.connect(master);
  }

  function env(g, t0, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dur);
  }

  function noise(o) {
    if (!ac || muted) return;
    const t0 = ac.currentTime + (o.delay || 0);
    const dur = o.dur || 0.3;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = o.type || 'lowpass';
    f.frequency.setValueAtTime(o.f0 || 1000, t0);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t0 + dur);
    f.Q.value = o.q || 0.8;
    const g = ac.createGain();
    env(g, t0, o.a || 0.004, o.gain || 0.4, dur);
    src.connect(f); f.connect(g); out(g, o.pan);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + (o.a || 0.004) + dur + 0.05);
  }

  function tone(o) {
    if (!ac || muted) return;
    const t0 = ac.currentTime + (o.delay || 0);
    const dur = o.dur || 0.2;
    const osc = ac.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0 || 440, t0);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t0 + dur);
    const g = ac.createGain();
    env(g, t0, o.a || 0.004, o.gain || 0.2, dur);
    osc.connect(g); out(g, o.pan);
    osc.start(t0); osc.stop(t0 + (o.a || 0.004) + dur + 0.05);
  }

  // Continuous sounds (flamethrower, laser, rain, rumble). make() builds the source chain.
  function setLoop(name, on, kind) {
    if (!ac) return;
    const cur = loops[name];
    if (on && !cur && !muted) {
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, ac.currentTime);
      const nodes = [];
      if (kind === 'laser') {
        const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 96;
        const o2 = ac.createOscillator(); o2.type = 'square'; o2.frequency.value = 193;
        const lfo = ac.createOscillator(); lfo.frequency.value = 7;
        const lg = ac.createGain(); lg.gain.value = 9; lfo.connect(lg); lg.connect(o1.frequency);
        const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
        o1.connect(f); o2.connect(f); f.connect(g);
        nodes.push(o1, o2, lfo);
        g.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + 0.05);
      } else {
        const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
        const f = ac.createBiquadFilter();
        let lvl = 0.2;
        if (kind === 'flame') { f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.6; lvl = 0.35; }
        else if (kind === 'rain') { f.type = 'highpass'; f.frequency.value = 2600; lvl = 0.09; }
        else if (kind === 'fizz') { f.type = 'highpass'; f.frequency.value = 4200; lvl = 0.12; }
        else if (kind === 'wind') { f.type = 'bandpass'; f.frequency.value = 340; f.Q.value = 1.8; lvl = 0.5; }
        else { f.type = 'lowpass'; f.frequency.value = 110; lvl = 0.9; } // rumble
        src.connect(f); f.connect(g);
        nodes.push(src);
        g.gain.exponentialRampToValueAtTime(lvl, ac.currentTime + 0.12);
      }
      g.connect(master);
      nodes.forEach(n => n.start());
      loops[name] = { g, nodes };
    } else if ((!on || muted) && cur) {
      const t = ac.currentTime;
      cur.g.gain.cancelScheduledValues(t);
      cur.g.gain.setValueAtTime(Math.max(0.0001, cur.g.gain.value), t);
      cur.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      cur.nodes.forEach(n => { try { n.stop(t + 0.2); } catch (e) { /* already stopped */ } });
      delete loops[name];
    }
  }

  const S = {
    ensure,
    setVolume(v) { volume = v; if (master) master.gain.value = muted ? 0 : volume; },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = muted ? 0 : volume;
      if (m) Object.keys(loops).forEach(k => setLoop(k, false));
    },
    get muted() { return muted; },
    // raw synth for weapon packs: noise({type,f0,f1,q,dur,gain,a,pan,delay}), tone({type,f0,f1,dur,gain,a,pan,delay}); pan from x via panOf(x)
    noise, tone, panOf,
    loop: setLoop,
    click() { tone({ type: 'square', f0: 900, f1: 1300, dur: 0.04, gain: 0.05 }); },
    shot(x, heavy) {
      const now = performance.now();
      if (now - lastShot < 30) return;
      lastShot = now;
      const pan = panOf(x);
      noise({ type: 'highpass', f0: heavy ? 500 : 1300, dur: heavy ? 0.22 : 0.08, gain: heavy ? 0.6 : 0.35, pan });
      tone({ type: 'square', f0: heavy ? 120 : 190, f1: 50, dur: heavy ? 0.12 : 0.06, gain: 0.14, pan });
    },
    ricochet(x) { tone({ type: 'sine', f0: 2600 + Math.random() * 900, f1: 900, dur: 0.12, gain: 0.03, pan: panOf(x) }); },
    boom(x, size) {
      const pan = panOf(x);
      const s = Math.min(1, size / 30);
      noise({ type: 'lowpass', f0: 2400, f1: 70, dur: 0.35 + s * 1.6, gain: 0.45 + s * 0.5, pan });
      tone({ type: 'sine', f0: 110, f1: 28, dur: 0.3 + s * 0.9, gain: 0.5 + s * 0.4, pan });
      noise({ type: 'bandpass', f0: 900, f1: 200, q: 0.5, dur: 0.2, gain: 0.3, pan });
    },
    crumble(x, size) {
      const pan = panOf(x);
      const s = Math.min(1, size / 3000);
      noise({ type: 'bandpass', f0: 500, f1: 120, q: 0.7, dur: 0.6 + s * 1.4, gain: 0.25 + s * 0.4, pan });
      for (let i = 0; i < 4 + s * 6; i++) noise({ type: 'bandpass', f0: 1500 + Math.random() * 2000, q: 2, dur: 0.05, gain: 0.08, delay: Math.random() * (0.6 + s), pan });
    },
    thud(x) { noise({ type: 'lowpass', f0: 380, f1: 80, dur: 0.22, gain: 0.5, pan: panOf(x) }); },
    glass(x) {
      for (let i = 0; i < 5; i++) tone({ type: 'triangle', f0: 2500 + Math.random() * 2500, dur: 0.12, gain: 0.04, delay: i * 0.02, pan: panOf(x) });
      noise({ type: 'highpass', f0: 4000, dur: 0.18, gain: 0.15, pan: panOf(x) });
    },
    whistle(x, dur) { tone({ type: 'sine', f0: 1700, f1: 420, dur, gain: 0.06, pan: panOf(x) }); },
    thunder(x) {
      noise({ type: 'highpass', f0: 1800, dur: 0.12, gain: 0.5, pan: panOf(x) });
      noise({ type: 'lowpass', f0: 700, f1: 60, dur: 2.2, gain: 0.7, delay: 0.05, pan: panOf(x) });
    },
    zap(x) {
      tone({ type: 'square', f0: 900, f1: 120, dur: 0.25, gain: 0.08, pan: panOf(x) });
      tone({ type: 'sawtooth', f0: 60, f1: 50, dur: 0.3, gain: 0.08, pan: panOf(x) });
    },
    rocket(x) { noise({ type: 'bandpass', f0: 600, f1: 2400, q: 1.2, dur: 0.5, gain: 0.35, pan: panOf(x) }); },
    throwIt(x) { noise({ type: 'bandpass', f0: 900, f1: 400, q: 2, dur: 0.18, gain: 0.12, pan: panOf(x) }); },
    fuse(x) { noise({ type: 'highpass', f0: 3500, dur: 2.0, gain: 0.08, pan: panOf(x) }); },
    plane() {
      noise({ type: 'lowpass', f0: 500, f1: 900, dur: 2.6, gain: 0.55, a: 0.6 });
      tone({ type: 'sawtooth', f0: 85, f1: 70, dur: 2.6, gain: 0.05, a: 0.6 });
    },
    nuke(x) {
      noise({ type: 'lowpass', f0: 3000, f1: 40, dur: 5.5, gain: 1.0, pan: panOf(x) });
      tone({ type: 'sine', f0: 70, f1: 20, dur: 4.5, gain: 0.9 });
      noise({ type: 'lowpass', f0: 160, f1: 50, dur: 9, gain: 0.7, delay: 0.6, a: 0.8 });
    },
    hole() {
      tone({ type: 'sine', f0: 55, f1: 28, dur: 6, gain: 0.5, a: 0.8 });
      tone({ type: 'sawtooth', f0: 110, f1: 40, dur: 6, gain: 0.04, a: 1 });
    },
    pop(x) {
      tone({ type: 'sine', f0: 60, f1: 900, dur: 0.4, gain: 0.4, pan: panOf(x) });
      noise({ type: 'lowpass', f0: 1800, f1: 120, dur: 0.9, gain: 0.6, pan: panOf(x) });
    },
    build() { tone({ type: 'triangle', f0: 520, f1: 1040, dur: 0.5, gain: 0.06 }); tone({ type: 'triangle', f0: 780, f1: 1560, dur: 0.5, gain: 0.04, delay: 0.12 }); },
    honk(x) { tone({ type: 'square', f0: 392, dur: 0.18, gain: 0.04, pan: panOf(x) }); tone({ type: 'square', f0: 494, dur: 0.18, gain: 0.03, pan: panOf(x) }); },
  };
  GW.sfx = S;
})();
