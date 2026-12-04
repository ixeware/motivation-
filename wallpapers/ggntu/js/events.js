'use strict';
// Random events (menu tab ИВЕНТЫ): a scheduler starts one every 90-240 s; every event can also be
// fired from the menu (x, y = where the user clicked). Nobody gets hurt: people and cars are only
// thrown, knocked over, chased or carried away for a while, and always get up or run off.
var GW = window.GW || (window.GW = {});
(function () {
  const Wp = GW.weapons;
  if (!Wp || !Wp.register || !Wp.util) return;
  const U = Wp.util, GU = GW.util;
  const rnd = GU.rnd, clamp = GU.clamp, lerp = GU.lerp;
  const W = () => GW.world, FX = () => GW.fx, AC = () => GW.actors, LL = () => GW.world.L;
  const TAU = Math.PI * 2;
  const add = U.add;
  const ts = () => { const t = GW.timeScale; return t === undefined ? 1 : Math.max(0, t); };
  const SF = () => GW.sfx;
  const pan = x => (SF().panOf ? SF().panOf(x) : 0);
  const noise = o => { if (SF().noise) SF().noise(o); };
  const tone = o => { if (SF().tone) SF().tone(o); };
  const lastSnd = {};
  function ok(key, ms) { const n = performance.now(); if (n - (lastSnd[key] || 0) < ms) return false; lastSnd[key] = n; return true; }
  const alive = e => Wp.ents.indexOf(e) >= 0;
  const pick = a => a[(Math.random() * a.length) | 0];
  const ease = k => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
  const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
  const post = () => GW.post || (GW.post = { gray: 0, invert: 0, tint: null, tintA: 0 });
  const water = () => LL().waterY !== undefined;
  const indoor = () => !!(GW.world.scene && GW.world.scene.indoor);
  const F = () => GW.font;

  // =====================================================================
  // framework
  // =====================================================================
  const EV = GW.events = { enabled: true, interval: [90, 240], defs: {}, order: [], recent: [], timer: 0, last: null };
  EV.timer = rnd(EV.interval[0], EV.interval[1]);

  // Entities that change global state (time scale, post grading, borrowed actors) register a cleanup.
  // If such an entity disappears early (scene change, resize, error) the guard still restores everything.
  const guarded = new Set();
  function guard(e) { guarded.add(e); return e; }
  function finish(e) {
    e.dead = true;
    if (e.anchors) for (const a of e.anchors) a.dead = true;
    if (e.cleanup && !e.cleaned) { e.cleaned = true; try { e.cleanup(); } catch (err) { console.error(err); } }
    guarded.delete(e);
    return false;
  }
  setInterval(() => { for (const e of guarded) if (!alive(e)) finish(e); }, 250);

  // an event entity: w = 'ev_' + id so the menu's max:1 works and the scheduler can see it
  function ent(id, o) { o.w = 'ev_' + id; o.ev = id; o.t = o.t || 0; return add(o); }

  EV.running = function () { return Wp.ents.some(e => e.ev && !e.dead); };
  EV.register = function (def) {
    if (!def || !def.id || EV.defs[def.id]) return;
    EV.defs[def.id] = def; EV.order.push(def.id);
    Wp.register({
      id: 'ev_' + def.id, cat: 'event', ru: def.ru, en: def.en, cd: def.cd || 4, max: 1, icon: def.icon, iconPal: def.iconPal,
      fire(x, y) { start(def, x, y); },
    });
  };
  function start(def, x, y) {
    const L = LL();
    if (x === undefined || isNaN(x)) x = rnd(L.playW * 0.25, L.playW * 0.75);
    if (y === undefined || isNaN(y)) y = L.gy + 10;
    x = clamp(x, 8, L.playW - 8); y = clamp(y, 4, L.H - 4);
    EV.last = def.id;
    EV.recent.push(def.id); if (EV.recent.length > 8) EV.recent.shift();
    try { def.fire(x, y); } catch (err) { console.error('event ' + def.id, err); }
    return true;
  }
  EV.trigger = function (id, x, y) {
    const def = EV.defs[id];
    if (!def || U.count('ev_' + id) > 0) return false;
    return start(def, x, y);
  };
  EV.list = () => EV.order.slice();
  function eligible(def) {
    if (indoor() && !def.indoor) return false;
    if (def.when) { try { if (!def.when()) return false; } catch (e) { return false; } }
    return true;
  }
  EV.tick = function (dt) {
    hookWorld();
    tickHops(dt);
    if (!EV.enabled) return;
    EV.timer -= dt;
    if (EV.timer > 0) return;
    if (EV.running() || Wp.held || (W().rb && W().rb.active)) { EV.timer = rnd(6, 12); return; }
    const pool = EV.order.map(id => EV.defs[id]).filter(d => eligible(d) && EV.recent.indexOf(d.id) < 0);
    const all = pool.length ? pool : EV.order.map(id => EV.defs[id]).filter(eligible);
    if (all.length) {
      let sum = 0; for (const d of all) sum += d.weight || 1;
      let r = Math.random() * sum;
      for (const d of all) { r -= d.weight || 1; if (r <= 0) { EV.trigger(d.id); break; } }
    }
    const iv = EV.interval || [90, 240];
    EV.timer = rnd(iv[0], Math.max(iv[0], iv[1]));
  };
  // the scheduler rides on the weapons' frame (real time, stops while the wallpaper is paused)
  const wpUpdate = Wp.update;
  Wp.update = function (dt) { wpUpdate.apply(this, arguments); try { EV.tick(dt); } catch (err) { console.error('events', err); } };

  // Giants in the distance are drawn between the static background and the city behind (drawBg),
  // or between the city behind and the main building (drawMid).
  function layerDraw(ctx, k) {
    const t = GW.realT || 0;
    for (const e of Wp.ents) if (e[k]) { try { e[k](ctx, t); } catch (err) { e[k] = null; console.error(err); } }
  }
  function hookWorld() {
    const w = GW.world;
    if (!w) return;
    if (w.drawStatic && !w.drawStatic._ev) {
      const orig = w.drawStatic;
      w.drawStatic = function (ctx) { orig.apply(this, arguments); layerDraw(ctx, 'drawBg'); };
      w.drawStatic._ev = true;
    }
    if (w.drawBack && !w.drawBack._ev) {
      const orig = w.drawBack;
      w.drawBack = function (ctx) { orig.apply(this, arguments); layerDraw(ctx, 'drawMid'); };
      w.drawBack._ev = true;
    }
  }
  hookWorld();

  // =====================================================================
  // shared helpers
  // =====================================================================
  function sprite(rows, pal) {
    const h = rows.length; let w = 0;
    for (const r of rows) w = Math.max(w, r.length);
    const c = GU.mk(w, h), f = GU.mk(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < rows[j].length; i++) {
      const col = pal[rows[j][i]];
      if (!col) continue;
      c.x.fillStyle = col; c.x.fillRect(i, j, 1, 1);
      f.x.fillStyle = col; f.x.fillRect(w - 1 - i, j, 1, 1);
    }
    return { c: c.c, f: f.c, w, h };
  }
  // draw a sprite with its bottom-centre at (x, y)
  function spr(ctx, s, x, y, dir) { ctx.drawImage(dir < 0 ? s.f : s.c, Math.round(x - s.w / 2), Math.round(y - s.h + 1)); }
  function sprRot(ctx, s, x, y, ang, dir) {
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(ang);
    ctx.drawImage(dir < 0 ? s.f : s.c, -Math.round(s.w / 2), -Math.round(s.h / 2));
    ctx.restore();
  }
  function pline(ctx, x0, y0, x1, y1, s) {
    s = s || 1; const o = (s - 1) >> 1;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n) - o, Math.round(y0 + (y1 - y0) * i / n) - o, s, s);
  }
  function ell(ctx, x, y, rx, ry, col) { if (rx >= 0.6 && ry >= 0.6) W().pxEllipse(ctx, x, y, rx, ry, col); }
  function rect(ctx, col, x, y, w, h) { ctx.fillStyle = col; ctx.fillRect(Math.round(x), Math.round(y), w, h); }
  // cache procedurally drawn frames (big creatures): key -> canvas
  const cache = new Map();
  function cached(key, w, h, ox, oy, fn) {
    let c = cache.get(key);
    if (!c) {
      const m = GU.mk(w, h);
      m.x.translate(ox, oy); fn(m.x);
      c = m.c; cache.set(key, c);
      if (cache.size > 400) cache.delete(cache.keys().next().value);
    }
    return c;
  }

  const FREE = { walk: 1, idle: 1, phone: 1, flee: 1, cover: 1, approach: 1 };
  const free = s => !!s && FREE[s.state] === 1 && !(s.frozen > 0) && s.alpha > 0.5;
  function studs(pred) { return AC().students.filter(s => free(s) && (!pred || pred(s))); }
  function near(x, y, r, pred) {
    let best = null, bd = r;
    for (const s of AC().students) {
      if (!free(s) || (pred && !pred(s))) continue;
      const d = Math.hypot(s.x - x, (s.y - (y === null ? s.y : y)) * 1.5);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  // the crew are real people: they only get friendly gags, never targeted mishaps
  const real = s => !!(s && s.ch && !s.ch.group);
  function crew(key) { return AC().students.find(s => s.ch && s.ch.key === key && free(s)); }
  function anyCrew() { const l = AC().students.filter(s => s.ch && !s.ch.group && free(s)); return l.length ? pick(l) : null; }
  function knock(s, vx, vy) { if (s && s.state !== 'fly' && s.state !== 'inhole' && s.state !== 'enter' && s.state !== 'carried') AC().launch(s, vx, vy, rnd(-8, 8)); }
  function watch(s, x, dur) { if (!free(s)) return; s.state = 'phone'; s.phoneLeft = dur || rnd(3, 6); s.dir = s.x < x ? 1 : -1; s.flash = 0; }
  function runFrom(s, x) { if (free(s)) AC().flee(s, x); }
  function sayAt(o, text, dur) { if (GW.chars && GW.chars.sayAt) GW.chars.sayAt(o, text, dur || 3); }
  function sayS(s, text, dur) { if (s && GW.chars && GW.chars.sayText) GW.chars.sayText(s, text, dur || 3); }
  // a speech anchor for big things: the bubble sits above (x, top)
  function anchor(e) { const a = { x: 0, y: 0, fh: 1, sheet: { fh: 1 } }; (e.anchors || (e.anchors = [])).push(a); return a; }
  function setAnchor(a, x, top) { a.x = x; a.y = top + 6; }
  // people near a spectacle: some film it, some run
  function spectators(x, r, filmP) {
    for (const s of studs()) {
      if (Math.abs(s.x - x) > r) continue;
      if (Math.random() < filmP) watch(s, x, rnd(3, 7)); else runFrom(s, x);
    }
  }
  // students cheering / dancing on the spot (hop)
  const hops = new Map();
  function hop(s, dur, amp, f) { if (!s) return; hops.set(s, { t: dur, amp: amp || 2, f: f || rnd(7, 10), ph: rnd(0, 6) }); }
  function tickHops(dt) {
    for (const [s, h] of hops) {
      h.t -= dt * ts();
      if (h.t <= 0 || AC().students.indexOf(s) < 0 || (s.state !== 'idle' && s.state !== 'walk' && s.state !== 'phone' && s.state !== 'carried')) { s.hop = 0; hops.delete(s); continue; }
      h.ph += dt * ts() * h.f;
      s.hop = -Math.round(Math.abs(Math.sin(h.ph)) * h.amp);
    }
  }
  function stand(s, dur, faceX) { if (!free(s)) return; s.state = 'idle'; s.idleLeft = dur; if (faceX !== undefined) s.dir = s.x < faceX ? 1 : -1; }
  // a borrowed student: the event moves it; give() puts it back on its feet
  function borrow(s, list) { if (!s) return null; s.state = 'carried'; s.vx = 0; s.vy = 0; s.ang = 0; s.frozen = 0; s.evB = true; if (list) list.push(s); return s; }
  function give(s, mode, x) {
    if (!s || !s.evB) return;
    s.evB = false; s.alpha = 1; s.ang = 0; s.hop = 0;
    if (s.state !== 'carried' && s.state !== 'inhole') return;
    if (s.y < s.ly - 2) { AC().launch(s, rnd(-20, 20), -20, rnd(-3, 3)); return; }
    s.y = s.ly;
    if (mode === 'walk') { s.state = 'walk'; s.goal = 'pass'; s.dir = x !== undefined ? (s.x < x ? -1 : 1) : (Math.random() < 0.5 ? -1 : 1); }
    else if (mode === 'down') { s.state = 'down'; s.t = 0; s.side = Math.random() < 0.5 ? -1 : 1; s.downFor = rnd(1.2, 2.4); s.helped = false; }
    else { s.state = 'flee'; s.sp = rnd(50, 70); s.dir = x !== undefined ? (s.x < x ? -1 : 1) : (Math.random() < 0.5 ? -1 : 1); }
  }
  function cars(pred) { return AC().cars.filter(c => c.state === 'drive' && !c.boat === !water() && (!pred || pred(c))); }
  function tossCar(c, vx, vy, va) { c.state = 'fly'; c.vx = vx; c.vy = vy; c.va = va === undefined ? rnd(-5, 5) : va; c.t = 0; c.frozen = 0; c.fade = undefined; }
  function holdCars(x0, x1) { for (const c of AC().cars) if (c.state === 'drive' && c.x > x0 && c.x < x1) c.cur = 0; }
  const laneOf = c => (c.lane === 0 ? LL().carLaneFar : LL().carLaneNear);
  // shove: knock people around a point, cartoon style (never sets cars on fire)
  function shove(x, y, r, power, carsToo) {
    for (const s of AC().students) {
      if (s.state === 'inhole' || s.state === 'enter' || s.state === 'carried') continue;
      const dx = s.x - x, dy = (s.y - 5) - y, d = Math.hypot(dx, dy) + 0.01;
      if (d < r) { const f = power * (1 - d / r) * rnd(0.8, 1.2); if (f < 25 || real(s)) { runFrom(s, x); if (real(s) && f >= 25) hop(s, 0.6, 4, 10); } else knock(s, dx / d * f, -f * rnd(0.5, 0.8) - 20); }
      else if (d < r * 3) runFrom(s, x);
    }
    if (carsToo) for (const c of AC().cars) {
      if (c.state !== 'drive' && c.state !== 'wreck') continue;
      const dx = c.x - x, dy = (c.y - 4) - y, d = Math.hypot(dx, dy) + 0.01;
      if (d < r) { const f = power * (1 - d / r) * 0.5; if (f > 30) tossCar(c, dx / d * f, -f * rnd(0.6, 1)); else c.cur = 0; }
    }
  }
  // the top of the main building (or of anything solid) in a column
  function roofAt(x, layer) {
    const L = LL(), w = W();
    x = clamp(Math.round(x), 0, L.W - 1);
    const ly = layer === 'back' ? w.back : w.front;
    if (!ly) return L.gy;
    const p = ly.b.p;
    for (let y = Math.max(0, ly.bb.y0); y < L.gy; y++) if (p[y * L.W + x] >>> 24) return y;
    return L.gy;
  }
  // floating words: БАМ!, +5000, КРЯ...
  let ui = null;
  function pop(x, y, text, col, life) {
    if (!ui || !alive(ui)) ui = add({ k: 'evUi', w: 'ev_ui', persistent: true, list: [], update: uiUpdate, drawE: uiDraw });
    if (ui.list.length > 40) ui.list.shift();
    ui.list.push({ x, y, text, col: col || '#ffd23f', life: life || 1.2, max: life || 1.2 });
  }
  function uiUpdate(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) { const p = this.list[i]; p.life -= dt; p.y -= dt * 9; if (p.life <= 0) this.list.splice(i, 1); }
    return this.list.length > 0;
  }
  function uiDraw(ctx) {
    for (const p of this.list) {
      const w = F().width(p.text);
      ctx.globalAlpha = Math.min(1, p.life / 0.3);
      F().draw(ctx, p.text, Math.round(p.x - w / 2), Math.round(p.y), p.col, '#1a1e28');
    }
    ctx.globalAlpha = 1;
  }
  // flying bits: shards, hats, presents... { x, y, vx, vy, w, h, col, life, f (floor) }
  let bitsE = null;
  function bit(x, y, vx, vy, col, o) {
    if (!bitsE || !alive(bitsE)) bitsE = add({ k: 'evBits', w: 'ev_bits', persistent: true, list: [], update: bitsUpdate, draw: bitsDraw });
    if (bitsE.list.length > 300) return null;
    o = o || {};
    const b = { x, y, vx, vy, col, w: o.w || 1, h: o.h || 1, life: o.life || rnd(2, 3.5), f: o.f === undefined ? U.floorFor(y) : o.f, g: o.g === undefined ? 1 : o.g, draw: o.draw || null, rest: false, b: 0 };
    bitsE.list.push(b);
    return b;
  }
  function bitsUpdate(dt) {
    const wdt = dt * ts();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.life -= wdt;
      if (b.life <= 0) { this.list.splice(i, 1); continue; }
      if (b.rest) continue;
      b.vy += 380 * b.g * wdt; b.x += b.vx * wdt; b.y += b.vy * wdt;
      if (b.y >= b.f && b.vy > 0) { b.y = b.f; if (b.vy > 60 && b.b < 2) { b.vy *= -0.35; b.vx *= 0.5; b.b++; } else { b.rest = true; b.life = Math.min(b.life, 1.5); } }
    }
    return this.list.length > 0;
  }
  function bitsDraw(ctx, t) {
    for (const b of this.list) {
      ctx.globalAlpha = Math.min(1, b.life / 0.5);
      if (b.draw) b.draw(ctx, b, t); else rect(ctx, b.col, b.x, b.y, b.w, b.h);
    }
    ctx.globalAlpha = 1;
  }
  // a lightning bolt that only scorches the ground (calamities, cartoon zaps)
  function bolt(x, y, o) {
    o = o || {};
    const pts = U.boltPath(x + rnd(-25, 25), -4, x, y, 12, 6);
    FX().flash(o.flash === undefined ? 0.25 : o.flash, '#e8f0ff');
    SF().thunder(x);
    for (let i = 0; i < 16; i++) FX().spark(x, y, rnd(-100, 100), rnd(-130, 10), rnd(0.2, 0.5), Math.random() < 0.5 ? '#dfe9ff' : null);
    FX().light(x, y, 60, [200, 210, 255], 0.8, 0.3);
    if (y >= LL().gy) W().scorchFloor(x, y, 3);
    add({
      k: 'evBolt', w: 'ev_fx', persistent: true, pts, t: 0, update(dt) { this.t += dt; return this.t < 0.32; },
      drawE(ctx) {
        if (((this.t * 30) | 0) % 3 === 2) return;
        for (let i = 0; i < this.pts.length - 1; i++) {
          const [ax, ay] = this.pts[i], [bx, by] = this.pts[i + 1];
          ctx.globalAlpha = 0.5; ctx.fillStyle = '#9db8ff'; pline(ctx, ax - 1, ay, bx - 1, by, 1); pline(ctx, ax + 1, ay, bx + 1, by, 1);
          ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; pline(ctx, ax, ay, bx, by, 1);
        }
      },
    });
  }
  // drums, bells and tunes
  const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
  function tune(notes, o) {
    o = o || {};
    let t = o.delay || 0;
    const step = o.step || 0.16;
    for (const n of notes) {
      if (n !== null && n !== undefined) {
        const [m, len] = Array.isArray(n) ? n : [n, 1];
        if (m) tone({ type: o.type || 'triangle', f0: NOTE(m), dur: step * len * (o.legato || 0.9), gain: o.gain || 0.06, delay: t, pan: o.pan || 0, a: o.a || 0.01 });
        t += step * len;
      } else t += step;
    }
    return t;
  }
  const S = {
    thud: (x, g) => noise({ type: 'lowpass', f0: 300, f1: 60, dur: 0.35, gain: g || 0.5, pan: pan(x) }),
    stomp: (x, g) => { noise({ type: 'lowpass', f0: 220, f1: 35, dur: 0.9, gain: g || 0.7, pan: pan(x) }); tone({ type: 'sine', f0: 55, f1: 28, dur: 0.6, gain: (g || 0.7) * 0.7, pan: pan(x) }); },
    whoosh: (x, up) => noise({ type: 'bandpass', f0: up ? 400 : 1600, f1: up ? 1600 : 400, q: 1.4, dur: 0.45, gain: 0.18, pan: pan(x) }),
    honk: (x, k) => { const f = k || 1; tone({ type: 'square', f0: 392 * f, dur: 0.16, gain: 0.04, pan: pan(x) }); tone({ type: 'square', f0: 494 * f, dur: 0.16, gain: 0.03, pan: pan(x) }); },
    squeak: (x) => tone({ type: 'sine', f0: rnd(1300, 1600), f1: rnd(1800, 2300), dur: 0.09, gain: 0.05, pan: pan(x) }),
    bleat: (x) => { const f = rnd(330, 420); for (let i = 0; i < 5; i++) tone({ type: 'sawtooth', f0: f * (i % 2 ? 1.06 : 1), dur: 0.06, gain: 0.025, delay: i * 0.055, pan: pan(x) }); },
    moo: (x, up) => { tone({ type: 'sawtooth', f0: up ? 150 : 120, f1: up ? 320 : 95, dur: 0.9, gain: 0.06, a: 0.1, pan: pan(x) }); tone({ type: 'sine', f0: up ? 75 : 60, f1: up ? 160 : 48, dur: 0.9, gain: 0.08, a: 0.1, pan: pan(x) }); },
    ching: (x) => { tone({ type: 'triangle', f0: 1568, dur: 0.12, gain: 0.05, pan: pan(x) }); tone({ type: 'triangle', f0: 2093, dur: 0.25, gain: 0.05, delay: 0.07, pan: pan(x) }); },
    pop: (x) => { tone({ type: 'sine', f0: 300, f1: 900, dur: 0.08, gain: 0.08, pan: pan(x) }); },
    punch: (x) => { noise({ type: 'lowpass', f0: 900, f1: 120, dur: 0.12, gain: 0.35, pan: pan(x) }); tone({ type: 'sine', f0: 150, f1: 60, dur: 0.1, gain: 0.2, pan: pan(x) }); },
    crash: (x) => { SF().crumble(x, 400); noise({ type: 'highpass', f0: 2500, dur: 0.25, gain: 0.15, pan: pan(x) }); },
    roar: (x, big) => {
      noise({ type: 'bandpass', f0: big ? 380 : 700, f1: big ? 140 : 260, q: 1.6, dur: big ? 2.4 : 1.1, gain: big ? 0.55 : 0.4, a: 0.15, pan: pan(x) });
      tone({ type: 'sawtooth', f0: big ? 170 : 240, f1: big ? 70 : 110, dur: big ? 2.2 : 1, gain: 0.08, a: 0.15, pan: pan(x) });
      if (big) tone({ type: 'square', f0: 820, f1: 420, dur: 1.6, gain: 0.025, a: 0.3, delay: 0.2, pan: pan(x) });
    },
    beep: (f, d, g) => tone({ type: 'square', f0: f || 880, dur: d || 0.1, gain: g || 0.04 }),
    wah: () => { tune([[62, 1], [61, 1], [60, 1], [59, 3]], { type: 'triangle', step: 0.28, gain: 0.07, legato: 0.95 }); },
    chime: () => { tune([72, 76, 79, 84], { type: 'sine', step: 0.09, gain: 0.05, legato: 2.5 }); },
    jingle: (x) => { for (let i = 0; i < 3; i++) tone({ type: 'triangle', f0: rnd(2600, 3800), dur: 0.05, gain: 0.025, delay: i * 0.03, pan: pan(x) }); },
  };

  // generic car sprites (right-facing canvas + flipped), with options for ribbons, flags, colours
  function carSprite(col, o) {
    o = o || {};
    const suv = !!o.suv, w = o.w || (suv ? 20 : 17), h = suv ? 9 : 8;
    const p = GU.painter(w, h + (o.top || 0));
    const oy = o.top || 0;
    const c = GU.hex32(col), cd = GU.mix32(c, 0.72), cl = GU.mix32(c, 1.15);
    const glass = GU.hex32(o.glass || '#1b2a33'), tire = GU.hex32('#141414'), rim = GU.hex32(o.rim || '#9a9a9a');
    const head = GU.hex32('#ffe9a0'), tail = GU.hex32('#d42a2a');
    if (!suv) {
      for (let x = 5; x < w - 5; x++) p.set(x, oy + 0, cl);
      for (let x = 4; x < w - 4; x++) p.set(x, oy + 1, x === 4 || x === w - 5 || x === 8 ? c : glass);
      for (let x = 3; x < w - 3; x++) p.set(x, oy + 2, x === 3 || x === w - 4 || x === 8 ? c : glass);
      for (let y = 3; y < 7; y++) for (let x = 0; x < w; x++) p.set(x, oy + y, y === 3 ? cl : y >= 5 ? cd : c);
      p.set(w - 1, oy + 4, head); p.set(0, oy + 4, tail);
    } else {
      for (let x = 2; x < w - 3; x++) p.set(x, oy + 0, cl);
      for (let y = 1; y < 4; y++) for (let x = 2; x < w - 2; x++) p.set(x, oy + y, (x === 2 || x === w - 3 || x === 8 || x === 13 || y === 3) ? c : glass);
      for (let y = 4; y < 8; y++) for (let x = 0; x < w; x++) p.set(x, oy + y, y === 4 ? cl : y >= 6 ? cd : c);
      p.set(w - 1, oy + 5, head); p.set(0, oy + 5, tail);
    }
    if (o.ribbon) { const r = GU.hex32(o.ribbon); for (let x = 0; x < w; x++) if ((x + 1) % 4 < 2) p.set(x, oy + (suv ? 4 : 3), r); p.set(w - 3, oy + (suv ? 5 : 4), r); p.set(w - 4, oy + (suv ? 5 : 4), GU.hex32('#ffffff')); }
    if (o.extra) o.extra(p, w, h + oy);
    const wy = h + oy - 2;
    for (const wx of [3, w - 5]) { p.rect(wx - 1, wy - 1, 3, 3, tire); p.set(wx, wy, rim); }
    const can = GU.mk(w, h + oy), fl = GU.mk(w, h + oy);
    can.x.putImageData(p.img, 0, 0);
    fl.x.translate(w, 0); fl.x.scale(-1, 1); fl.x.drawImage(can.c, 0, 0);
    return { c: can.c, f: fl.c, w, h: h + oy };
  }
  function boatSprite(col, o) {
    o = o || {};
    const w = o.w || 22, h = 9;
    const p = GU.painter(w, h);
    const hull = GU.hex32(o.hull || '#f2f2ee'), hullD = GU.hex32('#c9ccce'), stripe = GU.hex32(col), glass = GU.hex32('#1b2a33');
    for (let x = 6; x < 15; x++) { p.set(x, 0, stripe); p.set(x, 1, x === 6 || x === 14 ? stripe : glass); p.set(x, 2, x === 6 || x === 14 ? hull : glass); }
    for (let r = 3; r < 8; r++) { const cut = Math.max(0, r - 4); for (let x = 0; x < w - cut * 2; x++) p.set(x, r, r === 5 ? stripe : r === 7 ? hullD : hull); }
    if (o.extra) o.extra(p, w, h);
    const can = GU.mk(w, h), fl = GU.mk(w, h);
    can.x.putImageData(p.img, 0, 0);
    fl.x.translate(w, 0); fl.x.scale(-1, 1); fl.x.drawImage(can.c, 0, 0);
    return { c: can.c, f: fl.c, w, h };
  }
  // Chechen flag: green, white, red stripes with a white-gold ornament band at the pole
  function drawFlag(ctx, x, y, t, len, ph) {
    len = len || 8;
    rect(ctx, '#3a3d44', x, y, 1, 9);
    for (let i = 0; i < len; i++) {
      const off = Math.round(Math.sin(t * 9 - i * 0.7 + (ph || 0)) * (i / len) * 1.3);
      for (let j = 0; j < 5; j++) {
        let c = j < 2 ? '#1f8a3a' : j === 2 ? '#f4f4f0' : '#d42a30';
        if (i === 0) c = j % 2 ? '#e3c46a' : '#f4f4f0';
        rect(ctx, c, x + 1 + i, y + j + off, 1, 1);
      }
    }
  }

  // registration list (order = menu order)
  const DEFS = [];
  const reg = def => DEFS.push(def);

  // =====================================================================
  // 1. Claude: the mascot comes down in a beam, looks at all this: «ЧТО Я НАДЕЛАЛ...»
  // =====================================================================
  const CL = { o: '#d97757', d: '#b0583a', h: '#eda283', k: '#1d1715' };
  function drawClawd(ctx, x, y, o) {
    x = Math.round(x); y = Math.round(y);
    const sq = o.squash || 0, top = y - 8 + sq, bot = y - 2;
    rect(ctx, CL.o, x - 6, top, 12, bot - top + 1);
    rect(ctx, CL.h, x - 6, top, 12, 1);
    rect(ctx, CL.d, x - 6, bot, 12, 1);
    const ay = bot - 3 + (o.wave ? -1 : 0);
    rect(ctx, CL.o, x - 8, ay, 2, 2); rect(ctx, CL.o, x + 6, bot - 3 + (o.wave ? -((o.wave * 3) | 0) % 2 - 1 : 0), 2, 2);
    [-5, -3, 2, 4].forEach((lx, i) => { const up = o.leg && (i % 2) === (o.leg > 0 ? 0 : 1) ? 1 : 0; rect(ctx, CL.d, x + lx, y - 1, 1, 2 - up); });
    const lk = o.look || 0, ey = o.up ? top + 1 : top + 2, eh = o.wide ? 3 : 2;
    if (o.blink) { rect(ctx, CL.k, x - 3 + lk, ey + 1, 1, 1); rect(ctx, CL.k, x + 2 + lk, ey + 1, 1, 1); }
    else { rect(ctx, CL.k, x - 3 + lk, ey, 1, eh); rect(ctx, CL.k, x + 2 + lk, ey, 1, eh); }
  }
  function drawSpark(ctx, x, y, t, col, r) {
    ctx.fillStyle = col; r = r || 3;
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU + t * 2.2, l = i % 2 ? r - 1 : r;
      for (let k = 1; k <= l; k++) ctx.fillRect(Math.round(x + Math.cos(a) * k), Math.round(y + Math.sin(a) * k), 1, 1);
    }
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  function claude(x) {
    const L = LL();
    const e = ent('claude', { persistent: true, x: clamp(x, 20, L.playW - 20), y: -16, gy: L.gy + 12, phase: 'beam', beam: 0, beamH: 0, update: claudeUpdate, draw: claudeDraw, drawE: claudeDrawE });
    e.a = anchor(e);
    S.chime();
    tone({ type: 'sine', f0: 523, f1: 1046, dur: 1.2, gain: 0.03, a: 0.4 });
  }
  function claudeUpdate(dt) {
    const e = this, wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const P = (n, d) => { if (e.t >= d) { e.phase = n; e.t = 0; return true; } return false; };
    e.o = { leg: 0 };
    if (e.phase === 'beam') {
      e.beam = Math.min(1, e.t * 2); e.beamH = ease(e.t / 0.7);
      if (Math.random() < 0.5) FX().glow(e.x + rnd(-6, 6), rnd(0, e.gy * e.beamH), '#ffe2c8', rnd(0.5, 1));
      P('down', 0.7);
    } else if (e.phase === 'down') {
      e.y = lerp(-16, e.gy, ease(e.t / 3.2)) + Math.sin(e.t * 5) * 1.2 * (1 - e.t / 3.2);
      e.o.leg = ((e.t * 3) | 0) % 2 ? 1 : -1;
      if (Math.random() < 0.3) FX().glow(e.x + rnd(-8, 8), e.y - rnd(0, 20), '#ffe2c8', rnd(0.5, 1));
      if (P('land', 3.2)) {
        e.y = e.gy; S.thud(e.x, 0.2);
        for (let i = 0; i < 6; i++) FX().smoke(e.x + rnd(-7, 7), e.y, 'dust', 1.5, rnd(-12, 12), rnd(-6, -1), rnd(0.5, 1));
        spectators(e.x, 90, 0.8);
        const am = crew('amin'); if (am) setTimeout(() => sayS(am, 'ЭТО ЖЕ CLAUDE!'), 600);
      }
    } else if (e.phase === 'land') {
      e.o.squash = e.t < 0.15 ? 2 : e.t < 0.3 ? 1 : 0;
      e.beam = Math.max(0, 1 - e.t * 2.5);
      P('look', 0.4);
    } else if (e.phase === 'look') {
      const t = e.t;
      e.o.look = t < 0.9 ? -1 : t < 1.8 ? 1 : 0;
      e.o.up = t > 2.0;
      e.o.blink = (t > 1.85 && t < 1.95) || (t > 3.0 && t < 3.1);
      e.think = t > 2.4;
      if (t > 0.9 && t < 0.92 && ok('cl1', 400)) tone({ type: 'sine', f0: 660, dur: 0.05, gain: 0.03 });
      if (t > 1.8 && t < 1.82 && ok('cl2', 400)) tone({ type: 'sine', f0: 700, dur: 0.05, gain: 0.03 });
      if (P('say', 3.8)) { e.think = false; sayAt(e.a, 'ЧТО Я НАДЕЛАЛ...', 3.6); S.wah(); }
    } else if (e.phase === 'say') {
      e.o.wide = true; e.o.up = e.t < 1.2;
      e.sweat = e.t > 0.6 ? Math.min(5, (e.t - 0.6) * 4) : -1;
      e.shiver = e.t > 1.4 && e.t < 3 ? Math.round(Math.sin(e.t * 40) * 0.6) : 0;
      if (P('leave', 4)) { S.chime(); e.sweat = -1; e.shiver = 0; }
    } else if (e.phase === 'leave') {
      e.beam = Math.min(1, e.t * 2); e.beamH = 1;
      e.o.leg = ((e.t * 6) | 0) % 2 ? 1 : -1;
      if (e.t > 0.5) e.y -= (20 + (e.t - 0.5) * 90) * wdt;
      if (Math.random() < 0.4) FX().glow(e.x + rnd(-6, 6), e.y - rnd(0, 20), '#ffe2c8', rnd(0.5, 1));
      if (e.y < -20) { e.beam = Math.max(0, e.beam - 0); P('fade', 0); }
    } else if (e.phase === 'fade') {
      e.beam = Math.max(0, 1 - e.t * 2);
      if (e.t > 0.5) return finish(e);
    }
    setAnchor(e.a, e.x, e.y - 10);
    return true;
  }
  function claudeDraw(ctx, t) {
    const e = this;
    if (e.y < -14) return;
    drawClawd(ctx, e.x + (e.shiver || 0), e.y, e.o || {});
    if (e.sweat >= 0) { rect(ctx, '#9fd8ff', e.x + 7, e.y - 9 + e.sweat, 1, 2); rect(ctx, '#e8f8ff', e.x + 7, e.y - 9 + e.sweat, 1, 1); }
  }
  function claudeDrawE(ctx, t) {
    const e = this;
    if (e.beam > 0.01) {
      const x = Math.round(e.x), bot = Math.round(e.gy + 2), h = Math.round(bot * e.beamH);
      for (let y = 0; y < h; y++) {
        const hw = Math.round(4 + 8 * y / bot);
        ctx.globalAlpha = e.beam * ((((y - (t * 40 | 0)) % 12) + 12) % 12 < 3 ? 0.4 : 0.22);
        ctx.fillStyle = '#fff1dc'; ctx.fillRect(x - hw, y, hw * 2 + 1, 1);
        ctx.globalAlpha = e.beam * 0.45; ctx.fillStyle = '#ffd6b0'; ctx.fillRect(x - hw, y, 1, 1); ctx.fillRect(x + hw, y, 1, 1);
      }
      ctx.globalAlpha = e.beam * 0.35; ell(ctx, x, bot - 1, 13, 2.5, '#fff1dc');
      ctx.globalAlpha = 1;
      FX().light(e.x, e.gy - 10, 40, [255, 225, 190], 0.35 * e.beam, 0.05);
    }
    if (e.think) drawSpark(ctx, e.x, e.y - 15, t, CL.o, 3);
  }
  reg({
    id: 'claude', ru: 'CLAUDE', en: 'CLAUDE', cd: 4, weight: 1.3, fire: claude,
    icon: ['....yyyy....', '...yywwyy...', '...ywwwwy...', '...yyyyyy...', '..oooooooo..', '..ookooook..', 'oooookoooooo', 'oooooooooooo', '..oooooooo..', '..R.R..R.R..', '..R.R..R.R..'],
    iconPal: { o: '#d97757', R: '#b0583a' },
  });

  // =====================================================================
  // 2. Godzilla: a giant walks behind the city, stomps it and cuts the towers with his breath
  // =====================================================================
  const GZ = { k: '#0f1a13', d: '#1d2e23', b: '#28402f', m: '#33503b', l: '#476a4f', p: '#a3b2a4', pd: '#7d8c80', g: '#8ff3ff', gw: '#e8ffff', e: '#ffd23f' };
  function drawZilla(ctx, z) {
    const s = z.s, d = z.dir, X = z.x, B = z.base + z.bob;
    const E = (x, y, rx, ry, c) => ell(ctx, X + d * x * s, B + y * s, rx * s, ry * s, c);
    const R = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(Math.round(X + d * x * s - (d < 0 ? w * s : 0)), Math.round(B + y * s), Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))); };
    const ph = z.ph * TAU;
    // tail
    for (let i = 13; i >= 0; i--) {
      const u = i / 13;
      const tx = -10 - 88 * u, ty = -30 + 27 * u - Math.sin(u * Math.PI) * 6 + Math.sin(ph * 0.5 + u * 3) * u * 4;
      E(tx, ty, 10.5 * (1 - u) + 2.2, 9 * (1 - u) + 2, i % 2 ? GZ.b : GZ.d);
    }
    const leg = (off, col, colD) => {
      const a = ph + off, dx = Math.sin(a) * 8, lift = Math.max(0, -Math.cos(a)) * 5;
      E(-3 + dx * 0.5, -24 - lift * 0.5, 9.5, 12, col);
      R(col, -8 + dx, -15 - lift, 11, 14);
      E(-1 + dx, -2.5 - lift, 9, 3, colD);
      for (let k = 0; k < 3; k++) R(GZ.p, 7.5 + dx, -1.5 - lift - k * 1.6, 1.2, 1);
    };
    leg(Math.PI, GZ.d, GZ.k);
    // body
    E(0, -50, 21, 30, GZ.b);
    E(8, -46, 13, 24, GZ.m);
    for (let k = 0; k < 7; k++) R(GZ.l, 2, -64 + k * 5, 14 - Math.abs(k - 3) * 1.2, 1);
    E(5, -71, 15, 14, GZ.b);
    E(8, -70, 9, 10, GZ.m);
    // plates (tail to head), glowing in order when charging
    const pl = z.plates;
    for (let i = 0; i < pl.length; i++) {
      const [px, py, h] = pl[i];
      const tailK = i < 3 ? Math.sin(ph * 0.5 + (3 - i) * 0.8) * (3 - i) : 0;
      const glow = z.glow * pl.length > i;
      for (let j = 0; j < h; j++) {
        const w = Math.max(1, Math.round((h - j) * 0.85));
        R(glow ? (j > h * 0.4 ? GZ.gw : GZ.g) : (j < 1 ? GZ.pd : GZ.p), px - w / 2 - j * 0.45, py + tailK - j, w, 1);
      }
    }
    // neck and head
    const hu = z.headUp, hx = -hu * 2, hy = -hu * 5;
    E(12, -83, 10, 11, GZ.b);
    E(18 + hx, -93 + hy, 10, 7, GZ.b);
    E(17 + hx, -96 + hy, 7, 3, GZ.m);
    E(27 + hx, -91 + hy - hu * 2, 6.5, 4, GZ.b);
    const mo = z.mouth;
    if (mo > 0.1) { R(GZ.k, 19 + hx, -89 + hy - hu, 15, 1 + mo * 3); for (let k = 0; k < 5; k++) R('#e8e4d8', 21 + hx + k * 2.5, -89 + hy - hu, 1, 1); }
    E(25 + hx, -85 + hy + mo * 3 - hu, 8, 2.6, GZ.d);
    R(GZ.k, 18 + hx, -97 + hy, 6, 1);
    R(GZ.e, 21 + hx, -96 + hy, 2, 1);
    // arms
    ctx.fillStyle = GZ.b;
    const ax = X + d * 15 * s, ay = B - 66 * s, fx = X + d * (26 + hu * 3) * s, fy = B - (58 + hu * 8) * s;
    pline(ctx, ax, ay, fx, fy, Math.round(4 * s));
    ctx.fillStyle = GZ.p; ctx.fillRect(Math.round(fx + d * 2), Math.round(fy), 1, 2); ctx.fillRect(Math.round(fx + d * 3), Math.round(fy - 1), 1, 2);
    leg(0, GZ.b, GZ.d);
  }
  function mouthOf(z) { const s = z.s, hu = z.headUp; return [z.x + z.dir * (33 - hu * 2) * s, z.base + z.bob + (-88 - hu * 7) * s]; }
  function godzilla(x) {
    const L = LL(), bk = W().back;
    // walk in from the side with less of the city, stop near the click and burn towards the towers
    let sx = 0, n = 0;
    if (bk) { const p = bk.b.p; for (let y = bk.bb.y0; y < L.gy; y += 3) for (let xx = 0; xx < L.playW; xx += 3) if (p[y * L.W + xx] >>> 24) { sx += xx; n++; } }
    const mass = n ? sx / n : L.playW / 2;
    const stop = clamp(x, 80, L.playW - 80);
    const dir = mass >= stop ? 1 : -1;
    const z = ent('godzilla', {
      x: dir > 0 ? -85 : L.playW + 85, base: L.gy - 1, s: 1.9, dir, stop, ph: 0, bob: 0, headUp: 0, mouth: 0, glow: 0, phase: 'in', stompT: [0, 0],
      plates: [[-62, -15, 3], [-48, -21, 4], [-36, -27, 5], [-24, -36, 7], [-20, -46, 9], [-17, -56, 10], [-12, -66, 10], [-6, -75, 9], [0, -83, 7], [5, -90, 5]],
      update: zillaUpdate, drawBg(ctx) { drawZilla(ctx, this); }, drawMid: zillaBeam, drawE: zillaGlow,
    });
    z.lastFoot = [1, 1];
    S.roar(z.x, true);
    for (const s of studs()) if (Math.random() < 0.3) runFrom(s, L.playW / 2);
  }
  function zillaWalk(z, wdt, v) {
    const L = LL();
    z.x += z.dir * v * wdt;
    z.ph += wdt * v / (30 * z.s);
    z.bob = -Math.abs(Math.sin(z.ph * TAU)) * 1.5;
    // foot strikes: crush the city behind
    for (let i = 0; i < 2; i++) {
      const a = z.ph * TAU + (i ? 0 : Math.PI), lift = Math.max(0, -Math.cos(a));
      if (z.lastFoot[i] > 0.05 && lift <= 0.05) {
        const fx = z.x + z.dir * (Math.sin(a) * 8 - 1) * z.s;
        W().carve(fx, L.gy - 6, 14, { layer: 'back', debris: 30, speed: 45 });
        FX().addShake(2.4); S.stomp(fx, 0.55);
        if (fx > 0 && fx < L.playW && !W().frontSolidAt(fx, L.gy - 3)) for (let k = 0; k < 8; k++) FX().smoke(fx + rnd(-10, 10), L.gy - 2, 'dust', rnd(2, 4), rnd(-15, 15), rnd(-10, -3), rnd(1, 2));
        for (const s of studs()) if (Math.random() < 0.5) hop(s, 0.22, 2, 14);
      }
      z.lastFoot[i] = lift;
    }
    // the tail drags through the low houses
    if (Math.random() < wdt * 2) { const tx = z.x - z.dir * 88 * z.s; W().carve(tx, L.gy - rnd(4, 18), 7, { layer: 'back', debris: 8, speed: 30 }); }
  }
  function zillaUpdate(dt) {
    const z = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    z.t += wdt;
    if (z.phase === 'in') {
      zillaWalk(z, wdt, 20);
      if ((z.dir > 0 && z.x >= z.stop) || (z.dir < 0 && z.x <= z.stop)) { z.phase = 'roar'; z.t = 0; S.roar(z.x, true); spectators(L.playW / 2, 999, 0.55); sayS(pick(studs()) || null, pick(['ЭТО ЧТО, ГОДЗИЛЛА?!', 'СНИМАЙ, СНИМАЙ!', 'ОН НАСТОЯЩИЙ?'])); }
    } else if (z.phase === 'roar') {
      z.headUp = Math.min(1, z.t * 2); z.mouth = Math.min(1, z.t * 2);
      if (z.t < 2) FX().addShake(0.6);
      if (z.t > 2.4) { z.phase = 'charge'; z.t = 0; z.mouth = 0.2; }
    } else if (z.phase === 'charge') {
      z.headUp = Math.max(0, 1 - z.t); z.glow = Math.min(1, z.t / 2);
      if (Math.random() < wdt * 10 && ok('gzc', 70)) tone({ type: 'square', f0: rnd(900, 2400), dur: 0.03, gain: 0.025 });
      if (z.t > 0.2 && z.t < 0.25 && ok('gzh', 1000)) tone({ type: 'sawtooth', f0: 90, f1: 400, dur: 2, gain: 0.05, a: 0.5 });
      if (z.t > 2.2) {
        z.phase = 'breath'; z.t = 0; z.mouth = 1; z.loop = 'laser'; z.headUp = 0.35;
        const far = clamp(z.stop + z.dir * 260, 12, L.playW - 12);
        z.sweep = [clamp(z.stop + z.dir * 70, 12, L.playW - 12), far];
        noise({ type: 'bandpass', f0: 2000, f1: 600, q: 0.8, dur: 3.4, gain: 0.3, a: 0.1 });
        tone({ type: 'sawtooth', f0: 70, f1: 55, dur: 3.4, gain: 0.08, a: 0.1 });
      }
    } else if (z.phase === 'breath') {
      const k = z.t / 3.4;
      const tx = lerp(z.sweep[0], z.sweep[1], smooth(k));
      const top = roofAt(tx, 'back');
      const ty = top < L.gy - 6 ? top + 8 + (L.gy - top) * (0.18 + 0.12 * Math.sin(z.t * 5)) : L.gy - 26 + Math.sin(z.t * 7) * 6;
      if (z.tgt) W().carveLine(z.tgt[0], z.tgt[1], tx, ty, 3.4, { layer: 'back', debris: 5, speed: 60, scorch: 1.8 });
      z.tgt = [tx, ty];
      FX().addShake(0.9);
      if (!W().frontSolidAt(tx, ty)) {
        for (let i = 0; i < 3; i++) FX().spark(tx, ty, rnd(-90, 90), rnd(-120, 20), rnd(0.2, 0.5), Math.random() < 0.5 ? '#bff8ff' : null);
        if (Math.random() < 0.3) FX().smoke(tx, ty, 'dark', 2.5, rnd(-6, 6), rnd(-18, -6), rnd(1.5, 3));
        if (Math.random() < 0.25) FX().fire(tx, ty, rnd(-20, 20), rnd(-40, -10), rnd(0.3, 0.6), 2);
      }
      FX().light(tx, ty, 50, [140, 240, 255], 0.7, 0.06);
      if (z.t > 3.4) { z.phase = 'cool'; z.t = 0; z.loop = null; z.tgt = null; }
    } else if (z.phase === 'cool') {
      z.glow = Math.max(0, 1 - z.t); z.mouth = Math.max(0, 1 - z.t * 1.5); z.headUp = Math.max(0, 0.35 - z.t);
      if (Math.random() < 0.3) { const [mx, my] = mouthOf(z); FX().smoke(mx, my, 'steam', 2, z.dir * 6, -8, 1.5); }
      if (z.t > 1.4) { z.phase = 'out'; z.t = 0; }
    } else if (z.phase === 'out') {
      zillaWalk(z, wdt, 22);
      if (z.x < -220 || z.x > L.playW + 220) return finish(z);
    }
    return true;
  }
  function zillaBeam(ctx, t) {
    const z = this;
    if (z.phase !== 'breath' || !z.tgt) return;
    const [mx, my] = mouthOf(z), [tx, ty] = z.tgt;
    const fl = ((t * 30) | 0) % 2;
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#5fe8ff'; pline(ctx, mx, my, tx, ty, 7 + fl);
    ctx.globalAlpha = 0.8; ctx.fillStyle = '#9ff3ff'; pline(ctx, mx, my, tx, ty, 4);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; pline(ctx, mx, my, tx, ty, 2);
    ctx.fillStyle = '#e8ffff'; ell(ctx, tx, ty, 4 + fl, 4 + fl, '#e8ffff');
  }
  function zillaGlow() {
    const z = this;
    if (z.glow > 0.05) { const [mx, my] = mouthOf(z); FX().light(mx - z.dir * 30 * z.s, my + 30 * z.s, 70, [120, 230, 255], 0.35 * z.glow, 0.05); }
  }
  reg({
    id: 'godzilla', ru: 'ГОДЗИЛЛА', en: 'GODZILLA', cd: 8, weight: 0.8, fire: godzilla, when: () => !indoor(),
    icon: ['.......DDD..', '......DDDDD.', '.....cDDyDDD', '....cDDDDkkk', '...cDDDDDD..', '..cDDDGDD...', '.cDDDDGDD...', 'DDDDDDGDD...', 'DDD.DDDDD...', 'DD..DD.DD...', 'D...DD.DD...', '...DDD.DDD..'],
  });

  // =====================================================================
  // 3. Hulk: lands with a shockwave, punches the building, throws cars and people around
  // =====================================================================
  const HK = { s: '#5ba83a', sd: '#3d7a27', sl: '#86cf55', hair: '#121212', p: '#6a3a8c', pd: '#4a2766', eye: '#e0ffd0', m: '#1a2a12' };
  function drawHulk(ctx, h) {
    const x = Math.round(h.x), y = Math.round(h.y), d = h.dir, pose = h.pose;
    const crouch = pose === 'crouch' ? 3 : 0, run = pose === 'run' ? Math.sin(h.t * 16) : 0;
    const by = y + crouch;
    // legs
    const legs = [[-4, run * 2], [2, -run * 2]];
    for (const [lx, o] of legs) {
      rect(ctx, HK.sd, x + lx + o * d, by - 6, 4, 5);
      rect(ctx, HK.k || '#2c4a1c', x + lx + o * d - (d < 0 ? 1 : 0), by - 1, 5, 2);
    }
    rect(ctx, HK.p, x - 6, by - 12, 13, 6);
    rect(ctx, HK.pd, x - 6, by - 12, 13, 1);
    for (let i = 0; i < 13; i += 2) rect(ctx, HK.p, x - 6 + i, by - 6, 1, 1 + (i % 4 ? 1 : 0));
    // torso: V shape
    for (let r = 0; r < 11; r++) {
      const w = Math.round(lerp(10, 18, r / 10)), yy = by - 12 - r;
      rect(ctx, HK.s, x - (w >> 1), yy, w, 1);
      rect(ctx, HK.sd, d > 0 ? x - (w >> 1) : x + (w >> 1) - 1, yy, 1, 1);
    }
    rect(ctx, HK.sl, x - 4, by - 21, 3, 3); rect(ctx, HK.sl, x + 1, by - 21, 3, 3);
    rect(ctx, HK.sd, x, by - 21, 1, 7); rect(ctx, HK.sd, x - 2, by - 16, 5, 1); rect(ctx, HK.sd, x - 2, by - 14, 5, 1);
    // head
    const hx = x + d, hy = by - 26;
    rect(ctx, HK.s, hx - 2, hy, 5, 5);
    rect(ctx, HK.hair, hx - 3, hy - 1, 7, 2); rect(ctx, HK.hair, hx - 3 + (d < 0 ? 5 : 0), hy + 1, 2, 2);
    rect(ctx, HK.sd, hx - 1, hy + 2, 4, 1);
    rect(ctx, HK.eye, hx - 1 + d, hy + 2, 1, 1); rect(ctx, HK.eye, hx + 1 + d, hy + 2, 1, 1);
    if (h.mouth) rect(ctx, HK.m, hx - 1, hy + 4, 3, 1); else rect(ctx, HK.sd, hx, hy + 4, 2, 1);
    // arms: shoulder -> fist
    const sh = [[-8, by - 20], [8, by - 20]];
    const fists = h.fists || [[-10, by - 8], [10, by - 8]];
    for (let i = 0; i < 2; i++) {
      const sx = x + sh[i][0], sy = sh[i][1], fx = x + fists[i][0], fy = fists[i][1] + (crouch && !h.fists ? 3 : 0);
      ctx.fillStyle = i === (d > 0 ? 0 : 1) ? HK.sd : HK.s; pline(ctx, sx, sy, fx, fy, 4);
      rect(ctx, HK.sd, fx - 2, fy - 2, 5, 4); rect(ctx, HK.s, fx - 2, fy - 2, 5, 1);
    }
  }
  function hulk(x, y) {
    const L = LL();
    const tx = clamp(x, 30, L.playW - 30), ty = clamp(y >= L.gy ? y : L.gy + 12, L.laneTop, L.laneBot);
    const from = tx > L.playW / 2 ? -40 : L.playW + 40;
    const h = ent('hulk', { x: from, y: -40, sx: from, tx, ty, dir: tx > from ? 1 : -1, pose: 'leap', phase: 'leap', step: 0, held: null, heldS: [], update: hulkUpdate, draw: drawHulkE });
    h.a = anchor(h);
    h.cleanup = () => { if (h.held && h.held.state === 'ev') tossCar(h.held, 0, 0, 0); for (const s of h.heldS) give(s, 'flee'); };
    guard(h);
    S.whoosh(tx, false);
    noise({ type: 'bandpass', f0: 300, f1: 1400, q: 1, dur: 1.1, gain: 0.25 });
  }
  function drawHulkE(ctx, t) { drawHulk(ctx, this); }
  function hulkFists(h, k) {
    const by = h.y, d = h.dir;
    switch (k) {
      case 'up': return [[-11, by - 30], [11, by - 30]];
      case 'flex': return [[-14, by - 24 + Math.round(Math.sin(h.t * 20))], [14, by - 24 - Math.round(Math.sin(h.t * 20))]];
      case 'punchA': return [[d * 17, by - 12], [-d * 8, by - 12]];
      case 'punchB': return [[-d * 8, by - 12], [d * 17, by - 14]];
      case 'smash': return [[d * 4 - 3, by - 34], [d * 4 + 3, by - 34]];
      case 'smashDown': return [[d * 12 - 3, by - 6], [d * 12 + 3, by - 6]];
      case 'carry': return [[-6, by - 30], [6, by - 30]];
      case 'clap': return [[d * 6, by - 18], [d * 6, by - 18]];
      default: return null;
    }
  }
  function hulkUpdate(dt) {
    const h = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    h.t += wdt;
    const next = (p) => { h.phase = p; h.t = 0; h.step = 0; };
    const runTo = (tx, ty, v) => { const dx = tx - h.x, dy = ty - h.y, d = Math.hypot(dx, dy); h.pose = 'run'; h.fists = null; if (Math.abs(dx) > 1) h.dir = dx > 0 ? 1 : -1; if (d < v * wdt + 1) { h.x = tx; h.y = ty; return true; } h.x += dx / d * v * wdt; h.y += dy / d * v * wdt; if (ok('hkstep', 160)) S.thud(h.x, 0.2); return false; };
    h.mouth = false;
    switch (h.phase) {
      case 'leap': {
        const k = Math.min(1, h.t / 1.1);
        h.x = lerp(h.sx, h.tx, k); h.y = lerp(-40, h.ty, k) - Math.sin(k * Math.PI) * 50;
        h.fists = hulkFists(h, 'up');
        if (k >= 1) {
          next('land'); h.pose = 'crouch'; h.fists = null;
          FX().ring(h.x, h.y - 2, 90, 160, '#e8f4d8'); FX().addShake(9); FX().flash(0.15, '#ffffff');
          W().crater(h.x, h.y, 11); S.stomp(h.x, 0.9); SF().boom(h.x, 14);
          for (let i = 0; i < 26; i++) { const a = rnd(Math.PI, TAU); FX().smoke(h.x + Math.cos(a) * rnd(2, 12), h.y - 1, 'dust', rnd(2, 4), Math.cos(a) * rnd(20, 60), rnd(-14, -2), rnd(1, 2)); }
          for (let i = 0; i < 20; i++) FX().debris(h.x + rnd(-6, 6), h.y - 1, rnd(-80, 80), rnd(-140, -40), GU.hex32(pick(['#8f8a80', '#6f6a62', '#a9a294'])), h.y + rnd(-2, 3));
          shove(h.x, h.y - 4, 75, 240, true);
        }
        break;
      }
      case 'land':
        if (h.t > 0.5) { next('roar'); sayAt(h.a, 'ХАЛК КРУШИТЬ!', 2.2); S.roar(h.x, false); spectators(h.x, 200, 0.15); }
        break;
      case 'roar':
        h.pose = 'stand'; h.mouth = true; h.fists = hulkFists(h, 'flex');
        if (h.t < 1.2) FX().addShake(0.5);
        if (h.t > 1.6) next('toWall');
        break;
      case 'toWall': {
        const b = L.b, wx = clamp(h.x, b.bx0 + 14, b.bx1 - 14);
        if (runTo(wx, L.gy + 4, 75)) { next('punch'); h.dir = Math.random() < 0.5 ? 1 : -1; }
        break;
      }
      case 'punch': {
        h.pose = 'stand';
        const n = Math.floor(h.t / 0.32);
        h.fists = hulkFists(h, n % 2 ? 'punchB' : 'punchA');
        if (n > h.step && h.step < 4) {
          h.step = n;
          const px = h.x + h.dir * 14, py = L.gy - 8 - (h.step % 2) * 7;
          W().carve(px, py, 8, { debris: 40, speed: 70, vx: h.dir * 60, scorch: 0.6 });
          S.punch(px); S.crash(px); FX().addShake(3);
          for (let i = 0; i < 5; i++) FX().smoke(px, py, 'dust', 2.5, rnd(-15, 15), rnd(-12, 0), rnd(0.8, 1.5));
          pop(px, py - 10, pick(['БАМ!', 'БУМ!', 'ХРЯСЬ!']), '#ffffff', 0.8);
        }
        if (h.t > 1.5) next('smash');
        break;
      }
      case 'smash':
        h.pose = h.t < 0.6 ? 'stand' : 'crouch';
        h.fists = hulkFists(h, h.t < 0.6 ? 'smash' : 'smashDown');
        if (h.t > 0.6 && h.step === 0) {
          h.step = 1;
          const px = h.x + h.dir * 10, py = L.gy - 14;
          W().carve(px, py, 15, { debris: 160, speed: 110, vx: h.dir * 40 });
          FX().addShake(8); S.crash(px); SF().boom(px, 12); FX().ring(px, py, 50, 120, '#ffffff');
          for (let i = 0; i < 14; i++) FX().smoke(px + rnd(-10, 10), py + rnd(-8, 8), 'dust', rnd(3, 5), rnd(-20, 20), rnd(-14, 0), rnd(1.5, 3));
          shove(px, L.gy + 6, 50, 160, false);
        }
        if (h.t > 1.3) next(!water() && cars().length ? 'toCar' : 'grab');
        break;
      case 'toCar': {
        if (!h.car || h.car.state !== 'drive') {
          const list = cars(c => c.x > 10 && c.x < L.playW - 10);
          h.car = list.sort((a, b) => Math.abs(a.x - h.x) - Math.abs(b.x - h.x))[0];
          if (!h.car) { next('grab'); break; }
        }
        h.car.cur = 0;
        if (runTo(h.car.x, laneOf(h.car) + 1, 85)) {
          const c = h.car; h.held = c; c.state = 'ev'; c.ang = 0; c.frozen = 0;
          next('lift'); S.thud(h.x, 0.4);
          sayS(near(h.x, h.y, 120), pick(['МОЯ МАШИНА!', 'ЭЙ! ТАМ КРЕДИТ!', 'ОНА ЖЕ НОВАЯ!']));
        }
        break;
      }
      case 'lift': {
        const c = h.held;
        h.pose = 'stand'; h.fists = hulkFists(h, 'carry');
        if (c) { c.x = h.x; c.y = h.y - 26 - Math.min(1, h.t * 3) * 6; c.ang = Math.sin(h.t * 8) * 0.08; }
        if (h.t > 1.0) {
          const dir = h.x < L.playW / 2 ? 1 : -1;
          if (c && c.state === 'ev') { tossCar(c, dir * rnd(120, 170), -rnd(190, 230), dir * rnd(5, 8)); c.y = h.y - 30; }
          h.held = null; S.whoosh(h.x, true); h.mouth = true;
          next('grab');
        }
        break;
      }
      case 'grab': {
        if (h.step >= 2) { next('clap'); break; }
        if (!h.victim || !free(h.victim)) {
          h.victim = near(h.x, h.y, 220, s => !real(s));
          if (!h.victim) { next('clap'); break; }
        }
        const v = h.victim;
        if (v.state === 'flee' || v.state === 'walk') v.sp = Math.min(v.sp, 24);
        if (runTo(v.x - h.dir * 6, v.ly, 95)) { borrow(v, h.heldS); h.phase = 'toss'; h.t = 0; S.thud(h.x, 0.3); sayS(v, pick(['ОТПУСТИ!', 'А-А-А!', 'Я ТОЛЬКО НА ПАРУ ШЁЛ!']), 1.5); v.bubble = 0; }
        break;
      }
      case 'toss': {
        const v = h.victim;
        h.pose = 'stand'; h.fists = hulkFists(h, 'carry');
        if (v && v.state === 'carried') { v.x = h.x; v.y = h.y - 28; v.ang = Math.PI / 2; }
        if (h.t > 0.6) {
          if (v && v.state === 'carried') {
            const dir = h.x < L.playW / 2 ? 1 : -1;
            v.evB = false; h.heldS.splice(h.heldS.indexOf(v), 1);
            AC().launch(v, dir * rnd(120, 170), -rnd(190, 230), dir * 14);
          }
          S.whoosh(h.x, true); h.victim = null; h.step++;
          h.phase = 'grab'; h.t = 0;
        }
        break;
      }
      case 'clap':
        h.pose = 'stand'; h.fists = hulkFists(h, h.t < 0.5 ? 'up' : 'clap');
        if (h.t > 0.5 && h.step === 0) {
          h.step = 1;
          FX().ring(h.x + h.dir * 6, h.y - 18, 110, 220, '#ffffff'); FX().flash(0.25, '#ffffff'); FX().addShake(6);
          SF().boom(h.x, 8); noise({ type: 'highpass', f0: 1500, dur: 0.3, gain: 0.5, pan: pan(h.x) });
          shove(h.x, h.y - 10, 100, 190, true);
        }
        if (h.t > 1.4) { next('bye'); sayAt(h.a, 'ХАЛК ХОЧЕТ ШАУРМУ', 2.2); }
        break;
      case 'bye':
        h.pose = h.t > 1.6 ? 'crouch' : 'stand'; h.fists = null;
        if (h.t > 2.0) { next('out'); h.vx = (h.x < L.playW / 2 ? -1 : 1) * 120; h.vy = -430; FX().ring(h.x, h.y, 40, 120, '#e8f4d8'); W().crater(h.x, h.y, 6); S.stomp(h.x, 0.6); FX().addShake(4); }
        break;
      case 'out':
        h.pose = 'leap'; h.fists = hulkFists(h, 'up');
        h.vy += 300 * wdt; h.x += h.vx * wdt; h.y += h.vy * wdt;
        if (h.y < -60 || h.x < -60 || h.x > L.W + 60) return finish(h);
        break;
    }
    setAnchor(h.a, h.x, h.y - 30);
    return true;
  }
  reg({
    id: 'hulk', ru: 'ХАЛК', en: 'HULK', cd: 6, weight: 0.9, fire: hulk,
    icon: ['....kkkk....', '...kGGGGk...', '...kGwGwk...', '.kkkGGGGkkk.', 'kGGGGGGGGGGk', 'kGGkGGGGkGGk', 'kGGkGGGGkGGk', 'kGk.ppppkkGk', '.kk.pppp..k.', '....pk.p....', '...kGk.kGk..', '...kkk.kkk..'],
    iconPal: { G: '#5ba83a', p: '#6a3a8c' },
  });

  // =====================================================================
  // 4. Wonder of U: a calm old man walks by; whoever goes after him meets with calamity
  // =====================================================================
  const WOU_PAL = { H: '#2a2522', W: '#e6e2da', S: '#d8b08c', s: '#b08866', C: '#5c4c3b', c: '#3e3328', L: '#161616', K: '#6b5236' };
  const WOU_BASE = ['...HH...', '..HHHH..', '.HHHHHH.', '..WSSS..', '..WSSs..', '...SS...', '..CCCC..', '.CCCCCC.', '.CcCCCCK', '.CcCCCSK', '.CcCCCCK', '..cCCC.K', '..cCCC.K', '..cCCC.K'];
  let wouSpr = null;
  function wouSprites() {
    if (!wouSpr) wouSpr = [WOU_BASE.concat(['..L..L.K']), WOU_BASE.concat(['...LL..K']), WOU_BASE.concat(['..L...LK'])].map(r => sprite(r, WOU_PAL));
    return wouSpr;
  }
  const PROJ = { rocket: 1, shell: 1, meteor: 1, grenade: 1, molotov: 1, tnt: 1, anvil: 1, piano: 1, boulder: 1, bowl: 1, nuke: 1, miniMeteor: 1 };
  function wonder(x) {
    const L = LL();
    const dir = x > L.playW / 2 ? -1 : 1;
    const e = ent('wonder', { x: dir > 0 ? -8 : L.playW + 8, y: L.laneTop + 4, dir, v: 10.5, scanT: 0.5, said: 0, mouseT: 0, update: wouUpdate, draw: wouDraw });
    e.a = anchor(e);
    noise({ type: 'bandpass', f0: 300, f1: 200, q: 2, dur: 3, gain: 0.06, a: 1 });
    tone({ type: 'sine', f0: 98, f1: 92, dur: 4, gain: 0.05, a: 1.5 });
  }
  function calamity(e, s) {
    const L = LL();
    s.evWT = 9;
    const b = L.b, overBuilding = W().frontSolidAt(s.x, L.gy - 20);
    const kinds = ['pot', 'trip', 'bolt', 'hole'];
    if (overBuilding) kinds.push('chunk', 'pot');
    const k = pick(kinds);
    if (k === 'pot') {
      const p = ent('wonder', { k: 'evPot', persistent: true, x: s.x + rnd(-1, 1), y: Math.min(L.gy - 30, roofAt(s.x) + 4), vy: 0, s, update(dt) {
        const wdt = dt * ts(); this.vy += 380 * wdt; this.y += this.vy * wdt;
        if (this.y >= this.s.y - 12 || this.y >= L.H) {
          for (let i = 0; i < 8; i++) bit(this.x, this.y, rnd(-50, 50), rnd(-90, -30), i % 3 ? '#b8582f' : '#6b4a2a', { w: 2, h: 1, f: this.s.ly + rnd(-1, 2) });
          bit(this.x, this.y - 2, rnd(-20, 20), -80, '#3c8a3a', { w: 1, h: 3, f: this.s.ly });
          S.crash(this.x); tone({ type: 'triangle', f0: 900, f1: 500, dur: 0.12, gain: 0.05 });
          knock(this.s, rnd(-30, 30), -70); pop(this.x, this.y - 8, 'БДЫЩ!', '#ffffff', 0.8);
          return false;
        }
        return true;
      }, draw(ctx) { rect(ctx, '#b8582f', this.x - 2, this.y - 2, 5, 3); rect(ctx, '#8e3f20', this.x - 1, this.y + 1, 3, 1); rect(ctx, '#3c8a3a', this.x - 1, this.y - 5, 1, 3); rect(ctx, '#e0302a', this.x, this.y - 6, 2, 2); } });
      p.ev = null;
      S.whoosh(s.x, false);
    } else if (k === 'trip') {
      knock(s, (s.dir || 1) * 40, -55); S.thud(s.x, 0.3); pop(s.x, s.y - 16, 'ШМЯК', '#ffffff', 0.8);
    } else if (k === 'bolt') {
      bolt(s.x + rnd(-3, 3), s.y, { flash: 0.18 }); AC().touch(s.x, s.y - 4, 5, 'zap');
    } else if (k === 'hole') {
      // an open manhole: down they go, and back out a moment later
      const hx = s.x, hy = s.y;
      s.state = 'inhole'; s.evHole = true; S.whoosh(hx, false); tone({ type: 'sine', f0: 700, f1: 150, dur: 0.6, gain: 0.05 });
      ent('wonder', { k: 'evHole', persistent: true, x: hx, y: hy, s, t: 0, update(dt) {
        this.t += dt * ts();
        if (this.t > 1.4 && this.s.state === 'inhole' && this.s.evHole) { this.s.evHole = false; this.s.y = this.s.ly; AC().launch(this.s, rnd(-30, 30), -150, rnd(-8, 8)); S.pop(this.x); }
        return this.t < 2.4;
      }, draw(ctx) { ell(ctx, this.x, this.y + 1, 4, 1.5, '#111111'); if (this.t > 1.4) rect(ctx, '#4b4f55', this.x + 4, this.y - 1, 2, 3); } }).ev = null;
    } else {
      const cy = L.gy - rnd(18, 46);
      W().carve(s.x, cy, 2.6, { layer: 'front', debris: 12, speed: 25, heap: false });
      for (let i = 0; i < 4; i++) bit(s.x + rnd(-3, 3), cy, rnd(-15, 15), rnd(-10, 10), '#9d9384', { w: 2, h: 2, f: s.ly });
      setTimeout(() => { if (free(s)) knock(s, rnd(-25, 25), -60); }, 450);
    }
    if (e.said < 3 && ok('wousay', 7000)) { sayAt(e.a, ['НЕ ИДИ ЗА МНОЙ', 'Я ПРОСТО ГУЛЯЮ', 'ПОГОНЯ ПРИНОСИТ БЕДУ'][e.said], 2.6); e.said++; }
  }
  function wouUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.x += e.dir * e.v * wdt;
    if (Math.random() < wdt * 1.5) FX().leaf(e.x + rnd(-10, 10), e.y - rnd(10, 20), 'autumn');
    e.scanT -= wdt; e.mouseT -= wdt;
    if (e.scanT <= 0) {
      e.scanT = 0.25;
      for (const s of AC().students) {
        if (s.evWT > 0) { s.evWT -= 0.25; continue; }
        if (!free(s) || real(s)) continue;
        const dx = e.x - s.x;
        if (Math.abs(dx) > 40 || Math.abs(s.y - e.y) > 14) continue;
        const towards = (s.state === 'walk' || s.state === 'flee') && Math.sign(dx) === Math.sign(s.dir);
        if (towards || Math.abs(dx) < 14 || Math.random() < 0.08) calamity(e, s);
      }
      for (const c of AC().cars) {
        if (c.state !== 'drive' || c.evWT || Math.abs(c.x - e.x) > 26) continue;
        c.evWT = 1;
        if (c.boat) { tossCar(c, c.dir * 20, -60, rnd(-3, 3)); continue; }
        tossCar(c, c.dir * 35, -rnd(60, 90), (Math.random() < 0.5 ? -1 : 1) * rnd(5, 8));
        S.crash(c.x); noise({ type: 'bandpass', f0: 2600, f1: 1200, q: 3, dur: 0.4, gain: 0.08, pan: pan(c.x) });
        if (e.said < 3 && ok('wousay', 7000)) { sayAt(e.a, 'ОСТОРОЖНЕЕ НА ДОРОГЕ', 2.4); e.said++; }
      }
      // anything thrown or fired at him strikes the ground somewhere else instead
      for (let i = Wp.ents.length - 1; i >= 0; i--) {
        const o = Wp.ents[i];
        if (!PROJ[o.k] || typeof o.x !== 'number' || Math.hypot(o.x - e.x, o.y - (e.y - 7)) > 34) continue;
        Wp.ents.splice(i, 1);
        bolt(clamp(o.x + rnd(-20, 20), 4, L.playW - 4), L.gy + rnd(4, 20), { flash: 0.2 });
      }
    }
    if (Wp.held && e.mouseT <= 0 && Math.hypot(Wp.mx - e.x, Wp.my - (e.y - 7)) < 20) { e.mouseT = 1.2; bolt(clamp(e.x + rnd(-60, 60), 4, L.playW - 4), L.gy + rnd(6, 20), { flash: 0.2 }); }
    setAnchor(e.a, e.x, e.y - 16);
    if (e.x < -12 || e.x > L.playW + 12) return finish(e);
    return true;
  }
  function wouDraw(ctx) {
    const e = this, sp = wouSprites();
    const f = ((e.t * 2.2) | 0) % 4;
    spr(ctx, sp[f === 1 ? 0 : f === 3 ? 2 : 1], e.x, e.y, e.dir);
  }
  reg({
    id: 'wonder', ru: 'WONDER OF U', en: 'WONDER OF U', cd: 6, weight: 0.9, fire: wonder,
    icon: ['....kkk.....', '...kHHHk....', '..kHHHHHk...', '...kWSSk....', '...kWSSk....', '..kCCCCCk...', '.kCCCCCCCk..', '.kCcCCCCCkK.', '.kCcCCCCCkK.', '..kcCCCCk.K.', '..kcCCCCk.K.', '..kk.kk...K.'],
    iconPal: { H: '#2a2522', W: '#e6e2da', S: '#d8b08c', C: '#7a6450', c: '#4e4032', K: '#b08a5a' },
  });

  // =====================================================================
  // 5. Wedding motorcade: flags, honking, donuts, and lezginka on the plaza
  // =====================================================================
  function honkTune(x, d) {
    const p = pan(x), seq = [0, 0.18, 0.36, 0.62];
    seq.forEach((t, i) => { tone({ type: 'square', f0: 415, dur: i === 3 ? 0.4 : 0.12, gain: 0.04, delay: (d || 0) + t, pan: p }); tone({ type: 'square', f0: 523, dur: i === 3 ? 0.4 : 0.12, gain: 0.03, delay: (d || 0) + t, pan: p }); });
  }
  function drawDancer(ctx, d, t) {
    const x = Math.round(d.x), y = Math.round(d.y - (d.hop || 0)), f = d.dir;
    if (d.woman) {
      for (let r = 0; r < 10; r++) rect(ctx, r === 9 ? '#d8d4ca' : '#f4f2ec', x - 1 - (r > 4 ? 1 : 0) - (r > 7 ? 1 : 0), y - 10 + r, 3 + (r > 4 ? 2 : 0) + (r > 7 ? 2 : 0), 1);
      rect(ctx, '#e0c9a6', x - 1, y - 13, 3, 3);
      rect(ctx, '#e8e4f0', x - 2, y - 14, 5, 2); rect(ctx, '#e8e4f0', x - 2 - (f > 0 ? 0 : -4), y - 12, 1, 4);
      rect(ctx, '#c9a227', x - 1, y - 6, 3, 1);
      const a = Math.sin(d.ph) > 0;
      ctx.fillStyle = '#f4f2ec'; pline(ctx, x - 2, y - 9, x - 5, a ? y - 11 : y - 8, 1); pline(ctx, x + 2, y - 9, x + 5, a ? y - 8 : y - 11, 1);
      return;
    }
    const step = ((d.ph * 2) | 0) % 2;
    rect(ctx, '#0f0f12', x - 1 - step, y - 3, 1, 3); rect(ctx, '#0f0f12', x + 1 + step, y - 3, 1, 3);
    rect(ctx, '#1d1d22', x - 2, y - 10, 5, 7); rect(ctx, '#1d1d22', x - 3, y - 5, 7, 2);
    rect(ctx, '#c9c2b0', x - 2, y - 9, 1, 2); rect(ctx, '#c9c2b0', x + 2, y - 9, 1, 2);
    rect(ctx, '#b8bcc2', x - 2, y - 6, 5, 1);
    rect(ctx, '#d6a47c', x - 1, y - 13, 3, 3);
    rect(ctx, '#3a3330', x - 2, y - 16, 5, 3); rect(ctx, '#57504a', x - 2, y - 16, 5, 1);
    ctx.fillStyle = '#1d1d22';
    const up = ((d.ph / Math.PI) | 0) % 2 === 0;
    if (up) { pline(ctx, x + 2 * f, y - 9, x + 6 * f, y - 9, 1); pline(ctx, x - 2 * f, y - 9, x - 3 * f, y - 13, 1); }
    else { pline(ctx, x - 2 * f, y - 9, x - 6 * f, y - 9, 1); pline(ctx, x + 2 * f, y - 9, x + 3 * f, y - 13, 1); }
  }
  const LEZ = [69, 71, 72, 74, 72, 71, 69, null, 69, 72, 71, 69, 67, 65, 64, null];
  function wedding(x) {
    const L = LL(), wet = water();
    const dir = Math.random() < 0.5 ? 1 : -1;
    const lane = dir > 0 ? L.carLaneNear : L.carLaneFar;
    const stopX = clamp(x, 110, L.playW - 110);
    const vs = [];
    const cols = ['#121316', '#f2f2ee', '#f6f6f2', '#121316', '#f2f2ee', '#c9ced4'];
    for (let i = 0; i < 6; i++) {
      const bride = i === 2;
      const sp = wet ? boatSprite(bride ? '#ff7ab0' : '#1f8a3a', { w: 22 }) : carSprite(cols[i], { suv: i === 0 || i === 3, ribbon: bride ? '#ff7ab0' : (i % 2 ? '#ffffff' : '#d42a30'), rim: i === 0 ? '#e3c46a' : '#9a9a9a' });
      vs.push({ sp, x: (dir > 0 ? -20 : L.playW + 20) - dir * i * 26, y: lane, spin: 0, flag: !bride, bride, ph: rnd(0, 6), donut: i === 1 || i === 4 });
    }
    const e = ent('wedding', { persistent: true, dir, lane, stopX, vs, phase: 'in', dancers: [], beat: 0, mel: 0, assaT: 2, update: wedUpdate, draw: wedDraw });
    e.a = anchor(e);
    e.cleanup = () => { for (const s of e.ring || []) { s.hop = 0; } };
    guard(e);
    honkTune(vs[0].x);
  }
  function wedUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const lead = e.vs[0];
    const front = e.dir > 0 ? Math.max(...e.vs.map(v => v.x)) : Math.min(...e.vs.map(v => v.x));
    const back = e.dir > 0 ? Math.min(...e.vs.map(v => v.x)) : Math.max(...e.vs.map(v => v.x));
    for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.y - e.lane) < 3 && (c.x - back) * e.dir > -40 && (c.x - front) * e.dir < 12) c.cur = 0;
    if (e.phase === 'in' || e.phase === 'out') {
      const v = e.phase === 'in' ? 42 : 55;
      for (const c of e.vs) { c.x += e.dir * v * wdt; c.spin = 0; }
      if (Math.random() < wdt * 0.8) honkTune(lead.x);
      if (e.phase === 'in' && (lead.x - e.stopX) * e.dir > 70) {
        e.phase = 'party'; e.t = 0;
        const cx = e.stopX, yy = L.laneBot - 2;
        for (let i = 0; i < 4; i++) e.dancers.push({ cx, x: cx, y: yy, a: i / 4 * TAU, woman: i === 2, dir: 1, ph: rnd(0, 6), hop: 0 });
        e.ring = [];
        for (const s of studs(s => Math.abs(s.x - cx) < 110)) { if (Math.random() < 0.75) { stand(s, 16, cx); hop(s, 15, 1, rnd(6, 8)); e.ring.push(s); } }
        sayAt(e.a, 'АССА!', 1.6); setAnchor(e.a, cx, yy - 18);
        const gr = anyCrew(); if (gr) setTimeout(() => sayS(gr, pick(['ВОТ ЭТО СВАДЬБА!', 'КТО ЖЕНИТСЯ?', 'ДАВАЙ ЛЕЗГИНКУ!'])), 1500);
      }
      if (e.phase === 'out' && (back < -40 || back > L.playW + 40)) return finish(e);
    } else if (e.phase === 'party') {
      for (const c of e.vs) if (c.donut) {
        c.spin += wdt * 7;
        if (Math.random() < wdt * 20) FX().smoke(c.x + rnd(-6, 6), c.y - 1, water() ? 'steam' : 'smoke', rnd(1.5, 2.5), rnd(-10, 10), rnd(-8, -2), rnd(0.6, 1.2));
        if (ok('screech', 900)) noise({ type: 'bandpass', f0: 2400, f1: 1800, q: 6, dur: 0.5, gain: 0.05, pan: pan(c.x) });
      }
      // music: 6/8 drum and a little melody
      e.beat -= wdt;
      if (e.beat <= 0) {
        e.beat += 0.15; e.bi = ((e.bi || 0) + 1) % 12;
        const acc = e.bi === 0 || e.bi === 6, hit = [1, 0, 1, 1, 0, 1][e.bi % 6];
        if (acc) noise({ type: 'lowpass', f0: 220, f1: 60, dur: 0.14, gain: 0.32, pan: pan(e.stopX) });
        else if (hit) noise({ type: 'bandpass', f0: 1100, q: 2, dur: 0.04, gain: 0.12, pan: pan(e.stopX) });
        if (e.bi % 3 === 0) { const n = LEZ[(e.mel++) % LEZ.length]; if (n) tone({ type: 'square', f0: NOTE(n), dur: 0.4, gain: 0.025, pan: pan(e.stopX) }); }
      }
      for (const d of e.dancers) {
        d.ph += wdt * 6.5;
        d.a += wdt * (d.woman ? -0.9 : 1.3);
        d.x = d.cx + Math.cos(d.a) * 20; d.y = L.laneBot - 3 + Math.sin(d.a) * 3;
        d.dir = Math.sin(d.a) > 0 ? -1 : 1;
        if (!d.woman && Math.random() < wdt * 0.4) d.spinT = 0.5;
        if (d.spinT > 0) { d.spinT -= wdt; d.dir = ((d.spinT * 16) | 0) % 2 ? 1 : -1; }
        d.hop = d.woman ? 0 : Math.round(Math.abs(Math.sin(d.ph)) * 2);
      }
      e.assaT -= wdt;
      if (e.assaT <= 0) { e.assaT = rnd(2.5, 4); const d = pick(e.dancers.filter(d => !d.woman)); setAnchor(e.a, d.x, d.y - 18); sayAt(e.a, pick(['АССА!', 'АССА!', 'ХЬАЙТ!', 'ДАВАЙ!']), 1.4); }
      if (e.t > 15) { e.phase = 'out'; e.t = 0; e.dancers = []; for (const s of e.ring) s.hop = 0; honkTune(lead.x); honkTune(lead.x, 0.9); }
    }
    return true;
  }
  function wedDraw(ctx, t) {
    const e = this;
    for (const c of e.vs) {
      const s = c.sp, cs = Math.cos(c.spin);
      const w = Math.max(5, Math.round(s.w * Math.abs(cs))), face = (cs >= 0 ? 1 : -1) * e.dir;
      const x0 = Math.round(c.x - w / 2), y0 = Math.round(c.y - s.h + 1 + (water() ? Math.sin(t * 2 + c.ph) * 0.8 : 0));
      ctx.drawImage(face < 0 ? s.f : s.c, 0, 0, s.w, s.h, x0, y0, w, s.h);
      if (c.flag && Math.abs(cs) > 0.5) drawFlag(ctx, Math.round(c.x - face * 3), y0 - 8, t, 7, c.ph);
      if (c.bride) {
        const cols = ['#ff7ab0', '#ffffff', '#ffd23f', '#7fe8ff'];
        for (let i = 0; i < 4; i++) { const bx = Math.round(c.x - 5 + i * 3 + Math.sin(t * 3 + i) * 0.6), by = y0 - 7 - (i % 2) * 2; rect(ctx, '#d8d8d8', bx, by + 2, 1, 4); rect(ctx, cols[i], bx - 1, by, 3, 3); }
      }
    }
    for (const d of e.dancers) drawDancer(ctx, d, t);
  }
  reg({
    id: 'wedding', ru: 'СВАДЕБНЫЙ КОРТЕЖ', en: 'WEDDING MOTORCADE', cd: 6, weight: 1.2, fire: wedding, when: () => !indoor(),
    icon: ['.k..........', '.kGGGG......', '.kwwww......', '.krrrr......', '.k..........', '..kkkkkkk...', '.kwwcwwwck..', 'kwwwwwwwwwwk', 'kwpwpwpwpwwk', 'kkkkkkkkkkkk', '.kgk....kgk.', '..k......k..'],
    iconPal: { p: '#ff7ab0', r: '#d42a30' },
  });

  // =====================================================================
  // 6. A flock of sheep runs across, with a dog and a shepherd in a papakha
  // =====================================================================
  const SHEEP = { w: '#ece2c8', W: '#bdb198', k: '#2a2622', K: '#4a443d' };
  let sheepSpr = null;
  function sheepSprites() {
    if (sheepSpr) return sheepSpr;
    const A = ['..wwwww..', '.wWwwwwwk', 'wwwwwwwkk', '.wWwWwww.', '..k...k..', '..k...k..'];
    const B = ['..wwwww..', '.wWwwwwwk', 'wwwwwwwkk', '.wWwWwww.', '.k.....k.', 'k.......k'];
    const dark = { w: '#3a352f', W: '#2a2622', k: '#141210' };
    sheepSpr = { a: sprite(A, SHEEP), b: sprite(B, SHEEP), da: sprite(A, Object.assign({}, SHEEP, dark)), db: sprite(B, Object.assign({}, SHEEP, dark)) };
    return sheepSpr;
  }
  function sheep(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1;
    const yTop = L.laneTop - 2, yBot = water() ? L.laneBot + 1 : L.carLaneNear;
    const list = [];
    for (let i = 0; i < 28; i++) list.push({ x: (dir > 0 ? -10 : L.playW + 10) - dir * rnd(0, 150), y: rnd(yTop, yBot), v: rnd(30, 44), ph: rnd(0, 6), dark: Math.random() < 0.1, jump: 0 });
    const e = ent('sheep', { persistent: true, dir, list, dog: { x: (dir > 0 ? -60 : L.playW + 60), y: rnd(yTop, yBot), vy: 20, ph: 0 }, man: { x: (dir > 0 ? -190 : L.playW + 190), y: L.laneBot - 2, ph: 0 }, lineT: 3, update: sheepUpdate, draw: sheepDraw });
    e.a = anchor(e);
    e.cleanup = () => { for (const s of AC().students) s.evSheep = false; };
    guard(e);
    S.bleat(dir > 0 ? 0 : L.playW);
  }
  function sheepUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    let minX = 1e9, maxX = -1e9;
    for (const s of e.list) {
      s.x += e.dir * s.v * wdt; s.ph += wdt * 12;
      if (s.jump > 0) s.jump -= wdt; else if (Math.random() < wdt * 0.15) s.jump = 0.5;
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      if (Math.random() < wdt * 0.25 && s.x > 0 && s.x < L.playW && ok('bleat', 350)) S.bleat(s.x);
    }
    // the dog runs zig-zag along the flock, the shepherd walks behind
    const d = e.dog;
    d.x += e.dir * 46 * wdt; d.ph += wdt * 16; d.y += d.vy * wdt;
    if (d.y < L.laneTop || d.y > (water() ? L.laneBot : L.carLaneNear)) d.vy = -d.vy;
    if (Math.random() < wdt * 0.6 && ok('woof', 500)) { tone({ type: 'square', f0: 620, f1: 380, dur: 0.07, gain: 0.04, pan: pan(d.x) }); tone({ type: 'square', f0: 600, f1: 360, dur: 0.07, gain: 0.04, delay: 0.12, pan: pan(d.x) }); }
    const m = e.man; m.x += e.dir * 24 * wdt; m.ph += wdt * 5;
    e.lineT -= wdt;
    if (e.lineT <= 0 && m.x > 10 && m.x < L.playW - 10) { e.lineT = rnd(3, 5); sayAt(e.a, pick(['ХЬАЙ! ХЬАЙ!', 'ДАВАЙ, ДАВАЙ!', 'ИЗВИНИТЕ, ОНИ СПЕШАТ', 'КТО ВИДЕЛ ЧЁРНУЮ?']), 2); }
    setAnchor(e.a, m.x, m.y - 16);
    // people: jump out of the way or get bowled over
    for (const st of studs()) {
      if (st.evSheep || st.x < minX - 4 || st.x > maxX + 4) continue;
      const hitS = e.list.find(s => Math.abs(s.x - st.x) < 5 && Math.abs(s.y - st.y) < 4);
      if (!hitS) continue;
      st.evSheep = true;
      if (real(st) || Math.random() < 0.5) { stand(st, 1.5); hop(st, 1, 4, 9); if (Math.random() < 0.3) sayS(st, pick(['БАРАШКИ!', 'ОТКУДА ОНИ?'])); }
      else { knock(st, e.dir * 50, -70); pop(st.x, st.y - 16, 'БЕ-Е!', '#ffffff', 0.8); }
    }
    holdCars(minX - 30, maxX + 30);
    const tail = Math.min(minX, m.x, d.x), head = Math.max(maxX, m.x, d.x);
    if ((e.dir > 0 && tail > L.playW + 20) || (e.dir < 0 && head < -20)) return finish(e);
    return true;
  }
  function sheepDraw(ctx, t) {
    const e = this, sp = sheepSprites();
    const items = e.list.slice().sort((a, b) => a.y - b.y);
    for (const s of items) {
      const fr = ((s.ph | 0) % 2) ? (s.dark ? sp.da : sp.a) : (s.dark ? sp.db : sp.b);
      const hy = Math.abs(Math.sin(s.ph * 0.5)) * 1.2 + (s.jump > 0 ? Math.sin((1 - s.jump / 0.5) * Math.PI) * 6 : 0);
      spr(ctx, fr, s.x, s.y - hy, e.dir);
    }
    const d = e.dog, dx = Math.round(d.x), dy = Math.round(d.y), f = e.dir, lg = ((d.ph | 0) % 2);
    rect(ctx, '#151515', dx - 3, dy - 4, 6, 2); rect(ctx, '#f2f2f2', dx - 1 * f, dy - 3, 2, 1);
    rect(ctx, '#151515', dx + 2 * f + (f < 0 ? -1 : 0), dy - 6, 2, 3); rect(ctx, '#f2f2f2', dx + 3 * f + (f < 0 ? 0 : 0), dy - 4, 1, 1);
    rect(ctx, '#151515', dx - 3 * f, dy - 6, 1, 2);
    rect(ctx, '#151515', dx - 2 + lg, dy - 2, 1, 2); rect(ctx, '#151515', dx + 1 - lg, dy - 2, 1, 2);
    const m = e.man, mx = Math.round(m.x), my = Math.round(m.y), st = ((m.ph | 0) % 2);
    rect(ctx, '#151515', mx - 1 - st, my - 2, 1, 3); rect(ctx, '#151515', mx + 1 + st, my - 2, 1, 3);
    for (let r = 0; r < 8; r++) rect(ctx, '#2b2724', mx - 2 - (r >> 2), my - 10 + r, 5 + (r >> 2) * 2, 1);
    rect(ctx, '#d6a47c', mx - 1, my - 13, 3, 3); rect(ctx, '#e6e2da', mx - 1, my - 11, 3, 1);
    rect(ctx, '#8a8580', mx - 2, my - 16, 5, 3); rect(ctx, '#a9a49e', mx - 2, my - 16, 5, 1);
    rect(ctx, '#7a5a3a', mx + 3 * f, my - 14, 1, 15); rect(ctx, '#7a5a3a', mx + 3 * f + f, my - 15, 1, 1);
  }
  reg({
    id: 'sheep', ru: 'ОТАРА ОВЕЦ', en: 'SHEEP FLOCK', cd: 5, weight: 1.1, fire: sheep, when: () => !indoor(),
    icon: ['', '..kkkkk.....', '.kwwwwwk....', 'kwwwwwwwkkk.', 'kwwwwwwwkkkk', 'kwwwwwwwkk..', '.kwwwwwk....', '..k...k.....', '..k...k.....', '......kkkkk.', '.....kwwwwk.', '.....k.k.k..'],
  });

  // =====================================================================
  // shared "things fall from the sky and people grab them" machinery (money, shawarma, presents)
  // =====================================================================
  function grabbers(e, items, o) {
    const L = LL();
    e.grabT = (e.grabT || 0) - o.wdt;
    if (e.grabT <= 0) {
      e.grabT = 0.35;
      for (const s of studs()) {
        if (s.evItem && items.indexOf(s.evItem) >= 0 && s.state === 'flee') continue;
        let best = null, bd = o.range || 170;
        for (const p of items) {
          if (p.res && p.res !== s) continue;
          if (!(p.landed || p.y > p.f - 25)) continue;
          const dd = Math.abs(p.x - s.x);
          if (dd < bd) { bd = dd; best = p; }
        }
        if (!best) continue;
        best.res = s; s.evItem = best;
        s.state = 'flee'; s.dir = best.x > s.x ? 1 : -1; s.ly = clamp(best.f, L.laneTop, L.laneBot); s.sp = rnd(52, 72);
        if (Math.random() < 0.15) sayS(s, pick(o.shouts));
      }
    }
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i], s = p.res;
      if (!s) continue;
      if (AC().students.indexOf(s) < 0 || s.state !== 'flee' || s.evItem !== p) { p.res = null; continue; }
      if (s.dir > 0 ? s.x > p.x + 2 : s.x < p.x - 2) s.dir = -s.dir;
      if (Math.abs(s.x - p.x) < 2.5 && p.landed) {
        items.splice(i, 1); s.evItem = null;
        s.state = 'idle'; s.idleLeft = o.keep || 1.4; hop(s, o.keep || 1.4, 2, 9);
        o.got(s, p);
      }
    }
  }
  function fallItems(items, wdt, o) {
    for (const p of items) {
      if (p.landed) { p.life -= wdt; continue; }
      p.ph += wdt * (o.spin || 5);
      if (o.flutter) { p.vy = Math.min(p.vy + 60 * wdt, o.vmax || 24); p.x += Math.sin(p.ph) * 16 * wdt; }
      else p.vy = Math.min(p.vy + 380 * wdt, o.vmax || 240);
      p.x += (p.vx || 0) * wdt; p.y += p.vy * wdt;
      if (p.y >= p.f) { p.y = p.f; p.landed = true; p.life = o.life || 25; if (o.land) o.land(p); }
    }
    for (let i = items.length - 1; i >= 0; i--) if (items[i].landed && items[i].life <= 0) items.splice(i, 1);
  }

  // =====================================================================
  // 7. Money rain from a passing helicopter; everyone runs to grab it
  // =====================================================================
  const BILLS = [['#e0723a', '#f4b07a', '+5000'], ['#4a9a7a', '#9fd4b8', '+1000'], ['#5b8fd6', '#a9c8f0', '+2000']];
  function drawHeli(ctx, x, y, d, t) {
    x = Math.round(x); y = Math.round(y);
    rect(ctx, '#1d2433', x - 7, y - 3, 13, 6); rect(ctx, '#2c3650', x - 7, y - 3, 13, 1);
    rect(ctx, '#7fd0e4', d > 0 ? x + 2 : x - 6, y - 2, 4, 3);
    rect(ctx, '#1d2433', d > 0 ? x - 19 : x + 6, y - 2, 13, 2);
    rect(ctx, '#1d2433', d > 0 ? x - 20 : x + 18, y - 5, 2, 5);
    rect(ctx, '#5b606a', x - 5, y + 4, 11, 1); rect(ctx, '#5b606a', x - 3, y + 3, 1, 1); rect(ctx, '#5b606a', x + 3, y + 3, 1, 1);
    rect(ctx, '#3a3d44', x, y - 5, 1, 2);
    const r = ((t * 30) | 0) % 2;
    ctx.globalAlpha = 0.7; rect(ctx, '#c9ced4', x - (r ? 12 : 8), y - 6, r ? 25 : 17, 1); ctx.globalAlpha = 1;
  }
  function money(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1;
    const e = ent('money', { persistent: true, dir, hx: dir > 0 ? -30 : L.playW + 30, hy: 28, cx: clamp(x, 60, L.playW - 60), items: [], drop: 0, update: moneyUpdate, draw: moneyDraw });
    e.a = anchor(e);
    noise({ type: 'lowpass', f0: 300, f1: 200, dur: 4, gain: 0.2, a: 0.8 });
  }
  function moneyUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.hx += e.dir * 55 * wdt; e.hy = 28 + Math.sin(e.t * 2) * 2;
    if (ok('heli', 120) && e.hx > -20 && e.hx < L.playW + 20) noise({ type: 'lowpass', f0: 240, dur: 0.06, gain: 0.12, pan: pan(e.hx) });
    if (Math.abs(e.hx - e.cx) < 110 && e.items.length + (e.got || 0) < 110) {
      e.drop += wdt * 32;
      while (e.drop >= 1) {
        e.drop -= 1;
        const b = pick(BILLS);
        e.items.push({ x: e.hx + rnd(-4, 4), y: e.hy + 4, vx: rnd(-10, 10), vy: rnd(0, 10), ph: rnd(0, 6), f: rnd(L.laneTop, L.laneBot + 2), c: b, res: null });
      }
      if (!e.said) { e.said = true; setAnchor(e.a, e.hx, e.hy - 8); sayAt(e.a, pick(['ДЕНЬГИ - ЭТО ПЫЛЬ!', 'ЭТО ВАМ НА СТИПЕНДИЮ!']), 2.4); S.ching(e.hx); }
    }
    setAnchor(e.a, e.hx, e.hy - 8);
    fallItems(e.items, wdt, { flutter: true, vmax: 22, spin: 6, life: 22 });
    grabbers(e, e.items, {
      wdt, shouts: ['МОЁ!', 'ДЕНЬГИ!', 'ЛОВИ!', 'ЭТО НА СВАДЬБУ?'], got: (s, p) => {
        e.got = (e.got || 0) + 1;
        pop(p.x, p.y - 14, p.c[2], '#9fe870', 1);
        if (ok('ching', 120)) S.ching(p.x);
        if (s.ch && s.ch.key === 'ersno') sayS(s, pick(['БИЗНЕС БАБКИ', 'ПО НОМЕРУ КАРТЫ']));
        else if (s.ch && s.ch.key === 'amin') sayS(s, '1000 Р. МНЕ НА КАРТУ');
      },
    });
    const away = e.hx < -40 || e.hx > L.playW + 40;
    return !(away && e.t > 6 && e.items.length === 0) || finish(e);
  }
  function moneyDraw(ctx, t) {
    const e = this;
    for (const p of e.items) {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (p.landed) { ctx.globalAlpha = Math.min(1, p.life / 1.5); rect(ctx, p.c[0], x - 1, y - 1, 3, 2); rect(ctx, p.c[1], x, y - 1, 1, 1); ctx.globalAlpha = 1; continue; }
      const s = Math.sin(p.ph * 2);
      if (Math.abs(s) < 0.35) rect(ctx, p.c[0], x, y - 1, 1, 2);
      else { rect(ctx, p.c[0], x - 1, y - (s > 0 ? 1 : 0), 3, 2); rect(ctx, p.c[1], x, y - (s > 0 ? 1 : 0), 1, 1); }
    }
    if (e.hx > -30 && e.hx < LL().W + 30) drawHeli(ctx, e.hx, e.hy, e.dir, t);
  }
  reg({
    id: 'money', ru: 'ДЕНЕЖНЫЙ ДОЖДЬ', en: 'MONEY RAIN', cd: 5, weight: 1.1, fire: money, when: () => !indoor(),
    icon: ['..ooo.......', '..oyo...GGG.', '..ooo...GwG.', '........GGG.', '.....ooo....', '.GGG.oyo....', '.GwG.ooo..oo', '.GGG......oy', '...ooo......', '...oyo...GGG', 'kkkkkkkkkkkk'],
    iconPal: { o: '#e0723a', y: '#f4b07a', G: '#4a9a7a', w: '#9fd4b8' },
  });

  // =====================================================================
  // 8. Shawarma rain from a fat beige cloud; people catch it and eat
  // =====================================================================
  function drawShawarma(ctx, x, y, ang) {
    x = Math.round(x); y = Math.round(y);
    if (Math.abs(Math.cos(ang)) > 0.6) { rect(ctx, '#e6c38a', x - 3, y - 1, 5, 2); rect(ctx, '#b07a3a', x - 2, y - 1, 1, 1); rect(ctx, '#b07a3a', x, y, 1, 1); rect(ctx, '#f2f2ee', x + 2, y - 1, 2, 2); rect(ctx, '#4caf50', x - 4, y - 1, 1, 1); rect(ctx, '#e0302a', x - 4, y, 1, 1); }
    else { rect(ctx, '#e6c38a', x - 1, y - 4, 2, 5); rect(ctx, '#b07a3a', x - 1, y - 2, 1, 1); rect(ctx, '#f2f2ee', x - 1, y - 1, 2, 2); rect(ctx, '#4caf50', x - 1, y - 5, 1, 1); rect(ctx, '#e0302a', x, y - 5, 1, 1); }
  }
  function shawarma(x) {
    const L = LL();
    const e = ent('shawarma', { persistent: true, cx: clamp(x, 70, L.playW - 70), cy: 26, items: [], drop: 0, n: 0, update: shawUpdate, draw: shawDraw });
    e.a = anchor(e);
    noise({ type: 'lowpass', f0: 500, f1: 150, dur: 1.5, gain: 0.15, a: 0.5 });
  }
  function shawUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.cloud = Math.min(1, e.t / 1.2, Math.max(0, (11 - e.t) / 1.5));
    if (e.t > 1.2 && e.t < 9 && e.n < 46) {
      e.drop += wdt * 6;
      while (e.drop >= 1) { e.drop -= 1; e.n++; e.items.push({ x: e.cx + rnd(-60, 60), y: e.cy + 6, vx: rnd(-6, 6), vy: 0, ph: rnd(0, 6), f: rnd(L.laneTop, L.laneBot + 2), res: null }); }
    }
    for (const p of e.items) {
      if (p.landed || p.bonked) continue;
      const s = AC().students.find(s => free(s) && Math.abs(s.x - p.x) < 3 && p.y > s.y - 13 && p.y < s.y - 8);
      if (s && !real(s)) { p.bonked = true; p.vy = -60; p.vx = rnd(-30, 30); knock(s, rnd(-20, 20), -50); pop(s.x, s.y - 18, 'БОНК', '#ffffff', 0.7); S.thud(s.x, 0.15); }
    }
    fallItems(e.items, wdt, { vmax: 150, spin: 9, life: 20, land: p => { if (ok('plop', 80)) noise({ type: 'lowpass', f0: 600, f1: 150, dur: 0.08, gain: 0.15, pan: pan(p.x) }); FX().smoke(p.x, p.y - 1, 'steam', 1.2, 0, -8, 0.8); } });
    grabbers(e, e.items, {
      wdt, keep: 3, range: 150, shouts: ['ШАУРМА!', 'МНЕ ДВЕ!', 'БЕЗ ЛУКА!', 'С НЕБА?!'], got: (s, p) => {
        if (s.ch && s.ch.key === 'amina') sayS(s, 'ШАУРМУ ДОЕМ - И В БОЙ');
        else if (s.ch && s.ch.key === 'chimaev') sayS(s, 'ЕДА ДЛЯ МАССЫ');
        else if (Math.random() < 0.3) sayS(s, pick(['НЯМ', 'ВКУСНО!', 'ОСТРАЯ!']), 1.6);
        pop(p.x, p.y - 14, 'НЯМ', '#ffd23f', 0.8);
      },
    });
    if (e.cloud > 0) setAnchor(e.a, e.cx, e.cy - 6);
    if (e.t > 2 && e.t < 2.1 && ok('shsay', 2000)) sayAt(e.a, 'ШАУРМА ПОДАНА', 2);
    return !(e.t > 11 && e.items.length === 0) || finish(e);
  }
  function shawDraw(ctx, t) {
    const e = this;
    for (const p of e.items) { ctx.globalAlpha = p.landed ? Math.min(1, p.life / 1.5) : 1; drawShawarma(ctx, p.x, p.y, p.landed ? 0 : p.ph); }
    ctx.globalAlpha = 1;
    if (e.cloud > 0) {
      ctx.globalAlpha = e.cloud;
      for (let i = 0; i < 7; i++) ell(ctx, e.cx - 54 + i * 18, e.cy + Math.sin(t + i) * 1.5, 14, 8 + (i % 2) * 3, i % 2 ? '#c9b48e' : '#d8c6a0');
      ell(ctx, e.cx, e.cy + 6, 64, 4, '#b39c74');
      ctx.globalAlpha = 1;
    }
  }
  reg({
    id: 'shawarma', ru: 'ШАУРМА С НЕБА', en: 'SHAWARMA RAIN', cd: 5, weight: 1.1, fire: shawarma, when: () => !indoor(),
    icon: ['....GrG.....', '...kGrGk....', '...kbbbk....', '...kbnbk....', '...kbbbk....', '...knbbk....', '...kbbnk....', '...kwwwk....', '...kwwwk....', '...kwwwk....', '....kkk.....'],
    iconPal: { b: '#e6c38a', n: '#b07a3a', G: '#4caf50', r: '#e0302a' },
  });

  // =====================================================================
  // 9. Solar eclipse (a red moon at night)
  // =====================================================================
  function skyBody() {
    const L = LL(), h = (W().tod && W().tod.hour !== undefined) ? W().tod.hour : 13;
    const arcY = s => L.gy - 58 - Math.sin(s * Math.PI) * (L.gy - 80);
    if (h > 5.6 && h < 19.9) { const s = (h - 5.6) / 14.3; return { day: true, x: L.playW * (0.06 + 0.88 * s), y: arcY(s), r: 6.5 }; }
    const mh = h < 12 ? h + 24 : h;
    if (mh > 19.2 && mh < 30.5) { const s = (mh - 19.2) / 11.3; return { day: false, x: L.playW * (0.1 + 0.8 * s), y: arcY(s), r: 5 }; }
    return { day: false, x: L.playW * 0.7, y: 40, r: 5, own: true };
  }
  function eclipse() {
    const L = LL();
    const stars = [];
    for (let i = 0; i < 40; i++) stars.push([rnd(0, L.playW), rnd(0, L.gy - 60), rnd(0.4, 1)]);
    ent('eclipse', { persistent: true, stars, dk: 0, cov: 0, off: -16, said: 0, update: eclUpdate, drawBg: eclSky, drawE: eclDark });
    tone({ type: 'sine', f0: 110, dur: 18, gain: 0.05, a: 4 });
    tone({ type: 'sine', f0: 165, dur: 16, gain: 0.03, a: 5, delay: 2 });
  }
  function eclUpdate(dt) {
    const e = this, wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const t = e.t;
    e.off = t < 7 ? lerp(-16, 0, smooth(t / 7)) : t < 13 ? 0 : lerp(0, 16, smooth((t - 13) / 7));
    e.cov = clamp(1 - Math.abs(e.off) / 14, 0, 1);
    e.dk = smooth((e.cov - 0.55) / 0.45) * 0.6;
    if (t > 1 && e.said === 0) { e.said = 1; const b = skyBody(); for (const s of studs()) if (Math.random() < 0.6) watch(s, b.x, rnd(8, 14)); }
    if (t > 7.3 && e.said === 1) {
      e.said = 2; FX().flash(0.12, '#ffffff');
      const l = studs(); for (let i = 0; i < 2 && l.length; i++) sayS(l.splice((Math.random() * l.length) | 0, 1)[0], pick(['КРАСОТА!', 'НЕ СМОТРИ НА СОЛНЦЕ!', 'КОНЕЦ СВЕТА?', 'УЖЕ НОЧЬ?']));
      const isl = crew('islam'); if (isl) setTimeout(() => sayS(isl, 'ЛУНА ТОЖЕ ЗА НАС'), 1200);
    }
    if (e.cov > 0.95 && Math.random() < wdt * 1.5 && ok('cricket', 500)) for (let i = 0; i < 3; i++) tone({ type: 'sine', f0: 4300, dur: 0.025, gain: 0.02, delay: i * 0.06 });
    return t < 20.5 || finish(e);
  }
  function eclDark(ctx) {
    const e = this, L = LL();
    if (e.dk > 0.01) { ctx.fillStyle = 'rgba(6,10,32,' + e.dk.toFixed(3) + ')'; ctx.fillRect(0, 0, L.W, L.H); }
  }
  // sun, moon, corona and stars sit in the sky, behind every building
  function eclSky(ctx, t) {
    const e = this, b = skyBody();
    const sx = Math.round(b.x), sy = Math.round(b.y), mx = sx + Math.round(e.off);
    if (e.dk > 0.01) {
      for (const [x, y, a] of e.stars) { ctx.globalAlpha = Math.min(1, e.dk * 2) * a; rect(ctx, '#ffffff', x, y, 1, 1); }
      ctx.globalAlpha = 1;
    }
    if (b.day) {
      if (e.cov > 0.85) {
        const k = (e.cov - 0.85) / 0.15;
        ctx.globalAlpha = 0.35 * k; ell(ctx, sx, sy, 14, 14, '#dfe9ff');
        ctx.globalAlpha = 0.8 * k; ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 24; i++) { const a = i / 24 * TAU + Math.sin(t * 0.5 + i) * 0.05, l = 9 + (i % 3) * 3 + (i % 5 === 0 ? 5 : 0); for (let r = 8; r < l; r++) ctx.fillRect(Math.round(sx + Math.cos(a) * r), Math.round(sy + Math.sin(a) * r), 1, 1); }
        ctx.globalAlpha = 1;
      }
      // the moon covers the sun: draw the overlap row by row
      const R = b.r + 0.5;
      for (let y = -Math.ceil(R); y <= Math.ceil(R); y++) {
        const w = Math.sqrt(Math.max(0, R * R - y * y));
        if (w < 0.5) continue;
        const a0 = Math.max(sx - w, mx - w), a1 = Math.min(sx + w, mx + w);
        if (e.cov > 0.92) rect(ctx, '#05060c', mx - w, sy + y, Math.round(w * 2), 1);
        else if (a1 > a0) rect(ctx, '#1a2340', a0, sy + y, Math.round(a1 - a0), 1);
      }
      if (e.cov > 0.9 && e.cov < 0.985) { const dx = e.off > 0 ? -7 : 7; ell(ctx, sx + dx, sy, 2.5, 2.5, '#ffffff'); ctx.globalAlpha = 0.5; ell(ctx, sx + dx, sy, 5, 5, '#ffffff'); ctx.globalAlpha = 1; }
    } else {
      // night: the moon turns copper-red
      if (b.own) { ell(ctx, sx, sy, 5, 5, '#e9edf2'); }
      ctx.globalAlpha = Math.min(0.85, e.cov); ell(ctx, sx, sy, b.r + 0.5, b.r + 0.5, '#b8502a'); ell(ctx, sx - 1, sy - 1, 2.5, 2.5, '#d8703a');
      ctx.globalAlpha = 0.6 * (1 - e.cov); ell(ctx, mx, sy, b.r + 0.5, b.r + 0.5, '#3a1a14');
      ctx.globalAlpha = 1;
    }
  }
  reg({
    id: 'eclipse', ru: 'ЗАТМЕНИЕ', en: 'SOLAR ECLIPSE', cd: 6, weight: 0.8, fire: eclipse, when: () => !indoor(),
    icon: ['.....w......', '..w..w..w...', '...wwwww....', '..wwkkkww...', 'wwwkkkkkwww.', '..wwkkkkkw..', '..wwkkkkww..', '...wwkkkw...', '..w..ww..w..', '.....w......'],
  });

  // =====================================================================
  // 10. A whale falls from the sky (and a pot of petunias: «О НЕТ, ОПЯТЬ»)
  // =====================================================================
  let whaleSpr = null;
  function whaleSprite() {
    if (whaleSpr) return whaleSpr;
    const w = 40, h = 18, c = GU.mk(w, h), f = GU.mk(w, h), x = c.x;
    const E = (cx, cy, rx, ry, col) => W().pxEllipse(x, cx, cy, rx, ry, col);
    E(22, 9, 15, 6.5, '#4f6f8f');
    x.fillStyle = '#4f6f8f'; for (let i = 0; i < 9; i++) x.fillRect(4 + i, 8 - (i >> 2), 1, 3 + (i >> 1) > 6 ? 6 : 3 + (i >> 1));
    x.fillRect(1, 4, 3, 2); x.fillRect(1, 11, 3, 2); x.fillRect(3, 6, 2, 6);
    E(25, 12, 12, 3, '#c9d6df');
    x.fillStyle = '#9fb0bd'; for (let i = 0; i < 5; i++) x.fillRect(16 + i * 4, 12, 3, 1);
    x.fillStyle = '#3f5c78'; x.fillRect(12, 3, 18, 1);
    x.fillStyle = '#2a3e52'; x.fillRect(30, 11, 7, 1);
    x.fillStyle = '#ffffff'; x.fillRect(31, 7, 2, 2); x.fillStyle = '#111111'; x.fillRect(32, 7, 1, 1);
    x.fillStyle = '#3f5c78'; x.fillRect(20, 13, 4, 2); x.fillRect(21, 15, 2, 1);
    x.fillStyle = '#2a3e52'; x.fillRect(26, 3, 2, 1);
    f.x.translate(w, 0); f.x.scale(-1, 1); f.x.drawImage(c.c, 0, 0);
    whaleSpr = { c: c.c, f: f.c, w, h };
    return whaleSpr;
  }
  function whale(x, y) {
    const L = LL();
    const fx = clamp(x, 40, L.playW - 40);
    const floor = clamp(y >= L.gy ? y : L.gy + 12, L.laneTop + 3, L.laneBot);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const e = ent('whale', { x: fx, y: -30, vx: 0, vy: 60, ang: -0.3 * dir, va: 0, dir, floor, phase: 'fall', carveY: -99, pot: { x: fx + dir * 22, y: -70, vy: 40, phase: 'fall' }, update: whaleUpdate, draw: whaleDraw });
    e.a = anchor(e); e.pa = anchor(e);
    SF().whistle(fx, 1.8);
  }
  function frontNear(x, y, r) { for (let j = -r; j <= r; j += 2) for (let i = -r * 3; i <= r * 3; i += 2) if (W().frontSolidAt(x + i, y + j)) return true; return false; }
  function whaleSplash(x, y, n) {
    for (let i = 0; i < n; i++) FX().drop(x + rnd(-14, 14), y - rnd(0, 4), rnd(-90, 90), rnd(-180, -40), Math.random() < 0.5 ? '#bfe6ee' : '#7fc3cf');
    noise({ type: 'lowpass', f0: 1400, f1: 200, dur: 0.6, gain: 0.35, pan: pan(x) });
  }
  function whaleUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const p = e.pot;
    if (p.phase === 'fall') {
      p.vy = Math.min(220, p.vy + 260 * wdt); p.y += p.vy * wdt;
      setAnchor(e.pa, p.x, p.y - 6);
      if (p.y > 20 && !p.said) { p.said = true; sayAt(e.pa, 'О НЕТ, ОПЯТЬ', 2); }
      if (p.y >= e.floor) {
        p.phase = 'broken'; p.t = 0; p.y = e.floor;
        for (let i = 0; i < 10; i++) bit(p.x, p.y - 2, rnd(-50, 50), rnd(-90, -30), i % 3 ? '#b8582f' : '#6b4a2a', { w: 2, h: 1, f: p.y + rnd(-1, 2) });
        S.crash(p.x);
      }
    } else if (p.phase === 'broken') p.t += wdt;
    if (e.phase === 'fall') {
      e.vy = Math.min(280, e.vy + 300 * wdt); e.y += e.vy * wdt; e.ang += Math.sin(e.t * 3) * 0.3 * wdt;
      setAnchor(e.a, e.x, e.y - 10);
      if (e.t > 0.5 && !e.said) { e.said = true; sayAt(e.a, 'ОГО! ЧТО ЭТО? ЗЕМЛЯ?', 2.2); }
      // through the building, if it is in the way
      if (e.y > 0 && e.y < L.gy - 2 && frontNear(e.x, e.y + 7, 4) && e.y - e.carveY > 5) {
        if (e.carveY < -50) { SF().boom(e.x, 14); FX().addShake(7); S.crash(e.x); }
        e.carveY = e.y;
        W().carve(e.x, e.y + 4, 14, { layer: 'front', debris: 90, speed: 80 });
        e.vy *= 0.8;
      }
      if (e.y >= e.floor - 6) {
        e.y = e.floor - 6; e.phase = 'bounce'; e.vy = -160; e.vx = e.dir * 45; e.va = e.dir * 3;
        W().crater(e.x, e.floor, 12); whaleSplash(e.x, e.floor, 70); FX().ring(e.x, e.floor - 2, 80, 150, '#d8f4f8');
        FX().addShake(8); S.stomp(e.x, 0.9); pop(e.x, e.floor - 26, 'ШЛЁП!', '#ffffff', 1);
        shove(e.x, e.floor - 4, 70, 200, true);
      }
    } else if (e.phase === 'bounce') {
      e.vy += 380 * wdt; e.x += e.vx * wdt; e.y += e.vy * wdt; e.ang += e.va * wdt;
      if (e.y >= e.floor - 6 && e.vy > 0) {
        e.y = e.floor - 6; e.phase = 'lie'; e.t = 0; e.ang = 0; whaleSplash(e.x, e.floor, 30); S.thud(e.x, 0.6); FX().addShake(3);
        shove(e.x, e.floor - 4, 40, 120, false);
      }
    } else if (e.phase === 'lie') {
      if (e.t > 0.8 && e.t < 3.2 && Math.random() < 0.8) FX().drop(e.x + e.dir * 4, e.y - 6, rnd(-15, 15), rnd(-120, -70), Math.random() < 0.5 ? '#bfe6ee' : '#ffffff');
      if (e.t > 0.9 && e.said < 2) { e.said = 2; sayAt(e.a, water() ? 'О! РЕКА!' : 'Я В ПОРЯДКЕ!', 2.2); }
      setAnchor(e.a, e.x, e.y - 10);
      if (e.t > 3.4) { e.phase = 'hop'; e.t = 0; e.hops = 0; }
    } else if (e.phase === 'hop') {
      // flops away like a seal (or into the river)
      if (!e.air) { e.air = true; e.vy = -110; e.vx = (water() ? 0 : e.dir) * 60; e.vyy = water() ? 22 : 0; }
      e.vy += 380 * wdt; e.x += e.vx * wdt; e.y += e.vy * wdt; e.floor += (e.vyy || 0) * wdt;
      e.ang = Math.sin(e.t * 6) * 0.15;
      if (e.y >= e.floor - 6 && e.vy > 0) {
        e.y = e.floor - 6; e.air = false; e.hops++; S.thud(e.x, 0.3); pop(e.x, e.y - 14, 'ШЛЁП', '#ffffff', 0.6);
        if (water() && e.floor > L.waterY + 4) { whaleSplash(e.x, e.floor, 80); FX().ring(e.x, e.floor, 40, 80, '#d8f4f8'); sayAt(e.a, 'Я ДОМА!', 2); return finish(e) && false; }
      }
      setAnchor(e.a, e.x, e.y - 10);
      if (e.x < -40 || e.x > L.playW + 40 || e.hops > 30) return finish(e);
    }
    return true;
  }
  function whaleDraw(ctx, t) {
    const e = this, s = whaleSprite();
    sprRot(ctx, s, e.x, e.y, e.ang, e.dir);
    if (e.phase === 'lie') { ctx.fillStyle = '#ffe14a'; for (let k = 0; k < 3; k++) { const a = t * 5 + k * TAU / 3; ctx.fillRect(Math.round(e.x + Math.cos(a) * 6), Math.round(e.y - 10 + Math.sin(a) * 1.5), 1, 1); } }
    const p = e.pot;
    if (p.phase === 'fall') { rect(ctx, '#b8582f', p.x - 2, p.y - 3, 5, 3); rect(ctx, '#8e3f20', p.x - 1, p.y, 3, 1); rect(ctx, '#3c8a3a', p.x, p.y - 6, 1, 3); rect(ctx, '#b07aff', p.x - 1, p.y - 7, 3, 2); }
    else if (p.t < 8) { ctx.globalAlpha = Math.min(1, (8 - p.t) / 1.5); rect(ctx, '#3c8a3a', p.x, p.y - 4, 1, 4); rect(ctx, '#b07aff', p.x - 1, p.y - 5, 3, 2); rect(ctx, '#6b4a2a', p.x - 2, p.y, 5, 1); ctx.globalAlpha = 1; }
  }
  reg({
    id: 'whale', ru: 'КИТ С НЕБА', en: 'FALLING WHALE', cd: 6, weight: 0.9, fire: whale, when: () => !indoor(),
    icon: ['....c.c.....', '.....c......', '...BBBBB....', '.BBBBBBBBB..', 'BBBBBBBBwkB.', 'BBBBBBBBBBB.', 'BssssssssBBk', '.BssssssBB.k', '..BBBBBB..kk', '............', '...p........', '..pmp.......'],
    iconPal: { B: '#4f6f8f', s: '#c9d6df', p: '#b07aff', m: '#b8582f' },
  });

  // =====================================================================
  // 11. A giant cat paw from off-screen bats things around (and pushes stuff off the roof)
  // =====================================================================
  const CAT = { o: '#e0913a', s: '#b8652a', w: '#f6e6d0', p: '#f29bb0', k: '#2a1a10' };
  function catpaw(x, y) {
    const L = LL();
    const cx = clamp(x, 30, L.playW - 30);
    const tg = [];
    const car = cars(c => Math.abs(c.x - cx) < 150).sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0];
    if (car) tg.push({ k: 'car', o: car });
    const st = near(cx, null, 150, s => !real(s));
    if (st) tg.push({ k: 'stud', o: st });
    const rx = clamp(cx + rnd(-30, 30), L.b.bx0 + 6, L.b.bx1 - 6);
    tg.push({ k: 'roof', x: rx, y: roofAt(rx) });
    tg.push({ k: 'roof', x: clamp(rx + rnd(-50, 50), L.b.bx0 + 6, L.b.bx1 - 6), y: 0 });
    const e = ent('catpaw', { ax: cx + 40, px: cx + 40, py: -30, tg, i: 0, sub: 'eyes', eyes: 0, swing: 0, update: pawUpdate, draw: pawDraw, drawE: pawEyes });
    e.a = anchor(e);
    tone({ type: 'sine', f0: 520, f1: 780, dur: 0.35, gain: 0.07 }); tone({ type: 'sine', f0: 780, f1: 560, dur: 0.4, gain: 0.07, delay: 0.33 });
  }
  function meow(x, q) { tone({ type: 'sawtooth', f0: 600, f1: 900, dur: 0.25, gain: 0.04, pan: pan(x) }); tone({ type: 'sine', f0: q ? 900 : 880, f1: q ? 1200 : 520, dur: 0.4, gain: 0.07, delay: 0.22, pan: pan(x) }); }
  function pawUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const to = (x, y, k) => { e.px += (x - e.px) * Math.min(1, wdt * k); e.py += (y - e.py) * Math.min(1, wdt * k); };
    if (e.sub === 'eyes') {
      e.eyes = Math.min(1, e.t * 1.5);
      if (e.t > 1.8) { e.sub = 'go'; e.t = 0; meow(e.px, true); }
    } else if (e.sub === 'go') {
      e.eyes = Math.max(0, e.eyes - wdt);
      const g = e.tg[e.i];
      if (!g) { e.sub = 'up'; e.t = 0; sayAt(e.a, 'МЯУ', 1.6); meow(e.px); return true; }
      let tx, ty;
      if (g.k === 'car') { if (g.o.state !== 'drive') { e.i++; return true; } g.o.cur = 0; tx = g.o.x - 14; ty = g.o.y - 10; }
      else if (g.k === 'stud') { if (!free(g.o)) { e.i++; return true; } g.o.state = 'idle'; g.o.idleLeft = 1; tx = g.o.x - 12; ty = g.o.y - 14; }
      else { if (!g.y) g.y = roofAt(g.x); tx = g.x - 12; ty = g.y - 8; }
      to(tx, ty, 4);
      if (e.t > 1.1) { e.sub = 'swat'; e.t = 0; e.sx = e.px; }
    } else if (e.sub === 'swat') {
      const g = e.tg[e.i];
      e.swing = Math.sin(Math.min(1, e.t / 0.25) * Math.PI);
      e.px = e.sx + e.swing * 22;
      if (e.t > 0.12 && !g.done) {
        g.done = true;
        S.whoosh(e.px, false); S.punch(e.px);
        if (g.k === 'car' && g.o.state === 'drive') { tossCar(g.o, 190, -150, 9); pop(e.px + 10, e.py, 'ШМЯК!', '#ffffff', 0.8); }
        else if (g.k === 'stud') { knock(g.o, 150, -120); pop(e.px + 10, e.py, 'ТЫЦ', '#ffffff', 0.8); }
        else if (g.k === 'roof') {
          W().carve(e.px + 10, g.y + 4, 9, { debris: 90, speed: 70, vx: 90, vy: -30 });
          FX().addShake(3); S.crash(e.px);
          for (let i = 0; i < 6; i++) FX().smoke(e.px + 10, g.y + 4, 'dust', 2.5, rnd(10, 30), rnd(-10, 0), rnd(1, 2));
        }
      }
      if (e.t > 0.5) { e.sub = 'go'; e.t = 0; e.i++; e.swing = 0; if (Math.random() < 0.5) meow(e.px); }
    } else if (e.sub === 'up') {
      to(e.px, -60, 2.5);
      if (e.t > 0.6 && !e.purr) { e.purr = true; for (let i = 0; i < 8; i++) noise({ type: 'lowpass', f0: 140, dur: 0.12, gain: 0.25, delay: i * 0.16 }); }
      if (e.py < -45) return finish(e);
    }
    e.ax += (e.px + 6 - e.ax) * Math.min(1, wdt * 2);
    setAnchor(e.a, e.px, e.py - 14);
    return true;
  }
  function pawDraw(ctx, t) {
    const e = this, px = Math.round(e.px), py = Math.round(e.py), ax = Math.round(e.ax);
    // arm from above
    const n = Math.max(1, py + 6);
    for (let y = -6; y < py - 4; y++) {
      const k = (y + 6) / n, cx = Math.round(lerp(ax, px, k));
      rect(ctx, CAT.o, cx - 9, y, 19, 1);
      if (((y + 300) % 9) < 3) rect(ctx, CAT.s, cx - 9, y, 6, 1), rect(ctx, CAT.s, cx + 4, y, 6, 1);
      rect(ctx, CAT.s, cx + 9, y, 1, 1);
    }
    ell(ctx, px, py, 11, 7, CAT.o);
    ell(ctx, px, py + 2, 10, 5, CAT.w);
    rect(ctx, CAT.s, px - 9, py - 5, 4, 2); rect(ctx, CAT.s, px + 5, py - 5, 4, 2);
    ell(ctx, px, py + 3, 3.5, 2.2, CAT.p);
    for (let i = 0; i < 4; i++) ell(ctx, px - 6 + i * 4, py - 1 + (i === 0 || i === 3 ? 1 : 0), 1.5, 1.5, CAT.p);
  }
  function pawEyes(ctx, t) {
    const e = this, L = LL();
    if (e.eyes <= 0.01) return;
    const cx = Math.round(e.ax) - 20, blink = ((t * 0.7) % 3) < 0.12;
    for (const dx of [-22, 22]) {
      const x = cx + dx, y = Math.round(-6 + e.eyes * 10);
      if (blink) { rect(ctx, '#2a1a10', x - 9, y, 19, 2); continue; }
      ell(ctx, x, y, 10, 8, '#c8e64a'); ell(ctx, x, y + 1, 9, 6, '#a6d23a');
      rect(ctx, '#111111', x - 1, y - 7, 3, 15); rect(ctx, '#ffffff', x + 4, y - 3, 2, 2);
    }
  }
  reg({
    id: 'catpaw', ru: 'ЛАПА КОТА', en: 'GIANT CAT PAW', cd: 5, weight: 1, fire: catpaw, when: () => !indoor(),
    icon: ['...kooook...', '...koSook...', '...kooook...', '...koSook...', '..koooooook.', '.kopkpkpkpk.', '.kooooooook.', '.koowwwwook.', '.kowwppwwok.', '.kowppppwok.', '..kowwwwok..', '...kkkkkk...'],
    iconPal: { o: '#e0913a', S: '#b8652a', w: '#f6e6d0', p: '#f29bb0' },
  });

  // =====================================================================
  // 12. A UFO abducts a cow... and sends it back by parachute
  // =====================================================================
  function drawCow(ctx, c, t) {
    const x = Math.round(c.x), y = Math.round(c.y), d = c.dir, g = c.graze ? 2 : 0;
    const lg = c.walk ? ((t * 6) | 0) % 2 : 0;
    ctx.save();
    if (c.ang) { ctx.translate(x, y - 5); ctx.rotate(c.ang); ctx.translate(-x, -(y - 5)); }
    const L4 = [-5, -3, 2, 4];
    L4.forEach((lx, i) => rect(ctx, '#e8e4dc', x + lx * d, y - 3 + ((i + lg) % 2 && c.walk ? -1 : 0), 1, 3));
    rect(ctx, '#f2efe8', x - 6, y - 8, 12, 5);
    rect(ctx, '#151515', x - 4 * d - (d < 0 ? 2 : 0), y - 8, 3, 2); rect(ctx, '#151515', x + 1 * d, y - 6, 2, 2); rect(ctx, '#151515', x - 1, y - 8, 1, 1);
    rect(ctx, '#f2a0b0', x - 1, y - 3, 3, 1);
    const hx = x + 6 * d - (d < 0 ? 3 : 0);
    rect(ctx, '#f2efe8', hx, y - 10 + g, 4, 4); rect(ctx, '#151515', hx + (d > 0 ? 0 : 3), y - 10 + g, 1, 2);
    rect(ctx, '#f2a0b0', hx + (d > 0 ? 2 : 0), y - 8 + g, 2, 2);
    rect(ctx, '#d8d0b0', hx + (d > 0 ? 0 : 3), y - 11 + g, 1, 1); rect(ctx, '#d8d0b0', hx + (d > 0 ? 2 : 1), y - 11 + g, 1, 1);
    rect(ctx, '#151515', hx + (d > 0 ? 2 : 1), y - 9 + g, 1, 1);
    rect(ctx, '#e8e4dc', x - 6 * d - (d > 0 ? 1 : 0), y - 8 + Math.round(Math.sin(t * 3)), 1, 4); rect(ctx, '#151515', x - 6 * d - (d > 0 ? 1 : 0), y - 4, 1, 1);
    ctx.restore();
  }
  function drawSaucer(ctx, x, y, t, alien) {
    x = Math.round(x); y = Math.round(y);
    ell(ctx, x, y - 4, 6, 5, '#9fe0f0'); ell(ctx, x - 2, y - 6, 2, 1.5, '#e8fbff');
    if (alien) { rect(ctx, '#6fd04a', x - 1, y - 6, 3, 3); rect(ctx, '#111111', x - 1, y - 5, 1, 1); rect(ctx, '#111111', x + 1, y - 5, 1, 1); }
    ell(ctx, x, y, 14, 3, '#c9ced4'); ell(ctx, x, y - 1, 13, 1.5, '#e6eaee'); rect(ctx, '#7d858f', x - 12, y + 1, 25, 1);
    for (let i = 0; i < 7; i++) rect(ctx, ['#ff4a4a', '#ffd23f', '#7fe870'][((t * 5 | 0) + i) % 3], x - 12 + i * 4, y, 1, 1);
    rect(ctx, '#5b606a', x - 4, y + 2, 9, 1);
  }
  function ufocow(x) {
    const L = LL();
    const tx = clamp(x, 40, L.playW - 40), dir = tx > L.playW / 2 ? -1 : 1;
    // the cow is just there, grazing on the plaza (nobody knows whose it is)
    const e = ent('ufocow', { persistent: true, cow: { x: tx, y: L.laneBot - 1, dir, walk: false, graze: true, ang: 0, alpha: 0 }, tx, ux: dir > 0 ? L.playW + 30 : -30, uy: -20, phase: 'graze', update: ufoCowUpdate, draw: ufoCowDraw, drawE: ufoCowBeam });
    e.a = anchor(e); e.ca = anchor(e);
    S.moo(tx); setTimeout(() => sayAt(e.ca, 'МУУ', 1.4), 300);
    const w = near(tx, null, 120); if (w) setTimeout(() => sayS(w, pick(['ЧЬЯ КОРОВА?', 'ОТКУДА КОРОВА?'])), 900);
  }
  function ufoCowUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), c = e.cow;
    if (wdt <= 0) return true;
    e.t += wdt;
    const hover = 40;
    if (e.phase === 'walk') {
      c.x += c.dir * 14 * wdt;
      if ((c.x - e.tx) * c.dir >= 0) { e.phase = 'graze'; e.t = 0; c.walk = false; c.graze = true; S.moo(c.x); sayAt(e.ca, 'МУУ', 1.4); }
    } else if (e.phase === 'graze') {
      c.alpha = Math.min(1, e.t * 2);
      if (e.t > 2.6) { e.phase = 'arrive'; e.t = 0; e.sx = e.ux; for (let i = 0; i < 5; i++) tone({ type: 'sine', f0: i % 2 ? 1200 : 800, f1: i % 2 ? 800 : 1200, dur: 0.15, gain: 0.04, delay: i * 0.15 }); }
    } else if (e.phase === 'arrive') {
      const k = Math.min(1, e.t / 1.6);
      e.ux = lerp(e.sx, c.x, ease(k)); e.uy = lerp(-20, hover, ease(k));
      if (k >= 1) { e.phase = 'beam'; e.t = 0; tone({ type: 'sine', f0: 300, f1: 330, dur: 4, gain: 0.05, a: 0.3 }); spectators(c.x, 160, 0.8); c.graze = false; S.moo(c.x, true); }
    } else if (e.phase === 'beam') {
      e.ux = c.x + Math.sin(e.t * 1.3) * 1.5;
      if (e.t > 0.6) { c.y -= (10 + (e.t - 0.6) * 15) * wdt; c.ang = Math.sin(e.t * 1.5) * 0.6; c.walk = true; }
      if (Math.random() < wdt * 0.8 && ok('moo', 1200)) { S.moo(c.x, true); sayAt(e.ca, pick(['МУУ?!', 'МУУУ!']), 1.2); }
      if (c.y < e.uy + 6) { e.phase = 'inside'; e.t = 0; c.hidden = true; }
    } else if (e.phase === 'inside') {
      e.shake = Math.sin(e.t * 40) * (e.t < 2.4 ? 2 : 0);
      if (e.t > 0.5 && e.t < 2.4 && Math.random() < wdt * 4) { pop(e.ux + rnd(-12, 12), e.uy - 10, pick(['БУМ', 'БАМ', 'МУУ!']), '#ffffff', 0.6); S.thud(e.ux, 0.2); }
      if (e.t > 0.4 && !e.saidA) { e.saidA = true; }
      if (e.t > 2.6) {
        e.phase = 'eject'; e.t = 0; c.hidden = false; c.chute = true; c.y = e.uy + 8; c.ang = 0; c.walk = false;
        setAnchor(e.a, e.ux, e.uy - 10); sayAt(e.a, 'ЗАБИРАЙТЕ ВАШУ КОРОВУ!', 2.6);
        tone({ type: 'sine', f0: 900, f1: 300, dur: 0.4, gain: 0.05 });
      }
    } else if (e.phase === 'eject') {
      if (e.t > 1.4) { e.uvx = (e.uvx || 0) + 300 * wdt; e.ux += e.uvx * wdt * (e.ux > L.playW / 2 ? 1 : -1); e.uy -= e.uvx * 0.5 * wdt; if (!e.zoom) { e.zoom = true; tone({ type: 'sine', f0: 400, f1: 2400, dur: 0.8, gain: 0.05 }); } }
      c.y += 20 * wdt; c.x += Math.sin(e.t * 1.6) * 6 * wdt; c.ang = Math.sin(e.t * 1.6) * 0.15;
      if (c.y >= L.laneBot - 1) { c.y = L.laneBot - 1; c.chute = false; c.ang = 0; e.phase = 'land'; e.t = 0; S.moo(c.x); sayAt(e.ca, 'МУУ.', 1.4); }
    } else if (e.phase === 'land') {
      if (e.t > 1.5) { if (!c.walk) c.dir = c.x < L.playW / 2 ? -1 : 1; c.walk = true; c.x += c.dir * 18 * wdt; }
      if (c.x < -20 || c.x > L.playW + 20) return finish(e);
    }
    setAnchor(e.ca, c.x, c.y - (c.chute ? 22 : 12));
    if (e.phase !== 'eject') setAnchor(e.a, e.ux, e.uy - 10);
    return true;
  }
  function ufoCowDraw(ctx, t) {
    const e = this, c = e.cow;
    if (!c.hidden) {
      if (c.chute) {
        const x = Math.round(c.x), y = Math.round(c.y) - 24;
        for (let i = 0; i < 9; i++) rect(ctx, i % 2 ? '#f2f2ee' : '#e0302a', x - 9 + i * 2, y - (i > 1 && i < 7 ? 1 : 0), 2, 3);
        ctx.fillStyle = '#d8d8d8'; pline(ctx, x - 8, y + 3, x - 2, y + 15, 1); pline(ctx, x + 8, y + 3, x + 2, y + 15, 1);
      }
      ctx.globalAlpha = c.alpha === undefined ? 1 : c.alpha; drawCow(ctx, c, t); ctx.globalAlpha = 1;
    }
    if (e.phase !== 'walk' && e.phase !== 'graze') drawSaucer(ctx, e.ux + (e.shake || 0), e.uy, t, true);
  }
  function ufoCowBeam(ctx, t) {
    const e = this, c = e.cow;
    if (e.phase !== 'beam') return;
    const x = Math.round(e.ux), y0 = Math.round(e.uy + 3), y1 = Math.round(LL().laneBot + 1);
    for (let y = y0; y < y1; y++) {
      const hw = Math.round(4 + 10 * (y - y0) / (y1 - y0));
      ctx.globalAlpha = ((y + (t * 40 | 0)) % 8 < 2) ? 0.32 : 0.16;
      ctx.fillStyle = '#c8ff9a'; ctx.fillRect(x - hw, y, hw * 2 + 1, 1);
    }
    ctx.globalAlpha = 1;
    FX().light(x, (y0 + y1) / 2, 40, [180, 255, 140], 0.3, 0.05);
  }
  reg({
    id: 'ufocow', ru: 'НЛО И КОРОВА', en: 'UFO TAKES A COW', cd: 5, weight: 1, fire: ufocow, when: () => !indoor(),
    icon: ['....cccc....', '..eellllee..', '.eeeyeeyeee.', '..gggggggg..', '...G....G...', '..G.kwwk.G..', '.G..wwkw..G.', '...kwwwwp...', '....w..w....', '............', 'DDDDDDDDDDDD'],
    iconPal: { G: '#c8ff9a' },
  });

  // side-facing procedural sprites: dx grows toward where the thing looks
  function mir(ctx, x, y, d) { x = Math.round(x); y = Math.round(y); return (col, dx, dy, w, h) => { w = w || 1; h = h || 1; ctx.fillStyle = col; ctx.fillRect(d > 0 ? x + dx : x - dx - w + 1, y + dy, w, h); }; }
  function heart(ctx, x, y, col) { x = Math.round(x); y = Math.round(y); ctx.fillStyle = col || '#ff5a8a'; ctx.fillRect(x - 2, y - 1, 2, 2); ctx.fillRect(x + 1, y - 1, 2, 2); ctx.fillRect(x - 2, y, 5, 1); ctx.fillRect(x - 1, y + 1, 3, 1); ctx.fillRect(x, y + 2, 1, 1); }
  const heartBit = (ctx, b) => heart(ctx, b.x, b.y, b.col);
  function hearts(x, y, n, col) { for (let i = 0; i < n; i++) bit(x + rnd(-6, 6), y + rnd(-4, 2), rnd(-14, 14), rnd(-30, -12), col || pick(['#ff5a8a', '#ff8ab4', '#ff3a6a']), { g: -0.02, life: rnd(1.2, 2.2), f: -999, draw: heartBit }); }

  // =====================================================================
  // 13. A flock of pigeons: swirls in, sits on the roof and the plaza, gets chased off
  // =====================================================================
  function drawPigeon(ctx, p) {
    const R = mir(ctx, p.x, p.y, p.dir);
    if (p.fly) {
      R('#7d8390', -3, -3, 6, 2); R('#5d626c', -4, -3, 1, 1);
      R('#4f7a6a', 2, -4, 1, 1); R('#8a909c', 3, -5, 2, 2); R('#2a2a2a', 5, -4, 1, 1);
      if (p.flap) { R('#a3a9b4', -2, -5, 3, 1); R('#a3a9b4', -1, -6, 2, 1); R('#a3a9b4', -1, -7, 1, 1); }
      else { R('#a3a9b4', -2, -1, 3, 1); R('#a3a9b4', -1, 0, 2, 1); }
      return;
    }
    const pk = p.peck > 0 ? 2 : 0;
    R('#d0505a', -1, -1); R('#d0505a', 1, -1);
    R('#5d626c', -5, -4, 2, 1);
    R('#8a909c', -3, -4, 5, 3); R('#6c717c', -2, -3, 3, 1); R('#3d4048', -1, -3);
    R('#4f7a6a', 1, -5 + pk, 2, 2); R('#7a5a8a', 1, -4 + pk);
    R('#7d838f', 2, -7 + pk, 2, 2); R('#e0a030', 2, -7 + pk); R('#2a2a2a', 4, -6 + pk);
  }
  function coo(x) { tone({ type: 'sine', f0: 430, f1: 360, dur: 0.16, gain: 0.04, pan: pan(x) }); tone({ type: 'sine', f0: 400, f1: 330, dur: 0.2, gain: 0.04, delay: 0.2, pan: pan(x) }); }
  function flapNoise(x, g) { noise({ type: 'bandpass', f0: 1400, f1: 900, q: 0.7, dur: 0.7, gain: g || 0.25, pan: pan(x) }); }
  function pigeons(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1, b = L.b;
    const list = [];
    for (let i = 0; i < 24; i++) {
      let sx = clamp(x + rnd(-60, 60), 10, L.playW - 10), sy = rnd(L.laneTop, L.laneBot), roof = false;
      if (i % 2 === 0) { const rx = clamp(x + rnd(-70, 70), b.bx0 + 4, b.bx1 - 4), ry = roofAt(rx); if (ry < L.gy - 4) { sx = rx; sy = ry; roof = true; } }
      list.push({ x: (dir > 0 ? -25 : L.playW + 25) + rnd(-10, 10), y: rnd(40, 60), dir, fly: true, flap: 0, fph: rnd(0, 1), a: rnd(0, TAU), r: rnd(6, 24), w: rnd(1.5, 3) * (Math.random() < 0.5 ? -1 : 1), sx, sy, roof, peck: 0, pt: rnd(0, 2) });
    }
    const e = ent('pigeons', { persistent: true, dir, cx: dir > 0 ? -30 : L.playW + 30, cy: 50, tx: clamp(x, 40, L.playW - 40), list, phase: 'in', poops: 0, update: pigUpdate, draw: pigDraw });
    e.a = anchor(e);
    flapNoise(e.cx, 0.15);
  }
  function pigUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const flock = e.phase === 'in' || e.phase === 'up';
    if (e.phase === 'in') {
      e.cx += e.dir * 70 * wdt; e.cy = 48 + Math.sin(e.t * 1.7) * 10;
      if ((e.cx - e.tx) * e.dir >= 0) { e.phase = 'land'; e.t = 0; }
    } else if (e.phase === 'up') {
      e.cx += e.dir * 75 * wdt; e.cy = Math.max(20, 60 - e.t * 14) + Math.sin(e.t * 2) * 6;
      if (e.poops < 3 && e.t > 0.6 && Math.random() < wdt * 1.5) {
        const s = near(e.cx, null, 30, s => !real(s));
        if (s) { e.poops++; pop(s.x, s.y - 20, 'ПЛЮХ', '#f2f2ee', 0.8); sayS(s, pick(['ФУ!', 'НА СЧАСТЬЕ!', 'ЗА ЧТО?!', 'НОВАЯ КУРТКА...']), 2); }
      }
      if (Math.random() < wdt * 3) { const p = pick(e.list); bit(p.x, p.y, 0, 20, '#f2f2ee', { f: U.floorFor(L.gy + 8), life: 1.5 }); }
      if (e.t > 3 && (e.cx < -60 || e.cx > L.playW + 60)) return finish(e);
    }
    let landed = 0;
    for (const p of e.list) {
      p.fph += wdt * (p.fly ? 9 : 0); p.flap = ((p.fph * 2) | 0) % 2;
      if (flock) {
        p.a += p.w * wdt;
        const tx = e.cx + Math.cos(p.a) * p.r, ty = e.cy + Math.sin(p.a) * p.r * 0.45;
        if (!p.fly) { p.fly = true; p.y -= 2; }
        p.x += (tx - p.x) * Math.min(1, wdt * (e.phase === 'up' ? 2.5 : 4)); p.y += (ty - p.y) * Math.min(1, wdt * (e.phase === 'up' ? 2.5 : 4));
        p.dir = e.dir;
      } else if (p.fly) {
        const dx = p.sx - p.x, dy = p.sy - p.y, d = Math.hypot(dx, dy);
        if (d < 1.5) { p.fly = false; p.x = p.sx; p.y = p.sy; }
        else { const v = Math.min(d, 80 * wdt); p.x += dx / d * v; p.y += dy / d * v; p.dir = dx >= 0 ? 1 : -1; }
      } else {
        landed++;
        p.pt -= wdt; if (p.peck > 0) p.peck -= wdt;
        if (p.pt <= 0) { p.pt = rnd(0.5, 2.2); if (Math.random() < 0.6) p.peck = 0.22; else if (!p.roof) { p.dir = -p.dir; p.x += p.dir; } }
      }
    }
    if (e.phase === 'land') {
      if (landed === e.list.length || e.t > 6) { e.phase = 'sit'; e.t = 0; }
    } else if (e.phase === 'sit') {
      if (Math.random() < wdt * 1.2 && ok('coo', 400)) coo(pick(e.list).x);
      if (e.t > 6.5 && !e.scarer) {
        const s = near(e.tx, null, 160, s => !real(s));
        if (s) { e.scarer = s; s.state = 'flee'; s.sp = 68; s.dir = s.x < e.tx ? 1 : -1; s.ly = L.laneTop + 5; sayS(s, pick(['КЫШ-КЫШ!', 'А НУ КЫШ!']), 2); }
      }
      const sc = e.scarer;
      const close = sc && e.list.some(p => !p.roof && Math.abs(p.x - sc.x) < 8);
      if (close || e.t > 11) {
        e.phase = 'up'; e.t = 0; e.cx = e.tx; e.cy = 60; flapNoise(e.tx, 0.35); FX().addShake(0.5);
        setAnchor(e.a, e.tx, 40); if (Math.random() < 0.5) sayAt(e.a, 'ГУРЛЫ-ГУРЛЫ!', 1.5);
        const c = anyCrew(); if (c && Math.random() < 0.5) setTimeout(() => sayS(c, pick(['КРЫСЫ С КРЫЛЬЯМИ', 'ГОЛУБИ ГРОЗНОГО - ЛЕГЕНДЫ'])), 900);
      }
    }
    return true;
  }
  function pigDraw(ctx) { for (const p of this.list) drawPigeon(ctx, p); }
  reg({
    id: 'pigeons', ru: 'СТАЯ ГОЛУБЕЙ', en: 'PIGEON FLOCK', cd: 4, weight: 1.1, fire: pigeons, when: () => !indoor(),
    icon: ['', '......kk....', '.....kggk...', '.....kgyk...', '..kkkkGGkk..', '.kssssssGk..', 'kkssssssk...', '..kswwssk...', '...kssssk...', '....r.r.....', '....r.r.....', 'kkkkkkkkkkkk'],
    iconPal: { g: '#7d838f', y: '#e0a030', G: '#4f7a6a', s: '#8a909c', w: '#6c717c', r: '#d0505a' },
  });

  // =====================================================================
  // 14. An angry goose: honks, steals things, runs; people chase it and get their stuff back
  // =====================================================================
  const GOOSE = { w: '#f4f4f0', s: '#c4c4bc', o: '#f08a24', k: '#111111', l: '#8a8a84' };
  function drawGooseItem(R, kind, dx, dy) {
    if (kind === 'phone') R('#1a1a1a', dx, dy - 1, 1, 3);
    else if (kind === 'hat') { R('#8a8580', dx - 1, dy - 1, 3, 2); R('#a9a49e', dx - 1, dy - 1, 3, 1); }
    else if (kind === 'shampoo') { R('#3aa0e0', dx, dy - 2, 2, 3); R('#f2f2f2', dx, dy - 3, 1, 1); }
    else if (kind === 'shawarma') { R('#e6c38a', dx - 1, dy, 3, 2); R('#4caf50', dx + 2, dy, 1, 1); }
    else if (kind === 'bag') { R('#b0303a', dx - 1, dy, 3, 3); R('#6a1a20', dx, dy - 1, 1, 1); }
  }
  function drawGoose(ctx, g, t) {
    const R = mir(ctx, g.x, g.y, g.dir), C = GOOSE;
    const lg = g.moving ? (((g.ph * 2) | 0) % 2) : 0;
    R(C.o, -1 - lg, -2, 1, 2); R(C.o, 1 + lg, -2, 1, 2); R(C.o, -1 - lg, -1, 2, 1); R(C.o, 1 + lg, -1, 2, 1);
    ctx.globalAlpha = 0.25; rect(ctx, '#000000', g.x - 5, g.y - 1, 10, 1); ctx.globalAlpha = 1;
    R(C.l, -6, -8, 2, 1); R(C.l, -7, -7, 1, 2); R(C.l, -5, -2, 8, 1); R(C.l, 3, -5, 1, 3);
    R(C.w, -6, -7, 2, 2); R(C.w, -5, -6, 8, 4); R(C.s, -4, -3, 7, 1); R(C.s, -4, -5, 4, 1);
    if (g.angry) {
      const fl = ((t * 14) | 0) % 2;
      R('#e8e8e2', -4, -9 + fl, 5, 3); R(C.s, -4, -7 + fl, 5, 1);
      R(C.w, 2, -8, 4, 3); R(C.w, 5, -9, 3, 2); R(C.k, 6, -9); R(C.o, 8, -9, 2, 1); R(C.o, 8, -7, 2, 1);
      if (g.item) drawGooseItem(R, g.item, 9, -8);
    } else {
      R(C.l, 0, -12, 1, 5); R(C.w, 1, -11, 2, 5); R(C.w, 1, -13, 3, 2); R(C.k, 2, -13); R(C.o, 4, -12, 2, 1); R(C.o, 3, -11, 1, 1);
      if (g.item) drawGooseItem(R, g.item, 6, -12);
    }
  }
  function honk(x, n) {
    for (let i = 0; i < (n || 1); i++) {
      tone({ type: 'square', f0: 360, f1: 300, dur: 0.13, gain: 0.05, delay: i * 0.18, pan: pan(x) });
      noise({ type: 'bandpass', f0: 1000, q: 3, dur: 0.12, gain: 0.1, delay: i * 0.18, pan: pan(x) });
    }
  }
  function goose(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1;
    const e = ent('goose', { persistent: true, g: { x: dir > 0 ? -8 : L.playW + 8, y: L.laneTop + 7, dir, ph: 0, moving: true, angry: false, item: null }, tx: clamp(x, 40, L.playW - 40), phase: 'in', steals: 0, chasers: [], drops: [], used: new Set(), update: gooseUpdate, draw: gooseDraw });
    e.a = anchor(e);
    e.cleanup = () => { for (const c of e.chasers) if (c.s.state === 'flee') { c.s.state = 'walk'; c.s.goal = 'pass'; } };
    guard(e);
    honk(e.g.x, 2);
  }
  const GOOSE_LINES = { phone: 'МОЙ ТЕЛЕФОН!', hat: 'МОЯ ПАПАХА!', shampoo: 'ОТДАЙ СЕБОЗОЛ!', shawarma: 'ЭТО МОЯ ШАУРМА!', bag: 'МОЯ СУМКА!' };
  function gooseUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), g = e.g;
    if (wdt <= 0) return true;
    e.t += wdt; g.ph += wdt * (g.angry ? 9 : 5);
    const go = (tx, ty, v) => {
      const dx = tx - g.x, dy = ty - g.y, d = Math.hypot(dx, dy);
      if (d > 0.5) { const k = Math.min(d, v * wdt); g.x += dx / d * k; g.y += dy / d * k; if (Math.abs(dx) > 0.5) g.dir = dx > 0 ? 1 : -1; }
      g.moving = d > 0.5; return d;
    };
    // people chasing the goose for their things
    for (let i = e.chasers.length - 1; i >= 0; i--) {
      const c = e.chasers[i], s = c.s;
      c.t -= wdt;
      if (AC().students.indexOf(s) < 0 || (s.state !== 'flee' && s.state !== 'walk' && s.state !== 'idle') || c.t <= 0) { e.chasers.splice(i, 1); continue; }
      const drop = e.drops.find(d => d.kind === c.kind && d.s === s);
      const tx = drop ? drop.x : g.x;
      s.state = 'flee'; s.sp = drop ? 40 : 44; s.dir = tx > s.x ? 1 : -1; s.ly = clamp(drop ? drop.y : g.y, L.laneTop, L.laneBot);
      if (drop && Math.abs(s.x - drop.x) < 2) {
        e.drops.splice(e.drops.indexOf(drop), 1); e.chasers.splice(i, 1);
        s.state = 'idle'; s.idleLeft = 1.6; sayS(s, pick(['ФУХ...', 'НУ И ГУСЬ...', 'ВЕРНУЛ!', 'ЗЛОЙ КАК АДМИН']), 2);
      }
    }
    if (e.phase === 'in') {
      if (go(e.tx, g.y, 26) < 1) { e.phase = 'pick'; e.t = 0; }
    } else if (e.phase === 'pick') {
      g.moving = false; g.angry = false;
      if (e.steals >= 3 || e.t > 6) { e.phase = 'leave'; e.t = 0; honk(g.x, 3); setAnchor(e.a, g.x, g.y - 16); sayAt(e.a, 'ГА-ГА-ГА!', 1.6); }
      else if (e.t > 0.8) {
        const isl = crew('islam');
        let v = isl && !e.used.has(isl) && Math.abs(isl.x - g.x) < 220 && Math.random() < 0.6 ? isl : near(g.x, g.y, 220, s => !real(s) && !e.used.has(s) && !e.chasers.some(c => c.s === s));
        if (v) {
          e.v = v; e.used.add(v); e.phase = 'charge'; e.t = 0; g.angry = true; honk(g.x, 2);
          e.kind = v === isl ? 'shampoo' : pick(v.female ? ['phone', 'bag', 'shawarma'] : ['phone', 'hat', 'shawarma']);
        }
      }
    } else if (e.phase === 'charge') {
      const v = e.v;
      if (!free(v) || e.t > 6) { e.phase = 'pick'; e.t = 0; g.angry = false; return true; }
      if (e.t < 0.3) { v.state = 'idle'; v.idleLeft = 1.5; v.dir = g.x > v.x ? 1 : -1; }
      if (ok('ghonk', 500)) { honk(g.x); pop(g.x, g.y - 16, 'ГА!', '#ffffff', 0.5); }
      if (go(v.x - (g.x < v.x ? 3 : -3), clamp(v.y, L.laneTop, L.laneBot), 52) < 1.5) {
        g.item = e.kind; e.steals++;
        sayS(v, GOOSE_LINES[e.kind], 2.5); hop(v, 0.6, 3, 12);
        e.chasers.push({ s: v, kind: e.kind, t: 12 });
        e.phase = 'run'; e.t = 0; g.angry = false;
        e.rx = clamp(g.x + (g.x < L.playW / 2 ? 1 : -1) * rnd(70, 110), 20, L.playW - 20); e.ry = rnd(L.laneTop, L.laneBot);
        S.whoosh(g.x); honk(g.x, 3);
      }
    } else if (e.phase === 'run') {
      if (go(e.rx, e.ry, 58) < 1.5 || e.t > 4) {
        e.drops.push({ x: g.x + g.dir * 4, y: g.y, kind: g.item, s: e.v, t: 0 });
        g.item = null; e.phase = 'pick'; e.t = 0;
        setAnchor(e.a, g.x, g.y - 16); sayAt(e.a, pick(['ГА-ГА-ГА!', 'ГА!', 'ГАГАГАГА!']), 1.4); honk(g.x, 2);
      }
    } else if (e.phase === 'leave') {
      const ex = g.x < L.playW / 2 ? -20 : L.playW + 20;
      go(ex, g.y, 30);
      if (g.x < -12 || g.x > L.playW + 12) { for (const d of e.drops) d.t = 99; return finish(e); }
    }
    for (const d of e.drops) d.t += wdt;
    setAnchor(e.a, g.x, g.y - 16);
    return true;
  }
  function gooseDraw(ctx, t) {
    const e = this;
    for (const d of e.drops) drawGooseItem(mir(ctx, d.x, d.y, 1), d.kind, 0, -2);
    drawGoose(ctx, e.g, t);
  }
  reg({
    id: 'goose', ru: 'ЗЛОЙ ГУСЬ', en: 'ANGRY GOOSE', cd: 4, weight: 1.1, fire: goose,
    icon: ['......kkk...', '.....kwwwk..', '.....kwkwoo.', '.....kwwk...', '......kwk...', '.kk...kwk...', 'kwwkkkkwwk..', 'kwwwwwwwwk..', '.kwsssswwk..', '..kwwwwwk...', '....o.o.....', '...oo.oo....'],
    iconPal: { w: '#f4f4f0', s: '#d0d0ca', o: '#f08a24' },
  });

  // =====================================================================
  // 15. «ОПАЗДЫВАЮ!»: a schoolgirl with toast in her mouth runs into someone. Pink screen, hearts.
  // =====================================================================
  const TG = { h: '#e86aa0', hd: '#b84a7c', s: '#f6d6bc', w: '#f6f6f6', n: '#24305e', r: '#e0303a', sh: '#5a3a2a', t: '#e8b860', tc: '#b0702a' };
  function drawToastGirl(ctx, g, t) {
    const R = mir(ctx, g.x, g.y - (g.hy || 0), g.dir), C = TG;
    if (g.sit) {
      R(C.sh, 4, -1, 2, 1); R(C.w, 3, -1); R(C.s, 1, -2, 3, 1);
      R(C.n, -2, -3, 5, 2); R(C.w, -1, -7, 3, 4); R(C.n, -2, -7, 1, 2); R(C.r, 1, -6);
      R(C.s, -1, -10, 3, 3); R(C.h, -2, -11, 4, 1); R(C.h, -3, -10, 1, 6); R(C.hd, -4, -8, 1, 4); R(C.h, 0, -10, 2, 1); R(C.n, 1, -9);
      R(C.s, 2, -5); R(C.s, -3, -4);
      for (let k = 0; k < 3; k++) { const a = t * 6 + k * TAU / 3; ctx.fillStyle = '#ffe14a'; ctx.fillRect(Math.round(g.x + Math.cos(a) * 4), Math.round(g.y - 13 + Math.sin(a) * 1.2), 1, 1); }
      return;
    }
    const f = ((g.ph * 2) | 0) % 2;
    const la = f ? 2 : -1, lb = f ? -2 : 1;
    R(C.s, la, -4, 1, 2); R(C.w, la, -2); R(C.sh, la, -1, 2, 1);
    R(C.s, lb, -4, 1, 2); R(C.w, lb, -2); R(C.sh, lb, -1, 2, 1);
    R(C.n, -2, -6, 5, 2); R('#1a2448', -1, -6); R('#1a2448', 1, -6);
    R(C.w, -1, -10, 3, 4); R(C.n, -2, -10, 2, 2); R(C.r, 1, -9);
    R(C.w, f ? 2 : -2, -9, 1, 2); R(C.s, f ? 2 : -2, -7);
    R(C.s, -1, -13, 3, 3); R(C.h, -2, -14, 4, 1); R(C.h, -3, -13, 2, 6); R(C.hd, -4 - f, -11, 1, 4); R(C.hd, -5, -9 + f, 1, 2); R(C.h, 0, -13, 2, 1); R(C.n, 1, -12);
    if (g.toast) { R(C.t, 2, -11, 3, 2); R(C.tc, 4, -11, 1, 2); }
    if (g.run && g.speed > 60) { ctx.globalAlpha = 0.55; for (let k = 0; k < 3; k++) R('#ffffff', -9 - ((t * 40 + k * 7) % 6), -12 + k * 4, 4, 1); ctx.globalAlpha = 1; }
  }
  const toastBit = (ctx, b) => { rect(ctx, TG.t, b.x - 1, b.y - 1, 3, 2); rect(ctx, TG.tc, b.x + 2, b.y - 1, 1, 2); };
  const PINK = '#ffb0d4';
  function toast(x) {
    const L = LL();
    const tgt = near(x, null, 400, s => !real(s) && !s.female) || near(x, null, 400, s => !real(s));
    const dir = tgt ? (tgt.x > L.playW / 2 ? -1 : 1) : (Math.random() < 0.5 ? 1 : -1);
    const e = ent('toast', { persistent: true, g: { x: dir > 0 ? -10 : L.playW + 10, y: tgt ? tgt.y : L.laneTop + 8, dir, ph: 0, toast: true, run: true, speed: 100 }, tgt, phase: 'run', tA: 0, update: toastUpdate, draw: toastDraw });
    e.a = anchor(e);
    e.cleanup = () => { const P = post(); if (P.tint === PINK) { P.tint = null; P.tintA = 0; } };
    guard(e);
    setTimeout(() => { if (alive(e)) { setAnchor(e.a, e.g.x, e.g.y - 16); sayAt(e.a, 'ОПАЗДЫВАЮ!', 1.6); } }, 150);
    tune([[79, 1], [83, 1], [86, 1], [91, 2]], { type: 'square', step: 0.08, gain: 0.03 });
  }
  function toastUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), g = e.g;
    if (wdt <= 0) return true;
    e.t += wdt; g.ph += wdt * 9;
    const P = post();
    if (e.tA > 0.01 || P.tint === PINK) { P.tint = PINK; P.tintA = e.tA; }
    if (e.phase === 'run') {
      g.x += g.dir * g.speed * wdt;
      if (Math.random() < wdt * 12) FX().smoke(g.x - g.dir * 3, g.y - 1, 'dust', 1.2, -g.dir * 10, -4, 0.5);
      const s = e.tgt;
      if (s && free(s) && AC().students.indexOf(s) >= 0) {
        g.y += (s.y - g.y) * Math.min(1, wdt * 5);
        if (Math.abs(s.x - g.x) < 60 && s.state !== 'idle') { s.state = 'idle'; s.idleLeft = 2; }
        if (Math.abs(s.x - g.x) < 4) {
          e.phase = 'bump'; e.t = 0; g.run = false;
          knock(s, g.dir * 45, -70); s.evHit = true;
          g.vx = -g.dir * 35; g.vy = -60; g.hy = 0; g.air = true; g.toast = false;
          bit(g.x + g.dir * 3, g.y - 11, g.dir * 20, -120, TG.t, { draw: toastBit, f: g.y + 1, life: 4 });
          S.thud(g.x, 0.25); pop(g.x, g.y - 20, 'БАЦ!', '#ffffff', 0.8);
          hearts(g.x + g.dir * 2, g.y - 12, 12);
          for (let i = 0; i < 14; i++) FX().spark(g.x, g.y - 10, rnd(-60, 60), rnd(-90, -10), rnd(0.3, 0.7), pick(['#ffd6ec', '#ff8ab4', '#ffffff']));
          tune([[76, 1], [79, 1], [83, 1], [88, 3]], { type: 'triangle', step: 0.12, gain: 0.06, legato: 1.5 });
          tune([[64, 1], [67, 1], [71, 1], [76, 3]], { type: 'sine', step: 0.12, gain: 0.04, legato: 1.5 });
        }
      } else if (e.t > 0.3 && Math.abs(g.x - L.playW / 2) < 40 && !e.retarget) {
        e.retarget = true; e.tgt = near(g.x + g.dir * 60, null, 200, s => !real(s) && (s.x - g.x) * g.dir > 10);
      }
      if (g.x < -20 || g.x > L.playW + 20) return finish(e);
    } else if (e.phase === 'bump') {
      e.tA = Math.min(0.55, e.tA + wdt * 1.5);
      if (g.air) { g.vy += 380 * wdt; g.x += g.vx * wdt; g.hy -= g.vy * wdt; if (g.hy <= 0 && g.vy > 0) { g.hy = 0; g.air = false; g.sit = true; } }
      if (e.t > 0.7 && !e.said) { e.said = true; setAnchor(e.a, g.x, g.y - 14); sayAt(e.a, 'ИЗВИНИ, СЕМПАЙ!', 2.2); }
      if (Math.random() < wdt * 3) hearts(g.x, g.y - 10, 1);
      if (e.t > 3) { e.phase = 'up'; e.t = 0; g.sit = false; g.toast = true; }
    } else if (e.phase === 'up') {
      e.tA = Math.max(0, e.tA - wdt * 0.4);
      if (e.t > 0.5 && !g.run) {
        g.run = true; g.speed = 115; setAnchor(e.a, g.x, g.y - 16); sayAt(e.a, 'ОПАЗДЫВАЮ-У-У!', 1.6);
        const s = e.tgt; if (s) setTimeout(() => sayS(s, pick(['ЭТО БЫЛА СУДЬБА?', 'КТО ЭТО БЫЛ?..', 'Я ЗАПОМНИЛ ЕЁ ЛИЦО', 'ЭЙ, ТЫ ТОСТ ЗАБЫЛА!']), 2.6), 1500);
      }
      if (g.run) g.x += g.dir * g.speed * wdt;
      if ((g.x < -20 || g.x > L.playW + 20) && e.tA <= 0.01) return finish(e);
    }
    if (e.phase !== 'bump') setAnchor(e.a, g.x, g.y - 16);
    return true;
  }
  function toastDraw(ctx, t) { drawToastGirl(ctx, this.g, t); }
  reg({
    id: 'toast', ru: 'ОПАЗДЫВАЮ!', en: 'LATE FOR CLASS', cd: 4, weight: 1, fire: toast, when: () => !indoor(),
    icon: ['...hhhh.....', '..hhhhhh....', '.hhssssh....', '.hhsksstt...', '.hhssssttc..', '.hh.ww......', '.h.nwrwn....', '...wwww.....', '...nnnn.....', '..nnnnnn....', '...s..s.....', '..kk..kk....'],
    iconPal: { h: '#e86aa0', s: '#f6d6bc', w: '#f6f6f6', n: '#24305e', r: '#e0303a', t: '#e8b860', c: '#b0702a' },
  });

  // =====================================================================
  // 16. A giant robot lands between the campus and the city, cuts a tower with a beam sword, flies off
  // =====================================================================
  const MB = { w: '#e8ecf0', ws: '#b8c0cc', b: '#2a4fa0', bd: '#1d3a7a', r: '#c8323a', rd: '#5a1a1e', y: '#f2c230', yd: '#a07a10', g: '#8a929e', gd: '#5a616c', e: '#7dff8a' };
  function drawMecha(ctx, m, t) {
    const x = Math.round(m.x), B = Math.round(LL().gy - 1 + m.yOff), C = MB;
    const r = (col, dx, dy, w, h) => rect(ctx, col, x + dx, B - dy, w, h);
    // thrusters
    if (m.thrust > 0.02) {
      const fl = ((t * 30) | 0) % 2;
      for (const fx of [-14, 7]) {
        const len = Math.round(6 + m.thrust * 16 + fl * 3);
        r('#ff6a2a', fx - 1, 0, 9, len); r('#ffb347', fx, 0, 7, Math.round(len * 0.75)); r('#fff6c0', fx + 2, 0, 3, Math.round(len * 0.45));
      }
      for (const fx of [-26, 21]) { const len = Math.round(4 + m.thrust * 10 + fl * 2); r('#ffb347', fx, 94, 5, len); r('#fff6c0', fx + 1, 94, 3, Math.round(len * 0.5)); }
    }
    r(C.gd, -26, 104, 5, 10); r(C.gd, 21, 104, 5, 10);
    // legs
    r(C.r, -17, 6, 13, 5); r(C.rd, -17, 1, 13, 1); r(C.r, 4, 6, 13, 5); r(C.rd, 4, 1, 13, 1);
    r(C.w, -15, 36, 9, 30); r(C.ws, -8, 36, 2, 30); r(C.w, 6, 36, 9, 30); r(C.ws, 13, 36, 2, 30);
    r(C.b, -16, 40, 11, 7); r(C.b, 5, 40, 11, 7);
    r(C.g, -13, 56, 7, 16); r(C.g, 6, 56, 7, 16);
    // waist
    r(C.w, -18, 64, 36, 8); r(C.r, -4, 64, 8, 8); r(C.y, -2, 62, 4, 2); r(C.b, -21, 62, 5, 11); r(C.b, 16, 62, 5, 11);
    // torso
    r(C.b, -20, 90, 40, 26); r(C.bd, -20, 66, 40, 2);
    r(C.w, -10, 72, 20, 8); r(C.ws, -10, 68, 20, 1);
    r(C.y, -17, 86, 10, 7); r(C.y, 7, 86, 10, 7);
    for (let k = 0; k < 3; k++) { r(C.yd, -17, 85 - k * 2, 10, 1); r(C.yd, 7, 85 - k * 2, 10, 1); }
    r(C.r, -4, 84, 8, 6); r(C.w, -12, 94, 24, 5);
    // shoulders
    r(C.w, -35, 97, 15, 14); r(C.b, -35, 86, 15, 3); r(C.r, -33, 95, 2, 8);
    r(C.w, 20, 97, 15, 14); r(C.b, 20, 86, 15, 3); r(C.r, 31, 95, 2, 8);
    // left arm (hangs)
    r(C.g, -31, 83, 8, 14); r(C.w, -32, 69, 10, 18); r(C.ws, -24, 69, 2, 18); r(C.g, -31, 51, 8, 7);
    // right arm: shoulder pivot, angle from straight down toward the target side
    const [px, py] = mechaPivot(m), [hx, hy] = mechaHand(m);
    ctx.fillStyle = C.g; pline(ctx, px, py, (px + hx) / 2, (py + hy) / 2, 8);
    ctx.fillStyle = C.w; pline(ctx, (px + hx) / 2, (py + hy) / 2, hx, hy, 9);
    rect(ctx, C.g, hx - 4, hy - 4, 8, 8);
    // head
    r(C.w, -7, 108, 14, 12); r(C.g, -5, 102, 10, 5);
    const eye = m.eyes > 0 ? '#e8ffe8' : C.e;
    r(eye, -4, 101, 3, 1); r(eye, 1, 101, 3, 1);
    r(C.r, -2, 97, 4, 2); r(C.r, -1, 111, 2, 3);
    ctx.fillStyle = C.y; pline(ctx, x - 1, B - 106, x - 13, B - 119, 2); pline(ctx, x, B - 106, x + 12, B - 119, 2);
  }
  function mechaPivot(m) { return [m.x + m.side * 27, LL().gy - 1 + m.yOff - 88]; }
  function mechaHand(m) { const [px, py] = mechaPivot(m); return [px + Math.sin(m.arm) * 34 * m.side, py + Math.cos(m.arm) * 34]; }
  function mechaTip(m) { const [hx, hy] = mechaHand(m); return [hx + Math.sin(m.arm) * 70 * m.side * m.saber, hy + Math.cos(m.arm) * 70 * m.saber]; }
  function mecha(x) {
    const L = LL();
    // the tallest tower behind, near the click
    let best = null, bs = -1e9;
    for (let xx = 30; xx < L.playW - 30; xx += 4) {
      const top = roofAt(xx, 'back'), h = L.gy - top;
      if (h < 40) continue;
      const sc = h - Math.abs(xx - x) * 0.35;
      if (sc > bs) { bs = sc; best = xx; }
    }
    const tx = best === null ? clamp(x, 60, L.playW - 60) : best;
    const side = tx > L.playW / 2 ? -1 : 1;
    const mx = clamp(tx - side * 62, 40, L.playW - 40);
    const m = ent('mecha', { x: mx, side: tx >= mx ? 1 : -1, tx, yOff: -300, thrust: 1, arm: 0.15, saber: 0, eyes: 0, phase: 'down', update: mechaUpdate, drawMid(ctx, t) { drawMecha(ctx, this, t); mechaSaber.call(this, ctx, t); } });
    m.a = anchor(m);
    noise({ type: 'lowpass', f0: 500, f1: 260, dur: 3.6, gain: 0.35, a: 0.6 });
    tone({ type: 'sawtooth', f0: 70, f1: 50, dur: 3.6, gain: 0.05, a: 0.6 });
    setTimeout(() => { const s = pick(studs()); if (s) sayS(s, pick(['ЭТО ДИПЛОМ ПОЛИТЕХА?!', 'ГДЕ У НЕГО ПИЛОТ?', 'СНИМАЙ!'])); }, 1600);
  }
  function mechaUpdate(dt) {
    const m = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    m.t += wdt;
    if (m.eyes > 0) m.eyes -= wdt;
    setAnchor(m.a, m.x, L.gy - 1 + m.yOff - 122);
    if (m.phase === 'down') {
      const k = Math.min(1, m.t / 3.4);
      m.yOff = -300 * Math.pow(1 - k, 3); m.thrust = 1 - k * 0.4;
      if (m.t > 2.6 && Math.random() < wdt * 30) FX().smoke(m.x + rnd(-24, 24), L.gy - 4, 'dust', rnd(3, 5), rnd(-30, 30), rnd(-14, -4), rnd(1, 2));
      if (k >= 1) {
        m.phase = 'land'; m.t = 0; m.thrust = 0;
        W().carve(m.x - 10, L.gy - 4, 13, { layer: 'back', debris: 30, speed: 50 }); W().carve(m.x + 10, L.gy - 4, 13, { layer: 'back', debris: 30, speed: 50 });
        FX().addShake(5); S.stomp(m.x, 0.8); noise({ type: 'highpass', f0: 3000, dur: 0.2, gain: 0.15 });
        for (const s of studs()) if (Math.random() < 0.6) hop(s, 0.3, 3, 12);
        spectators(L.playW / 2, 999, 0.6);
      }
    } else if (m.phase === 'land') {
      if (m.t > 0.9) { m.phase = 'look'; m.t = 0; m.eyes = 0.3; tone({ type: 'square', f0: 1200, dur: 0.06, gain: 0.04 }); tone({ type: 'square', f0: 1600, dur: 0.06, gain: 0.04, delay: 0.1 }); sayAt(m.a, 'ЦЕЛЬ: ПАРКОВКА', 1.8); }
    } else if (m.phase === 'look') {
      if (m.t > 1.9) { m.phase = 'draw'; m.t = 0; tone({ type: 'sawtooth', f0: 200, f1: 600, dur: 0.6, gain: 0.04 }); }
    } else if (m.phase === 'draw') {
      m.arm = lerp(0.15, 2.7, ease(m.t / 0.8));
      if (m.t > 0.8) { m.saber = Math.min(1, (m.t - 0.8) * 3); if (ok('saber', 1500)) { noise({ type: 'bandpass', f0: 300, f1: 900, q: 2, dur: 0.4, gain: 0.2 }); tone({ type: 'sawtooth', f0: 90, dur: 2.2, gain: 0.04, a: 0.1 }); } }
      if (m.t > 1.4) {
        m.phase = 'slash'; m.t = 0;
        const top = roofAt(m.tx, 'back');
        m.cut = top < L.gy - 40 ? { y: top + (L.gy - top) * 0.3, top } : null;
        S.whoosh(m.x, false); noise({ type: 'bandpass', f0: 2400, f1: 500, q: 1, dur: 0.5, gain: 0.3 });
      }
    } else if (m.phase === 'slash') {
      const k = Math.min(1, m.t / 0.45);
      m.arm = lerp(2.7, 0.55, ease(k));
      const c = m.cut;
      if (c) {
        const x0 = m.tx - m.side * 26, y0 = c.y - 9, x1 = m.tx + m.side * 26, y1 = c.y + 9;
        const p0 = m.prevK || 0;
        W().carveLine(lerp(x0, x1, p0), lerp(y0, y1, p0), lerp(x0, x1, k), lerp(y0, y1, k), 2.2, { layer: 'back', debris: 6, speed: 40, scorch: 1.2 });
        const sx = lerp(x0, x1, k), sy = lerp(y0, y1, k);
        for (let i = 0; i < 3; i++) FX().spark(sx, sy, rnd(-80, 80), rnd(-100, 20), rnd(0.2, 0.5), '#ffc0f0');
        m.prevK = k;
      }
      if (k >= 1) { m.phase = 'collapse'; m.t = 0; m.row = c ? c.top : 0; FX().addShake(2); }
    } else if (m.phase === 'collapse') {
      m.saber = Math.max(0, m.saber - wdt * 2);
      m.arm = lerp(0.55, 0.15, Math.min(1, m.t / 1.2));
      const c = m.cut;
      if (c) {
        const yEnd = c.y + 10, step = (yEnd - c.top) / 1.1 * wdt;
        const r0 = m.row; m.row = Math.min(yEnd, m.row + step);
        for (let y = r0; y < m.row; y += 3) for (let xx = m.tx - 30; xx <= m.tx + 30; xx += 7) {
          const lim = lerp(c.y - 9, c.y + 9, (xx - (m.tx - m.side * 26)) / (m.side * 52));
          if (y < lim) W().carve(xx, y, 5, { layer: 'back', debris: 4, speed: 30, scorch: 0 });
        }
        if (Math.random() < wdt * 10) FX().smoke(m.tx + rnd(-20, 20), m.row, 'dust', rnd(3, 5), rnd(-10, 10), rnd(-6, 6), rnd(1.5, 2.5));
        if (ok('mcol', 300)) S.crash(m.tx);
      }
      if (m.t > 1.4) { m.phase = 'pose'; m.t = 0; sayAt(m.a, c ? 'ПАРКОВКА СВОБОДНА' : 'ОШИБКА. ЦЕЛЬ НЕ НАЙДЕНА', 2.2); m.eyes = 0.3; const s = anyCrew(); if (s) setTimeout(() => sayS(s, pick(['ОНО ПАРКУЕТСЯ?!', 'А ШТРАФ КТО ПЛАТИТЬ БУДЕТ?', 'ИМБА'])), 1200); }
    } else if (m.phase === 'pose') {
      m.arm = lerp(0.15, 3.0, ease(Math.min(1, m.t / 0.5)));
      if (m.t > 2.6) { m.phase = 'fly'; m.t = 0; noise({ type: 'lowpass', f0: 700, f1: 300, dur: 3, gain: 0.4, a: 0.3 }); }
    } else if (m.phase === 'fly') {
      m.arm = lerp(3.0, 0.15, Math.min(1, m.t / 0.6));
      m.thrust = Math.min(1, m.t * 2);
      if (m.t > 0.4) m.yOff -= (20 + (m.t - 0.4) * 160) * wdt;
      if (m.t < 1.2 && Math.random() < wdt * 30) FX().smoke(m.x + rnd(-24, 24), L.gy - 4, 'dust', rnd(3, 5), rnd(-40, 40), rnd(-10, -2), rnd(1, 2));
      if (m.yOff < -330) return finish(m);
    }
    return true;
  }
  function mechaSaber(ctx, t) {
    const m = this;
    if (m.saber <= 0.02) return;
    const [hx, hy] = mechaHand(m), [tx, ty] = mechaTip(m), fl = ((t * 30) | 0) % 2;
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#ff5ad8'; pline(ctx, hx, hy, tx, ty, 6 + fl);
    ctx.globalAlpha = 0.85; ctx.fillStyle = '#ff9ae8'; pline(ctx, hx, hy, tx, ty, 3);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; pline(ctx, hx, hy, tx, ty, 1);
    FX().light((hx + tx) / 2, (hy + ty) / 2, 50, [255, 120, 230], 0.4, 0.05);
  }
  reg({
    id: 'mecha', ru: 'ГИГАНТСКИЙ РОБОТ', en: 'GIANT ROBOT', cd: 8, weight: 0.8, fire: mecha, when: () => !indoor(),
    icon: ['.y..rr..y...', '..y.ww.y....', '...wwwww....', '...wgegw....', 'ww.wwwww.ww.', 'wwbbbbbbbww.', 'w.byybyyb.w.', 'w.bbbrbbb.w.', 'g..wwwww..g.', '...ww.ww....', '...ww.ww....', '..rrr.rrr...'],
    iconPal: { w: '#e8ecf0', b: '#2a4fa0', r: '#c8323a', y: '#f2c230', g: '#8a929e', e: '#7dff8a' },
  });

  // =====================================================================
  // 17. A superhero comes to help, sneezes with laser eyes, apologises, leaves with a sonic boom
  // =====================================================================
  const HR = { b: '#2f5fd0', bd: '#22479e', r: '#d42a30', y: '#f2c230', s: '#e8b890', k: '#121212' };
  function drawHero(ctx, h, t) {
    const R = mir(ctx, h.x, h.y, h.dir), C = HR;
    const fl = Math.round(Math.sin(t * 10) * 1);
    if (h.flying) {
      R(C.r, -11, -8 + fl, 12, 2); R(C.r, -13, -7 - fl, 3, 2);
      R(C.b, -2, -5, 7, 3); R(C.y, -1, -5, 1, 3); R(C.b, -7, -5, 5, 2); R(C.r, -9, -5, 2, 2);
      R(C.s, 5, -7, 3, 3); R(C.k, 5, -8, 3, 1); R(C.k, 7, -6);
      R(C.b, 8, -6, 3, 1); R(C.s, 11, -6);
      return;
    }
    R(C.r, -3, -11, 1, 9 + fl); R(C.r, -4, -9, 1, 8 - fl); R(C.r, -5, -6 + fl, 1, 4);
    R(C.r, -1, -2, 1, 2); R(C.r, 1, -2, 1, 2);
    R(C.b, -1, -6, 3, 4); R(C.y, -1, -7, 3, 1);
    R(C.b, -2, -11, 5, 4); R(C.y, 0, -10, 1, 2); R(C.r, 0, -10);
    if (h.scratch) { R(C.b, 2, -12, 1, 2); R(C.s, 2, -14); } else { R(C.b, -2, -9, 1, 2); R(C.b, 2, -9, 1, 2); }
    R(C.s, -1, -14, 3, 3); R(C.k, -1, -15, 3, 1); R(C.k, 1, -14);
    R(h.laser ? '#ff5050' : C.k, 1, -13);
    if (h.sweat) R('#9fd8ff', -2, -15, 1, 2);
  }
  function hero(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1;
    const hx = clamp(x, 70, L.playW - 70);
    const h = ent('hero', { h: { x: dir > 0 ? -20 : L.playW + 20, y: 70, dir, flying: true }, hx, hy: 96, phase: 'in', update: heroUpdate, draw: heroDraw, drawE: heroLaser });
    h.a = anchor(h);
    S.whoosh(h.h.x, true); noise({ type: 'bandpass', f0: 600, f1: 2400, q: 1, dur: 1.2, gain: 0.2 });
  }
  function heroUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), h = e.h;
    if (wdt <= 0) return true;
    e.t += wdt;
    setAnchor(e.a, h.x, h.y - (h.flying ? 9 : 16));
    if (e.phase === 'in') {
      const k = Math.min(1, e.t / 1.6);
      h.x = lerp(h.dir > 0 ? -20 : L.playW + 20, e.hx, ease(k)); h.y = lerp(70, e.hy, ease(k));
      if (k >= 1) { e.phase = 'speech'; e.t = 0; h.flying = false; sayAt(e.a, 'НЕ БОЙТЕСЬ, ГРАЖДАНЕ!', 2.4); tune([67, 72, 76, [79, 3]], { type: 'square', step: 0.13, gain: 0.04 }); for (const s of studs(s => Math.abs(s.x - e.hx) < 150)) if (Math.random() < 0.5) { stand(s, 3, e.hx); hop(s, 2, 2, 9); } }
    } else if (e.phase === 'speech') {
      h.y = e.hy + Math.sin(e.t * 2) * 1.5;
      if (e.t > 2.6) { e.phase = 'look'; e.t = 0; h.dir0 = h.dir; sayAt(e.a, 'ТАК... ГДЕ ТУТ БЕДА?', 2); }
    } else if (e.phase === 'look') {
      h.y = e.hy + Math.sin(e.t * 2) * 1.5; h.dir = ((e.t / 0.7) | 0) % 2 ? -h.dir0 : h.dir0;
      if (e.t > 2.2) { e.phase = 'pre'; e.t = 0; h.dir = h.dir0; sayAt(e.a, 'А... А-А...', 1.4); tone({ type: 'sine', f0: 300, f1: 600, dur: 1.2, gain: 0.03 }); }
    } else if (e.phase === 'pre') {
      h.y = e.hy - e.t * 2;
      if (e.t > 1.3) {
        e.phase = 'sneeze'; e.t = 0; h.laser = true; sayAt(e.a, 'АПЧХИ!!!', 1.6);
        noise({ type: 'highpass', f0: 1800, f1: 3500, dur: 0.35, gain: 0.3 }); noise({ type: 'bandpass', f0: 800, q: 2, dur: 0.15, gain: 0.2 });
        tone({ type: 'sawtooth', f0: 1400, f1: 700, dur: 1.1, gain: 0.04 });
        const L2 = LL(), side = h.dir;
        e.path = [];
        for (let i = 0; i <= 8; i++) { const xx = clamp(e.hx + side * (10 + i * 14) + rnd(-6, 6), L2.b.bx0 + 4, L2.b.bx1 - 4); const top = roofAt(xx); e.path.push([xx, top < L2.gy - 8 ? lerp(top + 4, L2.gy - 8, i % 2 ? 0.75 : 0.3) : L2.gy - 6]); }
      }
    } else if (e.phase === 'sneeze') {
      h.y = e.hy + 4 + Math.sin(e.t * 40) * 1;
      const k = Math.min(1, e.t / 1.0), f = k * (e.path.length - 1), i = Math.min(e.path.length - 2, f | 0), u = f - i;
      const p = [lerp(e.path[i][0], e.path[i + 1][0], u), lerp(e.path[i][1], e.path[i + 1][1], u)];
      if (e.lp) W().carveLine(e.lp[0], e.lp[1], p[0], p[1], 2, { layer: 'front', debris: 4, speed: 60, scorch: 1.6 });
      e.lp = p;
      for (let j = 0; j < 2; j++) FX().spark(p[0], p[1], rnd(-80, 80), rnd(-110, 10), rnd(0.2, 0.4), '#ffd0c0');
      if (Math.random() < 0.3) FX().smoke(p[0], p[1], 'dark', 2, 0, -10, 1);
      FX().light(p[0], p[1], 30, [255, 80, 60], 0.6, 0.05); FX().addShake(0.6);
      if (k >= 1) { e.phase = 'oops'; e.t = 0; h.laser = false; e.lp = null; h.sweat = true; h.scratch = true; sayAt(e.a, 'ОЙ... ИЗВИНИТЕ', 2.2); S.wah(); const s = anyCrew(); if (s) setTimeout(() => sayS(s, pick(['И КТО ЭТО ЧИНИТЬ БУДЕТ?', 'ГЕРОЙ, НАЗЫВАЕТСЯ', 'БУДЬ ЗДОРОВ!'])), 1400); }
    } else if (e.phase === 'oops') {
      h.y = e.hy + Math.sin(e.t * 2) * 1.5;
      if (e.t > 2.8) {
        e.phase = 'leave'; e.t = 0; h.flying = true; h.sweat = false; h.scratch = false;
        FX().ring(h.x, h.y - 6, 110, 260, '#ffffff'); FX().flash(0.3, '#ffffff'); FX().addShake(6); SF().boom(h.x, 10);
        pop(h.x, h.y - 20, 'БУМ!', '#ffffff', 1);
        for (const s of AC().students) if (free(s) && Math.abs(s.x - h.x) < 130) { if (real(s)) hop(s, 0.5, 4, 10); else knock(s, Math.sign(s.x - h.x || 1) * rnd(30, 70), -rnd(40, 90)); }
        holdCars(h.x - 100, h.x + 100);
      }
    } else if (e.phase === 'leave') {
      h.x += h.dir * 280 * wdt; h.y -= 160 * wdt;
      if (h.y < -30 || h.x < -30 || h.x > L.playW + 30) return finish(e);
    }
    return true;
  }
  function heroDraw(ctx, t) {
    const e = this, h = e.h;
    if (h.flying && e.phase === 'in') { ctx.globalAlpha = 0.5; for (let k = 1; k < 4; k++) rect(ctx, '#ffffff', h.x - h.dir * (10 + k * 6), h.y - 6 + (k % 2) * 2, 5, 1); ctx.globalAlpha = 1; }
    drawHero(ctx, h, t);
  }
  function heroLaser(ctx, t) {
    const e = this, h = e.h;
    if (!h.laser || !e.lp) return;
    const ex = h.x + h.dir * 1, ey = h.y - 13, fl = ((t * 40) | 0) % 2;
    ctx.globalAlpha = 0.45; ctx.fillStyle = '#ff2020'; pline(ctx, ex, ey, e.lp[0], e.lp[1], 3 + fl);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffd0c0'; pline(ctx, ex, ey, e.lp[0], e.lp[1], 1);
  }
  reg({
    id: 'hero', ru: 'СУПЕРГЕРОЙ', en: 'SUPERHERO', cd: 6, weight: 0.9, fire: hero, when: () => !indoor(),
    icon: ['....kkk.....', '....sss.....', '....sks.....', '.r..bbb..b..', '.r.bbybbb...', '.rrbbrbb....', '.rr.bbb.....', '.rr.yyy.....', '.rr.b.b.....', '..r.b.b.....', '....r.r.....', '....r.r.....'],
    iconPal: { b: '#2f5fd0', r: '#d42a30', y: '#f2c230', s: '#e8b890', k: '#121212' },
  });

  // =====================================================================
  // 18. Santa's sleigh: bells, a red nose, presents on parachutes
  // =====================================================================
  function drawReindeer(ctx, x, y, d, ph, rudolph) {
    const R = mir(ctx, x, y, d), f = ((ph * 2) | 0) % 2;
    R('#8a5a34', -3, -5, 6, 3); R('#f2f2ee', -4, -5);
    if (f) { R('#5a3a22', -4, -2, 1, 2); R('#5a3a22', -2, -2, 1, 1); R('#5a3a22', 2, -2, 1, 1); R('#5a3a22', 3, -2, 1, 2); }
    else { R('#5a3a22', -2, -2, 1, 2); R('#5a3a22', -1, -2, 1, 2); R('#5a3a22', 1, -2, 1, 2); R('#5a3a22', 2, -2, 1, 2); }
    R('#8a5a34', 2, -7, 2, 2); R('#8a5a34', 3, -8, 3, 2); R('#1a1a1a', 4, -8);
    R(rudolph ? '#ff2a2a' : '#2a1a10', 6, -7);
    R('#d8c8a0', 3, -10, 1, 2); R('#d8c8a0', 2, -11); R('#d8c8a0', 4, -11); R('#d8c8a0', 5, -10);
  }
  function drawSleigh(ctx, x, y, d, t) {
    const R = mir(ctx, x, y, d);
    R('#7a5a3a', -10, -11, 5, 5); R('#d42a30', -9, -13, 1, 2); R('#4caf50', -7, -12, 2, 1); R('#ffd23f', -6, -13, 1, 2);
    R('#d42a30', -4, -12, 5, 5); R('#f2f2ee', -4, -8, 5, 1);
    R('#f2d2b8', -2, -14, 2, 2); R('#f2f2ee', -2, -12, 3, 2); R('#f2f2ee', -1, -10, 2, 1);
    R('#d42a30', -3, -16, 4, 2); R('#d42a30', -5, -15, 2, 1); R('#f2f2ee', -6, -15); R('#f2f2ee', -3, -14, 4, 1);
    R('#b02020', -9, -7, 13, 4); R('#8a1818', -9, -4, 13, 1); R('#b02020', 4, -9, 2, 4); R('#e3c46a', 3, -7, 1, 3);
    R('#e3c46a', -10, -2, 16, 1); R('#e3c46a', 6, -3, 1, 1); R('#e3c46a', -6, -3); R('#e3c46a', 1, -3);
  }
  const GIFT_COLS = [['#d42a30', '#ffd23f'], ['#1f8a3a', '#f2f2ee'], ['#3a6ad0', '#ff7ab0'], ['#ffd23f', '#d42a30'], ['#8a4ad0', '#7fe8ff']];
  const GIFTS = ['МАНДАРИНЫ!', 'НОСКИ...', 'ЗАЧЁТ!', 'ШАПКА', 'СЕБОЗОЛ', '+1 К УДАЧЕ', 'ЧУРЧХЕЛА!', 'НОВЫЙ ТЕЛЕФОН?!', 'ДИПЛОМ!'];
  const JINGLE = [76, 76, [76, 2], 76, 76, [76, 2], 76, 79, 72, 74, [76, 4], 77, 77, 77, 77, 77, 76, 76, 76, 76, 74, 74, 76, [74, 2], [79, 2]];
  function santa(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1;
    const e = ent('santa', { persistent: true, dir, x: dir > 0 ? -70 : L.playW + 70, y: 46, items: [], drops: 0, cx: clamp(x, 60, L.playW - 60), update: santaUpdate, draw: santaDraw, drawE: santaNose });
    e.a = anchor(e);
    tune(JINGLE, { type: 'triangle', step: 0.17, gain: 0.05 });
    tune(JINGLE, { type: 'square', step: 0.17, gain: 0.012, delay: 4.6 });
  }
  function santaUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.x += e.dir * 42 * wdt; e.y = 46 + Math.sin(e.t * 1.6) * 6;
    if (ok('sbell', 170) && e.x > -60 && e.x < L.playW + 60) S.jingle(e.x);
    setAnchor(e.a, e.x, e.y - 18);
    if (!e.said && e.x > 20 && e.x < L.playW - 20) { e.said = 1; sayAt(e.a, 'ХО-ХО-ХО!', 2); }
    if (e.said === 1 && Math.abs(e.x - e.cx) < 30) { e.said = 2; sayAt(e.a, pick(['С НАСТУПАЮЩИМ!', 'ВСЕМ ЗАЧЁТ АВТОМАТОМ!', 'ПОДАРКИ ВСЕМ!']), 2.6); }
    if (Math.abs(e.x - e.cx) < 90 && e.drops < 14 && Math.random() < wdt * 4) {
      e.drops++;
      const c = pick(GIFT_COLS);
      e.items.push({ x: e.x - e.dir * 8, y: e.y - 4, vx: e.dir * rnd(-4, 10), vy: 10, ph: rnd(0, 6), f: rnd(L.laneTop, L.laneBot + 2), c, res: null });
      S.pop(e.x);
    }
    fallItems(e.items, wdt, { flutter: true, vmax: 26, spin: 3, life: 20, land: p => { pop(p.x, p.y - 8, 'ТУК', '#ffffff', 0.5); } });
    grabbers(e, e.items, {
      wdt, shouts: ['ПОДАРОК!', 'ЭТО МНЕ!', 'ДЕД МОРОЗ?!'], got: (s, p) => {
        const g = pick(GIFTS);
        pop(p.x, p.y - 14, g, '#ffd23f', 1.4);
        for (let i = 0; i < 8; i++) bit(p.x, p.y - 3, rnd(-40, 40), rnd(-90, -40), pick([p.c[0], p.c[1], '#ffffff']), { f: p.y + rnd(-1, 2), life: 1.2 });
        S.chime();
        if (s.ch && s.ch.key === 'islam') setTimeout(() => sayS(s, 'ЕЩЁ ОДИН СЕБОЗОЛ. ХОРОШО'), 400);
      },
    });
    const away = (e.dir > 0 && e.x > L.playW + 80) || (e.dir < 0 && e.x < -80);
    return !(away && e.items.length === 0) || finish(e);
  }
  function santaDraw(ctx, t) {
    const e = this;
    for (const p of e.items) {
      const x = Math.round(p.x), y = Math.round(p.y);
      ctx.globalAlpha = p.landed ? Math.min(1, p.life / 1.5) : 1;
      if (!p.landed) { rect(ctx, '#f2f2ee', x - 3, y - 9, 7, 2); rect(ctx, '#f2f2ee', x - 2, y - 10, 5, 1); ctx.fillStyle = '#c9ccd2'; pline(ctx, x - 3, y - 7, x - 1, y - 3, 1); pline(ctx, x + 3, y - 7, x + 1, y - 3, 1); }
      rect(ctx, p.c[0], x - 1, y - 2, 3, 3); rect(ctx, p.c[1], x, y - 2, 1, 3); rect(ctx, p.c[1], x - 1, y - 1, 3, 1); rect(ctx, p.c[1], x, y - 3, 1, 1);
    }
    ctx.globalAlpha = 1;
    const x = e.x, y = e.y, d = e.dir;
    for (let i = 0; i < 3; i++) {
      const rx = x + d * (16 + i * 10), ry = y + Math.sin(e.t * 8 + i) * 1.2;
      ctx.fillStyle = '#c9a227'; pline(ctx, x + d * 6, y - 6, rx - d * 3, ry - 5, 1);
      drawReindeer(ctx, rx, ry, d, e.t * 6 + i * 0.5, i === 2);
    }
    drawSleigh(ctx, x, y, d, t);
  }
  function santaNose() {
    const e = this, d = e.dir, nx = e.x + d * (16 + 20 + 6), ny = e.y + Math.sin(e.t * 8 + 2) * 1.2 - 7;
    FX().light(nx, ny, 16, [255, 60, 60], 0.6, 0.05);
  }
  reg({
    id: 'santa', ru: 'САНТА', en: 'SANTA SLEIGH', cd: 6, weight: 1.2, fire: santa,
    when: () => !indoor() && (AC().season === 'winter' || [11, 0].indexOf(new Date().getMonth()) >= 0),
    icon: ['....rrr.....', '...rrrrw....', '...wsssw....', '..rrwwwrr...', '.nrrrwrrr.b.', '.nrrrrrrr.b.', 'rrrrrrrrrrb.', 'rrrrrrrrrr..', '.rrrrrrrr...', 'yyyyyyyyyyy.', '..........y.'],
    iconPal: { r: '#d42a30', w: '#f2f2ee', s: '#f2d2b8', y: '#e3c46a', n: '#7a5a3a', b: '#8a5a34' },
  });

  // =====================================================================
  // 19. Rocket launch from the roof: countdown, smoke, a scorched hole, «ЭТО НАШ ДИПЛОМ!»
  // =====================================================================
  function drawRocket(ctx, x, y) {
    const r = (col, dx, dy, w, h) => rect(ctx, col, x + dx, y + dy, w, h);
    r('#d42a30', -5, -6, 2, 5); r('#d42a30', 4, -6, 2, 5); r('#d42a30', -4, -8, 1, 2); r('#d42a30', 4, -8, 1, 2);
    r('#f2f2ee', -2, -25, 5, 24); r('#c9ccd2', 2, -25, 1, 24);
    r('#1f8a3a', -2, -11, 5, 2); r('#f2f2ee', -2, -9, 5, 1); r('#d42a30', -2, -8, 5, 2);
    r('#3a3d44', -1, -20, 3, 3); r('#7fd0e4', 0, -19, 1, 1);
    r('#d42a30', -2, -27, 5, 2); r('#d42a30', -1, -29, 3, 2); r('#d42a30', 0, -30, 1, 1);
    r('#3a3d44', -2, -1, 5, 2);
  }
  function rocket(x) {
    const L = LL(), b = L.b;
    const rx = Math.round(clamp(x, b.bx0 + 12, b.bx1 - 12));
    const roof = roofAt(rx);
    const e = ent('rocket', { x: rx, roof, rise: 0, ry: roof, vy: 0, phase: 'raise', count: 6, cd: 0, update: rocketUpdate, draw: rocketDraw });
    e.a = anchor(e);
    for (let i = 0; i < 6; i++) noise({ type: 'highpass', f0: 2500, dur: 0.06, gain: 0.12, delay: i * 0.3, pan: pan(rx) });
    setTimeout(() => { const s = crew('amin') || anyCrew() || pick(studs()); if (s) sayS(s, 'ЭТО НАШ ДИПЛОМ!', 2.6); }, 1400);
  }
  function rocketUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    setAnchor(e.a, e.x - 9, e.roof - 40);
    if (e.phase === 'raise') {
      e.rise = Math.min(1, e.t / 2);
      if (e.rise >= 1) { e.phase = 'count'; e.t = 0; e.cd = 0; spectators(e.x, 999, 0.7); }
    } else if (e.phase === 'count') {
      e.cd -= wdt;
      if (e.cd <= 0) {
        e.count--; e.cd = 1;
        if (e.count > 0) { sayAt(e.a, String(e.count), 0.9); tone({ type: 'square', f0: 880, dur: 0.12, gain: 0.05, pan: pan(e.x) }); }
        else {
          e.phase = 'ignite'; e.t = 0; sayAt(e.a, 'ПУСК!', 1.4);
          tone({ type: 'square', f0: 1320, dur: 0.4, gain: 0.05, pan: pan(e.x) });
          noise({ type: 'lowpass', f0: 600, f1: 200, dur: 5, gain: 0.5, a: 0.6, pan: pan(e.x) });
          const adm = crew('admin'); if (adm) setTimeout(() => sayS(adm, 'КТО РАЗРЕШИЛ?!', 2.4), 900);
        }
      }
      if (Math.random() < wdt * 4) FX().smoke(e.x + rnd(-3, 3), e.roof - 2, 'steam', 1.5, rnd(-8, 8), -10, 1);
    } else if (e.phase === 'ignite') {
      FX().addShake(0.6 + e.t);
      for (let i = 0; i < 3; i++) FX().smoke(e.x + rnd(-4, 4), e.roof - 1, Math.random() < 0.5 ? 'smoke' : 'steam', rnd(3, 5), rnd(-50, 50), rnd(-12, 4), rnd(1.5, 3));
      FX().fire(e.x, e.roof - 1, rnd(-10, 10), rnd(-10, 10), 0.3, 2);
      if (ok('rcarve', 120)) W().carve(e.x + rnd(-2, 2), e.roof + 2 + e.t * 3, 4, { layer: 'front', debris: 8, speed: 50, scorch: 1.4, heap: false });
      FX().light(e.x, e.roof, 60, [255, 180, 90], 0.8, 0.05);
      if (e.t > 1.6) { e.phase = 'lift'; e.t = 0; }
    } else if (e.phase === 'lift') {
      e.vy += (40 + e.t * 140) * wdt; e.ry -= e.vy * wdt;
      FX().addShake(Math.max(0, 1.5 - e.t));
      if (e.ry > -40) {
        FX().fire(e.x + rnd(-1, 1), e.ry + 1, rnd(-12, 12), rnd(40, 90), rnd(0.2, 0.4), 2);
        if (Math.random() < 0.7) FX().smoke(e.x + rnd(-2, 2), e.ry + 4, 'smoke', rnd(2, 3.5), rnd(-8, 8), rnd(0, 10), rnd(2, 3.5));
        FX().light(e.x, e.ry, 40, [255, 180, 90], 0.6, 0.05);
      }
      if (e.ry < -60 && !e.gone) { e.gone = true; e.t = 0; const s = pick(studs()); if (s) sayS(s, pick(['КУРСОВАЯ УЛЕТЕЛА...', 'ОНА ВЕРНЁТСЯ?', 'МЫ В КОСМОСЕ!']), 2.6); }
      if (e.gone && e.t > 3) return finish(e);
    }
    return true;
  }
  function rocketDraw(ctx, t) {
    const e = this, x = e.x, roof = e.roof;
    // gantry
    const gh = Math.round(36 * (e.phase === 'raise' ? e.rise : 1)), gx = x - 9;
    ctx.fillStyle = '#7a8090';
    if (gh > 0) {
      ctx.fillRect(gx - 1, roof - gh, 1, gh); ctx.fillRect(gx + 2, roof - gh, 1, gh);
      for (let y = roof - gh; y < roof; y += 4) pline(ctx, gx - 1, y, gx + 2, y + 3, 1);
      if (e.phase !== 'lift') ctx.fillRect(gx + 2, roof - 24, 5, 1);
      rect(ctx, '#ff3a3a', gx, roof - gh - 1, 2, 1);
    }
    if (e.phase === 'raise') {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, LL().W, roof); ctx.clip();
      drawRocket(ctx, x, roof + Math.round((1 - e.rise) * 32)); ctx.restore();
    } else drawRocket(ctx, x, Math.round(e.ry));
    if (e.phase === 'ignite' || e.phase === 'lift') {
      const fl = ((t * 30) | 0) % 2, y = Math.round(e.ry) + 1;
      rect(ctx, '#ff6a2a', x - 2, y, 5, 5 + fl * 2); rect(ctx, '#ffb347', x - 1, y, 3, 4 + fl * 2); rect(ctx, '#fff6c0', x, y, 1, 3);
    }
  }
  reg({
    id: 'rocket', ru: 'ЗАПУСК РАКЕТЫ', en: 'ROCKET LAUNCH', cd: 7, weight: 0.9, fire: rocket, when: () => !indoor(),
    icon: ['.....r......', '....rrr.....', '....www.....', '....wbw.....', '....www.....', '....ggg.....', '....rrr.....', '...rwwwr....', '..rr.k.rr...', '....ooo.....', '...oyyyo....', '....ooo.....'],
    iconPal: { r: '#d42a30', w: '#f2f2ee', b: '#7fd0e4', g: '#1f8a3a', o: '#ff6a2a', y: '#fff6c0' },
  });

  // =====================================================================
  // 20. A giant mole in a miner's helmet tunnels in, asks for the metro, digs under the building
  // =====================================================================
  const MOLE = { b: '#4a3f45', bl: '#5c5058', p: '#f29bb0', c: '#f4f0e0', h: '#f2c230', k: '#111111' };
  function drawMole(ctx, m, t) {
    const L = LL(), up = m.rise;
    if (up <= 0.01) return;
    const x = Math.round(m.x), base = Math.round(m.y), y = base + Math.round((1 - up) * 26);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, L.W, base); ctx.clip();
    ell(ctx, x, y - 11, 11, 12, MOLE.b); ell(ctx, x, y - 8, 7, 8, MOLE.bl);
    const look = m.look || 0;
    rect(ctx, MOLE.k, x - 4 + look, y - 17, 2, 1); rect(ctx, MOLE.k, x + 2 + look, y - 17, 2, 1);
    rect(ctx, MOLE.p, x - 2 + look, y - 15, 4, 3); rect(ctx, MOLE.p, x - 3 + look, y - 14, 1, 1); rect(ctx, MOLE.p, x + 2 + look, y - 14, 1, 1); rect(ctx, '#c86a80', x - 1 + look, y - 14, 2, 1);
    const wave = m.wave ? Math.round(Math.sin(t * 12) * 2) : 0;
    for (const sd of [-1, 1]) {
      const hx = x + sd * 11, hy = y - 9 - (sd > 0 ? wave : 0) - (m.dig ? Math.round(Math.abs(Math.sin(t * 14 + sd)) * 3) : 0);
      ell(ctx, hx, hy, 4, 3, MOLE.p);
      for (let k = 0; k < 3; k++) rect(ctx, MOLE.c, hx + sd * 3 + (sd > 0 ? 0 : -1), hy - 2 + k * 2, 2, 1);
    }
    ell(ctx, x, y - 21, 7, 3, MOLE.h); rect(ctx, MOLE.h, x - 8, y - 20, 17, 1); rect(ctx, '#fff6c0', x - 1, y - 24, 3, 2);
    ctx.restore();
  }
  function drawMound(ctx, x, y) { x = Math.round(x); y = Math.round(y); rect(ctx, '#6b4a2a', x - 4, y - 1, 9, 1); rect(ctx, '#6b4a2a', x - 3, y - 2, 7, 1); rect(ctx, '#7d5a36', x - 2, y - 3, 5, 1); rect(ctx, '#8a6a44', x - 1, y - 3, 2, 1); }
  function mole(x) {
    const L = LL(), b = L.b;
    const tx = clamp(x, 50, L.playW - 50), dir = tx > L.playW / 2 ? -1 : 1;
    const m = ent('mole', { x: dir > 0 ? -10 : L.playW + 10, y: L.laneTop + 6, tx, dir, rise: 0, phase: 'tunnel', update: moleUpdate, draw: moleDraw, drawE: moleLamp });
    m.a = anchor(m);
    const dirX = Math.abs(b.bx0 - tx) < Math.abs(b.bx1 - tx) ? 1 : -1;
    m.dig = null; m.digFrom = clamp(tx, b.bx0 + 8, b.bx1 - 8); m.digTo = clamp(m.digFrom + dirX * rnd(110, 170), b.bx0 + 8, b.bx1 - 8);
    noise({ type: 'lowpass', f0: 160, dur: 2.5, gain: 0.3, a: 0.3 });
  }
  function dirtBurst(x, y, n) {
    for (let i = 0; i < n; i++) bit(x + rnd(-6, 6), y - 2, rnd(-70, 70), rnd(-150, -50), pick(['#6b4a2a', '#7d5a36', '#4a3220', '#8a6a44']), { w: Math.random() < 0.3 ? 2 : 1, f: y + rnd(-2, 3), life: rnd(1.5, 3) });
    for (let i = 0; i < 6; i++) FX().smoke(x + rnd(-8, 8), y - 2, 'dust', rnd(2, 4), rnd(-20, 20), rnd(-15, -4), rnd(1, 2));
    S.thud(x, 0.5); noise({ type: 'lowpass', f0: 900, f1: 120, dur: 0.5, gain: 0.3, pan: pan(x) });
  }
  function moleUpdate(dt) {
    const m = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    m.t += wdt;
    setAnchor(m.a, m.x, m.y - 24);
    if (m.phase === 'tunnel') {
      m.x += m.dir * 50 * wdt;
      if (ok('mtun', 90)) { W().decalDot(m.x - m.dir * 3, m.y + rnd(-1, 1), '#6a5a48'); if (Math.random() < 0.5) bit(m.x, m.y - 2, rnd(-20, 20), rnd(-50, -20), '#6b4a2a', { f: m.y, life: 1 }); }
      for (const s of studs(s => Math.abs(s.x - m.x) < 4 && Math.abs(s.y - m.y) < 5 && !s.evMole)) { s.evMole = true; if (real(s)) hop(s, 0.4, 4, 10); else knock(s, m.dir * 20, -80); }
      if ((m.x - m.tx) * m.dir >= 0) { m.phase = 'burst'; m.t = 0; dirtBurst(m.x, m.y, 30); W().crater(m.x, m.y, 9); FX().addShake(2); spectators(m.x, 160, 0.6); }
    } else if (m.phase === 'burst') {
      m.rise = Math.min(1, m.t / 0.6);
      if (m.t > 0.8) { m.phase = 'talk'; m.t = 0; sayAt(m.a, 'ЭТО НЕ МЕТРО?', 2.2); }
    } else if (m.phase === 'talk') {
      m.look = Math.round(Math.sin(m.t * 2) * 1.5);
      if (m.t > 2.4 && !m.ans) { m.ans = true; const s = near(m.x, null, 200) || anyCrew(); if (s) sayS(s, pick(['У НАС НЕТ МЕТРО!', 'МЕТРО В ГРОЗНОМ? ХА!']), 2.4); }
      if (m.t > 4.8 && m.said !== 2) { m.said = 2; sayAt(m.a, 'ЗНАЧИТ, БУДЕТ!', 2); m.wave = true; }
      if (m.t > 6.8) { m.phase = 'dive'; m.t = 0; m.wave = false; m.dig = true; dirtBurst(m.x, m.y, 14); }
    } else if (m.phase === 'dive') {
      m.rise = Math.max(0, 1 - m.t / 0.5);
      if (m.t > 0.6) { m.phase = 'under'; m.t = 0; m.ux = m.digFrom; m.next = m.digFrom; }
    } else if (m.phase === 'under') {
      const d = Math.sign(m.digTo - m.digFrom) || 1;
      m.ux += d * 45 * wdt;
      FX().addShake(0.8);
      if (ok('mrumble', 250)) noise({ type: 'lowpass', f0: 140, dur: 0.3, gain: 0.35, pan: pan(m.ux) });
      if ((m.ux - m.next) * d >= 0) {
        m.next += d * 16;
        W().carve(m.ux, L.gy - rnd(2, 5), rnd(7, 10), { layer: 'front', debris: 60, speed: 60 });
        for (let i = 0; i < 5; i++) FX().smoke(m.ux + rnd(-6, 6), L.gy - 2, 'dust', rnd(2, 4), rnd(-20, 20), rnd(-14, -2), rnd(1, 2));
        S.crash(m.ux); FX().addShake(2);
      }
      if ((m.ux - m.digTo) * d >= 0) { m.phase = 'out'; m.t = 0; m.x = m.ux; m.y = L.laneTop + 5; dirtBurst(m.x, m.y, 20); W().crater(m.x, m.y, 8); }
    } else if (m.phase === 'out') {
      m.rise = Math.min(1, m.t / 0.4); m.wave = true;
      if (m.t > 0.5 && !m.bye) { m.bye = true; sayAt(m.a, pick(['СТАНЦИЯ «ЦЕНТР»!', 'ПЕРВАЯ ВЕТКА ГОТОВА!']), 2.2); }
      if (m.t > 2.8) { m.phase = 'gone'; m.t = 0; m.wave = false; dirtBurst(m.x, m.y, 10); }
    } else if (m.phase === 'gone') {
      m.rise = Math.max(0, 1 - m.t / 0.4);
      if (m.t > 1) { for (const s of AC().students) s.evMole = false; return finish(m); }
    }
    return true;
  }
  function moleDraw(ctx, t) {
    const m = this;
    if (m.phase === 'tunnel') drawMound(ctx, m.x, m.y);
    if (m.rise > 0.01 || m.phase === 'burst') { ell(ctx, m.x, m.y, 12, 3, '#6b4a2a'); ell(ctx, m.x, m.y, 10, 2, '#1e1610'); }
    drawMole(ctx, m, t);
  }
  function moleLamp() { const m = this; if (m.rise > 0.3) FX().light(m.x, m.y - 22 + (1 - m.rise) * 26, 30, [255, 240, 170], 0.5, 0.05); }
  reg({
    id: 'mole', ru: 'ГИГАНТСКИЙ КРОТ', en: 'GIANT MOLE', cd: 7, weight: 0.9, fire: mole, when: () => !indoor(),
    icon: ['....lyl.....', '...yyyyy....', '..kbbbbbk...', '.kbkbbkbbk..', '.kbbpppbbk..', 'ppkbbpbbkpp.', 'pckbbbbbkcp.', '.kbbbbbbbk..', '.kbbbbbbbk..', 'ddddddddddd.', 'dkkkkkkkkkd.'],
    iconPal: { b: '#4a3f45', p: '#f29bb0', c: '#f4f0e0', y: '#f2c230', l: '#fff6c0', d: '#6b4a2a' },
  });

  // =====================================================================
  // 21. A portal opens on the plaza: slimes, chickens, a cube robot, a tiny dinosaur... and takes a student for a moment
  // =====================================================================
  function drawThing(ctx, o, t) {
    const R = mir(ctx, o.x, o.y - Math.round(o.hy || 0), o.dir);
    const f = ((o.ph * 2) | 0) % 2;
    switch (o.k) {
      case 'slime': { const sq = o.hy > 0.5 ? 0 : 1; R('#5fd04a', -3, -4 + sq, 7, 4 - sq); R('#5fd04a', -2, -5 + sq, 5, 1); R('#9ff07a', -1, -4 + sq); R('#111111', 1, -3 + sq); R('#111111', 3, -3 + sq); break; }
      case 'chicken': R('#f4f4f0', -2, -5, 5, 3); R('#f4f4f0', 2, -7, 2, 3); R('#e0302a', 2, -8, 2, 1); R('#f0a020', 4, -6); R('#111111', 3, -7); R('#f0a020', -1 + f, -2, 1, 2); R('#f0a020', 1 - f, -2, 1, 2); R('#c9c9c2', -3, -5, 1, 2); break;
      case 'cube': { const c = o.blink > 0 ? '#ff4040' : '#7dff8a'; R('#8a929e', -3, -7, 7, 7); R('#5a616c', -3, -1, 7, 1); R(c, -1, -5); R(c, 1, -5); R('#c9ced4', 0, -9, 1, 2); R('#ff4040', 0, -10); break; }
      case 'alien': R('#6fd04a', -1, -9, 4, 4); R('#111111', -1, -8, 1, 2); R('#111111', 2, -8, 1, 2); R('#6fd04a', 0, -5, 2, 3); R('#6fd04a', -1 + f, -2, 1, 2); R('#6fd04a', 2 - f, -2, 1, 2); R('#6fd04a', 3, -10 - f); R('#6fd04a', -2, -10 - f); break;
      case 'dino': R('#4a9a3a', -6, -6, 3, 2); R('#4a9a3a', -3, -7, 6, 4); R('#4a9a3a', 2, -10, 4, 4); R('#4a9a3a', 6, -9, 1, 2); R('#f2f2ee', 4, -7, 3, 1); R('#111111', 4, -9); R('#3a7a2a', 3, -5); R('#3a7a2a', -1 + f, -3, 1, 3); R('#3a7a2a', 1 - f, -3, 1, 3); break;
      case 'duck': R('#ffd23f', -2, -4, 5, 3); R('#ffd23f', 1, -6, 3, 2); R('#f08a24', 4, -5, 2, 1); R('#111111', 2, -6); break;
    }
  }
  function portal(x) {
    const L = LL();
    const px = clamp(x, 40, L.playW - 40), py = L.laneTop + 5;
    const e = ent('portal', { persistent: true, px, py, k: 0, things: [], next: 1.2, kinds: ['slime', 'chicken', 'cube', 'alien', 'dino', 'chicken', 'slime', 'duck'], phase: 'open', update: portalUpdate, draw: portalDraw });
    e.a = anchor(e);
    e.cleanup = () => { if (e.v && e.v.evB) { e.v.alpha = 1; e.v.y = e.v.ly; give(e.v, 'walk'); } };
    guard(e);
    tone({ type: 'sine', f0: 120, f1: 900, dur: 0.9, gain: 0.06 }); noise({ type: 'bandpass', f0: 300, f1: 2400, q: 2, dur: 0.9, gain: 0.2 });
    FX().flash(0.15, '#a0ffd0');
  }
  const THING_LINES = { slime: 'БЛУП', chicken: 'КО-КО!', cube: 'БИП-БУП', alien: 'ПРИВЕТ, ЗЕМЛЯНЕ', dino: 'Р-Р-Р!', duck: 'КРЯ' };
  function portalUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    setAnchor(e.a, e.px, e.py - 26);
    if (ok('pwhirl', 300) && e.k > 0.2) tone({ type: 'sine', f0: 200 + Math.sin(e.t * 3) * 40, dur: 0.3, gain: 0.025 * e.k, pan: pan(e.px) });
    if (e.phase === 'open') { e.k = Math.min(1, e.t / 0.8); if (e.k >= 1) { e.phase = 'spit'; e.t = 0; spectators(e.px, 130, 0.6); } }
    else if (e.phase === 'spit') {
      e.next -= wdt;
      if (e.next <= 0 && e.kinds.length) {
        e.next = rnd(0.8, 1.4);
        const k = e.kinds.shift(), d = Math.random() < 0.5 ? -1 : 1;
        e.things.push({ k, x: e.px, y: e.py + rnd(-3, 4), hy: 10, vhy: rnd(60, 110), vx: d * rnd(30, 55), dir: d, ph: 0, blink: 0 });
        S.pop(e.px); pop(e.px + d * 6, e.py - 24, THING_LINES[k], '#b0ffd8', 0.8);
        if (k === 'dino') { tone({ type: 'sawtooth', f0: 300, f1: 140, dur: 0.5, gain: 0.05, pan: pan(e.px) }); }
      }
      if (e.t > 5 && !e.v) {
        const v = near(e.px, e.py, 80, s => !real(s));
        if (v) { e.v = borrow(v); e.vt = 0; sayS(v, 'А-А-А!', 1.5); noise({ type: 'bandpass', f0: 2400, f1: 200, q: 1.5, dur: 1.2, gain: 0.25 }); }
      }
      if (e.v && e.v.evB) {
        const v = e.v; e.vt += wdt;
        if (e.vt < 1) { v.x = lerp(v.x, e.px, Math.min(1, wdt * 4)); v.y = lerp(v.y, e.py, Math.min(1, wdt * 4)); v.alpha = Math.max(0.01, 1 - e.vt); v.dir = v.x < e.px ? 1 : -1; }
        else if (e.vt > 3.6 && !e.back) {
          e.back = true; v.evB = false; v.alpha = 1; v.x = e.px; v.y = e.py; v.ly = e.py;
          AC().launch(v, (Math.random() < 0.5 ? -1 : 1) * rnd(70, 100), -rnd(120, 160), rnd(-10, 10));
          S.pop(e.px); FX().flash(0.12, '#a0ffd0');
          setTimeout(() => sayS(v, pick(['ТАМ ДИНОЗАВРЫ!', 'СКОЛЬКО МЕНЯ НЕ БЫЛО?', 'Я ВИДЕЛ БУДУЩЕЕ. ТАМ СЕССИЯ', 'ТАМ ВСЁ ЗЕЛЁНОЕ!']), 2.8), 2600);
        }
      }
      if (!e.kinds.length && (!e.v || e.back) && e.t > 7) { e.phase = 'close'; e.t = 0; tone({ type: 'sine', f0: 900, f1: 100, dur: 0.7, gain: 0.06 }); }
    } else if (e.phase === 'close') {
      e.k = Math.max(0, 1 - e.t / 0.7);
      if (e.k <= 0 && e.things.length === 0) return finish(e);
    }
    for (let i = e.things.length - 1; i >= 0; i--) {
      const o = e.things[i];
      o.ph += wdt * 6; if (o.blink > 0) o.blink -= wdt;
      o.vhy -= 300 * wdt; o.hy += o.vhy * wdt;
      if (o.hy <= 0) {
        o.hy = 0;
        if (o.k === 'slime') { o.vhy = 70; if (ok('slime', 200)) tone({ type: 'sine', f0: 300, f1: 600, dur: 0.08, gain: 0.04, pan: pan(o.x) }); }
        else o.vhy = 0;
      }
      const sp = o.k === 'chicken' ? 70 : o.k === 'dino' ? 60 : o.k === 'cube' ? 30 : o.k === 'duck' ? 22 : 40;
      o.x += o.dir * sp * wdt;
      if (o.k === 'chicken' && Math.random() < wdt * 2) { o.y += rnd(-2, 2); if (ok('cluck', 400)) tone({ type: 'square', f0: 700, f1: 900, dur: 0.05, gain: 0.03, pan: pan(o.x) }); }
      if (o.k === 'cube' && Math.random() < wdt * 1.5) { o.blink = 0.2; tone({ type: 'square', f0: 1200, dur: 0.05, gain: 0.025, pan: pan(o.x) }); }
      if (o.k === 'dino' && Math.random() < wdt * 0.4 && ok('dinoR', 1500)) tone({ type: 'sawtooth', f0: 260, f1: 120, dur: 0.4, gain: 0.04, pan: pan(o.x) });
      for (const s of studs(s => Math.abs(s.x - o.x) < 10 && Math.abs(s.y - o.y) < 6 && !s.evPort)) { s.evPort = true; if (Math.random() < 0.5) runFrom(s, o.x); else watch(s, o.x, 2); }
      if (o.x < -15 || o.x > L.playW + 15) e.things.splice(i, 1);
    }
    return true;
  }
  function portalDraw(ctx, t) {
    const e = this;
    for (const o of e.things) drawThing(ctx, o, t);
    if (e.k <= 0.01) return;
    const cx = e.px, cy = e.py - 12, rx = 7 * e.k, ry = 12 * e.k;
    ell(ctx, cx, cy, rx + 1, ry + 1, '#3aff8a'); ell(ctx, cx, cy, rx, ry, '#0e3a2a');
    ctx.fillStyle = '#7dffb0';
    for (let i = 0; i < 26; i++) {
      const a = t * 3 + i * 0.5, r = (i / 26);
      ctx.fillRect(Math.round(cx + Math.cos(a) * rx * r), Math.round(cy + Math.sin(a) * ry * r), 1, 1);
    }
    ctx.fillStyle = '#d8fff0';
    for (let i = 0; i < 10; i++) { const a = -t * 2 + i * TAU / 10; ctx.fillRect(Math.round(cx + Math.cos(a) * (rx + 1)), Math.round(cy + Math.sin(a) * (ry + 1)), 1, 1); }
    ctx.globalAlpha = 0.3; ell(ctx, cx, e.py, rx + 3, 1.5, '#7dffb0'); ctx.globalAlpha = 1;
  }
  reg({
    id: 'portal', ru: 'ПОРТАЛ', en: 'PORTAL', cd: 5, weight: 1, fire: portal, when: () => !indoor(),
    icon: ['....gggg....', '...glllg....', '..glddllg...', '..gldlldg...', '..gddlddg...', '..gldddlg...', '..gllddlg...', '..glddllg...', '...glllg..y.', '....gggg.yyy', '..........y.'],
    iconPal: { g: '#3aff8a', l: '#7dffb0', d: '#0e3a2a', y: '#ffd23f' },
  });

  // =====================================================================
  // 22. Атаги vs Курчалой: two crowds with signs meet, a cartoon dust cloud of fists, «НИЧЬЯ!», friends again
  // =====================================================================
  function brawl(x) {
    const L = LL(), cx = clamp(x, 90, L.playW - 90), cy = L.laneTop + 7;
    const e = ent('brawl', { persistent: true, cx, cy, A: [], B: [], phase: 'march', cloud: 0, update: brawlUpdate, draw: brawlDraw });
    for (let i = 0; i < 12; i++) {
      let s = AC().baseStudent();
      for (let k = 0; k < 6 && s.female; k++) s = AC().baseStudent();
      const left = i < 6, j = i % 6;
      s.x = left ? -8 - j * 9 : L.playW + 8 + j * 9;
      s.ly = clamp(cy + rnd(-5, 6), L.laneTop, L.laneBot); s.y = s.ly; s.dir = left ? 1 : -1; s.sp = 34; s.state = 'walk'; s.goal = 'pass'; s.umb = null; s.idleIn = 99;
      s.evStop = left ? cx - 9 - (j % 3) * 6 - (j > 2 ? 3 : 0) : cx + 9 + (j % 3) * 6 + (j > 2 ? 3 : 0);
      (left ? e.A : e.B).push(s); AC().students.push(s);
    }
    e.cleanup = () => { for (const s of e.A.concat(e.B)) if (s.evB) { s.evB = false; s.alpha = 1; s.y = s.ly; s.state = 'walk'; s.goal = 'pass'; } };
    guard(e);
    tune([[60, 1], [60, 1], [67, 2]], { type: 'square', step: 0.2, gain: 0.03 });
    const isl = crew('islam'); if (isl) setTimeout(() => sayS(isl, 'КУРЧАЛОЙ, НУ КАК ТАМ, ЗАВИДУЕТЕ?', 2.6), 2500);
  }
  function brawlUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const all = e.A.concat(e.B).filter(s => AC().students.indexOf(s) >= 0);
    if (e.phase === 'march') {
      let ready = 0;
      for (const s of all) {
        if (s.state === 'walk' && (s.x - s.evStop) * s.dir >= 0) { s.state = 'idle'; s.idleLeft = 99; s.dir = s.x < e.cx ? 1 : -1; }
        if (s.state === 'idle') ready++;
      }
      if (ready >= all.length - 1 || e.t > 16) {
        e.phase = 'shout'; e.t = 0;
        if (e.A[0]) sayS(e.A[0], 'АТАГИ - СИЛА!', 2.2);
        setTimeout(() => { if (e.B[0]) sayS(e.B[0], 'КУРЧАЛОЙ ЛУЧШЕ!', 2.2); }, 1100);
      }
    } else if (e.phase === 'shout') {
      for (const s of all) if (s.state === 'idle') hop(s, 0.2, 1, 12);
      if (e.t > 2.8) {
        e.phase = 'fight'; e.t = 0; e.out = 1;
        for (const s of all) if (free(s)) { borrow(s); s.alpha = 0; }
        FX().addShake(1.5); S.punch(e.cx);
        const c = anyCrew(); if (c) setTimeout(() => sayS(c, pick(['ОПЯТЬ ОНИ...', 'РАЗНИМИТЕ ИХ!', 'КТО ВЫИГРЫВАЕТ?']), 2.4), 800);
      }
    } else if (e.phase === 'fight') {
      e.cloud = Math.min(1, e.cloud + wdt * 3);
      if (ok('bpunch', 160)) { S.punch(e.cx + rnd(-10, 10)); if (Math.random() < 0.5) pop(e.cx + rnd(-16, 16), e.cy - 22 - rnd(0, 6), pick(['БАМ!', 'ПАФ!', 'БУМ!', 'ХРЯСЬ', 'ОЙ!', 'ДЫЩ']), '#ffffff', 0.6); }
      FX().addShake(0.3);
      e.out -= wdt;
      if (e.out <= 0) {
        e.out = rnd(0.9, 1.5);
        const hid = all.filter(s => s.evB && s.state === 'carried');
        if (hid.length > 4) { const s = pick(hid), d = Math.random() < 0.5 ? -1 : 1; s.evB = false; s.alpha = 1; s.x = e.cx + d * 6; s.y = s.ly; AC().launch(s, d * rnd(60, 110), -rnd(100, 150), d * 8); s.evOut = true; }
      }
      for (const s of all) if (s.evOut && (s.state === 'flee' || s.state === 'walk')) {
        s.state = 'flee'; s.sp = 60; s.dir = s.x < e.cx ? 1 : -1;
        if (Math.abs(s.x - e.cx) < 9) { borrow(s); s.alpha = 0; s.evOut = false; }
      }
      if (e.t > 6.5) {
        e.phase = 'after'; e.t = 0;
        for (const s of all) {
          if (s.state === 'fly') continue;
          if (s.evB || s.state === 'flee' || s.state === 'walk' || s.state === 'idle') {
            s.evB = false; s.evOut = false; s.alpha = 1; s.x = e.cx + rnd(-22, 22); s.y = s.ly;
            s.state = 'down'; s.t = 0; s.side = Math.random() < 0.5 ? -1 : 1; s.downFor = 99; s.helped = true; s.ang = 0;
          }
        }
        S.thud(e.cx, 0.4);
      }
    } else if (e.phase === 'after') {
      e.cloud = Math.max(0, e.cloud - wdt * 1.5);
      if (e.t > 3) {
        e.phase = 'friends'; e.t = 0;
        for (const s of all) if (s.state === 'down' || free(s)) { s.state = 'idle'; s.idleLeft = 99; s.ang = 0; s.dir = s.x < e.cx ? 1 : -1; hop(s, 2.5, 2, 8); }
        if (e.A[0]) sayS(e.A[0], 'НИЧЬЯ!', 2);
        setTimeout(() => { if (e.B[0]) sayS(e.B[0], 'ДА, НИЧЬЯ!', 2); }, 900);
        setTimeout(() => { if (e.B[1] || e.A[1]) sayS(e.B[1] || e.A[1], 'ПОШЛИ ЕСТЬ ЖИЖИГ-ГАЛНАШ!', 2.6); }, 2000);
        tune([72, 76, 79, [84, 3]], { type: 'triangle', step: 0.14, gain: 0.05, delay: 0.3 });
      }
    } else if (e.phase === 'friends') {
      if (e.t > 4.5) {
        e.phase = 'leave'; e.t = 0;
        const d = Math.random() < 0.5 ? -1 : 1;
        for (const s of all) if (free(s)) { s.state = 'walk'; s.goal = 'pass'; s.dir = d; s.sp = rnd(20, 26); s.idleIn = 99; }
      }
    } else if (e.phase === 'leave') {
      if (all.length === 0 || e.t > 25) return finish(e);
    }
    return true;
  }
  function brawlSign(ctx, s, text, col) {
    if (!s || AC().students.indexOf(s) < 0 || s.alpha < 0.5 || (s.state !== 'walk' && s.state !== 'idle' && s.state !== 'flee')) return;
    const x = Math.round(s.x + s.dir * 2), y = Math.round(s.y + (s.hop || 0)) - 9;
    const w = F().width(text) + 4;
    rect(ctx, '#6b4a2a', x, y - 12, 1, 12);
    rect(ctx, '#1a1e28', x - (w >> 1) - 1, y - 20, w + 2, 9); rect(ctx, col, x - (w >> 1), y - 19, w, 7);
    F().draw(ctx, text, x - (w >> 1) + 2, y - 18, '#ffffff');
  }
  function brawlDraw(ctx, t) {
    const e = this;
    if (e.phase === 'march' || e.phase === 'shout' || e.phase === 'leave' || e.phase === 'friends') {
      brawlSign(ctx, e.A[0], 'АТАГИ', '#1f8a3a'); brawlSign(ctx, e.B[0], 'КУРЧАЛОЙ', '#2f5fd0');
      const f = e.A[2]; if (f && AC().students.indexOf(f) >= 0 && f.alpha > 0.5 && free(f)) drawFlag(ctx, Math.round(f.x + f.dir * 2), Math.round(f.y) - 20, t, 7, 1);
      const g = e.B[2]; if (g && AC().students.indexOf(g) >= 0 && g.alpha > 0.5 && free(g)) drawFlag(ctx, Math.round(g.x + g.dir * 2), Math.round(g.y) - 20, t, 7, 2);
    }
    if (e.cloud <= 0.01) return;
    const cx = e.cx, cy = e.cy - 8, k = e.cloud, j = (t * 12) | 0;
    ctx.globalAlpha = Math.min(1, k * 1.2);
    for (let i = 0; i < 11; i++) {
      const a = i * 0.57 + t * 5;
      ell(ctx, cx + Math.sin(a) * 13 * k, cy + Math.cos(a * 1.3) * 4 * k, 6 * k + 1, 5 * k + 1, i % 2 ? '#d8d0c0' : '#bfb6a4');
    }
    ell(ctx, cx, cy, 14 * k, 7 * k, '#e6dfd0');
    if (k > 0.6) {
      for (let i = 0; i < 5; i++) {
        const a = (j * 0.9 + i * 1.7), r = 15, px = Math.round(cx + Math.cos(a) * r), py = Math.round(cy + Math.sin(a) * 7);
        if (i % 2) { rect(ctx, '#e0b088', px - 1, py - 1, 3, 2); rect(ctx, '#2a2a30', px + (Math.cos(a) > 0 ? -3 : 2), py - 1, 2, 2); }
        else { rect(ctx, '#1a1a1a', px - 1, py, 3, 2); rect(ctx, '#3a3d44', px + (Math.cos(a) > 0 ? -3 : 2), py, 2, 1); }
      }
      ctx.fillStyle = '#ffe14a';
      for (let i = 0; i < 4; i++) { const a = t * 6 + i * TAU / 4; ctx.fillRect(Math.round(cx + Math.cos(a) * 9), Math.round(cy - 9 + Math.sin(a) * 2), 1, 1); }
    }
    ctx.globalAlpha = 1;
  }
  reg({
    id: 'brawl', ru: 'АТАГИ VS КУРЧАЛОЙ', en: 'VILLAGE BRAWL', cd: 6, weight: 1.1, fire: brawl, when: () => !indoor(),
    icon: ['..gggg..bbbb', '..gwwg..bwwb', '..gggg..bbbb', '...k..y...k.', '..ddddddd...', '.ddddddddd..', 'sddddddddds.', '.dddddddddd.', '..ddddddd...', '...k.....k..', '..kk.....kk.'],
    iconPal: { g: '#1f8a3a', b: '#2f5fd0', w: '#ffffff', d: '#d8d0c0', s: '#e0b088', y: '#ffe14a' },
  });

  // =====================================================================
  // 23. A golden statue of a chiseled chad rises from the plaza; phonk, black and white, +AURA
  // =====================================================================
  const GOLD = { g: '#e6b422', l: '#ffe680', d: '#a87a10', k: '#6e4e08', s: '#8a8580', sl: '#a9a49e' };
  function drawChad(ctx, x, b, t) {
    const r = (col, dx, dy, w, h) => rect(ctx, col, x + dx, b + dy, w, h), C = GOLD;
    r(C.sl, -10, -7, 21, 2); r(C.s, -9, -5, 19, 5); r(C.g, -3, -4, 7, 2);
    r(C.g, -4, -17, 3, 10); r(C.g, 2, -17, 3, 10); r(C.d, -2, -17, 1, 10); r(C.d, 2, -17, 1, 10); r(C.k, -5, -8, 4, 1); r(C.k, 2, -8, 4, 1);
    for (let i = 0; i < 11; i++) { const w = 7 + Math.round(i * 0.7); r(C.g, -(w >> 1), -18 - i, w, 1); }
    r(C.d, -4, -18, 9, 1);
    r(C.d, 0, -25, 1, 6); r(C.d, -2, -22, 5, 1); r(C.d, -2, -20, 5, 1);
    r(C.l, -4, -27, 3, 1); r(C.l, 2, -27, 3, 1);
    r(C.g, -7, -29, 15, 3); r(C.l, -7, -29, 6, 1);
    r(C.l, -6, -24, 13, 2); r(C.d, -6, -22, 13, 1); r(C.g, -7, -25, 1, 4); r(C.g, 7, -25, 1, 4);
    r(C.g, -2, -31, 5, 2);
    r(C.g, -3, -38, 7, 7); r(C.d, -3, -33, 7, 2); r(C.k, -3, -32, 7, 1); r(C.d, 3, -37, 1, 5);
    r(C.k, -2, -36, 2, 1); r(C.k, 1, -36, 2, 1); r(C.d, 0, -35, 1, 2);
    r(C.d, -3, -40, 7, 2); r(C.g, -1, -41, 5, 1); r(C.l, -2, -40, 3, 1); r(C.l, -2, -37, 1, 2);
    if (((t * 2) | 0) % 3 === 0) { const gx = x + ((t * 40) | 0) % 14 - 7; rect(ctx, '#ffffff', gx, b - 30, 1, 1); }
  }
  function gigachad(x) {
    const L = LL();
    const e = ent('gigachad', { persistent: true, x: Math.round(clamp(x, 50, L.playW - 50)), b: L.laneTop + 2, rise: 0, beam: 0, phase: 'beam', step: 0, si: 0, gray: 0, update: chadUpdate, draw: chadDraw, drawE: chadBeam });
    e.a = anchor(e);
    e.cleanup = () => { const P = post(); if (e.gray > 0) P.gray = Math.max(0, P.gray - e.gray); };
    guard(e);
    for (const [f, d] of [[523, 0], [659, 0.1], [784, 0.2], [1046, 0.3]]) tone({ type: 'sine', f0: f, dur: 3, gain: 0.03, a: 0.6, delay: d });
  }
  const PHONK = [79, null, 79, 74, null, 79, 77, null, 74, null, 72, 74, null, 72, 70, null];
  function chadUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    setAnchor(e.a, e.x, e.b - 46);
    const P = post();
    const setGray = g => { P.gray = Math.max(0, P.gray - e.gray + g); e.gray = g; };
    if (e.phase === 'beam') { e.beam = Math.min(1, e.t / 1); if (e.t > 1) { e.phase = 'rise'; e.t = 0; } }
    else if (e.phase === 'rise') {
      e.rise = Math.min(1, e.t / 2.2);
      if (Math.random() < 0.5) FX().smoke(e.x + rnd(-10, 10), e.b, 'dust', 2, rnd(-10, 10), -6, 1.2);
      if (ok('chadR', 200)) noise({ type: 'lowpass', f0: 200, dur: 0.25, gain: 0.25, pan: pan(e.x) });
      if (e.rise >= 1) {
        e.phase = 'phonk'; e.t = 0;
        for (const s of studs(s => Math.abs(s.x - e.x) < 170)) { if (Math.random() < 0.5) watch(s, e.x, rnd(6, 10)); else stand(s, 9, e.x); }
        const isl = crew('islam'); if (isl) setTimeout(() => sayS(isl, pick(['НАКОНЕЦ-ТО ПАМЯТНИК МНЕ', 'ЭТО Я ЧЕРЕЗ 10 ЛЕТ']), 2.6), 1200);
        const am = crew('amin') || anyCrew(); if (am && am !== isl) setTimeout(() => sayS(am, 'ОН СМОТРИТ МНЕ В ДУШУ', 2.4), 4200);
      }
    } else if (e.phase === 'phonk') {
      setGray(Math.min(0.6, e.t * 0.7));
      e.step -= wdt;
      if (e.step <= 0) {
        e.step += 0.14; const i = (e.si++) % 16;
        const n = PHONK[i]; if (n) { tone({ type: 'square', f0: NOTE(n), dur: 0.09, gain: 0.03 }); tone({ type: 'square', f0: NOTE(n) * 1.5, dur: 0.06, gain: 0.015 }); }
        if (i === 0 || i === 6 || i === 10) tone({ type: 'sine', f0: 62, f1: 44, dur: 0.45, gain: 0.3 });
        if (i % 4 === 0) noise({ type: 'lowpass', f0: 180, f1: 60, dur: 0.12, gain: 0.25 });
        if (i % 4 === 2) noise({ type: 'highpass', f0: 2500, dur: 0.08, gain: 0.1 });
        noise({ type: 'highpass', f0: 7000, dur: 0.02, gain: 0.03 });
      }
      if (Math.random() < wdt * 2.5) { const s = pick(studs(s => Math.abs(s.x - e.x) < 170)); if (s) pop(s.x, s.y - 16, '+' + pick(['1000', '9999', '100500', '1000000']) + ' AURA', '#9fe870', 1.1); }
      if (Math.random() < wdt * 6) FX().spark(e.x + rnd(-8, 8), e.b - rnd(10, 40), rnd(-20, 20), rnd(-40, -10), rnd(0.3, 0.6), '#ffe680');
      if (e.t > 2.2 && !e.said) { e.said = true; sayAt(e.a, '...', 1.4); }
      if (e.t > 9.5) { e.phase = 'sink'; e.t = 0; }
    } else if (e.phase === 'sink') {
      setGray(Math.max(0, e.gray - wdt * 0.8));
      e.rise = Math.max(0, 1 - e.t / 1.8); e.beam = Math.max(0, 1 - e.t / 2.2);
      if (Math.random() < 0.5) FX().smoke(e.x + rnd(-10, 10), e.b, 'dust', 2, rnd(-10, 10), -6, 1.2);
      if (e.t > 2.4) return finish(e);
    }
    return true;
  }
  function chadDraw(ctx, t) {
    const e = this;
    if (e.rise <= 0.01) return;
    const L = LL(), off = Math.round((1 - e.rise) * 44);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, L.W, e.b + 1); ctx.clip();
    drawChad(ctx, e.x, e.b + off, t);
    ctx.restore();
    ell(ctx, e.x, e.b, 12, 2, '#5a554e');
  }
  function chadBeam(ctx, t) {
    const e = this;
    if (e.beam <= 0.01) return;
    const L = LL(), x = e.x;
    for (let y = 0; y < e.b; y += 1) {
      const w = 10 + Math.round(y / e.b * 6);
      ctx.globalAlpha = e.beam * (((y + (t * 30 | 0)) % 10) < 2 ? 0.22 : 0.12);
      ctx.fillStyle = '#ffe680'; ctx.fillRect(x - w, y, w * 2 + 1, 1);
    }
    ctx.globalAlpha = 1;
    if (e.phase === 'phonk') { ctx.globalAlpha = 0.5; ctx.fillStyle = '#ffe680'; for (let i = 0; i < 6; i++) { const ax = x + Math.round(Math.sin(i * 2.1) * 12), ay = e.b - 10 - ((t * 30 + i * 9) % 40); ctx.fillRect(ax, Math.round(ay), 1, 3); } ctx.globalAlpha = 1; }
    FX().light(x, e.b - 20, 50, [255, 220, 120], 0.35 * e.beam, 0.05);
  }
  reg({
    id: 'gigachad', ru: 'ЗОЛОТОЙ ГИГАЧАД', en: 'GOLDEN CHAD', cd: 6, weight: 0.9, fire: gigachad, when: () => !indoor(),
    icon: ['....ddd.....', '...dgggd....', '...gkgkg....', '...ggdgg....', '...ddddd....', '.ggggggggg..', '..lllllll...', '...ggggg....', '...gg.gg....', '...gg.gg....', '.sssssssss..', '.sssssssss..'],
    iconPal: { g: '#e6b422', l: '#ffe680', d: '#a87a10', k: '#6e4e08', s: '#8a8580' },
  });

  // =====================================================================
  // 24. A beekeeper trips: the swarm chases people around, then goes home to the box
  // =====================================================================
  function drawKeeper(ctx, k, t) {
    const R = mir(ctx, k.x, k.y, k.dir), f = k.moving ? ((k.ph * 2) | 0) % 2 : 0;
    if (k.down) { R('#f2f2ee', -6, -3, 11, 3); R('#d8d8d2', -6, -1, 11, 1); R('#e8e4c8', 5, -4, 4, 4); R('#3a3d44', 6, -3, 2, 2); return; }
    R('#d8d8d2', -1 - f, -3, 1, 3); R('#d8d8d2', 1 + f, -3, 1, 3);
    R('#f2f2ee', -2, -10, 5, 7); R('#d8d8d2', -2, -4, 5, 1);
    R('#e8e4c8', -3, -15, 7, 1); R('#e8e4c8', -2, -14, 5, 4); R('#3a3d44', -1, -13, 3, 2);
    R('#f2f2ee', 2, -9, 2, 1); R('#f2f2ee', -3, -9, 1, 3);
    if (k.box) { R('#b07a3a', 3, -10, 5, 5); R('#8a5a2a', 3, -8, 5, 1); R('#ffd23f', 4, -11, 3, 1); }
  }
  function bees(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1;
    const k = { x: dir > 0 ? -8 : L.playW + 8, y: L.laneTop + 6, dir, ph: 0, moving: true, box: true };
    const list = []; for (let i = 0; i < 36; i++) list.push({ ox: rnd(-6, 6), oy: rnd(-4, 4), vx: 0, vy: 0, inBox: true });
    const e = ent('bees', { persistent: true, k, list, tx: clamp(x, 50, L.playW - 50), cx: 0, cy: 0, phase: 'walk', vict: null, vt: 0, n: 0, update: beesUpdate, draw: beesDraw });
    e.a = anchor(e); e.ka = anchor(e);
    e.cleanup = () => { if (e.vict && e.vict.state === 'flee') { e.vict.sp = rnd(50, 70); } };
    guard(e);
  }
  function beesUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), k = e.k;
    if (wdt <= 0) return true;
    e.t += wdt; k.ph += wdt * 6;
    const kGo = (tx, ty, v) => { const dx = tx - k.x, dy = ty - k.y, d = Math.hypot(dx, dy); k.moving = d > 1; if (d > 1) { const m = Math.min(d, v * wdt); k.x += dx / d * m; k.y += dy / d * m; if (Math.abs(dx) > 1) k.dir = dx > 0 ? 1 : -1; } return d; };
    setAnchor(e.ka, k.x, k.y - 16);
    const swarm = e.phase === 'chase' || e.phase === 'return';
    if (e.phase === 'walk') {
      if (kGo(e.tx, k.y, 24) < 1.5) {
        e.phase = 'trip'; e.t = 0; k.down = true; k.box = false; S.thud(k.x, 0.3); pop(k.x, k.y - 12, 'ОЙ!', '#ffffff', 0.8);
        e.cx = k.x + k.dir * 7; e.cy = k.y - 4;
        sayAt(e.ka, 'ОЙ-ОЙ...', 1.6);
        for (const b of e.list) { b.inBox = false; b.vx = rnd(-60, 60); b.vy = rnd(-60, 10); }
      }
    } else if (e.phase === 'trip') {
      if (e.t > 1.2) { e.phase = 'chase'; e.t = 0; k.down = false; }
    } else if (e.phase === 'chase') {
      e.vt -= wdt;
      if (!e.vict || !free(e.vict) || e.vt <= 0 || e.vict.x < -5 || e.vict.x > L.playW + 5) {
        if (e.n >= 3 || e.t > 15) { e.phase = 'return'; e.t = 0; e.vict = null; k.box = true; setAnchor(e.ka, k.x, k.y - 16); sayAt(e.ka, 'ДОМОЙ, ПЧЁЛКИ!', 2); }
        else {
          const v = near(e.cx, e.cy + 6, 220, s => !real(s) && s !== e.vict);
          e.vict = v; e.vt = 4.2;
          if (v) { e.n++; sayS(v, pick(['ПЧЁЛЫ!', 'А-А-А, ПЧЁЛЫ!', 'Я НЕ ЦВЕТОК!']), 2); }
        }
      }
      const v = e.vict;
      if (v) {
        v.state = 'flee'; v.sp = 62; v.dir = v.x >= e.cx ? 1 : -1;
        if (v.x < 30) v.dir = 1; if (v.x > L.playW - 30) v.dir = -1;
        const dx = v.x - e.cx, dy = (v.y - 9) - e.cy, d = Math.hypot(dx, dy) || 1;
        e.cx += dx / d * Math.min(d, 54 * wdt); e.cy += dy / d * Math.min(d, 54 * wdt);
        if (d < 7 && ok('beeHit', 700)) { pop(v.x, v.y - 18, pick(['АЙ!', 'ОЙ!', 'ЖЖЖ']), '#ffd23f', 0.6); hop(v, 0.3, 3, 14); }
      } else e.cy += Math.sin(e.t * 3) * 6 * wdt;
      kGo(clamp(e.cx, 10, L.playW - 10), clamp(e.cy + 10, L.laneTop, L.laneBot), 34);
      if (Math.random() < wdt * 0.25 && ok('keeperSay', 3000)) sayAt(e.ka, pick(['ВЕРНИТЕСЬ!', 'ОНИ НЕ КУСАЮТСЯ! ПОЧТИ', 'ИЗВИНИТЕ!']), 2);
    } else if (e.phase === 'return') {
      k.moving = false;
      const bx = k.x + k.dir * 5, by = k.y - 8;
      e.cx += (bx - e.cx) * Math.min(1, wdt * 2); e.cy += (by - e.cy) * Math.min(1, wdt * 2);
      let n = 0;
      for (const b of e.list) { if (!b.inBox && e.t > 0.8 && Math.hypot(e.cx + b.ox - bx, e.cy + b.oy - by) < 4 && Math.random() < wdt * 6) b.inBox = true; if (!b.inBox) n++; }
      if (n === 0 || e.t > 5) {
        for (const b of e.list) b.inBox = true;
        if (!e.bye) { e.bye = true; sayAt(e.ka, 'ВСЁ ПОД КОНТРОЛЕМ', 2); }
        const ex = k.x < L.playW / 2 ? -12 : L.playW + 12;
        if (kGo(ex, k.y, 26) < 2 || k.x < -10 || k.x > L.playW + 10) return finish(e);
      }
    }
    if (swarm || e.phase === 'trip') {
      for (const b of e.list) {
        if (b.inBox) continue;
        b.vx += (-b.ox * 30 + rnd(-260, 260)) * wdt; b.vy += (-b.oy * 30 + rnd(-200, 200)) * wdt;
        b.vx *= 1 - Math.min(1, wdt * 2.5); b.vy *= 1 - Math.min(1, wdt * 2.5);
        b.ox += b.vx * wdt; b.oy += b.vy * wdt;
      }
      if (ok('buzz', 110)) { const p = pan(e.cx); tone({ type: 'sawtooth', f0: rnd(200, 240), dur: 0.14, gain: 0.018, pan: p }); tone({ type: 'sawtooth', f0: rnd(400, 470), dur: 0.12, gain: 0.008, pan: p }); }
    }
    return true;
  }
  function beesDraw(ctx, t) {
    const e = this;
    drawKeeper(ctx, e.k, t);
    const fl = ((t * 25) | 0) % 2;
    for (const b of e.list) {
      if (b.inBox) continue;
      const x = Math.round(e.cx + b.ox), y = Math.round(e.cy + b.oy);
      rect(ctx, '#ffd23f', x, y, 1, 1); rect(ctx, '#1a1a1a', x + (b.vx > 0 ? -1 : 1), y, 1, 1);
      if (fl) { ctx.globalAlpha = 0.7; rect(ctx, '#ffffff', x, y - 1, 1, 1); ctx.globalAlpha = 1; }
    }
  }
  reg({
    id: 'bees', ru: 'РОЙ ПЧЁЛ', en: 'BEE SWARM', cd: 5, weight: 1, fire: bees, when: () => !indoor(),
    icon: ['.w.w........', '.ww.....y...', '.yky...yk...', 'ykyky.......', '.yky....yk..', '......y.....', '..yk.....ky.', '.....ky.....', '...........', '..wwww......', '..wkkw......', '..wwww......'],
    iconPal: { y: '#ffd23f', w: '#f2f2ee' },
  });

  // =====================================================================
  // 25. Bikers roar through with wheelies (jet skis on the river)
  // =====================================================================
  function drawBike(ctx, b, t, d, wet) {
    const x = Math.round(b.x), y = Math.round(b.y);
    ctx.save(); ctx.translate(x - d * 5, y); ctx.rotate(-d * b.wh); ctx.translate(-(x - d * 5), -y);
    const R = mir(ctx, x, y, d);
    if (wet) {
      R('#f2f2ee', -6, -3, 12, 2); R(b.col, -5, -4, 10, 1); R(b.col, 4, -5, 3, 2); R('#3a3d44', -6, -1, 11, 1);
    } else {
      for (const wx of [-5, 5]) { R('#141414', wx - 1, -3, 3, 3); R('#9a9a9a', wx, -2); }
      R('#c9ced4', -4, -4, 9, 1); R(b.col, -2, -5, 5, 2); R('#c9ced4', 4, -7, 1, 4); R('#c9ced4', 3, -8, 2, 1); R('#ffe9a0', 6, -5);
    }
    R('#1a1a1e', -2, -10, 4, 5); R('#2a2a30', 0, -9, 3, 1);
    R('#1a1a1e', -1, -6, 3, 2); R('#1a1a1e', 1, -5, 1, 2);
    R('#d6a47c', -1, -13, 3, 3); R('#3a2a1e', -1, -11, 3, 2); R(b.helm, -2, -14, 4, 2);
    if (b.flag) drawFlag(ctx, x - d * 4, y - 20, t, 6, b.ph);
    ctx.restore();
  }
  function bikers(x) {
    const L = LL(), dir = Math.random() < 0.5 ? 1 : -1, wet = water();
    const y = dir > 0 ? L.carLaneNear : L.carLaneFar;
    const list = [];
    for (let i = 0; i < 5; i++) list.push({ x: (dir > 0 ? -16 : L.playW + 16) - dir * i * 20, y: y - 1 + (i % 2) * 2, col: pick(['#c8323a', '#1a1a1e', '#2f5fd0', '#e3c46a', '#3c6e47']), helm: pick(['#1a1a1e', '#c8323a', '#5a5a5a']), wh: 0, whT: 0, flag: i === 1 || i === 3, ph: rnd(0, 6) });
    const e = ent('bikers', { persistent: true, dir, list, wet, update: bikersUpdate, draw: bikersDraw, drawE: bikersLights });
    e.a = anchor(e);
    noise({ type: 'lowpass', f0: 300, f1: 900, dur: 1.2, gain: 0.3, pan: pan(list[0].x) });
  }
  function bikersUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    let lo = 1e9, hi = -1e9;
    for (const b of e.list) {
      b.x += e.dir * 92 * wdt;
      b.whT -= wdt;
      if (b.whT <= 0 && Math.random() < wdt * 0.5) { b.whT = rnd(0.8, 1.6); if (ok('rev', 400)) { tone({ type: 'sawtooth', f0: 90, f1: 220, dur: 0.5, gain: 0.05, pan: pan(b.x) }); } }
      b.wh += ((b.whT > 0 ? 0.45 : 0) - b.wh) * Math.min(1, wdt * 6);
      if (e.wet && Math.random() < wdt * 25) FX().drop(b.x - e.dir * 6, b.y - 1, -e.dir * rnd(20, 60), rnd(-70, -30), Math.random() < 0.5 ? '#d8f4f8' : '#9fd4e0');
      else if (!e.wet && Math.random() < wdt * 4) FX().smoke(b.x - e.dir * 7, b.y - 2, 'smoke', 1.2, -e.dir * 10, -4, 0.7);
      lo = Math.min(lo, b.x); hi = Math.max(hi, b.x);
    }
    const mid = (lo + hi) / 2;
    if (ok('engine', 90) && hi > -20 && lo < L.playW + 20) { noise({ type: 'lowpass', f0: 220, dur: 0.12, gain: 0.22, pan: pan(mid) }); tone({ type: 'sawtooth', f0: rnd(55, 75), dur: 0.12, gain: 0.05, pan: pan(mid) }); }
    for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.y - e.list[0].y) < 4 && c.x > lo - 30 && c.x < hi + 30) c.cur = 0;
    if (!e.said && mid > 30 && mid < L.playW - 30) {
      e.said = true; const lead = e.dir > 0 ? hi : lo; setAnchor(e.a, lead, e.list[0].y - 18); sayAt(e.a, pick(['ДОРОГУ!', 'ВРУМ-ВРУМ!', 'ЕДЕМ В АРГУН!']), 1.8);
      for (const s of studs(s => Math.abs(s.x - mid) < 120)) { if (!real(s) && Math.random() < 0.3) { s.state = 'cover'; s.coverT = 1.5; s.coverFrom = mid; } else if (Math.random() < 0.4) hop(s, 1.5, 2, 9); }
      const c = anyCrew(); if (c) setTimeout(() => sayS(c, pick(['КАКОЙ ЗВУК!', 'Я ТОЖЕ ХОЧУ БАЙК', 'ВОТ ЭТО ГЛУШИТЕЛЬ...']), 2.4), 900);
    }
    if (e.said) setAnchor(e.a, e.dir > 0 ? hi : lo, e.list[0].y - 18);
    if ((e.dir > 0 && lo > L.playW + 20) || (e.dir < 0 && hi < -20)) return finish(e);
    return true;
  }
  function bikersDraw(ctx, t) { const e = this; for (const b of e.list) drawBike(ctx, b, t, e.dir, e.wet); }
  function bikersLights() { const e = this; if (W().tod && W().tod.dark > 0.3) for (const b of e.list) FX().light(b.x + e.dir * 8, b.y - 5, 18, [255, 240, 190], 0.5, 0.05); }
  reg({
    id: 'bikers', ru: 'БАЙКЕРЫ', en: 'BIKERS', cd: 4, weight: 1, fire: bikers, when: () => !indoor(),
    icon: ['....rr......', '....kk......', '....kks.....', '...kkk......', '...kk.c.....', '..kk..c.....', '.ccrrrcc....', 'kk.....kk...', 'kgk...kgk...', 'kk.....kk...'],
    iconPal: { r: '#c8323a', s: '#d6a47c', c: '#c9ced4', g: '#9a9a9a' },
  });

  // =====================================================================
  // 26. The ice-cream van: a jingle, a queue, cones (in December)
  // =====================================================================
  function drawIceVan(ctx, v, t) {
    const R = mir(ctx, v.x, v.y, v.dir);
    R('#f4f4f0', -13, -11, 24, 9); R('#f4f4f0', 11, -8, 4, 6); R('#ff8ab4', -13, -5, 28, 1);
    R('#1b2a33', 11, -10, 3, 3); R('#1b2a33', -6, -10, 12, 4); R('#ffd6e6', -5, -9, 10, 2);
    for (let i = 0; i < 6; i++) R(i % 2 ? '#ff8ab4' : '#ffffff', -7 + i * 2, -12, 2, 1);
    R('#d8a060', -2, -16, 3, 4); R('#c08040', -1, -15, 1, 3); R('#ff9ec8', -3, -19, 5, 3); R('#ffffff', -2, -20, 3, 1); R('#e0302a', 0, -21);
    R('#c9ccd2', -13, -2, 28, 1);
    for (const wx of [-9, 9]) { R('#141414', wx - 1, -2, 3, 3); R('#9a9a9a', wx, -1); }
  }
  const ICE = [72, 76, 79, 76, 77, 74, 71, 74, [72, 2]];
  function icecream(x) {
    const L = LL(), dir = -1, y = L.carLaneFar;
    const e = ent('icecream', { persistent: true, v: { x: L.playW + 20, y, dir }, stopX: clamp(x, 70, L.playW - 70), phase: 'in', q: [], served: [], serveT: 2, jT: 0, update: iceUpdate, draw: iceDraw });
    e.a = anchor(e);
    e.cleanup = () => { for (const s of e.q) if (s.evQ && s.state === 'idle') { s.state = 'walk'; s.goal = 'pass'; } };
    guard(e);
  }
  function iceUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), v = e.v;
    if (wdt <= 0) return true;
    e.t += wdt;
    setAnchor(e.a, v.x, v.y - 24);
    e.jT -= wdt;
    if (e.jT <= 0 && v.x > -10 && v.x < L.playW + 10) { e.jT = 5.5; tune(ICE, { type: 'triangle', step: 0.16, gain: 0.045, pan: pan(v.x) }); tune(ICE.map(n => Array.isArray(n) ? [n[0] + 12, n[1]] : n + 12), { type: 'sine', step: 0.16, gain: 0.015, pan: pan(v.x) }); }
    for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.y - v.y) < 4 && c.x > v.x + 10 && c.x < v.x + 60) c.cur = 0;
    const winX = v.x, qy = L.laneBot;
    if (e.phase === 'in') {
      v.x -= 40 * wdt;
      if (v.x <= e.stopX) {
        v.x = e.stopX; e.phase = 'sell'; e.t = 0; sayAt(e.a, 'МОРОЖЕНОЕ! ХОЛОДНОЕ!', 2.2);
        const cand = studs(s => Math.abs(s.x - winX) < 200).sort((a, b) => Math.abs(a.x - winX) - Math.abs(b.x - winX)).slice(0, 6);
        for (const s of cand) { s.evQ = true; e.q.push(s); }
        const c = anyCrew(); if (c) setTimeout(() => sayS(c, AC().season === 'winter' ? 'МОРОЖЕНОЕ? В ДЕКАБРЕ?' : 'МНЕ ДВОЙНОЙ ПЛОМБИР', 2.4), 1500);
      }
    } else if (e.phase === 'sell') {
      e.q = e.q.filter(s => AC().students.indexOf(s) >= 0 && (free(s) || s.state === 'idle'));
      e.q.forEach((s, i) => {
        const tx = winX + 6 + i * 6;
        if (Math.abs(s.x - tx) > 1.5) { s.state = 'flee'; s.sp = 40; s.dir = tx > s.x ? 1 : -1; s.ly = qy; }
        else { s.state = 'idle'; s.idleLeft = 2; s.dir = -1; s.x = tx; }
      });
      e.serveT -= wdt;
      const head = e.q[0];
      if (e.serveT <= 0 && head && head.state === 'idle' && Math.abs(head.x - (winX + 6)) < 2) {
        e.serveT = 1.6; e.q.shift(); head.evQ = false;
        pop(head.x, head.y - 16, pick(['ПЛОМБИР!', 'ЭСКИМО!', 'ФИСТАШКОВОЕ!', 'В СТАКАНЧИКЕ!']), '#ffd6e6', 1.1); S.ching(head.x);
        head.state = 'walk'; head.goal = 'pass'; head.dir = Math.random() < 0.5 ? -1 : 1; head.sp = rnd(16, 22);
        e.served.push({ s: head, t: 12, c: pick(['#ff9ec8', '#f4f0e0', '#9fe870', '#6b4a2a']) });
        if (head.ch && head.ch.key === 'zurab') sayS(head, 'ДВОЙНОЙ ПЛОМБИР - ЭТО БАЗА', 2.2);
      }
      if ((e.q.length === 0 && e.t > 5) || e.t > 18) { e.phase = 'out'; e.t = 0; sayAt(e.a, 'ДО ЗАВТРА!', 1.6); for (const s of e.q) { s.evQ = false; s.state = 'walk'; s.goal = 'pass'; } e.q = []; }
    } else if (e.phase === 'out') {
      if (e.t > 1) v.x -= 45 * wdt;
      if (v.x < -30 && e.served.every(o => o.t <= 0)) return finish(e);
    }
    for (const o of e.served) o.t -= wdt;
    return true;
  }
  function iceDraw(ctx, t) {
    const e = this;
    for (const o of e.served) {
      const s = o.s;
      if (o.t <= 0 || AC().students.indexOf(s) < 0 || (s.state !== 'walk' && s.state !== 'idle' && s.state !== 'phone')) continue;
      const x = Math.round(s.x + s.dir * 3), y = Math.round(s.y + (s.hop || 0)) - 7;
      rect(ctx, '#d8a060', x, y, 1, 2); rect(ctx, o.c, x - 1, y - 2, 3, 2);
    }
    drawIceVan(ctx, e.v, t);
  }
  reg({
    id: 'icecream', ru: 'МОРОЖЕНОЕ', en: 'ICE CREAM VAN', cd: 5, weight: 1, fire: icecream, when: () => !indoor() && !water(),
    icon: ['.....pp.....', '....pwpp....', '.....bb.....', '.....b......', 'wwwwwwwwwww.', 'wkkkkkkwwkw.', 'wppppppwwww.', 'pppppppppppp', 'wwwwwwwwwwww', '.kk.....kk..', '.kk.....kk..'],
    iconPal: { p: '#ff8ab4', w: '#f4f4f0', b: '#d8a060' },
  });

  // =====================================================================
  // 27. Far away on the horizon: a giant ape fights a giant crab. Everyone films it.
  // =====================================================================
  function drawApe(ctx, x, b, pose, t) {
    const c = '#5f6b86', d = '#4e5974';
    const r = (col, dx, dy, w, h) => rect(ctx, col, x + dx, b + dy, w, h);
    r(c, -5, -14, 4, 14); r(c, 2, -14, 4, 14);
    r(c, -8, -32, 17, 19); r(d, -6, -26, 13, 8);
    r(c, -4, -40, 9, 9); r(d, -3, -36, 7, 3); r('#c9ced8', -2, -38, 1, 1); r('#c9ced8', 2, -38, 1, 1);
    if (pose === 'punch') { r(c, 8, -30, 14, 5); r(c, 20, -31, 5, 7); r(c, -12, -30, 5, 18); }
    else if (pose === 'chest') { const u = ((t * 8) | 0) % 2; r(c, -12, -30 - u * 3, 5, 12); r(c, 8, -30 - (1 - u) * 3, 5, 12); r(c, -7, -28, 4, 4); r(c, 4, -28, 4, 4); }
    else { r(c, -12, -30, 5, 20); r(c, 8, -30, 5, 20); }
  }
  function drawCrab(ctx, x, b, open, flip, t) {
    const c = '#8a6a78', d = '#74586a';
    ctx.save(); if (flip) { ctx.translate(x, b - 8); ctx.rotate(flip); ctx.translate(-x, -(b - 8)); }
    const r = (col, dx, dy, w, h) => rect(ctx, col, x + dx, b + dy, w, h);
    for (let i = 0; i < 4; i++) { r(d, -14 + i * 3, -6 + (i % 2), 1, 6); r(d, 4 + i * 3, -6 + ((i + 1) % 2), 1, 6); }
    r(c, -12, -14, 26, 8); r(c, -9, -16, 20, 2); r(d, -12, -8, 26, 2);
    r('#c9ced8', -4, -19, 1, 3); r('#c9ced8', 4, -19, 1, 3);
    r(c, -20, -24, 6, 10); r(c, -22, -28 - open, 4, 4); r(c, -16, -28, 4, 4);
    r(c, 15, -22, 4, 8);
    ctx.restore();
  }
  function kaiju(x) {
    const L = LL();
    // they stand on the far ridge (the first opaque row of the static background), where nothing in front hides them
    let ridge = null;
    try { const c = W().bg.c, d = c.getContext('2d').getImageData(0, 0, c.width, L.gy).data; ridge = xx => { xx = clamp(Math.round(xx), 0, c.width - 1); for (let y = 20; y < L.gy; y++) if (d[(y * c.width + xx) * 4 + 3] > 0) return y; return L.gy - 60; }; } catch (err) { ridge = () => L.gy - 90; }
    let kx = clamp(x, 90, L.playW - 90), bs = -1e9, kb = L.gy - 90;
    for (let cx = 90; cx <= L.playW - 90; cx += 10) {
      const rs = []; for (let xx = cx - 60; xx <= cx + 60; xx += 10) rs.push(ridge(xx)); rs.sort((p, q) => p - q);
      const bb = clamp(rs[(rs.length * 0.6) | 0] + 8, 70, L.gy - 20);
      let sum = 0, n = 0;
      for (let xx = cx - 70; xx <= cx + 70; xx += 5) { sum += clamp(Math.min(roofAt(xx, 'back'), roofAt(xx), bb) - (bb - 80), 0, 80); n++; }
      const sc = sum / n - Math.abs(cx - x) * 0.1;
      if (sc > bs) { bs = sc; kx = cx; kb = bb; }
    }
    const e = ent('kaiju', { persistent: true, kx, b: kb, ax: kx - 220, cx: kx + 220, phase: 'in', pose: 'idle', open: 0, flip: 0, cy: 0, update: kaijuUpdate, drawBg: kaijuDraw });
    e.a = anchor(e);
    noise({ type: 'lowpass', f0: 140, f1: 80, dur: 2, gain: 0.3, a: 0.5 });
  }
  function kaijuUpdate(dt) {
    const e = this, wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const boom = (g) => { noise({ type: 'lowpass', f0: 150, f1: 50, dur: 0.9, gain: g || 0.35, delay: 0.25, pan: pan(e.kx) }); };
    if (e.phase === 'in') {
      e.ax = lerp(e.kx - 220, e.kx - 44, smooth(e.t / 4)); e.cx = lerp(e.kx + 220, e.kx + 40, smooth(e.t / 4));
      if (e.t > 4) {
        e.phase = 'fight'; e.t = 0;
        for (const s of studs()) if (Math.random() < 0.65) watch(s, e.kx, rnd(8, 14));
        const l = studs(); for (let i = 0; i < 2 && l.length; i++) { const s = l.splice((Math.random() * l.length) | 0, 1)[0]; setTimeout(() => sayS(s, pick(['ЭТО В АРГУНЕ?', 'ОПЯТЬ В ГУДЕРМЕСЕ ДЕРУТСЯ', 'СТАВЛЮ НА ОБЕЗЬЯНУ', 'КРАБ ЗАТАЩИТ', 'ЧТО ОНИ НЕ ПОДЕЛИЛИ?']), 2.6), 600 + i * 1600); }
      }
    } else if (e.phase === 'fight') {
      const cyc = e.t % 2.4;
      e.pose = cyc > 0.6 && cyc < 1 ? 'punch' : 'idle';
      e.open = cyc > 1.4 && cyc < 1.9 ? 3 : 0;
      e.cx = e.kx + 40 + (cyc > 0.7 && cyc < 1.3 ? 12 : 0);
      e.ax = e.kx - 44 + (cyc > 1.5 && cyc < 2 ? -10 : 0);
      if (cyc < 0.7 && cyc + wdt >= 0.7) { e.hit = 0.15; boom(); }
      if (cyc < 1.55 && cyc + wdt >= 1.55) { e.hit = 0.15; e.hitX = e.ax + 12; boom(0.25); }
      if (e.hit > 0) e.hit -= wdt;
      if (e.t > 10) { e.phase = 'toss'; e.t = 0; e.pose = 'punch'; boom(0.5); }
    } else if (e.phase === 'toss') {
      e.cx += 110 * wdt; e.cy = -Math.sin(Math.min(1, e.t / 1.6) * Math.PI) * 60 + (e.t > 1.6 ? (e.t - 1.6) * 120 : 0); e.flip += 4 * wdt;
      if (e.t > 0.8) e.pose = 'chest';
      if (e.t > 0.9 && !e.roared) { e.roared = true; noise({ type: 'bandpass', f0: 300, f1: 150, q: 1.5, dur: 1.6, gain: 0.2, delay: 0.3, pan: pan(e.kx) }); }
      if (e.t > 3.5) { e.phase = 'out'; e.t = 0; e.pose = 'idle'; }
    } else if (e.phase === 'out') {
      e.ax -= 30 * wdt;
      if (e.t > 5) return finish(e);
    }
    return true;
  }
  function kaijuDraw(ctx, t) {
    const e = this, b = e.b;
    ctx.globalAlpha = e.phase === 'out' ? Math.max(0, 0.85 - e.t * 0.17) : Math.min(0.85, e.t * 0.5 + (e.phase === 'in' ? 0 : 0.85));
    // giants: drawn at 2x so they read from the plaza
    ctx.save(); ctx.translate(Math.round(e.ax), b); ctx.scale(2, 2); drawApe(ctx, 0, 0, e.pose, t); ctx.restore();
    if (e.phase !== 'out') { ctx.save(); ctx.translate(Math.round(e.cx), Math.round(b + e.cy)); ctx.scale(2, 2); drawCrab(ctx, 0, 0, e.open, e.flip, t); ctx.restore(); }
    ctx.globalAlpha = 1;
    if (e.hit > 0) { const hx = Math.round(e.hitX || e.ax + 48), hy = b - 58; rect(ctx, '#ffffff', hx - 4, hy, 9, 1); rect(ctx, '#ffffff', hx, hy - 4, 1, 9); rect(ctx, '#ffe14a', hx - 1, hy - 1, 3, 3); }
  }
  reg({
    id: 'kaiju', ru: 'БИТВА ГИГАНТОВ', en: 'KAIJU BATTLE', cd: 6, weight: 0.9, fire: kaiju, when: () => !indoor(),
    icon: ['..aaa.......', '..awa.......', '.aaaaa.....', 'aaaaaaaa.c.c', 'a.aaa..a.cc.', '..aaa...ccc.', '..a.a..ccccc', '..a.a..c.c.c', 'mmmmmmmmmmmm', 'mmmmmmmmmmmm'],
    iconPal: { a: '#5f6b86', w: '#c9ced8', c: '#8a6a78', m: '#3c5a4a' },
  });

  // =====================================================================
  // 28. Rubber ducks rain down; people slip on them; a giant one floats down the river
  // =====================================================================
  function drawDuck(ctx, x, y, d, s) {
    const R = mir(ctx, x, y, d);
    if (s > 1) {
      R('#e0b020', -10, -2, 20, 2); R('#ffd23f', -11, -8, 20, 6); R('#ffd23f', -12, -10, 4, 3); R('#ffe680', -8, -8, 10, 1);
      R('#ffd23f', 2, -16, 7, 8); R('#ffe680', 3, -16, 4, 1); R('#111111', 6, -14, 1, 2); R('#f08a24', 9, -12, 4, 2); R('#e0b020', -6, -5, 8, 1);
      return;
    }
    R('#ffd23f', -2, -3, 5, 3); R('#e0b020', -2, -1, 5, 1); R('#ffd23f', 0, -5, 3, 2); R('#f08a24', 3, -4, 1, 1); R('#111111', 1, -5); R('#ffd23f', -3, -4);
  }
  function squeak(x) { tone({ type: 'sine', f0: rnd(1500, 1900), f1: rnd(2200, 2600), dur: 0.07, gain: 0.04, pan: pan(x) }); tone({ type: 'sine', f0: 2300, f1: 1700, dur: 0.06, gain: 0.03, delay: 0.07, pan: pan(x) }); }
  function ducks(x) {
    const L = LL();
    const e = ent('ducks', { persistent: true, cx: clamp(x, 60, L.playW - 60), items: [], n: 0, drop: 0, update: ducksUpdate, draw: ducksDraw });
    if (water()) e.giant = { x: -30, y: L.waterY + 14 };
    e.a = anchor(e);
  }
  function ducksUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    if (e.t < 5 && e.n < 40) {
      e.drop += wdt * 9;
      while (e.drop >= 1) {
        e.drop -= 1; e.n++;
        const f = Math.random() < 0.7 ? rnd(L.laneTop, L.laneBot + 1) : rnd(L.carLaneFar - 2, L.carLaneNear + 1);
        e.items.push({ x: e.cx + rnd(-110, 110), y: -10 - rnd(0, 30), vx: rnd(-10, 10), vy: 0, ph: rnd(0, 6), f, d: Math.random() < 0.5 ? 1 : -1, res: null, b: 0 });
      }
    }
    for (let i = e.items.length - 1; i >= 0; i--) {
      const p = e.items[i];
      if (p.fly) { p.vy += 380 * wdt; p.x += p.vx * wdt; p.y += p.vy * wdt; if (p.y > L.H + 10) e.items.splice(i, 1); continue; }
      if (!p.landed) {
        p.vy = Math.min(220, p.vy + 380 * wdt); p.x += p.vx * wdt; p.y += p.vy * wdt;
        if (p.y >= p.f) { p.y = p.f; if (p.b < 2 && p.vy > 60) { p.vy *= -0.4; p.b++; if (ok('dsq', 60)) squeak(p.x); } else { p.landed = true; p.life = rnd(12, 16); p.float = water() && p.y >= L.waterY; } }
        continue;
      }
      p.life -= wdt;
      if (p.float) { p.x += 6 * wdt; p.bob = Math.sin(e.t * 2 + p.ph) * 0.8; }
      if (p.life <= 0) { e.items.splice(i, 1); continue; }
      // people slip, cars kick them away
      for (const s of AC().students) {
        if (!free(s) || s.state === 'idle' || s.evDuck === p || Math.abs(s.x - p.x) > 2.5 || Math.abs(s.y - p.y) > 3) continue;
        s.evDuck = p; squeak(p.x);
        if (real(s)) { hop(s, 0.5, 3, 12); pop(s.x, s.y - 16, 'КРЯ?', '#ffd23f', 0.8); }
        else { knock(s, s.dir * 40, -60); pop(s.x, s.y - 16, pick(['ОЙ!', 'УУУ!', 'КРЯ!']), '#ffffff', 0.7); p.fly = true; p.vx = -s.dir * 30; p.vy = -80; }
      }
      for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.x - p.x) < 8 && Math.abs(c.y - p.y) < 3 && !p.fly) { p.fly = true; p.vx = (c.dir || 1) * 90; p.vy = -110; squeak(p.x); }
    }
    if (e.t > 1 && !e.said) { e.said = true; const s = pick(studs()); if (s) sayS(s, pick(['УТОЧКИ?!', 'ЭТО К ДОЖДЮ?', 'КРЯ!'])); }
    if (e.giant) {
      const g = e.giant; g.x += 20 * wdt; g.y = L.waterY + 14 + Math.sin(e.t * 1.5) * 1;
      if (!g.said && g.x > 60) { g.said = true; setAnchor(e.a, g.x, g.y - 24); sayAt(e.a, 'КРЯ.', 2); for (const s of studs()) if (Math.random() < 0.4) watch(s, g.x, 5); }
      if (g.said) setAnchor(e.a, g.x, g.y - 24);
      if (g.x > L.playW + 30) e.giant = null;
    }
    return e.t < 5 || e.items.length > 0 || e.giant ? true : finish(e);
  }
  function ducksDraw(ctx, t) {
    const e = this;
    if (e.giant) drawDuck(ctx, e.giant.x, e.giant.y, 1, 2);
    for (const p of e.items) {
      ctx.globalAlpha = p.landed && !p.fly ? Math.min(1, p.life / 1.2) : 1;
      drawDuck(ctx, p.x, p.y + (p.bob || 0), p.d, 1);
    }
    ctx.globalAlpha = 1;
  }
  reg({
    id: 'ducks', ru: 'РЕЗИНОВЫЕ УТОЧКИ', en: 'RUBBER DUCKS', cd: 4, weight: 1, fire: ducks, when: () => !indoor(),
    icon: ['', '....yyy.....', '...yyyyy....', '...yykyyoo..', '...yyyyyoo..', '....yyy.....', '.yy.yyyy....', '.yyyyyyyyy..', '.yyyyyyyyy..', '..dyyyyyyd..', '...dddddd...'],
    iconPal: { y: '#ffd23f', d: '#e0b020', o: '#f08a24' },
  });

  // =====================================================================
  // 29. «ПАРЫ ОТМЕНИЛИ!»: the whole building pours out of the door cheering
  // =====================================================================
  function stampede() {
    const L = LL(), b = L.b;
    const e = ent('stampede', { persistent: true, cx: b.cx, n: 0, spawn: 0, update: stampUpdate });
    e.a = anchor(e); setAnchor(e.a, b.cx, L.gy - 22);
    sayAt(e.a, 'ВНИМАНИЕ! ПАРЫ ОТМЕНИЛИ!', 2.4);
    tone({ type: 'square', f0: 660, dur: 0.15, gain: 0.04 }); tone({ type: 'square', f0: 880, dur: 0.25, gain: 0.04, delay: 0.18 });
  }
  function stampUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    if (e.t > 1.2 && e.n < 30) {
      e.spawn += wdt * 8;
      while (e.spawn >= 1 && e.n < 30) {
        e.spawn -= 1; e.n++;
        if (AC().students.length > 85) continue;
        const s = AC().baseStudent();
        s.state = 'exit'; s.alpha = 0; s.flee = true; s.x = e.cx + rnd(-7, 7); s.y = L.gy + 1; s.dir = Math.random() < 0.5 ? -1 : 1; s.umb = null;
        AC().students.push(s);
        if (Math.random() < 0.3) for (let k = 0; k < 3; k++) bit(s.x, s.y - 10, rnd(-40, 40), rnd(-160, -90), '#f4f4f0', { w: 2, h: 1, g: 0.35, f: U.floorFor(L.gy + 8), life: rnd(2, 3.5) });
      }
    }
    if (e.t > 1.2 && e.t < 6 && ok('cheer', 700)) {
      noise({ type: 'bandpass', f0: rnd(900, 1400), q: 0.7, dur: 0.8, gain: 0.18, a: 0.1, pan: pan(e.cx) });
      pop(e.cx + rnd(-60, 60), L.gy + rnd(-2, 6), pick(['УРА!', 'УРА-А-А!', 'СВОБОДА!', 'ДОМОЙ!', 'В КАФЕ!']), '#ffffff', 1);
    }
    if (e.t > 1.5 && !e.hopped) { e.hopped = true; for (const s of studs()) if (Math.random() < 0.6) hop(s, 2.5, 3, 10); const c = anyCrew(); if (c) setTimeout(() => sayS(c, pick(['А ЗАЧЁТ ПОСТАВЯТ?', 'Я ТАК И ЗНАЛ', 'ПОШЛИ В КАФЕ!']), 2.4), 1500); }
    if (e.t > 7.5 && !e.joke) { e.joke = true; setAnchor(e.a, e.cx, L.gy - 22); sayAt(e.a, 'ШУТКА! ЗАВТРА УЧИМСЯ!', 2.4); }
    if (e.t > 9.6 && !e.no) { e.no = true; const l = studs(s => !s.ch); for (let i = 0; i < 2 && l.length; i++) sayS(l.splice((Math.random() * l.length) | 0, 1)[0], pick(['НЕ-Е-ЕТ!', 'ПОЗДНО, Я УЖЕ ДОМА', 'НЕ СЛЫШУ!']), 2.2); }
    return e.t < 11 || finish(e);
  }
  reg({
    id: 'stampede', ru: 'ПАРЫ ОТМЕНИЛИ!', en: 'CLASSES CANCELLED', cd: 6, weight: 1, fire: stampede, when: () => !indoor(),
    icon: ['bbbbbbbbbbbb', 'bwwbbbbbbwwb', 'bbbbkkkkbbbb', 'bbbbkkkkbbbb', 'bbbbkkkkbbbb', '.....k.k....', '.w.k.....k..', 'kkk.kkk.kkk.', '.k...k...k..', 'k.k.k.k.k.k.'],
    iconPal: { b: '#c9b48e', w: '#f4f4f0' },
  });

  // =====================================================================
  // 30. Marshrutka 55: people cram in, «ЕЩЁ ДВОЕ ВЛЕЗУТ!», one rides on the roof
  // =====================================================================
  function drawMarsh(ctx, v, t) {
    const x = Math.round(v.x), y = Math.round(v.y + v.sag), d = v.dir;
    ctx.save(); ctx.translate(x, y); ctx.rotate(v.tilt || 0); ctx.translate(-x, -y);
    const R = mir(ctx, x, y, d);
    R('#f2c230', -12, -13, 22, 11); R('#f2c230', 10, -9, 4, 7); R('#d8a818', -12, -4, 26, 2);
    R('#1b2a33', 10, -12, 3, 3);
    for (let i = 0; i < 4; i++) R('#1b2a33', -10 + i * 5, -12, 4, 4);
    if (v.pax) for (let i = 0; i < Math.min(8, v.pax); i++) R(['#d6a47c', '#2a1d14', '#c99067'][i % 3], -9 + (i % 4) * 5, -11 + (i > 3 ? 1 : 0), 2, 2);
    R(v.door ? '#1b2a33' : '#e0b020', 4, -12, 4, 9);
    R('#3a3d44', 1, -15, 1, 2); R('#3a3d44', 8, -15, 1, 2); R('#1a1e28', -1, -22, 12, 8); R('#f4f4f0', 0, -21, 10, 6);
    R('#c9ccd2', -12, -2, 26, 1);
    for (const wx of [-8, 9]) { R('#141414', wx - 1, -3, 3, 3); R('#9a9a9a', wx, -2); }
    R('#ffe9a0', 13, -5); R('#d42a2a', -12, -5);
    const sx = d > 0 ? x + 5 : x - 4, tw = F().width('55');
    F().draw(ctx, '55', Math.round(sx - tw / 2), y - 20, '#d42a30');
    ctx.restore();
  }
  function marshrutka(x) {
    const L = LL(), dir = -1;
    const v = { x: L.playW + 24, y: L.carLaneFar, dir, sag: 0, tilt: 0, door: false, pax: 0 };
    const e = ent('marshrutka', { persistent: true, v, stopX: clamp(x, 70, L.playW - 60), phase: 'in', riders: [], want: [], roof: null, update: marshUpdate, draw: marshDraw });
    e.a = anchor(e);
    e.cleanup = () => { for (const s of e.riders) if (s.evB) { s.alpha = 1; s.x = v.x; s.y = s.ly = L.laneBot; give(s, 'walk'); } };
    guard(e);
    S.honk(v.x);
  }
  function marshUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), v = e.v;
    if (wdt <= 0) return true;
    e.t += wdt;
    setAnchor(e.a, v.x, v.y - 24);
    for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.y - v.y) < 4 && c.x > v.x + 10 && c.x < v.x + 60) c.cur = 0;
    const doorX = v.x + v.dir * 6;
    v.sag += (Math.min(3, v.pax * 0.4) - v.sag) * Math.min(1, wdt * 3);
    if (e.phase === 'in') {
      v.x -= 44 * wdt;
      if (v.x <= e.stopX) {
        v.x = e.stopX; e.phase = 'board'; e.t = 0; v.door = true; S.honk(v.x); S.honk(v.x, 1.0);
        sayAt(e.a, pick(['МИНУТКА! ЦЕНТР! САДИМСЯ!', '55-Я! САДИМСЯ!']), 2.2);
        const isl = crew('islam');
        const l = studs(s => Math.abs(s.x - doorX) < 220 && (!real(s) || s === isl)).sort((a, b) => Math.abs(a.x - doorX) - Math.abs(b.x - doorX)).slice(0, 9);
        if (isl && l.indexOf(isl) < 0 && Math.abs(isl.x - doorX) < 300) l.push(isl);
        e.want = l;
        if (isl) setTimeout(() => sayS(isl, 'НАКОНЕЦ-ТО, 55-Я!', 2.2), 900);
      }
    } else if (e.phase === 'board' || e.phase === 'cram') {
      for (let i = e.want.length - 1; i >= 0; i--) {
        const s = e.want[i];
        if (!free(s) && s.state !== 'idle') { e.want.splice(i, 1); continue; }
        if (Math.abs(s.x - doorX) > 2) { s.state = 'flee'; s.sp = 48; s.dir = doorX > s.x ? 1 : -1; s.ly = L.laneBot; }
        else {
          e.want.splice(i, 1);
          if (e.phase === 'cram' && !e.roof) { e.roof = borrow(s, e.riders); pop(s.x, s.y - 16, 'НА КРЫШУ!', '#ffffff', 0.9); }
          else { borrow(s, e.riders); s.alpha = 0; v.pax++; }
          S.thud(v.x, 0.12);
        }
      }
      if (e.phase === 'board' && (e.want.length <= 2 || e.t > 9)) {
        e.phase = 'cram'; e.t = 0; sayAt(e.a, 'ЕЩЁ ДВОЕ ВЛЕЗУТ!', 2.2);
        if (e.want.length < 2) { const more = studs(s => !real(s) && Math.abs(s.x - doorX) < 250 && e.want.indexOf(s) < 0).slice(0, 2 - e.want.length); e.want.push(...more); }
      }
      if (e.phase === 'cram' && (e.want.length === 0 || e.t > 6)) {
        e.phase = 'go'; e.t = 0; v.door = false; for (const s of e.want) if (s.state === 'flee') { s.state = 'walk'; s.goal = 'pass'; } e.want = [];
        sayAt(e.a, 'ПОЕХАЛИ!', 1.4); S.honk(v.x); noise({ type: 'lowpass', f0: 160, f1: 260, dur: 1.5, gain: 0.3 });
      }
    } else if (e.phase === 'go') {
      const sp = Math.min(40, e.t * 14);
      v.x -= sp * wdt; v.tilt = Math.sin(e.t * 5) * 0.05;
      if (Math.random() < wdt * 6) FX().smoke(v.x - v.dir * 13, v.y - 2, 'dark', 1.6, -v.dir * 12, -5, 1.2);
      if (v.x < -40) {
        for (const s of e.riders) { if (!s.evB) continue; s.evB = false; s.alpha = 1; s.x = -20; s.y = s.ly = L.laneBot; s.state = 'walk'; s.goal = 'pass'; s.dir = -1; }
        return finish(e);
      }
    }
    if (e.roof && e.roof.evB) { const s = e.roof; s.x = v.x - v.dir * 6; s.y = v.y + v.sag - 13; s.dir = v.dir; s.alpha = 1; }
    return true;
  }
  function marshDraw(ctx, t) { drawMarsh(ctx, this.v, t); }
  reg({
    id: 'marshrutka', ru: 'МАРШРУТКА 55', en: 'MINIBUS 55', cd: 5, weight: 1.1, fire: marshrutka, when: () => !indoor() && !water(),
    icon: ['...wwwww....', '...wrwrw....', 'yyyyyyyyyyy.', 'ykkykkykkyky', 'ykkykkykkyky', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy', 'dddddddddddd', '.kk.....kk..', '.kk.....kk..'],
    iconPal: { y: '#f2c230', d: '#d8a818', w: '#f4f4f0', r: '#d42a30' },
  });

  // =====================================================================
  // 31. A capybara with a mandarin on its head; ducklings; everybody calms down
  // =====================================================================
  function drawCapy(ctx, c, t) {
    const R = mir(ctx, c.x, c.y, c.dir), sit = c.sit ? 1 : 0, f = c.moving ? ((c.ph * 2) | 0) % 2 : 0;
    if (!sit) { R('#5e442e', -6 + f, -2, 2, 2); R('#5e442e', -3 - f, -2, 2, 2); R('#5e442e', 3 + f, -2, 2, 2); R('#5e442e', 6 - f, -2, 2, 2); }
    R('#8a6a4a', -7, -8 + sit, 15, 6); R('#9a7a56', -6, -9 + sit, 12, 1); R('#7a5a3e', -7, -3 + sit, 15, 1);
    R('#8a6a4a', 6, -11 + sit, 6, 6); R('#9a7a56', 6, -11 + sit, 5, 1); R('#5e442e', 6, -12 + sit, 2, 1);
    R('#1a1a1a', 9, -10 + sit); R('#3a2a1e', 11, -8 + sit, 1, 2);
    R('#f08a24', 7, -14 + sit, 3, 2); R('#f8a848', 7, -14 + sit); R('#3c8a3a', 9, -15 + sit);
    if (c.bird) { R('#3a3d44', -2, -11 + sit, 3, 2); R('#3a3d44', 1, -12 + sit, 1, 1); R('#f0a020', 2, -12 + sit); }
  }
  function capybara(x) {
    const L = LL(), dir = x < L.playW / 2 ? 1 : -1;
    const c = { x: dir > 0 ? -14 : L.playW + 14, y: L.laneTop + 8, dir, ph: 0, moving: true, sit: false, bird: false };
    const kids = []; for (let i = 0; i < 3; i++) kids.push({ x: c.x - dir * (10 + i * 5), y: c.y + (i % 2), ph: rnd(0, 6) });
    const e = ent('capybara', { persistent: true, c, kids, tx: dir > 0 ? clamp(x, 50, 130) : clamp(x, L.playW - 130, L.playW - 50), phase: 'in', chord: 0, update: capyUpdate, draw: capyDraw });
    e.a = anchor(e);
  }
  const LOFI = [[60, 64, 67, 71], [57, 60, 64, 67], [62, 65, 69, 72], [55, 59, 62, 65]];
  function capyUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts(), c = e.c;
    if (wdt <= 0) return true;
    e.t += wdt; c.ph += wdt * 4;
    setAnchor(e.a, c.x + c.dir * 4, c.y - 16);
    e.chord -= wdt;
    if (e.chord <= 0) {
      e.chord = 2.4; const ch = LOFI[(e.ci = ((e.ci || 0) + 1) % 4)];
      ch.forEach((n, i) => tone({ type: 'triangle', f0: NOTE(n), dur: 2.2, gain: 0.014, a: 0.2, delay: i * 0.05, pan: pan(c.x) }));
      noise({ type: 'lowpass', f0: 400, dur: 0.06, gain: 0.08 }); noise({ type: 'highpass', f0: 5000, dur: 0.03, gain: 0.03, delay: 1.2 });
    }
    if (e.phase === 'in') {
      c.x += c.dir * 14 * wdt; c.moving = true;
      if ((c.x - e.tx) * c.dir >= 0) {
        e.phase = 'sit'; e.t = 0; c.sit = true; c.moving = false; sayAt(e.a, 'ОК, Я ПУЛ АП', 2.4);
        for (const s of AC().students) if (Math.abs(s.x - c.x) < 120 && (free(s) || s.state === 'flee')) { s.state = 'idle'; s.idleLeft = rnd(6, 9); s.dir = s.x < c.x ? 1 : -1; if (Math.random() < 0.5) hop(s, 3, 1, 4); }
        const cr = anyCrew(); if (cr) setTimeout(() => sayS(cr, pick(['КАКОЙ СПОКОЙНЫЙ...', 'ВОТ У КОГО НЕТ СЕССИИ', 'ХОЧУ ТАК ЖЕ']), 2.6), 2600);
      }
    } else if (e.phase === 'sit') {
      if (e.t > 2 && !c.bird) { c.bird = true; tone({ type: 'sine', f0: 2600, f1: 3200, dur: 0.08, gain: 0.03 }); }
      if (e.t > 9) { e.phase = 'out'; e.t = 0; c.sit = false; c.bird = false; c.dir = c.x < L.playW / 2 ? -1 : 1; }
    } else if (e.phase === 'out') {
      c.x += c.dir * 14 * wdt; c.moving = true;
      if (c.x < -30 || c.x > L.playW + 30) return finish(e);
    }
    let lx = c.x - c.dir * 9, ly = c.y;
    for (const k of e.kids) {
      k.ph += wdt * 8;
      const tx = c.sit ? c.x + (e.kids.indexOf(k) - 1) * 4 : lx, ty = c.sit ? c.y + 3 : ly;
      k.x += (tx - k.x) * Math.min(1, wdt * 3); k.y += (ty - k.y) * Math.min(1, wdt * 3);
      lx = k.x - c.dir * 5; ly = k.y;
    }
    if (Math.random() < wdt * 0.6 && ok('peep', 600)) tone({ type: 'sine', f0: 3000, f1: 3600, dur: 0.05, gain: 0.02, pan: pan(c.x) });
    return true;
  }
  function capyDraw(ctx, t) {
    const e = this;
    for (const k of e.kids) { const x = Math.round(k.x), y = Math.round(k.y) - (((k.ph * 2) | 0) % 2); rect(ctx, '#ffd23f', x - 1, y - 2, 3, 2); rect(ctx, '#ffd23f', x + (e.c.dir > 0 ? 1 : -1), y - 3, 1, 1); rect(ctx, '#f08a24', x + (e.c.dir > 0 ? 2 : -2), y - 3, 1, 1); }
    drawCapy(ctx, e.c, t);
  }
  reg({
    id: 'capybara', ru: 'КАПИБАРА', en: 'CAPYBARA', cd: 5, weight: 1, fire: capybara, when: () => !indoor(),
    icon: ['........oo..', '........og..', '.......bbbb.', '.bbbbbbbbkb.', 'bbbbbbbbbbbd', 'bbbbbbbbbb..', 'bbbbbbbbbb..', '.dd.d..d.dd.', '............', '..y..y..y...'],
    iconPal: { b: '#8a6a4a', d: '#5e442e', o: '#f08a24', g: '#3c8a3a', y: '#ffd23f' },
  });

  // =====================================================================
  // 32. A glitch in the matrix: inverted flickers, torn lines, green code, the same black cat twice
  // =====================================================================
  function drawCat(ctx, x, y, d, ph) {
    const R = mir(ctx, x, y, d), f = ((ph * 2) | 0) % 2;
    R('#111111', -3, -4, 7, 3); R('#111111', 3, -6, 3, 3); R('#111111', 3, -7); R('#111111', 5, -7); R('#ffe14a', 4, -5); R('#ffe14a', 5, -5);
    R('#111111', -4, -7, 1, 4); R('#111111', -5, -8, 1, 2);
    R('#111111', -2 + f, -1, 1, 1); R('#111111', 2 - f, -1, 1, 1);
  }
  function glitch() {
    const L = LL();
    const cols = []; for (let i = 0; i < 80; i++) cols.push({ x: Math.round(rnd(0, L.playW) / 6) * 6, y: rnd(-160, 0), v: rnd(50, 130), s: Math.random() });
    const e = ent('glitch', { persistent: true, cols, rain: 0, cat: null, inv: 0, ts0: null, update: glitchUpdate, drawE: glitchDraw, draw: glitchCat });
    e.a = anchor(e);
    e.cleanup = () => {
      const P = post(); if (e.invOn) P.invert = 0;
      if (e.slowOn && GW.timeScale === 0.15) GW.timeScale = e.ts0 === null || e.ts0 === undefined ? 1 : e.ts0;
    };
    guard(e);
    noise({ type: 'highpass', f0: 3000, dur: 0.2, gain: 0.15 }); tone({ type: 'square', f0: 60, dur: 0.15, gain: 0.08 });
  }
  function glitchUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;   // real time: the glitch plays its own clock
    const t = e.t, P = post();
    const blip = (a, b) => t > a && t < b;
    const inv = blip(0.2, 0.28) || blip(0.6, 0.66) || blip(2.1, 2.16) || blip(10.6, 10.75) || blip(11, 11.05);
    if (inv && !e.invOn) { e.invOn = true; P.invert = 1; noise({ type: 'highpass', f0: 4000, dur: 0.06, gain: 0.12 }); tone({ type: 'square', f0: rnd(80, 300), dur: 0.06, gain: 0.05 }); }
    else if (!inv && e.invOn) { e.invOn = false; P.invert = 0; }
    e.tear = (blip(0.3, 1.1) || blip(2, 2.6) || blip(10.4, 11.2)) ? 1 : 0;
    e.rain = t < 1.4 ? 0 : t < 2.4 ? (t - 1.4) : t < 6.5 ? 1 : Math.max(0, 1 - (t - 6.5) / 1.5);
    for (const c of e.cols) { c.y += c.v * dt; if (c.y > L.gy + 40) { c.y = rnd(-60, -10); c.x = Math.round(rnd(0, L.playW) / 6) * 6; } }
    if (e.rain > 0 && ok('gdata', 140)) tone({ type: 'square', f0: rnd(1800, 3200), dur: 0.02, gain: 0.012 });
    // the same black cat crosses twice
    const catRun = (t0) => { const k = (t - t0) / 3.2; return k >= 0 && k <= 1 ? k : null; };
    const k1 = catRun(3.2), k2 = catRun(6.8);
    const k = k1 !== null ? k1 : k2;
    e.cat = k === null ? null : { x: lerp(-10, L.playW + 10, k), y: L.laneBot - 2, ph: t * 5 };
    if (k2 !== null && !e.deja) {
      e.deja = true;
      const s = near(e.cat.x + 60, null, 300, s => !s.ch) || pick(studs()); if (s) setTimeout(() => sayS(s, 'ДЕЖАВЮ...', 2.4), 900);
      const isl = crew('islam'); if (isl) setTimeout(() => sayS(isl, 'Я ВИЖУ КОД', 2.4), 2600);
      tone({ type: 'sine', f0: 220, f1: 110, dur: 0.6, gain: 0.05 });
    }
    // bullet time for a moment
    if (t > 8.6 && t < 9.8 && !e.slowOn && !e.slowDone) { e.slowOn = true; e.ts0 = GW.timeScale; GW.timeScale = 0.15; noise({ type: 'bandpass', f0: 1200, f1: 200, q: 1, dur: 1.2, gain: 0.2 }); for (const s of studs(s => !real(s))) if (Math.random() < 0.3) knock(s, 0, -60); }
    if (t >= 9.8 && e.slowOn) { e.slowOn = false; e.slowDone = true; if (GW.timeScale === 0.15) GW.timeScale = e.ts0 === null || e.ts0 === undefined ? 1 : e.ts0; tone({ type: 'sine', f0: 200, f1: 800, dur: 0.3, gain: 0.05 }); }
    if (t > 1 && !e.said) { e.said = true; const s = pick(studs()); if (s) sayS(s, pick(['ЧТО С ГЛАЗАМИ?', 'ЭТО БАГ?', 'ПЕРЕЗАГРУЗИТЕ МИР']), 2.4); }
    return t < 11.6 || finish(e);
  }
  function glitchCat(ctx) { const c = this.cat; if (c) drawCat(ctx, c.x, c.y, 1, c.ph); }
  function glitchDraw(ctx, t) {
    const e = this, L = LL();
    if (e.tear) {
      const cv = ctx.canvas, sc = cv.width / L.W;
      for (let i = 0; i < 5; i++) {
        const y = Math.floor(rnd(0, L.H - 8)), h = Math.floor(rnd(2, 8)), dx = Math.round(rnd(-14, 14));
        try { ctx.drawImage(cv, 0, y * sc, cv.width, h * sc, dx, y, L.W, h); } catch (err) { }
      }
      ctx.globalAlpha = 0.25; ctx.fillStyle = pick(['#ff00ff', '#00ffff', '#00ff66']); ctx.fillRect(0, Math.floor(rnd(0, L.H)), L.W, Math.floor(rnd(1, 4))); ctx.globalAlpha = 1;
    }
    if (e.rain > 0) {
      for (const c of e.cols) {
        for (let k = 0; k < 8; k++) {
          ctx.globalAlpha = e.rain * (k === 0 ? 1 : 0.7 - k * 0.08);
          F().draw(ctx, ((c.x * 7 + k * 3 + ((t * 8) | 0)) % 3) ? '1' : '0', c.x, Math.round(c.y) - k * 6, k === 0 ? '#d8ffd8' : '#3aff6a');
        }
      }
      ctx.globalAlpha = 1;
    }
  }
  reg({
    id: 'glitch', ru: 'ГЛЮК МАТРИЦЫ', en: 'MATRIX GLITCH', cd: 6, weight: 0.9, fire: glitch,
    icon: ['g.1..g...1..', 'g.g..1.g.g..', '1.g..g.g.g.1', 'g.0..g.1.0.g', 'g.g..0.g.g.g', '0.g..g.g.g.g', 'g.1kkkkkk1.g', 'g.gkyykyk..g', 'g.0kkkkkk..1', 'g.g.k..k...g'],
    iconPal: { g: '#3aff6a', 1: '#d8ffd8', 0: '#3aff6a', y: '#ffe14a' },
  });

  // =====================================================================
  // 33. Fireworks over the city: spheres, rings, gold willows, a heart, crackle
  // =====================================================================
  const FW_COLS = [['#ff4a6a', '#ffd0d8'], ['#4ad0ff', '#d0f4ff'], ['#ffd23f', '#fff6c0'], ['#9fe870', '#e8ffd8'], ['#c07aff', '#f0d8ff'], ['#ff9a3a', '#ffe0c0']];
  function fireworks(x) {
    const L = LL();
    const e = ent('fireworks', { persistent: true, cx: clamp(x, 60, L.playW - 60), shells: [], sp: [], next: 0.3, n: 0, update: fwUpdate, drawE: fwDraw });
    e.a = anchor(e);
  }
  function fwBurst(e, x, y, kind, col) {
    S.thud(x, 0.4); noise({ type: 'lowpass', f0: 600, f1: 100, dur: 0.6, gain: 0.3, pan: pan(x) });
    FX().light(x, y, 50, [255, 230, 200], 0.45, 0.35); FX().ring(x, y, 8, 50, col[1]);
    const N = kind === 'heart' ? 56 : 70;
    for (let i = 0; i < N; i++) {
      const a = i / N * TAU;
      let vx, vy, life = rnd(1.1, 1.7), c = Math.random() < 0.25 ? col[1] : col[0], g = 28;
      if (kind === 'ring') { vx = Math.cos(a) * 75; vy = Math.sin(a) * 75; }
      else if (kind === 'heart') { const hx = 16 * Math.pow(Math.sin(a), 3), hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)); vx = hx * 4.2; vy = hy * 4.2; g = 10; c = Math.random() < 0.3 ? '#ffd0d8' : '#ff5a8a'; }
      else if (kind === 'willow') { const sp = rnd(30, 70); vx = Math.cos(a) * sp; vy = Math.sin(a) * sp - 10; life = rnd(2, 2.8); g = 22; c = Math.random() < 0.5 ? '#ffd23f' : '#fff0a0'; }
      else { const sp = rnd(35, 95); vx = Math.cos(a) * sp; vy = Math.sin(a) * sp; }
      e.sp.push({ x, y, vx, vy, life, max: life, c, g, tw: kind === 'crackle' });
    }
    if (kind === 'crackle' || Math.random() < 0.3) for (let k = 0; k < 8; k++) noise({ type: 'highpass', f0: 4000, dur: 0.03, gain: 0.08, delay: 0.5 + k * rnd(0.04, 0.1), pan: pan(x) });
  }
  function fwUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.next -= wdt;
    if (e.next <= 0 && e.n < 14) {
      const fin = e.n >= 10;
      e.next = fin ? 0.15 : rnd(0.5, 1.1); e.n++;
      const x = clamp(e.cx + rnd(-140, 140), 20, L.playW - 20);
      e.shells.push({ x, y: L.gy - 2, vx: rnd(-10, 10), vy: -rnd(150, 190), ty: rnd(22, 70), kind: e.n === 7 ? 'heart' : pick(['sphere', 'sphere', 'ring', 'willow', 'crackle']), col: pick(FW_COLS) });
      tone({ type: 'sine', f0: 500, f1: 1500, dur: 0.6, gain: 0.025, pan: pan(x) });
    }
    for (let i = e.shells.length - 1; i >= 0; i--) {
      const s = e.shells[i];
      s.vy += 60 * wdt; s.x += s.vx * wdt; s.y += s.vy * wdt;
      if (Math.random() < 0.8) e.sp.push({ x: s.x, y: s.y + 1, vx: rnd(-6, 6), vy: rnd(5, 15), life: 0.4, max: 0.4, c: '#ffd8a0', g: 20 });
      if (s.y <= s.ty || s.vy > -20) { fwBurst(e, s.x, s.y, s.kind, s.col); e.shells.splice(i, 1); }
    }
    for (let i = e.sp.length - 1; i >= 0; i--) { const p = e.sp[i]; p.life -= wdt; if (p.life <= 0) { e.sp.splice(i, 1); continue; } p.px = p.x; p.py = p.y; const dr = Math.max(0, 1 - 1.6 * wdt); p.vx *= dr; p.vy = p.vy * dr + p.g * wdt; p.x += p.vx * wdt; p.y += p.vy * wdt; }
    if (e.t > 0.6 && !e.watch) {
      e.watch = true;
      for (const s of studs()) { if (Math.random() < 0.5) watch(s, e.cx, rnd(6, 10)); else if (Math.random() < 0.5) hop(s, 6, 2, 8); }
      const c = anyCrew(); if (c) setTimeout(() => sayS(c, pick(['С НАСТУПАЮЩИМ!', 'ГРОЗНЫЙ, Я ТЕБЯ ЛЮБЛЮ!', 'КРАСИВО...']), 2.6), 2500);
    }
    if (Math.random() < wdt * 0.6) { const s = pick(studs()); if (s) pop(s.x, s.y - 16, pick(['УХ ТЫ!', 'ВАУ!', 'УРА!']), '#ffffff', 0.8); }
    return !(e.n >= 14 && e.shells.length === 0 && e.sp.length === 0) || finish(e);
  }
  function fwDraw(ctx) {
    for (const s of this.shells) rect(ctx, '#fff0c0', s.x, s.y - 1, 1, 2);
    for (const p of this.sp) {
      const k = p.life / p.max;
      if (p.tw && k < 0.5 && Math.random() < 0.5) continue;
      ctx.globalAlpha = Math.min(1, k * 1.6); ctx.fillStyle = k < 0.25 ? '#ff9a3a' : p.c;
      const sz = k > 0.6 ? 2 : 1;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), sz, sz);
      if (k > 0.3) { ctx.globalAlpha *= 0.5; ctx.fillRect(Math.round(p.x - p.vx * 0.05), Math.round(p.y - p.vy * 0.05), 1, 1); ctx.globalAlpha *= 0.6; ctx.fillRect(Math.round(p.x - p.vx * 0.1), Math.round(p.y - p.vy * 0.1), 1, 1); }
    }
    ctx.globalAlpha = 1;
  }
  reg({
    id: 'fireworks', ru: 'САЛЮТ', en: 'FIREWORKS', cd: 5, weight: 1.1, fire: fireworks,
    icon: ['..r...y.r...', '...r.y.r....', 'yy..rrr..yy.', '...rr.rr....', '..r.r.r.r...', '...rr.rr..b.', 'b...rrr..b.b', '.b..y..y..b.', 'b.b.......b.', '.b....w.....', '......w.....', '......w.....'],
    iconPal: { r: '#ff4a6a', y: '#ffd23f', b: '#4ad0ff', w: '#fff0c0' },
  });

  // %%EVENTS%%

  for (const d of DEFS) { try { EV.register(d); } catch (err) { console.error('event ' + d.id, err); } }
})();
