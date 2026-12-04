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

  // ======================= ГРОЗНЕНСКОЕ МОРЕ =======================
  // After photos of the lake park: the promenade and granite steps down to the water, the tall
  // stone observation tower in the Vainakh style (stepped pyramid roof, glazed viewing deck),
  // a glass lakeside pavilion with the name on its roof, the new quarter behind, the London-Eye
  // style wheel (white truss rim, A-frame legs, round capsules) and the floating light-music
  // fountain (fans of jets, blue and pink at night).
  SC.sea = { id: 'sea', ru: 'ГРОЗНЕНСКОЕ МОРЕ', en: 'GROZNY SEA', props: { water: true } };
  SC.sea.layout = function (L) {
    const cx = L.cx = Math.round(L.playW / 2);
    const R = clamp(Math.round(L.gy * 0.31), 38, 70);
    const b = L.b = { cx, bx0: cx - 44, bx1: cx + 44, ax0: cx - 14, ax1: cx + 14, R };
    b.wx = Math.min(L.playW - R - 6, cx + 126);
    b.hubY = L.gy - R - 14;
    b.towerX = Math.max(20, cx - 152);
    b.top = Math.min(L.gy - 170, b.hubY - R - 6);
    b.roof = L.gy - 28;
    b.doorX0 = cx - 7; b.doorX1 = cx + 7;
    L.waterY = L.gy + 28;
  };
  SC.sea.staticBg = function (L, pb, pl) {
    const o = penL(L, pb, pl);
    parkTrees(o, L, 3, 1);
    lamps(o, L, 29, L.gy - 4);
  };
  SC.sea.back = function (L, pb, pl) {
    const gy = L.gy, b = L.b;
    let x = -4, i = 0;
    while (x < L.W) {
      const w = 18 + ((hash2(x, 31) * 14) | 0), h = 22 + ((hash2(x, 33) * 24) | 0);
      KIT.block(L, pb, pl, x, w, gy - h, gy - 1, { wall: hash2(x, 35) < 0.5 ? '#e7e2d6' : '#d5dbe0', litP: 0.38, balcony: i % 2 === 0 });
      x += w + 22 + ((hash2(x, 37) * 34) | 0); i++;
    }
    // towers of the new quarter by the lake
    KIT.block(L, pb, pl, b.wx - 62, 18, gy - 116, gy - 1, { wall: '#eef0f2', win: '#3a5c7a', litP: 0.45, fh: 6 });
    KIT.block(L, pb, pl, b.wx + 40, 16, gy - 98, gy - 1, { wall: '#e9e4d8', win: '#3a5c7a', litP: 0.45, fh: 6 });
  };
  function seaTower(o, cx, gy) {
    const H = 150, top = gy - H;
    const st = hx('#8b867c'), stL = hx('#a39e93'), stD = hx('#6f6a61'), mort = hx('#7c776d');
    const slit = hx('#1e1d1b'), glass = hx('#2a4f63'), glassL = hx('#5d8fa6');
    for (let y = top + 22; y < gy; y++) {
      const k = (y - (top + 22)) / (gy - top - 22);
      const hw = Math.round(lerp(8, 12, k));
      for (let x = cx - hw; x <= cx + hw; x++) {
        const r = gy - y;
        let c = (r % 5 === 0) ? mort : (((x + ((r / 5) | 0) * 3) % 7 === 0) ? mort : (hash2(x, y) < 0.12 ? stD : st));
        if (x === cx - hw) c = stL;
        if (x >= cx + hw - 1) c = stD;
        o.set(x, y, c);
      }
    }
    // slit windows, the entrance
    for (let r = 18; r < H - 30; r += 14) for (const dx of [-4, 3]) { o.rect(cx + dx, gy - r - 4, 1, 4, slit); if (hash2(r, dx) < 0.5) o.lit(cx + dx, gy - r - 3, hx('#ffd98a')); }
    o.rect(cx - 3, gy - 12, 7, 12, hx('#2a2320')); o.rect(cx - 2, gy - 13, 5, 1, hx('#2a2320'));
    for (let y = gy - 11; y < gy; y++) for (let x = cx - 2; x <= cx + 2; x++) o.lit(x, y, hx('#ffcf7a'));
    // machicolation ledge and the glazed viewing deck
    const dy = top + 14;
    o.rect(cx - 11, dy + 6, 23, 2, stD);
    o.rect(cx - 10, dy, 21, 6, glass);
    for (let x = cx - 9; x < cx + 10; x++) for (let y = dy + 1; y < dy + 5; y++) { if ((x + y) % 7 === 0) o.set(x, y, glassL); else if (x % 3) o.lit(x, y, hx('#ffe9b5')); }
    for (let x = cx - 10; x <= cx + 10; x += 3) o.rect(x, dy, 1, 6, hx('#c9ced3'));
    o.rect(cx - 11, dy - 1, 23, 1, stL);
    // stepped pyramid roof with a cone stone, like the old battle towers
    for (let i = 0; i < 12; i++) { const hw = 10 - Math.floor(i * 0.85); o.rect(cx - hw, dy - 2 - i, hw * 2 + 1, 1, i % 3 === 2 ? stL : stD); }
    o.rect(cx - 1, dy - 17, 3, 4, stL); o.set(cx, dy - 18, stL); o.lit(cx, dy - 18, hx('#ff3a30'));
  }
  function seaPavilion(o, L) {
    const gy = L.gy, b = L.b, cx = b.cx, x0 = b.bx0, x1 = b.bx1, roof = b.roof;
    const white = hx('#f1f3f2'), whiteD = hx('#cfd4d6'), mull = hx('#e2e6e8'), gl = hx('#2b6f93'), glL = hx('#3d8db2'), glH = hx('#94cfe4'), glD = hx('#173f5a');
    o.rect(x0 - 5, roof - 4, x1 - x0 + 10, 3, white); o.rect(x0 - 5, roof - 1, x1 - x0 + 10, 1, whiteD);
    for (let y = roof; y < gy; y++) for (let x = x0; x < x1; x++) {
      const i = x - x0;
      const c = (i % 8 === 0) ? mull : (y - roof) % 9 === 8 ? glD : (((x * 2 + y) % 23) < 2 ? glH : (y - roof > 12 ? gl : glL));
      o.set(x, y, c);
      if (c !== mull && hash2((i / 8) | 0, 5) < 0.75) o.lit(x, y, hash2(x >> 3, y >> 3) < 0.5 ? hx('#ffd98a') : hx('#ffe9b5'));
    }
    o.rect(x0, gy - 2, x1 - x0, 2, whiteD);
    for (let y = gy - 15; y < gy; y++) for (let x = cx - 7; x < cx + 7; x++) { o.set(x, y, (x - cx) % 7 === 0 ? mull : hx('#0f2630')); o.lit(x, y, hx('#ffcf7a')); }
    o.rect(cx - 8, gy - 16, 16, 1, white);
    // the name in big letters on the roof
    const label = 'ГРОЗНЕНСКОЕ МОРЕ';
    const tw = GW.font.width(label), tx = cx - Math.round(tw / 2), ty = roof - 11;
    o.rect(tx - 2, ty + 5, tw + 4, 1, hx('#8a949c'));
    for (let x = tx; x < tx + tw; x += 9) o.rect(x, ty + 5, 1, roof - 4 - (ty + 5), hx('#8a949c'));
    o.text(label, tx, ty, '#1f5f9e', '#9fd8ff');
  }
  SC.sea.front = function (L, pb, pl) {
    const o = penL(L, pb, pl), gy = L.gy, b = L.b;
    seaTower(o, b.towerX, gy);
    seaPavilion(o, L);
    // A-frame legs of the wheel, the boarding platform under it
    const R = b.R, wx = b.wx, hy = b.hubY, spread = Math.round(R * 0.5);
    const wL = hx('#eef2f4'), wM = hx('#c9d1d7'), wD = hx('#9aa5ae'), conc = hx('#8f8c86');
    for (const s of [-1, 1]) {
      o.line(wx + s * spread - 1, gy - 3, wx + s * 2 - 1, hy + 3, wM, 3);
      o.line(wx + s * spread, gy - 3, wx + s * 2, hy + 3, wL, 1);
      o.rect(wx + s * spread - 4, gy - 3, 9, 3, conc);
    }
    const by = Math.round(lerp(gy - 3, hy, 0.42)), bw = Math.round(spread * 0.58);
    o.line(wx - bw, by, wx + bw, by, wD, 2);
    const py = gy - 7;
    o.rect(wx - 16, py, 33, 7, hx('#d9dde0')); o.rect(wx - 16, py, 33, 1, wL);
    o.rect(wx - 18, py - 9, 37, 2, hx('#2d5d86'));
    for (const px of [wx - 15, wx + 15]) o.rect(px, py - 7, 1, 7, wD);
    for (let x = wx - 12; x < wx + 13; x += 4) { o.rect(x, py + 2, 2, 3, hx('#24343f')); o.lit(x, py + 2, hx('#ffd98a')); o.lit(x + 1, py + 3, hx('#ffd98a')); }
  };
  SC.sea.ground = function (L, p) {
    const o = pen(L.W, L.H, p, null), gy = L.gy, wy = L.waterY, b = L.b;
    for (let y = gy; y < L.H; y++) {
      const r = y - gy;
      for (let x = 0; x < L.W; x++) {
        let c;
        if (r < 19) {
          c = hx('#d3cec4');
          if (r % 6 === 5) c = hx('#bdb8ae');
          else if ((x + ((r / 6) | 0) % 2 * 7) % 14 === 0) c = hx('#c4bfb5');
          const wv = Math.round(11 + 2.5 * Math.sin(x * 0.26));
          if (r === wv) c = hx('#9fb7c4'); else if (r === wv + 1) c = hx('#b4c8d2');
          if (r < 2 && x >= b.bx0 && x < b.bx1) c = r === 0 ? hx('#9e9a92') : hx('#b1ada5');
        } else if (r === 19) c = hx('#7d848b');
        else if (r === 20) c = (x % 5 === 0) ? hx('#5a6067') : hx('#a8b0b7');
        else if (y < wy) {
          const rr = r - 21;
          c = rr % 2 === 0 ? hx('#cfc8b8') : hx('#b3ac9c');
          if (rr === 6) c = hx('#3f5a62');
        } else {
          const base = U.lerpHex('#2f7593', '#1f5675', (y - wy) / (L.H - wy));
          c = rgba32(base[0] | 0, base[1] | 0, base[2] | 0);
          if (y - wy < 2) c = hx('#1b4a63');
          else if (hash2(x >> 2, y) < 0.07) c = hx('#5da0bb');
        }
        o.set(x, y, c);
      }
    }
  };
  SC.sea.setup = function (L) {
    hookOnce();
    seaWheel(L);
    seaFountain(L);
    seaSails(L);
  };
  // small sailing dinghies of the yacht club drifting on the lake
  function seaSails(L) {
    const rows = ['....w....', '....ww...', '....wws..', '....wwww.', '....wwws.', '....wwwww', '....m....', 'hhhhhhhhh', '.bbbbbbb.'];
    const pal = { w: '#f6f7f4', s: '#d8dde0', m: '#6b7178', h: '#f2f2ee', b: '#2c5d8e' };
    const R = spr(rows, pal), Lf = spr(rows.map(r => r.split('').reverse().join('')), pal);
    const boats = [];
    for (let i = 0; i < 4; i++) boats.push({ x: rnd(10, L.playW - 10), y: L.waterY + 5 + i * 5, vx: (Math.random() < 0.5 ? -1 : 1) * rnd(3, 7), z: 0, vz: 0, ang: 0, va: 0, ph: rnd(0, 6) });
    return ent({
      k: 'sails', x: 0, y: L.waterY,
      update(dt) {
        dt *= TS();
        for (let i = 0; i < boats.length; i++) {
          const b = boats[i];
          b.x += b.vx * dt;
          if (b.x < -12) b.x = L.playW + 10; else if (b.x > L.playW + 12) b.x = -10;
          if (b.z > 0 || b.vz) {
            b.vz -= 380 * dt; b.z += b.vz * dt; b.ang += b.va * dt;
            if (b.z <= 0) { b.z = 0; b.vz = 0; b.ang = 0; GW.fx.ring(b.x, b.y, 8, 40, '#d8f4f8'); for (let k = 0; k < 8; k++) GW.fx.drop(b.x + rnd(-3, 3), b.y, rnd(-40, 40), -rnd(40, 90), '#bfe6ee'); }
          }
        }
        return true;
      },
      onBlast(x, y, r, power, core) {
        for (let i = 0; i < boats.length; i++) {
          const b = boats[i], d = Math.hypot(b.x - x, b.y - 5 - b.z - y);
          if (d > r + 4) continue;
          b.vz = Math.min(320, power * (1 - d / (r + 4)) + 80); b.va = rnd(-9, 9); b.vx += (b.x < x ? -1 : 1) * rnd(10, 30);
        }
      },
      drawU(ctx, t) {
        for (let i = 0; i < boats.length; i++) {
          const b = boats[i], img = b.vx < 0 ? Lf : R;
          const bob = Math.round(Math.sin(t * 2 + b.ph) * 0.7);
          if (b.z > 0) {
            ctx.save(); ctx.translate(Math.round(b.x), Math.round(b.y - b.z - 4)); ctx.rotate(b.ang);
            ctx.drawImage(img, -4, -5); ctx.restore();
          } else {
            ctx.drawImage(img, Math.round(b.x) - 4, Math.round(b.y) - 8 + bob);
            ctx.fillStyle = 'rgba(220,245,250,0.6)'; ctx.fillRect(Math.round(b.x) - 5, Math.round(b.y) + 1 + bob, 11, 1);
          }
        }
      },
    });
  }

  const CRUSH = [-1.25, -0.8, -0.35, 0.1, 0.5];
  const LED = ['#ff4fd8', '#9b6bff', '#4fb8ff', '#4fffd2', '#ffe14a', '#ff7a4f'];
  // The wheel: slow turn on its A-frame. A blast at it, or its legs shot away, and it breaks
  // loose, drops, and rolls off the screen through whatever stands in the way.
  function seaWheel(L) {
    const b = L.b, R = b.R, N = 24, K = 8, per = TAU / N;
    const S = 2 * R + 11, c0 = R + 5;
    const rimW = hx('#f2f5f7'), rimM = hx('#c8d0d6'), rimD = hx('#8d98a1'), spoke = hx('#b9c3ca'), hubC = hx('#6c7680');
    const frames = [];
    for (let f = 0; f < K; f++) {
      frames.push(canvasFrom(S, S, o => {
        const off = f * per / K;
        for (let i = 0; i < N; i++) {
          const a = off + i * per;
          o.line(c0 + Math.cos(a) * 3, c0 + Math.sin(a) * 3, c0 + Math.cos(a) * (R - 5), c0 + Math.sin(a) * (R - 5), spoke, 1);
        }
        for (let k = 0; k < 900; k++) {
          const a = k / 900 * TAU, ca = Math.cos(a), sa = Math.sin(a);
          o.set(Math.round(c0 + ca * R), Math.round(c0 + sa * R), rimW);
          o.set(Math.round(c0 + ca * (R - 1)), Math.round(c0 + sa * (R - 1)), rimM);
          o.set(Math.round(c0 + ca * (R - 5)), Math.round(c0 + sa * (R - 5)), rimM);
        }
        for (let i = 0; i < N * 2; i++) {
          const a0 = off + i * per / 2, a1 = off + (i + 1) * per / 2;
          const r0 = i % 2 ? R - 1 : R - 5, r1 = i % 2 ? R - 5 : R - 1;
          o.line(c0 + Math.cos(a0) * r0, c0 + Math.sin(a0) * r0, c0 + Math.cos(a1) * r1, c0 + Math.sin(a1) * r1, rimD, 1);
        }
        o.ell(c0, c0, 4, 4, hubC); o.ell(c0, c0, 2, 2, rimW); o.set(c0, c0, hubC);
      }));
    }
    const cap = spr(['.wwww.', 'wggggw', 'wgggLw', 'wggggw', '.wwww.'], { w: '#eef2f4', g: '#36688a', L: '#a7d8ec' });
    const spread = Math.round(R * 0.5), legPts = [];
    for (const s of [-1, 1]) {
      const pts = [];
      for (let k = 1; k <= 8; k++) { const t = k / 9; pts.push([Math.round(lerp(b.wx + s * spread, b.wx + s * 2, t)), Math.round(lerp(L.gy - 3, b.hubY + 3, t)) + 1]); }
      legPts.push(pts);
    }
    const W = GW.world, FXo = GW.fx;
    return ent({
      k: 'wheel', x: b.wx, y: b.hubY, ang: rnd(0, TAU), spin: 0.07, state: 'stand', vx: 0, vy: 0, dir: 1, chk: 0.5, trav: 0, crunchT: 0, loop: null,
      rollY: L.gy + 13 - R,
      reset() { this.x = b.wx; this.y = b.hubY; this.state = 'stand'; this.spin = 0.07; this.vx = this.vy = 0; this.loop = null; this.chk = 1; },
      legsOk() {
        for (let j = 0; j < legPts.length; j++) { let n = 0; const pts = legPts[j]; for (let i = 0; i < pts.length; i++) if (W.frontSolidAt(pts[i][0], pts[i][1])) n++; if (n < 5) return false; }
        return true;
      },
      breakOff(dir) {
        if (this.state !== 'stand') return;
        this.state = 'fall'; this.dir = dir; this.vx = dir * 22; this.vy = -30; this.spin = dir * 0.6;
        GW.sfx.crumble(this.x, 6);
        tone({ type: 'sawtooth', f0: 220, f1: 55, dur: 1.1, gain: 0.07, pan: pan(this.x) });
        FXo.addShake(4);
        for (let i = 0; i < 14; i++) FXo.spark(this.x + rnd(-4, 4), this.y + rnd(-4, 4), rnd(-120, 120), rnd(-140, 20), rnd(0.2, 0.6));
      },
      update(dt) {
        dt *= TS();
        if (this.state === 'stand') {
          this.ang += this.spin * dt;
          if (this.spin > 0.07) this.spin = Math.max(0.07, this.spin - dt * 0.15);
          if ((this.chk -= dt) <= 0) { this.chk = 0.35; if (!this.legsOk()) this.breakOff(Math.random() < 0.5 ? -1 : 1); }
        } else if (this.state === 'fall') {
          this.vy += 360 * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.ang += this.spin * dt;
          if (this.y >= this.rollY && this.vy > 0) {
            this.y = this.rollY;
            if (this.vy > 110) {
              this.vy = -this.vy * 0.28;
              GW.sfx.thud(this.x); GW.sfx.crumble(this.x, 3); FXo.addShake(5);
              for (let i = 0; i < 14; i++) FXo.smoke(this.x + rnd(-R * 0.4, R * 0.4), L.gy + rnd(8, 16), 'dust', rnd(2, 3.5), rnd(-20, 20), rnd(-14, -4), rnd(0.8, 1.8));
              fling(this.x, L.gy + 12, R * 0.6, 10, this.dir * 60, -170);
            } else { this.state = 'roll'; this.vy = 0; this.vx = this.dir * Math.max(52, Math.abs(this.vx)); this.loop = 'rumble'; }
          }
          this.crush(dt);
        } else if (this.state === 'roll') {
          this.vx += this.dir * 6 * dt;
          this.x += this.vx * dt; this.ang += this.vx / R * dt;
          this.crush(dt);
          if (this.x < -R - 20 || this.x > L.W + R + 20) { this.state = 'gone'; this.loop = null; }
        }
        return true;
      },
      crush(dt) {
        this.trav += Math.abs(this.vx * dt) + Math.abs(this.vy * dt) * 0.5;
        this.crunchT -= dt;
        if (this.trav < 3) return;
        this.trav = 0;
        const d = this.dir; let hits = 0;
        for (let k = 0; k < CRUSH.length; k++) {
          const a = CRUSH[k];
          const px = this.x + d * Math.cos(a) * R * 0.94, py = this.y + Math.sin(a) * R * 0.94;
          if (py >= L.gy - 1 || px < 0 || px >= L.W) continue;
          if (W.solidAt(px, py)) hits += W.carve(px, py, 4, { debris: 3 }) || 1;
        }
        if (hits && this.crunchT <= 0) { this.crunchT = 0.22; GW.sfx.crumble(this.x, 2); FXo.addShake(1.5); }
        if (this.state === 'roll') fling(this.x + d * R * 0.55, L.gy + 12, R * 0.45, 9, d * rnd(110, 170), -rnd(150, 230));
      },
      onBlast(x, y, r, power, core) {
        const d = Math.hypot(x - this.x, y - this.y);
        if (this.state === 'stand') {
          if (core >= 2 && d < R + 6 + core * 2) this.breakOff(x < this.x ? 1 : -1);
          else if (d < R + 4) { this.spin = Math.min(2.2, this.spin + 0.25); tone({ type: 'square', f0: 1400, f1: 700, dur: 0.05, gain: 0.03, pan: pan(this.x) }); }
        } else if ((this.state === 'roll' || this.state === 'fall') && core >= 2 && d < R + 10 + core) {
          this.state = 'fall'; this.vy = -Math.min(260, power * 0.9); this.dir = x < this.x ? 1 : -1;
          this.vx = this.dir * Math.max(60, Math.abs(this.vx) + power * 0.2); this.spin = this.vx / R; this.loop = 'rumble';
        }
      },
      onRebuild() { this.reset(); },
      drawU(ctx) {
        if (this.state === 'gone') return;
        let a = this.ang % per; if (a < 0) a += per;
        const f = Math.min(K - 1, (a / per * K) | 0);
        const x = Math.round(this.x), y = Math.round(this.y);
        ctx.drawImage(frames[f], x - c0, y - c0);
        for (let i = 0; i < N; i++) {
          const aa = this.ang + i * per;
          ctx.drawImage(cap, Math.round(x + Math.cos(aa) * (R + 3)) - 3, Math.round(y + Math.sin(aa) * (R + 3)) - 2);
        }
      },
      drawE(ctx, t) {
        if (this.state === 'gone') return;
        const dk = dark(); if (dk < 0.25) return;
        ctx.globalAlpha = Math.min(1, (dk - 0.2) * 1.6);
        const x = this.x, y = this.y, sh = (t * 6) | 0;
        for (let i = 0; i < 48; i++) {
          const aa = this.ang + i * TAU / 48;
          ctx.fillStyle = LED[(i + sh) % LED.length];
          ctx.fillRect(Math.round(x + Math.cos(aa) * R), Math.round(y + Math.sin(aa) * R), 1, 1);
        }
        ctx.fillStyle = '#ffe2a0';
        for (let i = 0; i < N; i += 2) { const aa = this.ang + i * per; ctx.fillRect(Math.round(x + Math.cos(aa) * (R + 3)), Math.round(y + Math.sin(aa) * (R + 3)), 1, 1); }
        ctx.globalAlpha = 1;
      },
    });
  }

  // The floating light-music fountain: a row of jets that change patterns; blue and pink at
  // night. A blast at it turns it into a geyser that throws the boats up.
  function seaFountain(L) {
    const b = L.b, n = 15, span = 110;
    const fx0 = clamp(b.cx - 96, span / 2 + 6, L.playW - span / 2 - 6);
    const by = L.waterY + 13;
    const jx = new Float32Array(n), h = new Float32Array(n), th = new Float32Array(n);
    for (let i = 0; i < n; i++) jx[i] = fx0 - span / 2 + i * span / (n - 1);
    const G = 300, H0 = Math.min(74, by - 40);
    const DAY = ['#f4fcff', '#d2eef8', 'rgba(255,255,255,0.8)'];
    const NIGHT = ['#3f8cff', '#7a5cff', '#ff4fc8', '#45d7ff', '#9a6bff', '#ff73d9'];
    function jet(ctx, i, t, col) {
      const hh = h[i]; if (hh < 3) return;
      const v = Math.sqrt(2 * G * hh), vx = Math.sin(th[i]) * v, vy = Math.cos(th[i]) * v;
      const T = 2 * vy / G, m = Math.max(8, Math.min(64, (hh * 1.1) | 0));
      const ph = (t * 3 + i * 0.13) % 1;
      for (let k = 0; k < m; k++) {
        const tau = ((k + ph) / m) * T;
        const py = by - (vy * tau - 0.5 * G * tau * tau);
        if (py > by) continue;
        if (!col) ctx.fillStyle = DAY[k % 3];
        const fall = tau > T * 0.5;
        if (fall && (k & 1)) continue; // the falling half breaks into drops
        ctx.fillRect(Math.round(jx[i] + vx * tau), Math.round(py), tau < T * 0.4 ? 2 : 1, 1);
      }
    }
    return ent({
      k: 'fountain', x: fx0, y: by, mode: 0, mt: 0, gey: 0, g0: 1, gx: fx0, cool: 0, loop: null, dropT: 0,
      update(dt) {
        dt *= TS();
        const t = realT();
        if ((this.mt += dt) > 7) { this.mt = 0; this.mode = (this.mode + 1) % 4; }
        const on = this.gey <= 0 && this.cool <= 0;
        for (let i = 0; i < n; i++) {
          const u = i / (n - 1) - 0.5;
          let ht = 0, tt = 0;
          if (on) {
            if (this.mode === 0) { tt = u * 1.15; ht = H0 * (0.55 + 0.45 * Math.cos(u * Math.PI)); }
            else if (this.mode === 1) ht = H0 * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 3 - i * 0.55)));
            else if (this.mode === 2) { tt = i % 2 ? 0.22 : -0.22; ht = H0 * (0.25 + 0.75 * Math.abs(Math.sin(t * 1.8 + (i % 2) * 1.57))); }
            else { tt = i % 2 ? 0.55 : -0.55; ht = H0 * 0.62; }
          }
          h[i] += (ht - h[i]) * Math.min(1, dt * 4);
          th[i] += (tt - th[i]) * Math.min(1, dt * 3);
        }
        if (this.gey > 0) {
          this.gey -= dt;
          const gx = this.gx;
          if ((this.dropT -= dt) <= 0) { this.dropT = 0.04; GW.fx.drop(gx + rnd(-5, 5), rnd(6, 70), rnd(-70, 70), rnd(-30, 50), Math.random() < 0.5 ? '#bfe6ee' : '#ffffff'); }
          const C = GW.actors.cars;
          for (let i = 0; i < C.length; i++) { const c = C[i]; if (c.state === 'drive' && Math.abs(c.x - gx) < 14) { c.state = 'fly'; c.vx = rnd(-50, 50); c.vy = -rnd(260, 360); c.va = rnd(-6, 6); c.t = 0; } }
          if (this.gey <= 0) { this.cool = 1.5; this.loop = null; }
        } else if (this.cool > 0) this.cool -= dt;
        return true;
      },
      onBlast(x, y, r, power, core) {
        if (y < L.gy - 30 || Math.abs(x - this.x) > span / 2 + 22 + r * 0.3) return;
        if (core < 1.5 && Math.abs(y - by) > 16) return;
        this.gx = clamp(x, this.x - span / 2, this.x + span / 2);
        if (this.gey <= 0) {
          this.g0 = this.gey = 4 + Math.min(4, core * 0.4);
          GW.sfx.boom(this.gx, 4);
          noise({ type: 'bandpass', f0: 600, f1: 2400, q: 0.6, dur: 1.2, gain: 0.3, pan: pan(this.gx) });
          GW.fx.ring(this.gx, by, 30, 70, '#d8f4f8');
          quietly(() => GW.actors.blast(this.gx, L.gy + 14, 34, 150, { soft: true }));
        } else this.gey = Math.max(this.gey, 2.5);
        this.loop = 'rain';
      },
      draw(ctx, t) {
        for (let i = 0; i < n; i++) { jet(ctx, i, t, false); ctx.fillStyle = DAY[2]; ctx.fillRect(Math.round(jx[i]) - 1, by, 3, 1); }
        if (this.gey > 0) {
          const gx = this.gx, el = this.g0 - this.gey;
          const k = Math.min(1, el * 2.5, this.gey);
          const topY = Math.round(by - (by - 2) * k);
          for (let y = by; y > topY; y -= 2) {
            const hw = Math.round((3 + 2 * Math.sin(y * 0.11 + t * 14)) * Math.min(1, this.gey) + 1);
            ctx.fillStyle = (y & 2) ? 'rgba(235,250,255,0.9)' : 'rgba(190,230,240,0.85)';
            ctx.fillRect(Math.round(gx - hw), y, hw * 2 + 1, 2);
          }
          ctx.fillStyle = 'rgba(255,255,255,0.8)';
          for (let i = 0; i < 10; i++) ctx.fillRect(Math.round(gx + Math.sin(t * 9 + i) * 9), Math.round(topY + Math.cos(t * 7 + i * 2) * 4 + 4), 2, 2);
        }
      },
      drawE(ctx, t) {
        const dk = dark(); if (dk < 0.25) return;
        ctx.globalAlpha = Math.min(0.9, (dk - 0.2) * 1.5);
        const sh = (t * 0.7) | 0;
        for (let i = 0; i < n; i++) {
          ctx.fillStyle = NIGHT[(i + sh) % NIGHT.length];
          jet(ctx, i, t, true);
          ctx.fillRect(Math.round(jx[i]) - 1, by + 1, 3, 1);
        }
        ctx.globalAlpha = 1;
      },
    });
  }

  // ======================= АХМАТ-АРЕНА =======================
  // Inside the bowl, from the pitch: the main stand under the white membrane roof (scalloped edge,
  // floodlight strip, truss underside), the green upper tier with «АХМАТ», white VIP band with glass
  // boxes, the red lower tier with «ГРОЗНЫЙ» spelled in seats, LED boards, the players' tunnel.
  SC.arena = { id: 'arena', ru: 'АХМАТ-АРЕНА', en: 'AKHMAT ARENA', props: { noCars: true } };
  SC.arena.layout = function (L) {
    const cx = L.cx = Math.round(L.playW / 2);
    const b = L.b = { cx, bx0: 0, bx1: L.W, ax0: cx - 10, ax1: cx + 10 };
    b.roofY = L.gy - 128; b.top = b.roofY - 6;
    b.upTop = b.roofY + 16; b.vipY = L.gy - 64; b.lowTop = L.gy - 50; b.wallY = L.gy - 11;
    b.doorX0 = cx - 7; b.doorX1 = cx + 7;
    b.gL = 14; b.gR = L.playW - 14;
    b.board = { x: 16, y: b.upTop + 5, w: 74, h: 21 };
  };
  function seatText(o, str, x, y, s, c, y0) {
    const c2 = mix32(c, 0.8);
    const tmp = { set fillStyle(v) { }, fillRect(px, py) { for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const yy = y + (py - 1000) * s + j; o.set(x + (px - 1000) * s + i, yy, (((yy - y0) % 3) + 3) % 3 === 2 ? c2 : c); } } };
    GW.font.draw(tmp, str, 1000, 1000, '#fff');
  }
  SC.arena.front = function (L, pb, pl) {
    const o = penL(L, pb, pl), gy = L.gy, b = L.b, W = L.W, cx = b.cx;
    const white = hx('#f2f4f5'), whiteD = hx('#cdd2d6'), steel = hx('#9aa3aa'), steelD = hx('#6d757c'), gap = hx('#24272b');
    const FANS = ['#1e8a4b', '#f2f2f0', '#1b1d22', '#c8282e', '#2b5d9a', '#e0b23a', '#1b1d22'].map(hx);
    // membrane roof: scalloped white edge, LED floodlight strip, truss underside
    for (let x = 0; x < W; x++) {
      const sc = Math.round(3 * Math.abs(Math.sin(x * Math.PI / 26)));
      for (let y = b.roofY - 6; y < b.roofY + 2 + sc; y++) o.set(x, y, y < b.roofY - 4 ? whiteD : white);
      for (let y = b.roofY + 3 + sc; y < b.upTop; y++) {
        const r = y - b.roofY;
        let c = hx('#b3bac0');
        if (((x + r * 2) % 18) < 1 || (((x - r * 2) % 18) + 18) % 18 < 1) c = steelD;
        if (r % 7 === 0) c = steel;
        o.set(x, y, c);
      }
      o.set(x, b.roofY + 2 + sc, hx('#e6eef6'));
      if (x % 3 === 0) o.lit(x, b.roofY + 2 + sc, hx('#ffffff'));
    }
    // tiers of seats
    const tier = (y0, y1, c1, c2) => {
      for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
        const r = (y - y0) % 3;
        let c = r === 0 ? c1 : r === 1 ? c2 : gap;
        if (r === 0 && hash2(x, y) < 0.2) c = FANS[(hash2(y, x) * FANS.length) | 0];
        if (r === 2 && hash2(x, y - 1) < 0.2 && hash2(x + 3, y) < 0.5) c = hx('#c99067');
        o.set(x, y, c);
      }
      for (let ax = 30; ax < W; ax += 64) for (let y = y0; y < y1; y++) o.rect(ax, y, 3, 1, (y - y0) % 2 ? hx('#8f969c') : hx('#b5bbc0'));
    };
    tier(b.upTop, b.vipY, hx('#1e8a4b'), hx('#14653a'));
    tier(b.lowTop, b.wallY, hx('#c8282e'), hx('#8f1b20'));
    const up = 'АХМАТ', lo = 'ГРОЗНЫЙ';
    seatText(o, up, cx - Math.round(GW.font.width(up) * 3 / 2), b.upTop + 15, 3, hx('#f4f4f0'), b.upTop);
    seatText(o, lo, cx - Math.round(GW.font.width(lo) * 3 / 2), b.lowTop + 9, 3, hx('#f4f4f0'), b.lowTop);
    // VIP band: white facade with glass boxes, an LED ribbon under it
    for (let y = b.vipY; y < b.lowTop; y++) for (let x = 0; x < W; x++) {
      const r = y - b.vipY;
      let c = r === 0 ? whiteD : white;
      if (r >= 3 && r <= 9 && (x % 14) >= 2 && (x % 14) <= 11) { c = (x + y) % 9 === 0 ? hx('#4d7896') : hx('#1d3a4f'); o.lit(x, y, hash2(x >> 3, 3) < 0.7 ? hx('#ffe2a6') : hx('#d9ecff')); }
      if (r >= 11) { c = hx('#0d2418'); if ((x + r) % 2 === 0) o.lit(x, y, hx('#38d27a')); }
      o.set(x, y, c);
    }
    // pitch wall and LED boards
    const ads = ['ФК АХМАТ', 'ГРОЗНЫЙ', 'АХМАТ-АРЕНА', 'ЧЕЧНЯ'];
    o.rect(0, b.wallY, W, 1, hx('#9aa0a6'));
    o.rect(0, b.wallY + 1, W, gy - b.wallY - 1, hx('#3b3f44'));
    for (let x0 = 0, k = 0; x0 < W; x0 += 72, k++) {
      const bw = 70, y0 = b.wallY + 2;
      o.rect(x0, y0, bw, 7, hx('#0f3a24'), hx('#155c37'));
      const s = ads[k % ads.length], tw = GW.font.width(s);
      o.text(s, x0 + ((bw - tw) >> 1), y0 + 1, '#f4f4f0', '#ffffff');
    }
    // the players' tunnel
    for (let y = gy - 15; y < gy; y++) for (let x = cx - 8; x <= cx + 7; x++) {
      const edge = x === cx - 8 || x === cx + 7 || y === gy - 15;
      o.set(x, y, edge ? steel : (y < gy - 12 ? hx('#1e8a4b') : hx('#121417')));
      if (!edge && y >= gy - 12) o.lit(x, y, hx('#3a3f46'));
    }
    // scoreboard frame under the roof
    const B = b.board;
    o.rect(B.x - 1, B.y - 1, B.w + 2, B.h + 2, hx('#6d757c'));
    o.rect(B.x, B.y, B.w, B.h, hx('#0b0c0f'));
  };
  SC.arena.ground = function (L, p) {
    const o = pen(L.W, L.H, p, null), gy = L.gy, b = L.b, cx = b.cx;
    const g1 = hx('#3f9a48'), g2 = hx('#378c41'), line = hx('#eef3ee');
    for (let y = gy; y < L.H; y++) {
      const r = y - gy;
      for (let x = 0; x < L.W; x++) {
        let c;
        if (r < 4) c = r === 0 ? hx('#24282c') : hx('#2f7a3a');
        else { c = (((x - cx + 1100) / 22) | 0) % 2 ? g1 : g2; if (hash2(x, y) < 0.05) c = mix32(c, 0.92); }
        o.set(x, y, c);
      }
    }
    const top = gy + 5;
    o.rect(0, top, L.W, 1, line);
    o.rect(cx, top, 1, L.H - top, line);
    for (let k = 0; k < 360; k++) { const a = k / 360 * TAU; o.set(Math.round(cx + Math.cos(a) * 26), Math.round(gy + 30 + Math.sin(a) * 10), line); }
    o.rect(cx - 1, gy + 30, 3, 1, line);
    const box = (x0, x1, y0, y1) => { const a = Math.min(x0, x1), w = Math.abs(x1 - x0) + 1; o.rect(a, y0, w, 1, line); o.rect(a, y1, w, 1, line); o.rect(x1, y0, 1, y1 - y0 + 1, line); };
    for (const s of [1, -1]) {
      const gx = s > 0 ? b.gL : b.gR;
      o.rect(gx, top, 1, L.H - top, line);
      box(gx, gx + s * 40, gy + 13, gy + 47);
      box(gx, gx + s * 14, gy + 21, gy + 39);
      o.rect(gx + s * 28, gy + 30, 1, 1, line);
    }
  };
  SC.arena.setup = function (L) {
    hookOnce();
    stripProps();
    arenaMatch(L);
  };

  // 3-a-side match: keepers and two outfield players per team chase a real ball. Passers-by kick
  // it too, blasts launch the ball and the players (they land, sit dazed, play on). Goals count.
  function arenaMatch(L) {
    const A = GW.actors, b = L.b, gy = L.gy, cx = b.cx, Wd = GW.world;
    const M = A.MALE;
    const legs = fr => fr.map((row, i) => (i >= 8 ? row.replace(/P/g, 'K') : row));
    const arms = { 0: '..A...A', 1: '..THHHT', 2: '..THSST' };
    const frames = [legs(M.stand), legs(M.walkA), legs(M.walkB), legs(A.withRows(M.walkA, arms)), legs(A.withRows(M.walkB, arms)), legs(M.stand)];
    const SKIN = ['#e8b98f', '#dcaa80', '#c99067', '#f0c8a0'], HAIR = ['#17110d', '#24180f', '#33231a', '#120c09'];
    const pk = a => a[(Math.random() * a.length) | 0];
    const sheet = (shirt, shorts, socks) => { const sk = pk(SKIN); return A.buildSheet(frames, { H: pk(HAIR), S: sk, A: sk, T: shirt, B: shirt, P: shorts, K: socks, F: '#101010', Q: '#000000' }); };
    const KIT0 = ['#1e8a4b', '#f2f2f0', '#1e8a4b'], KIT1 = ['#f2f2f0', '#1d2a44', '#f2f2f0'];
    const pl = [];
    const mkP = (team, gk, hx0, hy) => pl.push({ team, gk, sheet: gk ? sheet(team ? '#d2452f' : '#e0b23a', '#1b1d22', '#1b1d22') : sheet.apply(null, team ? KIT1 : KIT0),
      x: hx0, y: hy, z: 0, hx: hx0, hy, dir: team ? -1 : 1, sp: gk ? 30 : rnd(34, 40), anim: rnd(0, 1), state: 'play', vx: 0, vy: 0, vz: 0, ang: 0, va: 0, t: 0, side: 1, kcd: 0, mov: false });
    mkP(0, true, b.gL + 7, gy + 30); mkP(0, false, cx - 46, gy + 21); mkP(0, false, cx - 28, gy + 41);
    mkP(1, true, b.gR - 7, gy + 30); mkP(1, false, cx + 46, gy + 41); mkP(1, false, cx + 28, gy + 21);
    for (const p of pl) p.sheet.fh = p.sheet.fh || 11;
    const order = pl.slice();
    const goalCan = mirror => canvasFrom(10, 31, o => {
      const X = x => (mirror ? 9 - x : x);
      const net = hx('#d6dde2'), wht = hx('#ffffff'), gr = hx('#b9c0c6');
      for (let y = 3; y <= 29; y++) for (let x = 1; x < 9; x++) if ((x + y) % 2 === 0 && y >= 1 + (9 - x) * 0.3 + 1) o.set(X(x), y, net);
      o.line(X(1), 3, X(9), 1, gr); o.rect(X(1), 3, 1, 27, gr); o.rect(Math.min(X(1), X(9)), 29, 9, 1, gr);
      o.rect(X(9), 1, 1, 29, wht);
    });
    const gcL = goalCan(false), gcR = goalCan(true);
    const ball = { x: cx, y: gy + 30, z: 0, vx: 0, vy: 0, vz: 0, px: cx };
    const POST0 = gy + 21, POST1 = gy + 39;
    let boardCan = null, boardKey = '';
    const seats = new Int16Array(160);
    for (let i = 0; i < 80; i++) { seats[i * 2] = (rnd(0, L.W)) | 0; seats[i * 2 + 1] = (i % 2 ? rnd(b.upTop, b.vipY) : rnd(b.lowTop, b.wallY)) | 0; }
    const LINES = [['ПЕНАЛЬТИ!', 'PENALTY!'], ['СУДЬЯ!', 'REF!'], ['ОФСАЙД!', 'OFFSIDE!'], ['КАРТОЧКУ ЕМУ!', 'CARD HIM!']];
    return ent({
      k: 'match', x: cx, y: gy + 30, s0: 0, s1: 0, pause: 0, cheer: 0, cheerTeam: 0, skcd: 0, outT: 0, last: 0,
      kickoff(team) {
        ball.x = cx; ball.y = gy + 30; ball.z = 0; ball.vx = ball.vy = ball.vz = 0; ball.px = cx;
        for (const p of pl) if (p.state === 'play' || p.state === 'cheer') { p.state = 'play'; }
        this.last = team;
      },
      kick(p, power, lift) {
        const tx = p.team ? b.gL : b.gR, ty = gy + 30 + rnd(-9, 9);
        const dx = tx - ball.x, dy = ty - ball.y, d = Math.hypot(dx, dy) + 0.01;
        let pw = power || (d > 170 ? rnd(55, 85) : d > 90 ? rnd(85, 130) : rnd(120, 170));
        if (p.gk) pw = rnd(130, 170);
        ball.vx = dx / d * pw; ball.vy = dy / d * pw * 0.6 + rnd(-12, 12);
        ball.vz = lift !== undefined ? lift : p.gk ? rnd(70, 110) : (Math.random() < 0.3 ? rnd(40, 90) : rnd(0, 22));
        p.kcd = 0.55; this.last = p.team;
        tone({ type: 'sine', f0: 180, f1: 90, dur: 0.06, gain: 0.08, pan: pan(ball.x) });
      },
      goal(team) {
        if (team) this.s1++; else this.s0++;
        this.pause = 3.4; this.cheer = 3.4; this.cheerTeam = team;
        ball.vx *= 0.15; ball.vy *= 0.15; ball.vz = 0;
        let sc = null, best = 1e9;
        for (const p of pl) if (p.team === team && p.state === 'play') { const d = Math.abs(p.x - ball.x); if (d < best) { best = d; sc = p; } }
        if (sc) sayAt(sc, 'ГОЛ!', 'GOAL!', 2.4);
        noise({ type: 'bandpass', f0: 900, f1: 1400, q: 0.4, dur: 2.6, gain: 0.35, a: 0.15 });
        tone({ type: 'square', f0: 660, f1: 880, dur: 0.25, gain: 0.04 });
        const cols = ['#1e8a4b', '#ffffff', '#c8282e', '#ffe14a'];
        for (let i = 0; i < 40; i++) GW.fx.spark(rnd(0, L.playW), rnd(b.upTop, b.wallY), rnd(-40, 40), rnd(-80, -20), rnd(0.6, 1.4), cols[i % 4]);
      },
      update(dt) {
        dt *= TS();
        if (dt <= 0) return true;
        // ball
        const B = ball;
        B.px = B.x;
        B.vz -= 320 * dt; B.z += B.vz * dt;
        if (B.z <= 0) { B.z = 0; if (B.vz < -45) { B.vz = -B.vz * 0.5; tone({ type: 'sine', f0: 140, f1: 80, dur: 0.05, gain: 0.05, pan: pan(B.x) }); } else B.vz = 0; }
        const fr = Math.min(1, (B.z > 0 ? 0.12 : 1.1) * dt);
        B.vx -= B.vx * fr; B.vy -= B.vy * fr;
        B.x += B.vx * dt; B.y += B.vy * dt;
        if (B.y < gy + 7) { B.y = gy + 7; B.vy = Math.abs(B.vy) * 0.5; }
        if (B.y > L.H - 3) { B.y = L.H - 3; B.vy = -Math.abs(B.vy) * 0.5; }
        if (this.pause <= 0) {
          for (const s of [0, 1]) {
            const gx = s ? b.gR : b.gL;
            const crossed = s ? (B.px <= gx && B.x > gx) : (B.px >= gx && B.x < gx);
            if (!crossed) continue;
            if (B.y > POST0 && B.y < POST1 && B.z < 10) { this.goal(s ? 0 : 1); B.x = gx + (s ? 4 : -4); }
            else this.outT = 1.2;
          }
          if (B.x < -10 || B.x > L.W + 10 || B.y > L.H + 4) this.outT = Math.max(this.outT, 0.6);
        }
        if (this.outT > 0) {
          this.outT -= dt;
          if (this.outT <= 0) {
            // goal kick from the side where it went out
            const left = B.x < cx;
            B.x = left ? b.gL + 12 : b.gR - 12; B.y = gy + 30; B.z = 0; B.vx = B.vy = B.vz = 0;
          }
        }
        if (this.pause > 0) { this.pause -= dt; if (this.pause <= 0) this.kickoff(this.cheerTeam ? 0 : 1); }
        if (this.cheer > 0) this.cheer -= dt;
        // players
        let ch0 = null, ch1 = null, d0 = 1e9, d1 = 1e9;
        for (const p of pl) {
          if (p.gk || p.state !== 'play') continue;
          const d = Math.abs(p.x - B.x) + Math.abs(p.y - B.y);
          if (p.team === 0 && d < d0) { d0 = d; ch0 = p; } else if (p.team === 1 && d < d1) { d1 = d; ch1 = p; }
        }
        for (const p of pl) {
          p.anim += dt; if (p.kcd > 0) p.kcd -= dt;
          if (p.state === 'fly') {
            p.vz -= 380 * dt; p.z += p.vz * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.ang += p.va * dt;
            if (p.y < gy + 7) { p.y = gy + 7; p.vy = Math.abs(p.vy) * 0.3; }
            if (p.y > L.H - 2) { p.y = L.H - 2; p.vy = -Math.abs(p.vy) * 0.3; }
            p.x = clamp(p.x, -30, L.W + 30);
            if (p.z <= 0 && p.vz < 0) {
              p.z = 0;
              if (p.vz < -110) { p.vz *= -0.3; p.vx *= 0.5; GW.sfx.thud(p.x); }
              else { p.state = 'down'; p.t = rnd(1.3, 2.4); p.side = Math.random() < 0.5 ? -1 : 1; p.ang = 0; p.x = clamp(p.x, 4, L.playW - 4); if (Math.random() < 0.5) { const l = LINES[(Math.random() * LINES.length) | 0]; sayAt(p, l[0], l[1], 1.8); } }
            }
            continue;
          }
          if (p.state === 'down') { p.t -= dt; if (p.t <= 0) p.state = 'play'; continue; }
          let tx, ty, sp = p.sp;
          const att = p.team ? -1 : 1, own = p.team ? b.gR : b.gL;
          if (this.pause > 0) {
            if (this.cheer > 0 && p.team === this.cheerTeam && !p.gk) { tx = p.x; ty = p.y; p.cheer = true; }
            else { tx = p.hx; ty = p.hy; p.cheer = false; }
          } else {
            p.cheer = false;
            if (p.gk) {
              tx = own + att * 7; ty = clamp(B.y, POST0 + 1, POST1 - 1);
              if (Math.abs(B.x - own) < 30) { tx = B.x - att * 2; ty = B.y; sp = 42; }
            } else if (p === ch0 || p === ch1) { tx = B.x - att * 3; ty = B.y; sp += 6; }
            else { tx = clamp(B.x + att * 46, 26, L.playW - 26); ty = p.hy; }
          }
          const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
          p.mov = d > 1.5;
          if (p.mov) { p.x += dx / d * sp * dt; p.y += dy / d * sp * dt * 0.8; if (Math.abs(dx) > 0.5) p.dir = dx > 0 ? 1 : -1; }
          if (this.pause <= 0 && this.outT <= 0 && p.kcd <= 0 && Math.abs(p.x - B.x) < 4 && Math.abs(p.y - B.y) < 4 && B.z < 5) this.kick(p);
        }
        // passers-by kick the ball too
        if (this.skcd > 0) this.skcd -= dt;
        else if (B.z < 4) {
          const S = A.students;
          for (let i = 0; i < S.length; i++) {
            const s = S[i];
            if (s.state !== 'walk' && s.state !== 'flee' && s.state !== 'approach' && s.state !== 'exit' && s.state !== 'idle' && s.state !== 'phone') continue;
            if (Math.abs(s.x - B.x) > 3 || Math.abs(s.y - B.y) > 3) continue;
            B.vx = (s.dir || 1) * rnd(70, 140); B.vy = rnd(-40, 40); B.vz = rnd(10, 60);
            this.skcd = 0.5; tone({ type: 'sine', f0: 170, f1: 90, dur: 0.06, gain: 0.07, pan: pan(B.x) });
            break;
          }
        }
        return true;
      },
      onBlast(x, y, r, power, core) {
        const B = ball, bx = B.x, by = B.y - B.z - 1, d = Math.hypot(bx - x, by - y) + 0.01;
        if (d < r + 3) {
          const f = power * (1 - d / (r + 3)) * (core > 0 ? 1.4 : 0.9) + 40;
          B.vx += (bx - x) / d * f; B.vy += rnd(-30, 30); B.vz += f * (core > 0 ? 0.9 : 0.35) + 30;
          tone({ type: 'sine', f0: 220, f1: 110, dur: 0.07, gain: 0.07, pan: pan(bx) });
        }
        for (const p of pl) {
          if (p.state === 'fly') continue;
          const dx = p.x - x, dy = (p.y - 5 - p.z) - y, dd = Math.hypot(dx, dy) + 0.01;
          if (dd > r) continue;
          const f = power * (1 - dd / r);
          if (f < 25) continue;
          p.state = 'fly'; p.vx = dx / dd * f * 0.8 + rnd(-20, 20); p.vy = rnd(-20, 20); p.vz = f * 0.6 + 40; p.va = rnd(-10, 10); p.z = Math.max(p.z, 1);
        }
      },
      drawPlayer(ctx, p, t) {
        const fh = p.sheet.fh, row = p.dir > 0 ? 0 : 1;
        let f = 0;
        if (p.state === 'play') f = p.cheer ? (((p.anim * 6) | 0) % 2 ? 3 : 4) : p.mov ? (((p.anim * (p.sp / 5)) | 0) % 2 ? 1 : 2) : 0;
        else if (p.state === 'fly') f = 3;
        ctx.fillStyle = 'rgba(20,40,20,0.35)'; ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y), 5, 1);
        if (p.state === 'fly' || p.state === 'down') {
          ctx.save();
          if (p.state === 'down') { ctx.translate(Math.round(p.x), Math.round(p.y) - 3); ctx.rotate(p.side * Math.PI / 2); }
          else { ctx.translate(Math.round(p.x), Math.round(p.y - p.z) - 5); ctx.rotate(p.ang); }
          ctx.drawImage(p.sheet, f * 7, row * fh, 7, fh, -4, -Math.round(fh / 2), 7, fh);
          ctx.restore();
          if (p.state === 'down') { ctx.fillStyle = '#ffe14a'; for (let k = 0; k < 2; k++) { const a = t * 6 + k * Math.PI; ctx.fillRect(Math.round(p.x + p.side * 4 + Math.cos(a) * 3), Math.round(p.y - 6 + Math.sin(a) * 1.2), 1, 1); } }
        } else ctx.drawImage(p.sheet, f * 7, row * fh, 7, fh, Math.round(p.x) - 3, Math.round(p.y - p.z) - fh + 1, 7, fh);
      },
      draw(ctx, t) {
        ctx.drawImage(gcL, b.gL - 9, gy + 10);
        ctx.drawImage(gcR, b.gR, gy + 10);
        // sort the six players by depth (insertion sort, no allocation)
        for (let i = 1; i < order.length; i++) { const v = order[i]; let j = i - 1; while (j >= 0 && order[j].y > v.y) { order[j + 1] = order[j]; j--; } order[j + 1] = v; }
        const B = ball, bx = Math.round(B.x), by = Math.round(B.y);
        ctx.fillStyle = 'rgba(20,40,20,0.4)'; ctx.fillRect(bx - 1, by, 3, 1);
        let drawn = false;
        for (let i = 0; i < order.length; i++) {
          if (!drawn && order[i].y > B.y) { this.drawBall(ctx, t); drawn = true; }
          this.drawPlayer(ctx, order[i], t);
        }
        if (!drawn) this.drawBall(ctx, t);
      },
      drawBall(ctx, t) {
        const B = ball, x = Math.round(B.x), y = Math.round(B.y - B.z) - 2;
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = '#1b1b1b'; const sp = ((B.x * 0.6) | 0) & 3; ctx.fillRect(x - 1 + (sp & 1) * 2, y - 1 + (sp >> 1) * 2, 1, 1); ctx.fillRect(x, y, 1, 1);
      },
      drawE(ctx, t) {
        // scoreboard, while its frame stands
        const Bd = b.board;
        let ok = 0;
        for (let i = 0; i < 6; i++) if (Wd.frontSolidAt(Bd.x + 4 + i * 13, Bd.y + 3 + (i % 3) * 6)) ok++;
        if (ok >= 5) {
          const key = this.s0 + ':' + this.s1 + (en() ? 'e' : 'r');
          if (key !== boardKey) {
            boardKey = key;
            const t1 = en() ? 'AKHMAT' : 'АХМАТ', t2 = en() ? 'GUESTS' : 'ГОСТИ', sc = this.s0 + ':' + this.s1;
            boardCan = canvasFrom(Bd.w, Bd.h, o => {
              o.rect(0, 0, Bd.w, Bd.h, hx('#0b0f14'));
              o.rect(0, 0, Bd.w, 1, hx('#1e8a4b'));
              o.text(t1, 2, 2, '#8ff0b4'); o.text(t2, Bd.w - 2 - GW.font.width(t2), 2, '#ffffff');
              o.textS(sc, (Bd.w - GW.font.width(sc) * 2) >> 1, 9, 2, hx('#ffe14a'));
            });
          }
          ctx.globalAlpha = 0.95; ctx.drawImage(boardCan, Bd.x, Bd.y); ctx.globalAlpha = 1;
          if (this.cheer > 0 && ((t * 8) | 0) % 2) { ctx.fillStyle = 'rgba(255,225,74,0.35)'; ctx.fillRect(Bd.x, Bd.y, Bd.w, Bd.h); }
        }
        // the crowd: flags and phone flashes after a goal, a few lights at night
        const n = this.cheer > 0 ? 40 : dark() > 0.4 ? 5 : 0;
        if (n) {
          const fr = (t * 10) | 0;
          for (let i = 0; i < n; i++) {
            const k = ((i * 37 + fr * 13) % 80) * 2, x = seats[k], y = seats[k + 1];
            if (!Wd.frontSolidAt(x, y)) continue;
            ctx.fillStyle = this.cheer > 0 ? (i % 3 ? '#ffffff' : '#38d27a') : '#e8f4ff';
            ctx.fillRect(x, y, 1, 1);
          }
        }
      },
    });
  }

  // ======================= ЦВЕТОЧНЫЙ ПАРК =======================
  // After photos of the Flower Park: red ring arches lined with flowers, topiary giraffe, lion and
  // elephants, palms, flower beds and patterned paving, a glass orangery, Grozny-City towers and
  // a small ferris wheel behind. Swings, a trampoline and a soda machine to play with.
  SC.flowers = { id: 'flowers', ru: 'ЦВЕТОЧНЫЙ ПАРК', en: 'FLOWER PARK', props: {} };
  SC.flowers.layout = function (L) {
    const cx = L.cx = Math.round(L.playW / 2), gy = L.gy;
    const b = L.b = { cx, bx0: cx - 38, bx1: cx + 38, ax0: cx - 14, ax1: cx + 14, top: gy - 70 };
    b.doorX0 = cx - 7; b.doorX1 = cx + 7;
    b.ringX = cx - 158; b.swingX = cx - 52; b.vendX = cx + 48;
    b.trampX = Math.min(L.playW - 18, cx + 176);
  };
  SC.flowers.staticBg = function (L, pb, pl) { const o = penL(L, pb, pl); parkTrees(o, L, 7, 1.25); lamps(o, L, 37, L.gy - 5); };
  function smallWheel(o, cx, cy, R, gy) {
    const leg = hx('#8d969e'), rim = hx('#e8ecef'), spk = hx('#aab3ba');
    const CAB = ['#d42a30', '#e0b23a', '#2f6aa0', '#3c9a52'].map(hx);
    for (const s of [-1, 1]) o.line(cx + s * Math.round(R * 0.55), gy - 1, cx, cy, leg, 2);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; o.line(cx, cy, cx + Math.cos(a) * R, cy + Math.sin(a) * R, spk, 1); }
    for (let k = 0; k < 400; k++) { const a = k / 400 * TAU; o.set(Math.round(cx + Math.cos(a) * R), Math.round(cy + Math.sin(a) * R), rim); }
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU + 0.13, x = Math.round(cx + Math.cos(a) * R), y = Math.round(cy + Math.sin(a) * R);
      o.rect(x, y, 1, 2, spk); o.rect(x - 1, y + 2, 3, 3, CAB[i % 4]); o.lit(x, y + 3, hx('#ffe9b5'));
      o.lit(x, y, LED.length ? hx(LED[i % LED.length]) : 0);
    }
    o.ell(cx, cy, 2, 2, leg);
  }
  SC.flowers.back = function (L, pb, pl) {
    const gy = L.gy, b = L.b, cx = b.cx;
    let x = -6;
    while (x < L.W) {
      const w = 22 + ((hash2(x, 41) * 18) | 0), h = 30 + ((hash2(x, 43) * 30) | 0);
      KIT.block(L, pb, pl, x, w, gy - h, gy - 1, { wall: hash2(x, 45) < 0.5 ? '#dcd5c6' : '#c9d0d6', litP: 0.35 });
      x += w + 14 + ((hash2(x, 47) * 26) | 0);
    }
    KIT.gcTower(L, pb, pl, cx + 64, 26, gy - 176, gy - 1, 'clock');
    KIT.gcTower(L, pb, pl, cx + 96, 20, gy - 140, gy - 1, 'res');
    KIT.gcTower(L, pb, pl, cx + 122, 24, gy - 156, gy - 1, 'dome');
    smallWheel(penL(L, pb, pl), cx - 34, gy - 62, 30, gy);
  };
  const grassAt = (x, y) => { const h = hash2(x, y); return h < 0.16 ? hx('#5aa04a') : h > 0.82 ? hx('#2f6a2c') : hx('#3f8a3a'); };
  const FLOW = ['#e8344a', '#ff7aa8', '#ffd23a', '#ffffff', '#b45ad8', '#ff8a2a'];
  function ringArch(o, cx, gy, R) {
    const cy = gy - 1 - R;
    for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > R + 0.5 || d < R - 8) continue;
      let c;
      if (d > R - 0.8) c = hx('#a81c24');
      else if (d > R - 4) c = hx('#d8262e');
      else if (d > R - 5) c = hx('#f4f1ea');
      else c = hash2(x, y) < 0.45 ? hx(FLOW[(hash2(y, x) * FLOW.length) | 0]) : grassAt(x, y);
      o.set(x, y, c);
    }
    o.rect(cx - 6, gy - 3, 13, 3, hx('#9b958a'));
  }
  // a heart-shaped arch: red band, flowers inside the band, open in the middle
  function heartArch(o, cx, gy, sz) {
    const inH = (u, v) => { const q = u * u + v * v - 1; return q * q * q - u * u * v * v * v <= 0; };
    const cy = gy - 1 - Math.round(sz * 1.05);
    for (let y = cy - Math.round(sz * 1.4); y < gy; y++) for (let x = cx - Math.round(sz * 1.3); x <= cx + Math.round(sz * 1.3); x++) {
      const u = (x - cx) / sz, v = -(y - cy) / sz + 0.15;
      if (!inH(u * 0.95, v * 0.95)) continue;
      const s1 = sz / (sz - 1), s4 = sz / (sz - 4), s6 = sz / (sz - 6.5);
      let c;
      if (!inH(u * 0.95 * s1, v * 0.95 * s1)) c = hx('#a81c24');
      else if (!inH(u * 0.95 * s4, v * 0.95 * s4)) c = hx('#d8262e');
      else if (!inH(u * 0.95 * s6, v * 0.95 * s6)) c = hash2(x, y) < 0.45 ? hx(FLOW[(hash2(y, x) * FLOW.length) | 0]) : grassAt(x, y);
      else continue;
      o.set(x, y, c);
    }
    o.rect(cx - 5, gy - 3, 11, 3, hx('#9b958a'));
  }
  function topiary(o, kind, x, gy) {
    const g = (px, py) => o.set(px, py, grassAt(px, py));
    const blob = (cx, cy, rx, ry) => { for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) if ((i * i) / (rx * rx + 0.3) + (j * j) / (ry * ry + 0.3) <= 1) g(cx + i, cy + j); };
    const leg = (lx, y0, w) => { for (let y = y0; y < gy; y++) for (let i = 0; i < w; i++) g(lx + i, y); };
    if (kind === 'giraffe') {
      blob(x, gy - 22, 10, 5);
      for (const lx of [x - 8, x - 5, x + 4, x + 7]) leg(lx, gy - 18, 2);
      for (let k = 0; k < 26; k++) { const px = x + 6 + Math.round(k * 0.3), py = gy - 24 - k; g(px, py); g(px + 1, py); g(px + 2, py); }
      blob(x + 15, gy - 51, 4, 2); g(x + 13, gy - 55); g(x + 13, gy - 54); g(x + 15, gy - 55); g(x + 15, gy - 54);
      for (let k = 0; k < 6; k++) g(x - 10 - (k >> 2), gy - 22 + k);
    } else if (kind === 'lion') {
      blob(x, gy - 9, 9, 4);
      for (const lx of [x - 7, x - 4, x + 3, x + 6]) leg(lx, gy - 6, 2);
      blob(x + 9, gy - 13, 6, 6); blob(x + 13, gy - 12, 3, 2);
      for (let k = 0; k < 7; k++) g(x - 9 - k, gy - 11 - (k > 4 ? k - 4 : 0));
      o.rect(x - 17, gy - 15, 2, 2, hx('#2f6a2c'));
    } else {
      blob(x, gy - 13, 10, 7);
      for (const lx of [x - 8, x - 4, x + 3, x + 6]) leg(lx, gy - 7, 3);
      blob(x + 10, gy - 15, 5, 5); blob(x + 6, gy - 15, 3, 5);
      for (let k = 0; k < 9; k++) { g(x + 14, gy - 13 + k); g(x + 15, gy - 13 + k); }
      g(x + 16, gy - 5); g(x + 16, gy - 4);
      o.rect(x + 15, gy - 11, 2, 1, hx('#f4f1ea'));
    }
  }
  function palm(o, x, gy, h) {
    const tr = hx('#7a5a3a'), trD = hx('#5e4329'), fr = hx('#3f8f3c'), frD = hx('#2c6b2a');
    let px = x;
    for (let k = 0; k < h; k++) { const y = gy - 1 - k; px = x + Math.round(Math.sin(k * 0.06) * 2); o.set(px, y, k % 3 ? tr : trD); o.set(px + 1, y, trD); }
    const tx = px, ty = gy - h;
    for (let f = 0; f < 7; f++) {
      const a = -Math.PI / 2 + (f - 3) * 0.48, len = 13 + (f % 2) * 3;
      for (let k = 0; k < len; k++) {
        const u = k / len, xx = tx + Math.cos(a) * k, yy = ty + Math.sin(a) * k * 0.6 + u * u * 9;
        o.set(Math.round(xx), Math.round(yy), k % 2 ? fr : frD);
        if (k > 2 && k % 2 === 0) o.set(Math.round(xx), Math.round(yy) + 1, frD);
      }
    }
    o.rect(tx - 1, ty - 1, 3, 2, hx('#5e4329'));
  }
  function orangery(o, L) {
    const gy = L.gy, b = L.b, cx = b.cx, x0 = b.bx0, x1 = b.bx1, wallTop = gy - 28;
    const fr = hx('#f4f5f2'), frD = hx('#cfd3d1'), gl = hx('#b7dcd6'), glD = hx('#8fc1ba'), glH = hx('#e3f4f1');
    for (let y = wallTop; y < gy; y++) for (let x = x0; x <= x1; x++) {
      const i = x - x0, r = y - wallTop;
      let c = (i % 8 === 0 || r % 9 === 0) ? fr : (((x + y * 2) % 19) < 2 ? glH : gl);
      if (c === gl && r > 13 && hash2(x >> 1, y >> 1) < 0.55) c = grassAt(x, y);
      o.set(x, y, c);
      if (c !== fr && hash2(i >> 3, 9) < 0.6) o.lit(x, y, hx('#f2ffd8'));
    }
    const rx = (x1 - x0) / 2, ry = 22;
    for (let y = wallTop - ry; y < wallTop; y++) for (let x = x0; x <= x1; x++) {
      const u = (x - cx) / rx, v = (wallTop - y) / ry;
      if (u * u + v * v > 1) continue;
      let c = Math.abs(x - cx) % 7 === 0 || (wallTop - y) % 6 === 0 ? fr : (((x - y) % 13) < 2 ? glH : (v > 0.7 ? glD : gl));
      if (u * u + v * v > 0.86) c = frD;
      o.set(x, y, c);
      if (c === gl || c === glD) o.lit(x, y, hx('#e9ffd2'));
    }
    o.rect(x0 - 2, gy - 2, x1 - x0 + 5, 2, frD);
    o.rect(cx, wallTop - ry - 3, 1, 3, frD);
    for (let y = gy - 16; y < gy; y++) for (let x = cx - 7; x < cx + 7; x++) { o.set(x, y, (x - cx) % 7 === 0 ? fr : hx('#2d4a40')); o.lit(x, y, hx('#ffe6a8')); }
    const label = 'ЦВЕТОЧНЫЙ ПАРК', tw = GW.font.width(label), tx = cx - Math.round(tw / 2), ty = wallTop + 3;
    o.rect(tx - 2, ty - 1, tw + 4, 7, hx('#2f7a3a'));
    o.text(label, tx, ty, '#ffffff', '#f4ffe8');
  }
  SC.flowers.front = function (L, pb, pl) {
    const o = penL(L, pb, pl), gy = L.gy, b = L.b, cx = b.cx;
    ringArch(o, b.ringX, gy, 24);
    heartArch(o, b.ringX + 36, gy, 15);
    ringArch(o, b.ringX + 70, gy, 17);
    ringArch(o, b.ringX + 96, gy, 21);
    palm(o, Math.max(8, b.ringX - 28), gy, 46);
    orangery(o, L);
    topiary(o, 'giraffe', cx + 70, gy);
    palm(o, cx + 88, gy, 40);
    topiary(o, 'lion', cx + 106, gy);
    topiary(o, 'elephant', cx + 128, gy);
    topiary(o, 'elephant', cx + 150, gy);
  };
  SC.flowers.ground = function (L, p) {
    const o = pen(L.W, L.H, p, null), gy = L.gy;
    for (let y = gy; y < L.H; y++) {
      const r = y - gy;
      for (let x = 0; x < L.W; x++) {
        let c;
        if (r < 18) {
          // paving with a pattern of rings
          const cxp = ((x + 8) % 16) - 8, cyp = ((r + 3) % 9) - 4;
          const d = Math.abs(Math.hypot(cxp, cyp * 1.8) - 5);
          c = d < 0.7 ? hx('#c3a98a') : hx('#d8d0c2');
          if (r === 0) c = hx('#a9a194');
        } else if (r < 26) c = hash2(x, y) < 0.42 ? hx(FLOW[(hash2(y, x * 3) * FLOW.length) | 0]) : grassAt(x, y);
        else if (r === 26) c = hx('#9b958a');
        else if (r < 47) {
          const h = hash2(x * 5, y);
          c = h < 0.12 ? hx('#45474c') : h > 0.9 ? hx('#333539') : hx('#3c3e43');
          if (r === 29 || r === 45) c = hx('#6e7075');
          if (r === 37 && (x % 14) < 7) c = hx('#d8d2c3');
        } else if (r === 47) c = hx('#a9a397');
        else if (r === 48) c = hx('#8b867b');
        else { c = hx('#cfc7b8'); if ((r - 49) % 4 === 3) c = hx('#b9b1a2'); }
        o.set(x, y, c);
      }
    }
  };
  SC.flowers.setup = function (L) {
    hookOnce();
    const b = L.b;
    stripProps(p => Math.abs(p.x - b.trampX) > 16 && Math.abs(p.x - b.swingX) > 14 && Math.abs(p.x - b.vendX) > 10);
    swingSet(L, b.swingX);
    trampoline(L, b.trampX);
    vending(L, b.vendX, L.gy + 4, 'soda');
  };

  // Swings: people stop by and ride; after a while they jump off at full swing (and fly). A blast
  // can loop the swing right over the top bar.
  function swingSet(L, x) {
    const gy = L.gy, A = GW.actors, top = gy - 20, len = 17;
    const frame = canvasFrom(27, 31, o => {
      const c = hx('#2f6aa0'), cD = hx('#24527c');
      o.line(13, 1, 3, 30, cD, 1); o.line(13, 1, 23, 30, cD, 1);
      o.line(12, 1, 1, 30, c, 2); o.line(13, 1, 24, 30, c, 2);
      o.rect(11, 0, 5, 2, hx('#8d969e'));
      o.rect(5, 18, 17, 1, cD);
    });
    const seats = [{ th: 0.3, w: 0, rider: null, t: 0, z: 0 }, { th: -0.2, w: 0, rider: null, t: 0, z: 1 }];
    return ent({
      k: 'swings', x, y: top, chk: 0,
      release(s, boost) {
        const r = s.rider; if (!r) return;
        s.rider = null;
        const sx = x + Math.sin(s.th) * len, sy = top + 1 + Math.cos(s.th) * len;
        const v = s.w * len;
        r.x = sx; r.y = sy; r.state = 'walk'; r.alpha = 1; r.ly = clamp(r.ly || L.laneTop, L.laneTop, L.laneBot);
        A.students.push(r);
        A.launch(r, Math.cos(s.th) * v * 2.4 + (boost || 0), -Math.abs(v) * 2.2 - 90 - Math.abs(boost || 0) * 0.6, rnd(-9, 9));
        r.bubble = 1.2; r.bubbleCh = '!';
        tone({ type: 'sine', f0: 400, f1: 900, dur: 0.25, gain: 0.05, pan: pan(sx) });
      },
      update(dt) {
        dt *= TS();
        for (const s of seats) {
          let acc = -10 * Math.sin(s.th) - 0.25 * s.w;
          if (s.rider && Math.abs(s.th) < 0.35 && Math.abs(s.w) < 4.2) acc += 3.2 * Math.sign(s.w || 1);
          s.w += acc * dt; s.th += s.w * dt;
          if (s.th > Math.PI) s.th -= TAU; else if (s.th < -Math.PI) s.th += TAU;
          if (s.rider) { s.t -= dt; if (s.t <= 0 && Math.abs(s.th) < 0.25 && s.w * (s.rider.dir || 1) > 2) this.release(s, 0); }
        }
        if ((this.chk -= dt) <= 0) {
          this.chk = 0.6;
          const S = A.students;
          for (const s of seats) {
            if (s.rider || Math.random() > 0.3) continue;
            for (let i = 0; i < S.length; i++) {
              const p = S[i];
              if (p.state !== 'walk' || p.goal !== 'pass' || Math.abs(p.x - x) > 4) continue;
              S.splice(i, 1); s.rider = p; s.t = rnd(6, 12); s.w = (p.dir || 1) * 2; break;
            }
          }
        }
        return true;
      },
      onBlast(bx, by, r, power, core) {
        for (const s of seats) {
          const sx = x + Math.sin(s.th) * len, sy = top + 1 + Math.cos(s.th) * len;
          const d = Math.hypot(sx - bx, sy - by);
          if (d > r + 6) continue;
          const imp = power / 22 * (1 - d / (r + 6)) * (sx >= bx ? 1 : -1);
          s.w += imp;
          if (s.rider && Math.abs(imp) > 1.5) this.release(s, imp * 25);
        }
      },
      drawU(ctx) {
        ctx.drawImage(frame, x - 13, top);
        for (const s of seats) {
          const sx = Math.round(x + Math.sin(s.th) * len), sy = Math.round(top + 1 + Math.cos(s.th) * len);
          ctx.fillStyle = s.z ? '#7d858c' : '#aab2b9';
          for (let k = 2; k < len; k += 2) ctx.fillRect(Math.round(x + Math.sin(s.th) * k), Math.round(top + 1 + Math.cos(s.th) * k), 1, 1);
          if (s.rider) { const r = s.rider, fh = r.sheet.fh || 11; ctx.drawImage(r.sheet, 0, ((r.dir || 1) > 0 ? 0 : 1) * fh, 7, fh, sx - 3, sy - fh + 4, 7, fh); }
          ctx.fillStyle = s.z ? '#8f1b20' : '#c8282e'; ctx.fillRect(sx - 2, sy, 5, 1);
        }
      },
    });
  }

  // Trampoline: anyone walking across bounces high; whoever falls on it bounces again.
  function trampoline(L, x) {
    const A = GW.actors, ty = L.gy + 13, rx = 12;
    const base = canvasFrom(27, 9, o => {
      const leg = hx('#3a3d42');
      for (const lx of [2, 7, 19, 24]) o.rect(lx, 3, 1, 6, leg);
      o.rect(0, 1, 27, 3, hx('#2f6aa0')); o.rect(1, 1, 25, 1, hx('#4f8ccc'));
    });
    return ent({
      k: 'trampoline', x, y: ty, dip: 0,
      boing(k) { this.dip = Math.max(this.dip, k); tone({ type: 'sine', f0: 160, f1: 520, dur: 0.18, gain: 0.07, pan: pan(x) }); },
      update(dt) {
        dt *= TS();
        this.dip = Math.max(0, this.dip - dt * 12);
        const S = A.students, now = realT();
        for (let i = 0; i < S.length; i++) {
          const s = S[i];
          if (Math.abs(s.x - x) > rx || Math.abs((s.ly || s.y) - ty) > 6) continue;
          if (s.state === 'walk' || s.state === 'flee' || s.state === 'approach' || s.state === 'exit') {
            if (now - (s._tramp || -9) < 2.5) continue;
            s._tramp = now; s._tb = 0;
            A.launch(s, (s.dir || 1) * rnd(20, 45), -rnd(230, 300), rnd(-6, 6));
            this.boing(3);
          } else if (s.state === 'fly' && s.vy > 0 && s.y >= ty - 10 && s.y <= ty - 2 && (s._tb | 0) < 6) {
            s._tb = (s._tb | 0) + 1;
            s.vy = -clamp(Math.abs(s.vy) * 0.95, 170, 320); s.vx *= 0.7;
            this.boing(4);
          }
        }
        return true;
      },
      onBlast(bx, by, r) { if (Math.hypot(bx - x, by - ty) < r + 10) this.dip = 6; },
      drawU(ctx) {
        const X = Math.round(x), Y = ty - 9;
        ctx.drawImage(base, X - 13, Y + 1);
        const d = Math.round(this.dip);
        ctx.fillStyle = '#15171a';
        ctx.fillRect(X - 11, Y + 2, 23, 1);
        if (d > 0) { ctx.fillRect(X - 7, Y + 2 + Math.min(d, 2), 15, 1); ctx.fillRect(X - 3, Y + 2 + d, 7, 1); }
      },
    });
  }

  // Vending machine. Shoot it and it spits a can; blow it up and it topples and sprays cans.
  // People slip on rolling cans. kind: 'soda' (red) or 'coffee' (black, paper cups).
  function vending(L, x, y, kind) {
    const A = GW.actors, coffee = kind === 'coffee';
    const body = coffee ? '#1d1e22' : '#c8202a', bodyD = coffee ? '#111215' : '#8f1720';
    const img = canvasFrom(13, 23, o => {
      o.rect(0, 0, 13, 23, hx(body)); o.rect(12, 0, 1, 23, hx(bodyD)); o.rect(0, 0, 13, 1, hx(bodyD));
      o.rect(2, 2, 7, 12, hx('#20262c'));
      const CANS = coffee ? ['#6b4a2e', '#d9c7a8', '#3a2a1e'] : ['#c8202a', '#2f6aa0', '#e0b23a', '#3c9a52', '#f2f2ee'];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) o.rect(3 + c * 2, 3 + r * 3, 1, 2, hx(CANS[(r * 3 + c) % CANS.length]));
      o.rect(10, 3, 1, 8, hx('#c9ced3')); for (let k = 0; k < 4; k++) o.set(10, 4 + k * 2, hx('#3a3d42'));
      o.rect(2, 16, 9, 3, hx('#101214')); o.rect(3, 17, 7, 1, hx('#2b2f34'));
      if (coffee) o.text('К', 4, 2, '#f2e6c8'); else o.rect(2, 20, 9, 1, hx('#f2f2ee'));
    });
    const pool = [];
    for (let i = 0; i < 24; i++) pool.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, col: '#fff' });
    const COLS = coffee ? ['#f2efe6', '#f2efe6', '#e8d8b8'] : ['#c8202a', '#2f6aa0', '#e0b23a', '#3c9a52', '#f2f2ee'];
    return ent({
      k: 'vending', x, y, ang: 0, va: 0, fall: 0, clank: 0,
      spit(n, dir) {
        for (let k = 0; k < n; k++) {
          const c = pool.find(p => !p.on); if (!c) return;
          c.on = true; c.x = x + dir * 3; c.y = y + rnd(-1, 4); c.z = 6; c.vx = dir * rnd(40, 110); c.vy = rnd(-10, 25); c.vz = rnd(20, 90); c.t = rnd(9, 12);
          c.col = COLS[(Math.random() * COLS.length) | 0];
        }
        tone({ type: 'square', f0: 520, f1: 260, dur: 0.08, gain: 0.04, pan: pan(x) });
      },
      update(dt) {
        dt *= TS();
        if (this.fall) { this.ang += this.va * dt; if (Math.abs(this.ang) >= Math.PI / 2) { this.ang = this.fall * Math.PI / 2; if (this.va) { GW.sfx.thud(x); GW.fx.addShake(2); } this.va = 0; } }
        if (this.clank > 0) this.clank -= dt;
        const S = A.students;
        for (let i = 0; i < pool.length; i++) {
          const c = pool[i]; if (!c.on) continue;
          c.t -= dt; if (c.t <= 0) { c.on = false; continue; }
          c.vz -= 380 * dt; c.z += c.vz * dt;
          if (c.z <= 0) { c.z = 0; if (c.vz < -40) { c.vz = -c.vz * 0.35; if (this.clank <= 0) { this.clank = 0.08; tone({ type: 'triangle', f0: 1700, f1: 1200, dur: 0.04, gain: 0.025, pan: pan(c.x) }); } } else c.vz = 0; }
          if (c.z === 0) { c.vx -= c.vx * Math.min(1, 1.4 * dt); c.vy -= c.vy * Math.min(1, 2 * dt); }
          c.x += c.vx * dt; c.y = clamp(c.y + c.vy * dt, L.gy + 2, L.gy + 20);
          for (let j = 0; j < S.length; j++) {
            const s = S[j];
            if ((s.state !== 'walk' && s.state !== 'flee') || Math.abs(s.x - c.x) > 2 || Math.abs(s.y - c.y) > 3) continue;
            A.launch(s, (s.dir || 1) * rnd(40, 70), -rnd(110, 160), (s.dir || 1) * rnd(6, 10));
            c.vx = (s.dir || 1) * rnd(60, 100); c.vz = 30;
          }
        }
        return true;
      },
      onBlast(bx, by, r, power, core) {
        const d = Math.hypot(bx - x, by - (y - 11));
        if (core <= 0) { if (Math.abs(bx - x) < 8 && by > y - 25 && by < y + 2) this.spit(Math.random() < 0.4 ? 2 : 1, bx < x ? 1 : -1); return; }
        if (d > r + 8) return;
        this.spit(6 + ((Math.random() * 5) | 0), bx < x ? 1 : -1);
        if (!this.fall) { this.fall = bx < x ? 1 : -1; this.va = this.fall * 4; }
      },
      onRebuild() { this.fall = 0; this.ang = 0; this.va = 0; },
      drawU(ctx) {
        if (this.ang) { ctx.save(); ctx.translate(x + (this.fall > 0 ? 6 : -6), y); ctx.rotate(this.ang); ctx.drawImage(img, this.fall > 0 ? -12 : 0, -23); ctx.restore(); }
        else ctx.drawImage(img, x - 6, y - 23);
        for (let i = 0; i < pool.length; i++) { const c = pool[i]; if (!c.on) continue; ctx.fillStyle = c.col; ctx.fillRect(Math.round(c.x), Math.round(c.y - c.z) - 2, 1, 2); ctx.fillStyle = '#c9ced3'; ctx.fillRect(Math.round(c.x), Math.round(c.y - c.z) - 3, 1, 1); }
      },
      drawE(ctx) {
        if (this.ang || dark() < 0.35) return;
        ctx.globalAlpha = 0.5; ctx.fillStyle = coffee ? '#ffd9a0' : '#e8f6ff'; ctx.fillRect(x - 4, y - 21, 7, 12); ctx.globalAlpha = 1;
      },
    });
  }

  // @@SCENES@@
})();
