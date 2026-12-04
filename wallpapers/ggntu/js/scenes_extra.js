'use strict';
// Extra locations and interiors, with Goat-Simulator-style scene objects.
//   sea           Грозненское море: lake promenade, stone observation tower, lakeside pavilion,
//                 a big ferris wheel (blast it or its legs: it breaks loose and rolls away, crushing
//                 everything) and the floating light-music fountain (blast it: a geyser).
//   arena         Ахмат-Арена: the main stand under the white membrane roof, the pitch, a 3-a-side
//                 match with a real ball (players and passers-by kick it, blasts launch it, goals count).
//   flowers       Цветочный парк: red flower ring arches, topiary animals, palms, the orangery,
//                 swings (people ride, get flung), a trampoline, a soda machine that spits cans.
//   ggntu_hall    the main hall of ГГНТУ (indoor): white arches, galleries, «НЕСТОЛОВАЯ», LED screen.
//   shaiba_studio a 16th-floor studio in «Шайба» (indoor): two guys on the sofa bed play on the TV.
// Doors: GW.doors (current scene) + GW.enterDoor(x, y). Double-click a door, click its blinking tag,
// or press E near it. ГГНТУ entrance -> hall, «Шайба» lobby -> studio, exits lead back out.
// Loaded right after scenes.js: GW.fx / GW.actors / GW.weapons do not exist yet, so every hook is
// installed lazily (scene setup / onSceneReady). Nobody dies: people only fly and get up.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util;
  const { rgba32, hex32, mk, rnd, clamp, lerp, hash2, mix32, painter } = U;
  const SC = GW.scenes, KIT = GW.sceneKit;
  const HC = {};
  const hx = h => HC[h] || (HC[h] = hex32(h));
  const en = () => !!(GW.ui && GW.ui.lang === 'en');
  const TS = () => Math.max(0, GW.timeScale === undefined ? 1 : GW.timeScale);
  const pan = x => (GW.sfx && GW.sfx.panOf ? GW.sfx.panOf(x) : 0);
  const tone = o => { if (GW.sfx && GW.sfx.tone) GW.sfx.tone(o); };
  const noise = o => { if (GW.sfx && GW.sfx.noise) GW.sfx.noise(o); };
  const sayAt = (o, ru, e, d) => { if (GW.chars && GW.chars.sayAt) GW.chars.sayAt(o, en() ? e : ru, d || 2.2); };
  const dark = () => (GW.world && GW.world.tod ? GW.world.tod.dark : 0);
  const realT = () => GW.realT || performance.now() / 1000;
  const TAU = Math.PI * 2;

  // ---------- pixel pen over a painter (layers, ground, sprites) ----------
  const fake = { o: null, l: 0, _c: 0, set fillStyle(v) { this._c = hx(v); }, fillRect(x, y, w, h) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { this.o.set(i, j, this._c); if (this.l) this.o.lit(i, j, this.l === 1 ? this._c : this.l); } } };
  function pen(W, H, pb, pl) {
    const P = pb.p, Lp = pl ? pl.p : null;
    const o = {
      W, H,
      set(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) P[y * W + x] = c; },
      lit(x, y, c) { x |= 0; y |= 0; if (Lp && x >= 0 && y >= 0 && x < W && y < H) Lp[y * W + x] = c; },
      get(x, y) { x |= 0; y |= 0; return x >= 0 && y >= 0 && x < W && y < H ? P[y * W + x] : 0; },
      rect(x, y, w, h, c, l) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { o.set(i, j, c); if (l) o.lit(i, j, l); } },
      ell(cx, cy, rx, ry, c, l) {
        for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) if ((i * i) / (rx * rx + 0.3) + (j * j) / (ry * ry + 0.3) <= 1) { o.set(cx + i, cy + j, c); if (l) o.lit(cx + i, cy + j, l); }
      },
      line(x0, y0, x1, y1, c, th, l) {
        th = th || 1;
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
        for (let k = 0; k <= n; k++) {
          const x = Math.round(x0 + (x1 - x0) * k / n), y = Math.round(y0 + (y1 - y0) * k / n);
          for (let a = 0; a < th; a++) for (let b = 0; b < th; b++) { o.set(x + a, y + b, c); if (l) o.lit(x + a, y + b, l); }
        }
      },
      // litCol: true = light with the same colour, '#hex' = that light colour
      text(str, x, y, col, litCol) { fake.o = o; fake.l = litCol === true ? 1 : litCol ? hx(litCol) : 0; GW.font.draw(fake, str, x, y, col); fake.o = null; },
      // big letters made of blocks (seat lettering, signs)
      textS(str, x, y, s, c, l) {
        const tmp = { _x: 0, set fillStyle(v) { }, fillRect(px, py) { o.rect(x + (px - 1000) * s, y + (py - 1000) * s, s, s, c, l); } };
        GW.font.draw(tmp, str, 1000, 1000, '#fff');
      },
    };
    return o;
  }
  const penL = (L, pb, pl) => pen(L.W, L.H, pb, pl);
  function canvasFrom(w, h, fn) {
    const p = painter(w, h);
    fn(pen(w, h, p, null));
    const c = mk(w, h); c.x.putImageData(p.img, 0, 0);
    return c.c;
  }
  function spr(rows, pal) {
    const h = rows.length; let w = 0;
    for (const r of rows) w = Math.max(w, r.length);
    return canvasFrom(w, h, o => { for (let y = 0; y < h; y++) for (let x = 0; x < rows[y].length; x++) { const v = pal[rows[y][x]]; if (v) o.set(x, y, hx(v)); } });
  }
  // a soft round light, drawn with 'lighter'
  function glowCan(w, h, rgb, a) {
    const c = mk(w, h);
    const g = c.x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.45, `rgba(${rgb},${a * 0.35})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.x.save(); c.x.translate(w / 2, h / 2); c.x.scale(1, h / Math.max(w, h) * (w > h ? 1 : 1)); c.x.translate(-w / 2, -h / 2);
    c.x.fillStyle = g; c.x.fillRect(0, 0, w, h); c.x.restore();
    return c.c;
  }
  const fillOf = {};
  const rgbaS = (r, g, b, a) => { const k = r * 1e6 + g * 1e3 + b + a; return fillOf[k] || (fillOf[k] = `rgba(${r},${g},${b},${a})`); };

  // ======================= hooks: blasts, under-actor drawing =======================
  // Scene objects get e.onBlast(x, y, r, power, core): r/power as actors.blast, core = crater
  // radius (0 for bullets). e.drawU(ctx, t) draws on the dynamic layer before the people.
  const X = GW.sceneExtra = {};
  let hooked = false, inEx = 0, quiet = 0;
  const entsArr = () => (GW.weapons ? GW.weapons.ents : null);
  function emit(x, y, r, power, core) {
    const E = entsArr(); if (!E) return;
    for (let i = 0; i < E.length; i++) { const e = E[i]; if (e && e.onBlast) { try { e.onBlast(x, y, r, power, core); } catch (err) { console.error('scene object', err); } } }
  }
  X.emit = emit;
  function quietly(fn) { quiet++; try { fn(); } finally { quiet--; } }
  function hookOnce() {
    if (hooked || !GW.fx || !GW.actors || !GW.weapons) return;
    hooked = true;
    const fx = GW.fx, A = GW.actors;
    const oEx = fx.explode;
    fx.explode = function (x, y, r) {
      inEx++;
      try { return oEx.apply(this, arguments); } finally { inEx--; if (!quiet) emit(x, y, r * 3.3 + 6, 110 + r * 15, r); }
    };
    const oBl = A.blast;
    A.blast = function (x, y, r, power, o) {
      const res = oBl.apply(this, arguments);
      if (!inEx && !quiet) emit(x, y, r, power, o && o.soft ? 0 : r * 0.3);
      return res;
    };
    const oDraw = A.draw;
    A.draw = function (ctx, t) {
      const E = entsArr();
      if (E) for (let i = 0; i < E.length; i++) { const e = E[i]; if (e && e.drawU) { try { e.drawU(ctx, t); } catch (err) { e.drawU = null; console.error(err); } } }
      return oDraw.apply(this, arguments);
    };
  }
  X.hook = hookOnce;
  function ent(o) { o.persistent = true; if (!o.k) o.k = 'sceneobj'; return GW.weapons.util.add(o); }
  // people within reach of (x, y): launch them cartoon-style (never hurt)
  function fling(x, y, rx, ry, vx, vy) {
    const S = GW.actors.students;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.state === 'fly' || s.state === 'enter' || s.state === 'inhole' || s.state === 'carried') continue;
      if (Math.abs(s.x - x) > rx || Math.abs(s.y - y) > ry) continue;
      GW.actors.launch(s, vx + rnd(-30, 30), vy * rnd(0.8, 1.15), rnd(-10, 10));
    }
  }
  function stripProps(keep) { const P = GW.actors.props; for (let i = P.length - 1; i >= 0; i--) if (!keep || !keep(P[i])) P.splice(i, 1); }

  // ======================= doors =======================
  // GW.doors: doors of the current scene { x0, x1, y0, y1, to, parent?, exit? }.
  // GW.doors.defs[sceneId] = L => [doors] (other files may add their own).
  const doors = GW.doors = [];
  const DOORS = doors.defs = {};
  let hint = null;
  doors.at = function (x, y, pad) {
    pad = pad || 0;
    for (let i = 0; i < doors.length; i++) { const d = doors[i]; if (x >= d.x0 - pad && x <= d.x1 + pad && y >= d.y0 - pad && y <= d.y1 + pad) return d; }
    return null;
  };
  function targetOf(d) {
    if (d.to !== 'back') return d.to;
    const p = GW.prevScene, cur = GW.world && GW.world.scene ? GW.world.scene.id : null;
    if (p && p !== cur && GW.scenes[p] && !GW.scenes[p].indoor) return p;
    return d.parent;
  }
  function go(d, who) {
    const id = targetOf(d);
    if (!id || !GW.scenes[id] || !GW.setScene) return false;
    GW.doorTraveler = who || null;
    tone({ type: 'triangle', f0: 523, f1: 659, dur: 0.14, gain: 0.06 });
    tone({ type: 'triangle', f0: 784, f1: 1046, dur: 0.2, gain: 0.05, delay: 0.12 });
    // switch between frames, not in the middle of an update
    setTimeout(() => { GW.setScene(id); if (GW.fx && GW.fx.flash) GW.fx.flash(0.85, '#07080c'); }, 0);
    return true;
  }
  GW.enterDoor = function (x, y, who) {
    if (!GW.world || !GW.world.L) return false;
    const d = doors.at(x, y, who ? 5 : 1);
    return d ? go(d, who) : false;
  };
  function toWorld(e) {
    const v = document.getElementById('view');
    if (!v || !GW.debug) return null;
    const r = v.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return [(e.clientX - r.left) / r.width * GW.debug.W, (e.clientY - r.top) / r.height * GW.debug.H];
  }
  window.addEventListener('dblclick', e => { const p = toWorld(e); if (p) GW.enterDoor(p[0], p[1]); });
  // a click on the blinking tag enters too (registered before main.js, so the weapon does not fire)
  window.addEventListener('pointerdown', e => {
    if ((e.button !== undefined && e.button !== 0) || !hint || !hint.vis) return;
    const p = toWorld(e); if (!p) return;
    if (p[0] >= hint.bx - 2 && p[0] <= hint.bx + hint.bw + 2 && p[1] >= hint.by - 2 && p[1] <= hint.by + hint.bh + 2) {
      e.stopImmediatePropagation(); e.preventDefault();
      go(hint.vis, null);
    }
  });
  window.addEventListener('keydown', e => {
    if (e.code !== 'KeyE' || e.repeat) return;
    if (GW.units && GW.units.active) return; // units.js handles E for the driven unit
    if (hint && hint.vis) go(hint.vis, null);
  });
  const tagCache = {};
  function tagCan(text) {
    if (tagCache[text]) return tagCache[text];
    const tw = GW.font.width(text), w = tw + 6, h = 12;
    return (tagCache[text] = canvasFrom(w, h, o => {
      o.rect(0, 0, w, 9, hx('#f4f1e6'));
      o.rect(1, 1, w - 2, 7, hx('#1d2a44'));
      o.text(text, 3, 2, '#ffe14a');
      const m = (w / 2) | 0;
      o.rect(m - 2, 9, 5, 1, hx('#f4f1e6')); o.rect(m - 1, 10, 3, 1, hx('#f4f1e6')); o.set(m, 11, hx('#f4f1e6'));
    }));
  }
  function addDoorHint() {
    return ent({
      k: 'doorhint', x: 0, y: 0, vis: null, bx: 0, by: 0, bw: 0, bh: 0, key: false,
      update() {
        const Wp = GW.weapons;
        let d = null; this.key = false;
        if (Wp.mx || Wp.my) d = doors.at(Wp.mx, Wp.my, 16);
        const u = GW.units && GW.units.active;
        if (!d && u && !u.dead && typeof u.x === 'number') { d = doors.at(u.x, u.y, 5); this.key = !!d; }
        this.vis = d;
        return true;
      },
      drawE(ctx, t) {
        const d = this.vis; if (!d) return;
        const txt = (this.key ? 'E: ' : '') + (d.exit ? (en() ? 'EXIT' : 'ВЫЙТИ') : (en() ? 'ENTER' : 'ВОЙТИ'));
        const c = tagCan(txt);
        const bob = Math.round(Math.sin(t * 5) * 1);
        this.bw = c.width; this.bh = c.height;
        this.bx = Math.round((d.x0 + d.x1) / 2 - c.width / 2); this.by = Math.round(d.y0 - 15 + bob);
        ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(t * 4));
        ctx.drawImage(c, this.bx, this.by);
        ctx.globalAlpha = 1;
      },
    });
  }
  DOORS.ggntu = L => [{ x0: L.b.doorX0, x1: L.b.doorX1, y0: L.gy - 15, y1: L.gy + 20, to: 'ggntu_hall' }];
  DOORS.shaiba = L => [{ x0: L.b.doorX0, x1: L.b.doorX1, y0: L.gy - 10, y1: L.gy + 20, to: 'shaiba_studio' }];
  DOORS.ggntu_hall = L => [{ x0: L.b.exitX0, x1: L.b.exitX1, y0: L.gy - 26, y1: L.gy + 20, to: 'back', parent: 'ggntu', exit: true }];
  DOORS.shaiba_studio = L => [{ x0: L.b.exitX0, x1: L.b.exitX1, y0: L.gy - 70, y1: L.gy + 20, to: 'back', parent: 'shaiba', exit: true }];

  function onReady(scene) {
    hookOnce();
    doors.length = 0; hint = null;
    const f = scene && DOORS[scene.id];
    if (f) { const arr = f(GW.world.L, scene) || []; for (const d of arr) doors.push(d); }
    if (doors.length) hint = addDoorHint();
  }
  (GW.onSceneReady || (GW.onSceneReady = [])).push(onReady);
  // in case the list was replaced after this file loaded
  window.addEventListener('load', () => {
    if (!GW.onSceneReady) GW.onSceneReady = [];
    if (GW.onSceneReady.indexOf(onReady) < 0) { GW.onSceneReady.push(onReady); if (GW.world && GW.world.scene) { try { onReady(GW.world.scene); } catch (e) { console.error(e); } } }
  });

  // shared static pieces
  function parkTrees(o, L, seed, hMul) {
    // dendropark canopy along the horizon, with a few tall poplars
    const gy = L.gy;
    const g1 = hx('#3d6b3a'), g2 = hx('#335d32'), g3 = hx('#4c7c45'), g4 = hx('#2b4f2b');
    for (let x = 0; x < L.W; x++) {
      const h = Math.round((9 + 4 * Math.sin(x * 0.09 + seed) + 3 * Math.sin(x * 0.23 + seed * 2) + hash2(x, seed) * 2) * (hMul || 1));
      for (let y = gy - h; y < gy; y++) { const k = hash2(x, y + seed); o.set(x, y, k < 0.18 ? g3 : k > 0.85 ? g4 : (y - (gy - h) < 2 ? g3 : g2)); }
    }
    for (let x = 6; x < L.W; x += 23 + ((hash2(x, seed + 5) * 20) | 0)) {
      const h = 22 + ((hash2(x, seed + 9) * 14) | 0);
      for (let y = gy - h; y < gy - 8; y++) { const w = Math.round(2.5 * Math.sin(Math.PI * (y - (gy - h)) / h) + 0.6); for (let i = -w; i <= w; i++) o.set(x + i, y, hash2(x + i, y) < 0.2 ? g1 : g4); }
    }
  }
  function lamps(o, L, step, y0) {
    for (let x = 18; x < L.W; x += step) { o.lit(x, y0, hx('#ffd98a')); o.lit(x + 1, y0, hx('#ffe9b5')); }
  }

  // @@SCENES@@
})();
