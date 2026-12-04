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
      if (d < r) { const f = power * (1 - d / r) * rnd(0.8, 1.2); if (f < 25) runFrom(s, x); else knock(s, dx / d * f, -f * rnd(0.5, 0.8) - 20); }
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
      c.y += 14 * wdt; c.x += Math.sin(e.t * 1.6) * 6 * wdt; c.ang = Math.sin(e.t * 1.6) * 0.15;
      if (c.y >= L.laneBot - 1) { c.y = L.laneBot - 1; c.chute = false; c.ang = 0; e.phase = 'land'; e.t = 0; S.moo(c.x); sayAt(e.ca, 'МУУ.', 1.4); }
    } else if (e.phase === 'land') {
      if (e.t > 1.5) { c.walk = true; c.x += c.dir * 14 * wdt; }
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

  // %%EVENTS%%

  for (const d of DEFS) { try { EV.register(d); } catch (err) { console.error('event ' + d.id, err); } }
})();
