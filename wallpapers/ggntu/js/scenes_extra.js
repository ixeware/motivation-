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
      const w = 20 + ((hash2(x, 31) * 16) | 0), h = 34 + ((hash2(x, 33) * 44) | 0);
      KIT.block(L, pb, pl, x, w, gy - h, gy - 1, { wall: hash2(x, 35) < 0.5 ? '#e7e2d6' : '#d5dbe0', litP: 0.38, balcony: i % 2 === 0 });
      x += w + 10 + ((hash2(x, 37) * 22) | 0); i++;
    }
    // towers of the new quarter by the lake
    KIT.block(L, pb, pl, b.wx - 62, 18, gy - 116, gy - 1, { wall: '#eef0f2', win: '#3a5c7a', litP: 0.45, fh: 6 });
    KIT.block(L, pb, pl, b.wx + 40, 16, gy - 98, gy - 1, { wall: '#e9e4d8', win: '#3a5c7a', litP: 0.45, fh: 6 });
    KIT.block(L, pb, pl, b.cx - 96, 20, gy - 104, gy - 1, { wall: '#e9e4d8', win: '#4e6475', litP: 0.4, fh: 6, balcony: true });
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
    o.text(label, tx, ty, '#ffffff', '#bfe8ff');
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
  };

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
    const G = 300, H0 = Math.min(62, by - 40);
    const DAY = ['rgba(236,248,252,0.85)', 'rgba(214,240,248,0.6)', 'rgba(255,255,255,0.4)'];
    const NIGHT = ['#3f8cff', '#7a5cff', '#ff4fc8', '#45d7ff', '#9a6bff', '#ff73d9'];
    function jet(ctx, i, t, col) {
      const hh = h[i]; if (hh < 3) return;
      const v = Math.sqrt(2 * G * hh), vx = Math.sin(th[i]) * v, vy = Math.cos(th[i]) * v;
      const T = 2 * vy / G, m = Math.max(6, Math.min(26, (hh / 2.2) | 0));
      const ph = (t * 1.6 + i * 0.13) % 1;
      for (let k = 0; k < m; k++) {
        const tau = ((k + ph) / m) * T;
        const py = by - (vy * tau - 0.5 * G * tau * tau);
        if (py > by) continue;
        if (!col) ctx.fillStyle = DAY[k % 3];
        ctx.fillRect(Math.round(jx[i] + vx * tau), Math.round(py), 1, !col && k < 3 ? 2 : 1);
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

  // @@SCENES@@
})();
