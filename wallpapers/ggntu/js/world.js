'use strict';
// World: layout, sky, background, the destructible building bitmap, rubble heap, floor decals, rebuild.
var GW = window.GW || (window.GW = {});

(function () {
  // ---------- utilities ----------
  function rgba32(r, g, b, a) { return (((a === undefined ? 255 : a) << 24) | (b << 16) | (g << 8) | r) >>> 0; }
  function hexRGB(h) {
    h = h.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function hex32(h) { const c = hexRGB(h); return rgba32(c[0], c[1], c[2], 255); }
  let cssCache = new Map();
  function css32(v) {
    let s = cssCache.get(v);
    if (!s) {
      if (cssCache.size > 6000) cssCache = new Map();
      s = 'rgb(' + (v & 255) + ',' + ((v >>> 8) & 255) + ',' + ((v >>> 16) & 255) + ')';
      cssCache.set(v, s);
    }
    return s;
  }
  function mk(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    return { c, x };
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function hash2(x, y) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function mix32(c, k) { // darken/lighten an rgba32 by factor k
    const r = Math.min(255, (c & 255) * k) | 0, g = Math.min(255, ((c >>> 8) & 255) * k) | 0, b = Math.min(255, ((c >>> 16) & 255) * k) | 0;
    return rgba32(r, g, b, (c >>> 24) & 255);
  }
  function blend32(c, h, t) { // blend rgba32 toward hex color h
    const o = hexRGB(h);
    return rgba32(lerp(c & 255, o[0], t) | 0, lerp((c >>> 8) & 255, o[1], t) | 0, lerp((c >>> 16) & 255, o[2], t) | 0, 255);
  }
  function lerpHex(a, b, t) {
    const x = hexRGB(a), y = hexRGB(b);
    return [lerp(x[0], y[0], t) | 0, lerp(x[1], y[1], t) | 0, lerp(x[2], y[2], t) | 0];
  }
  function rgbStr(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }

  // Pixel buffer that can be flushed to a canvas.
  function painter(w, h) {
    const img = new ImageData(w, h);
    const p = new Uint32Array(img.data.buffer);
    return {
      img, p, w, h,
      set(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < w && y < h) p[y * w + x] = c; },
      get(x, y) { x |= 0; y |= 0; return (x >= 0 && y >= 0 && x < w && y < h) ? p[y * w + x] : 0; },
      rect(x, y, ww, hh, c) {
        for (let j = Math.max(0, y); j < Math.min(h, y + hh); j++)
          for (let i = Math.max(0, x); i < Math.min(w, x + ww); i++) p[j * w + i] = c;
      },
      // fake 2D context so GW.font can draw into the buffer
      ctx() {
        const self = this; let cur = 0;
        return { set fillStyle(v) { cur = hex32(v); }, fillRect(x, y, ww, hh) { self.rect(x, y, ww, hh, cur); } };
      },
    };
  }

  GW.util = { rgba32, hex32, hexRGB, css32, mk, rnd, clamp, lerp, hash2, mix32, blend32, lerpHex, rgbStr, painter };

  const world = GW.world = {};
  let L = null;

  // ---------- init ----------
  world.init = function (W, H, menuW, sceneId) {
    L = world.L = { W, H, menuW, playW: W - menuW };
    L.gy = H - 56;
    const sc = world.scene = GW.scenes[sceneId] || GW.scenes.ggntu;
    sc.layout(L);
    const b = L.b;
    if (b.doorX0 === undefined) { b.doorX0 = b.cx - 8; b.doorX1 = b.cx + 8; }

    // lanes
    L.laneTop = L.gy + 7; L.laneBot = L.gy + 18;
    L.carLaneFar = L.gy + 36; L.carLaneNear = L.gy + 45;

    world.sky = mk(W, H);
    world.skyKey = '';
    world.genStars();
    world.genClouds();
    world.genBackground();
    world.genGround();
    world.vis = new Uint8Array(W * H);
    world.stack = new Int32Array(W * H);
    world.dist = new Uint16Array(W * H);
    BQ = Array.from({ length: NB }, () => new Int32Array(W * H));
    world.chunks = [];
    // destructible layers: the city behind (back) and the main building (front)
    L.rooms = [];
    L.curLayer = 'back';
    world.back = newLayer('back');
    if (sc.back) sc.back(L, world.back.b, world.back.lit, (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) world.back.anch[(y | 0) * W + (x | 0)] = 1; });
    finalizeLayer(world.back);
    L.curLayer = 'front';
    world.front = newLayer('front');
    sc.front(L, world.front.b, world.front.lit);
    finalizeLayer(world.front);
    // rooms behind the facades
    if (GW.interiors) { GW.interiors.build(L, world.back, 'back'); GW.interiors.build(L, world.front, 'front'); }
    if (b.poleTop != null) for (let y = b.poleTop - 2; y <= b.roofApex + 1; y++) for (let x = b.cx - 1; x <= b.cx + 1; x++) world.front.protect[y * W + x] = 1;
    world.layers = [world.front, world.back];
    L.bb = world.front.bb;

    world.decal = mk(W, H);
    world.heap = painter(W, H);
    world.heapCan = mk(W, H);
    world.heapTop = new Int16Array(W).fill(L.gy);
    world.heapDirty = null;
    world.checkT = 0;
    world.lastHit = -999;
    world.dirtyAny = false;
    world.rb = { active: false };
    world.decalAlpha = 1;
  };

  // ---------- sky & time of day ----------
  const SKY = [
    [0, '#060a1a', '#141c3a', 0.84],
    [4.6, '#0a1230', '#2a2c55', 0.78],
    [5.6, '#2a3a6b', '#b07478', 0.5],
    [6.6, '#5179b8', '#f3b07a', 0.2],
    [8, '#4f97dc', '#c3e2f4', 0],
    [13, '#3a87da', '#b5dcf6', 0],
    [17, '#4a8bd0', '#ead7aa', 0.03],
    [18.7, '#3b4f8f', '#f08a58', 0.22],
    [19.6, '#1e2654', '#9a4d62', 0.52],
    [20.8, '#0b1130', '#2a2448', 0.78],
    [24, '#060a1a', '#141c3a', 0.84],
  ];

  world.setTime = function (hour) {
    let i = 0;
    while (i < SKY.length - 2 && SKY[i + 1][0] <= hour) i++;
    const a = SKY[i], b = SKY[i + 1];
    const t = clamp((hour - a[0]) / (b[0] - a[0]), 0, 1);
    const top = lerpHex(a[1], b[1], t), bot = lerpHex(a[2], b[2], t);
    const dark = lerp(a[3], b[3], t);
    let warm = 0;
    if (hour > 17 && hour < 20.5) warm = Math.sin(clamp((hour - 17) / 3.5, 0, 1) * Math.PI);
    if (hour > 4.8 && hour < 7.6) warm = Math.max(warm, Math.sin(clamp((hour - 4.8) / 2.8, 0, 1) * Math.PI));
    const night = lerpHex('#ffffff', '#45518c', dark);
    const tint = [lerp(night[0], 255, warm * 0.25) | 0, lerp(night[1], 196, warm * 0.3) | 0, lerp(night[2], 150, warm * 0.35) | 0];
    world.tod = { hour, top, bot, dark, warm, tint };
    const key = top.join() + bot.join();
    if (key !== world.skyKey) {
      world.skyKey = key;
      const g = world.sky.x.createLinearGradient(0, 0, 0, L.gy);
      g.addColorStop(0, rgbStr(top)); g.addColorStop(1, rgbStr(bot));
      world.sky.x.fillStyle = g;
      world.sky.x.fillRect(0, 0, L.W, L.H);
    }
  };

  world.genStars = function () {
    world.stars = [];
    for (let i = 0; i < 110; i++) world.stars.push({ x: rnd(0, L.W) | 0, y: rnd(0, L.gy - 70) | 0, b: rnd(0.3, 1), p: rnd(0, 6), big: Math.random() < 0.07 });
  };

  world.genClouds = function () {
    world.clouds = [];
    for (let i = 0; i < 6; i++) {
      const w = rnd(22, 52) | 0, h = rnd(7, 13) | 0;
      const pc = painter(w, h + 2);
      const white = hex32('#ffffff'), shade = hex32('#dbe3ec'), shade2 = hex32('#c5d0dc');
      const blobs = [];
      for (let k = 0; k < 5; k++) blobs.push([rnd(h * 0.6, w - h * 0.6), rnd(h * 0.45, h * 0.75), rnd(h * 0.3, h * 0.55)]);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let inside = false;
        for (const bl of blobs) { const dx = x - bl[0], dy = (y - bl[1]) * 1.3; if (dx * dx + dy * dy < bl[2] * bl[2]) { inside = true; break; } }
        if (y >= h * 0.72 && x > 2 && x < w - 3) inside = true;
        if (inside) pc.set(x, y, y > h * 0.8 ? shade2 : y > h * 0.62 ? shade : white);
      }
      const c = mk(w, h + 2); c.x.putImageData(pc.img, 0, 0);
      world.clouds.push({ c: c.c, x: rnd(-40, L.W), y: rnd(8, Math.max(12, L.gy - 150)), v: rnd(1.2, 3.5) });
    }
  };

  // ---------- background: mountains, tower on a hill, dome, derrick, city towers ----------
  world.genBackground = function () {
    if (world.scene.indoor) {
      // interiors draw their own back wall; no sky, mountains or city
      const pb0 = painter(L.W, L.H), pl0 = painter(L.W, L.H);
      if (world.scene.staticBg) world.scene.staticBg(L, pb0, pl0);
      world.bg = mk(L.W, L.H); world.bg.x.putImageData(pb0.img, 0, 0);
      world.bgLit = mk(L.W, L.H); world.bgLit.x.putImageData(pl0.img, 0, 0);
      return;
    }
    const { W, H, gy } = L;
    const pb = painter(W, H), pl = painter(W, H);
    const ph = [rnd(0, 6), rnd(0, 6), rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    const snow = hex32('#eef3f8'), snowS = hex32('#cfdbe6');
    for (let x = 0; x < W; x++) {
      const h = 50 + 20 * Math.sin(x * 0.011 + ph[0]) + 13 * Math.sin(x * 0.029 + ph[1]) + 6 * Math.sin(x * 0.083 + ph[2]);
      const top = Math.round(gy - 50 - h);
      for (let y = top; y < gy; y++) {
        const d = y - top;
        const k = (y - top) / (gy - top);
        let c = lerpHex('#8aa0b8', '#b9cad9', k * 0.9);
        let col = rgba32(c[0], c[1], c[2]);
        if (h > 56 && d < (h - 56) * 0.5 + 2 && hash2(x, y) > 0.12) col = (hash2(x + 7, y) > 0.7) ? snowS : snow;
        else if (hash2(x, y) > 0.93) col = mix32(col, 0.94);
        pb.set(x, y, col);
      }
      const h2 = 20 + 9 * Math.sin(x * 0.021 + ph[3]) + 5 * Math.sin(x * 0.06 + ph[4]);
      const top2 = Math.round(gy - 34 - h2);
      for (let y = top2; y < gy; y++) {
        const k = (y - top2) / (gy - top2);
        const c = lerpHex('#6f8d7b', '#9db3a6', k * 0.8);
        let col = rgba32(c[0], c[1], c[2]);
        if (hash2(x * 3, y) > 0.9) col = mix32(col, 0.92);
        pb.set(x, y, col);
      }
    }
    // low distant city blocks
    for (let x = 0; x < W;) {
      const w = (rnd(6, 16)) | 0, hh = (rnd(5, 14)) | 0;
      const shade = rnd(0.85, 1.0);
      const base = mix32(hex32('#a7b2bd'), shade);
      for (let y = gy - 70 - hh; y < gy - 60; y++) for (let i = x; i < x + w && i < W; i++) {
        pb.set(i, y, base);
        if ((i - x) % 3 === 1 && (y - (gy - 70 - hh)) % 3 === 1 && hash2(i, y) < 0.35) pl.set(i, y, hex32(hash2(y, i) < 0.5 ? '#ffd98a' : '#e9f2ff'));
      }
      x += w + ((rnd(0, 3)) | 0);
    }

    // indestructible landmarks of the scene, if a scene has any
    if (world.scene.staticBg) world.scene.staticBg(L, pb, pl);
    world.bg = mk(W, H); world.bg.x.putImageData(pb.img, 0, 0);
    world.bgLit = mk(W, H); world.bgLit.x.putImageData(pl.img, 0, 0);
  };

  // ---------- ground: plaza, steps, lawn, road, sidewalk ----------
  world.genGround = function () {
    const { W, H, gy } = L; const b = L.b;
    const p = painter(W, H);
    if (world.scene.ground) { world.scene.ground(L, p); world.ground = mk(W, H); world.ground.x.putImageData(p.img, 0, 0); return; }
    const plaza = hex32('#cec7b9'), tileH = hex32('#bbb3a5'), tileV = hex32('#c1b9ab'), shadow = hex32('#a39b8d'), shadow2 = hex32('#b6ae9f');
    for (let y = gy; y < H; y++) {
      const r = y - gy;
      for (let x = 0; x < W; x++) {
        let c;
        if (r < 20) {
          c = plaza;
          if (r % 5 === 4) c = tileH;
          else if ((x + ((r / 5) | 0) % 2 * 6) % 12 === 0) c = tileV;
          if (x >= b.bx0 && x < b.bx1) { if (r === 0) c = shadow; else if (r === 1) c = shadow2; }
          if (x >= b.ax0 - 12 && x < b.ax1 + 12 && r < 7) {
            c = (r % 2 === 0) ? hex32('#e6e0d4') : hex32('#a9a193');
            if (x === b.ax0 - 12 || x === b.ax1 + 11) c = hex32('#9c9487');
          }
        } else if (r === 20) c = hex32('#bab3a6');
        else if (r < 27) {
          const hsh = hash2(x, y);
          c = hsh < 0.2 ? hex32('#5f9c47') : hsh > 0.86 ? hex32('#3f7631') : hex32('#4f8a3b');
        } else if (r === 27) c = hex32('#8e897f');
        else if (r < 47) {
          const hsh = hash2(x * 5, y);
          c = hsh < 0.12 ? hex32('#45474c') : hsh > 0.9 ? hex32('#333539') : hex32('#3c3e43');
          if (r === 29 || r === 45) c = hex32('#6e7075');
          if (r === 37 && (x % 14) < 7) c = hex32('#d8d2c3');
        } else if (r === 47) c = hex32('#a9a397');
        else if (r === 48) c = hex32('#8b867b');
        else {
          c = hex32('#b6ae9f');
          if ((r - 49) % 4 === 3) c = hex32('#a49c8e');
          else if ((x + ((r - 49) >> 2) % 2 * 5) % 10 === 0) c = hex32('#aba395');
        }
        p.set(x, y, c);
      }
    }
    world.ground = mk(W, H); world.ground.x.putImageData(p.img, 0, 0);
  };

  // ---------- the building (destructible) ----------
  // ---------- destructible layers ----------
  // Each layer: pixel buffer b (alpha 255 = facade, 254 = exposed interior), night lights,
  // anchors (pixels standing on the ground), original copy for the rebuild.
  function newLayer(name) {
    const W = L.W, H = L.H;
    return { name, b: painter(W, H), lit: painter(W, H), anch: new Uint8Array(W * H), dirty: null, dmg: null, need: false, total: 0, intact: 0 };
  }
  function finalizeLayer(ly) {
    const W = L.W, H = L.H, P = ly.b.p;
    let x0 = W, y0 = H, x1 = -1, y1 = -1, n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (P[y * W + x] >>> 24) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (!n) { x0 = 0; y0 = 0; x1 = 1; y1 = 1; }
    ly.bb = { x0: Math.max(1, x0 - 1), y0: Math.max(1, y0 - 1), x1: Math.min(W - 2, x1 + 1), y1: Math.min(L.gy - 1, Math.max(y1, 1)) };
    for (let x = 0; x < W; x++) { const i = (L.gy - 1) * W + x; if (P[i] >>> 24) ly.anch[i] = 1; }
    const prot = ly.protect = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!(P[i] >>> 24)) continue;
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && (P[i + dy * W + dx] >>> 24)) k++;
      if (k <= 3) prot[i] = 1;
    }
    const gl = ly.glass = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) if ((P[i] >>> 24) === 255 && isGlassCol(P[i])) gl[i] = 1;
    computeLimits(ly);
    ly.orig = new Uint32Array(P);
    ly.litOrig = new Uint32Array(ly.lit.p);
    ly.can = mk(W, H); ly.can.x.putImageData(ly.b.img, 0, 0);
    ly.litCan = mk(W, H); ly.litCan.x.putImageData(ly.lit.img, 0, 0);
    ly.total = n; ly.intact = n;
  }
  function grow(r, x0, y0, x1, y1) {
    if (!r) return { x0, y0, x1, y1 };
    r.x0 = Math.min(r.x0, x0); r.y0 = Math.min(r.y0, y0); r.x1 = Math.max(r.x1, x1); r.y1 = Math.max(r.y1, y1);
    return r;
  }
  function markDirty(ly, x0, y0, x1, y1) {
    x0 = clamp(x0 | 0, 0, L.W - 1); x1 = clamp(Math.ceil(x1), 0, L.W - 1);
    y0 = clamp(y0 | 0, 0, L.H - 1); y1 = clamp(Math.ceil(y1), 0, L.H - 1);
    ly.dirty = grow(ly.dirty, x0, y0, x1, y1);
  }
  function markDmg(ly, x0, y0, x1, y1) { ly.dmg = grow(ly.dmg, x0, y0, x1, y1); ly.need = true; }
  function markHeap(x0, y0, x1, y1) {
    x0 = clamp(x0 | 0, 0, L.W - 1); x1 = clamp(Math.ceil(x1), 0, L.W - 1);
    y0 = clamp(y0 | 0, 0, L.H - 1); y1 = clamp(Math.ceil(y1), 0, L.H - 1);
    world.heapDirty = grow(world.heapDirty, x0, y0, x1, y1);
  }
  world.markDirty = (x0, y0, x1, y1) => markDirty(world.front, x0, y0, x1, y1);

  function inb(x, y) { return x >= 0 && y >= 0 && x < L.W && y < L.H; }
  function layerAt(x, y) {
    const i = y * L.W + x;
    if (world.front.b.p[i] >>> 24) return world.front;
    if (world.back.b.p[i] >>> 24) return world.back;
    return null;
  }
  world.layerAt = (x, y) => { x |= 0; y |= 0; return inb(x, y) ? layerAt(x, y) : null; };
  world.solidAt = function (x, y) {
    x |= 0; y |= 0;
    if (!inb(x, y)) return false;
    const i = y * L.W + x;
    return (world.front.b.p[i] >>> 24) !== 0 || (world.back.b.p[i] >>> 24) !== 0;
  };
  world.frontSolidAt = function (x, y) { x |= 0; y |= 0; return inb(x, y) && (world.front.b.p[y * L.W + x] >>> 24) !== 0; };
  world.heapAt = function (x, y) {
    x |= 0; y |= 0;
    if (x < 0 || x >= L.W) return false;
    return y >= world.heapTop[x] && y < L.gy;
  };
  world.anySolidNear = function (x, y, r) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (world.solidAt(x + i, y + j)) return true;
    return false;
  };
  world.pixel = function (x, y) { x |= 0; y |= 0; if (!inb(x, y)) return 0; const ly = layerAt(x, y); return ly ? ly.b.p[y * L.W + x] : 0; };

  // world.quiet is set while fires burn: slow fire damage does not reset the rebuild timer
  function hit() { if (!world.quiet) world.lastHit = performance.now() / 1000; world.dirtyAny = true; }
  world.hit = hit;

  // Interior (exposed rooms behind the facade) is marked with alpha 254.
  const INT_A = 254;
  function interiorAt(x, y) {
    const r = ((L.gy - y) % 13 + 13) % 13;
    let c;
    if (r === 0) c = [112, 102, 92];
    else if (r === 1) c = [34, 29, 26];
    else {
      const h = hash2(x >> 2, y >> 3);
      c = h < 0.3 ? [62, 54, 48] : h < 0.6 ? [55, 48, 43] : [48, 42, 38];
      if (r >= 10 && hash2(x, y) < 0.15) c = [80, 72, 64];
    }
    return rgba32(c[0], c[1], c[2], INT_A);
  }
  // the room behind a facade pixel: painted interiors (interiors.js) or the generic fill
  function innerAt(ly, i, x, y) { const v = ly.inner ? ly.inner[i] : 0; return v || interiorAt(x, y); }
  world.interiorAt = (x, y, ly) => { x |= 0; y |= 0; ly = ly || world.front; return innerAt(ly, y * L.W + x, x, y); };
  const isFacade = c => (c >>> 24) === 255;

  function removeIn(ly, x, y) {
    const i = y * L.W + x; const c = ly.b.p[i];
    if (!(c >>> 24)) return 0;
    if (isFacade(c)) ly.intact--;
    ly.b.p[i] = 0; ly.lit.p[i] = 0;
    markDirty(ly, x, y, x, y); markDmg(ly, x, y, x, y);
    hit();
    return c;
  }
  // Remove one building pixel (front first). Returns its colour (0 if it was empty).
  world.removePixel = function (x, y) {
    x |= 0; y |= 0;
    if (!inb(x, y)) return 0;
    const ly = layerAt(x, y);
    return ly ? removeIn(ly, x, y) : 0;
  };

  function scorched(c, k) {
    const r = (c & 255) * k * 1.02, g = ((c >>> 8) & 255) * k * 0.95, bl = ((c >>> 16) & 255) * k * 0.88;
    return rgba32(Math.max(14, r | 0), Math.max(12, g | 0), Math.max(10, bl | 0), (c >>> 24) & 255);
  }
  world.scorchPixel = function (x, y, k) {
    x |= 0; y |= 0;
    if (!inb(x, y)) return;
    const ly = layerAt(x, y);
    if (!ly) return;
    const i = y * L.W + x;
    ly.b.p[i] = scorched(ly.b.p[i], k);
    ly.lit.p[i] = 0;
    markDirty(ly, x, y, x, y); hit();
  };
  world.tintPixel = function (x, y, hex, t) {
    x |= 0; y |= 0;
    if (!inb(x, y)) return;
    const ly = layerAt(x, y);
    if (!ly) return;
    const i = y * L.W + x; const c = ly.b.p[i];
    ly.b.p[i] = ((blend32(c, hex, t) & 0x00ffffff) | (c & 0xff000000)) >>> 0; ly.lit.p[i] = 0;
    markDirty(ly, x, y, x, y); hit();
  };
  // Write a colour into an existing pixel (keeps facade/interior state). Used by weather and effects.
  world.paintPixel = function (x, y, col32) {
    x |= 0; y |= 0;
    if (!inb(x, y)) return;
    const ly = layerAt(x, y);
    if (!ly) return;
    const i = y * L.W + x;
    ly.b.p[i] = ((col32 & 0x00ffffff) | (ly.b.p[i] & 0xff000000)) >>> 0;
    markDirty(ly, x, y, x, y);
  };

  function carveLayer(ly, cx, cy, r, o, isBack) {
    const W = L.W, P = ly.b.p, LP = ly.lit.p;
    const scorch = o.scorch === undefined ? 2.2 : o.scorch;
    const core = o.core === undefined ? r * 0.55 : o.core;
    const R = r + scorch + 1;
    const bb = ly.bb;
    const x0 = Math.max(bb.x0, Math.floor(cx - R)), x1 = Math.min(bb.x1, Math.ceil(cx + R));
    const y0 = Math.max(bb.y0, Math.floor(cy - R)), y1 = Math.min(bb.y1, Math.ceil(cy + R));
    if (x1 < x0 || y1 < y0) return 0;
    const maxDeb = (o.debris === undefined ? Math.min(360, 16 + r * r * 1.3) : o.debris) * (isBack ? 0.5 : 1);
    const pSpawn = Math.min(1, maxDeb / (3.3 * r * r + 2));
    const speed = o.speed === undefined ? (50 + r * 9) : o.speed;
    let removed = 0, hits = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; const c = P[i];
      if (!(c >>> 24)) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const jag = r > 2.5 ? (hash2(x, y) * 1.8 - 0.9) : 0;
      if (d <= r + jag) {
        hits++;
        const facade = isFacade(c);
        if (facade) ly.intact--;
        if (d <= core + jag * 0.5 || !facade) { P[i] = 0; removed++; LP[i] = 0; }
        else { P[i] = innerAt(ly, i, x, y); LP[i] = ly.innerLit ? ly.innerLit[i] : 0; }
        if (Math.random() < pSpawn && GW.fx) {
          const nx = d > 0.01 ? dx / d : rnd(-1, 1), ny = d > 0.01 ? dy / d : rnd(-1, 1);
          const s = speed * rnd(0.3, 1.1);
          const vx = (o.vx || 0) + nx * s + rnd(-15, 15);
          const vy = (o.vy || 0) + ny * s - rnd(10, 60) * (o.lift === undefined ? 1 : o.lift);
          const floorY = isBack ? -1 : (Math.random() < 0.72 ? null : rnd(L.gy + 2, L.gy + 44));
          GW.fx.debris(x + 0.5, y + 0.5, vx, vy, c, floorY);
        }
      } else if (scorch > 0 && d <= r + jag + scorch) {
        P[i] = scorched(c, 0.5 + 0.35 * ((d - r) / scorch));
        LP[i] = 0;
      }
    }
    markDirty(ly, x0, y0, x1, y1);
    if (removed) markDmg(ly, x0, y0, x1, y1);
    if (r >= 1.5 && o.glass !== false) hits += shatterGlass(ly, cx, cy, r, isBack);
    return hits;
  }

  // glass panes around a hole pop out of their frames and rain down as glitter
  let lastGlass = 0;
  function shatterGlass(ly, cx, cy, r, isBack) {
    const W = L.W, P = ly.b.p, LP = ly.lit.p, G = ly.glass, bb = ly.bb;
    const gr = r * 1.6 + 3;
    const x0 = Math.max(bb.x0, Math.floor(cx - gr)), x1 = Math.min(bb.x1, Math.ceil(cx + gr));
    const y0 = Math.max(bb.y0, Math.floor(cy - gr)), y1 = Math.min(bb.y1, Math.ceil(cy + gr));
    if (x1 < x0 || y1 < y0) return 0;
    let n = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (!G[i] || (P[i] >>> 24) !== 255) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.sqrt(dx * dx + dy * dy);
      if (d > gr || Math.random() > 1 - 0.7 * Math.max(0, d - r) / (gr - r)) continue;
      const c = P[i];
      P[i] = innerAt(ly, i, x, y); LP[i] = ly.innerLit ? ly.innerLit[i] : 0; ly.intact--; n++;
      if (GW.fx && Math.random() < 0.3) {
        const s = rnd(30, 110), k = 1 / (d + 0.1);
        GW.fx.debris(x + 0.5, y + 0.5, dx * k * s + rnd(-20, 20), dy * k * s - rnd(10, 50), mix32(c, 1.35), isBack ? -1 : rnd(L.gy + 2, L.gy + 44));
      }
    }
    if (n) {
      markDirty(ly, x0, y0, x1, y1);
      const now = performance.now() / 1000;
      if (n > 5 && now - lastGlass > 0.12) { lastGlass = now; GW.sfx.glass(cx); }
    }
    return n;
  }

  // Circular blast. Inside `core` everything goes; between core and r the facade is knocked
  // off and the rooms behind it show. The city behind is hit where the main building is
  // not in the way, and by big blasts.
  world.carve = function (cx, cy, r, o) {
    o = o || {};
    // o.layer: 'front' or 'back' hits only that layer (giants in the background, etc.)
    if (o.layer === 'back' || o.layer === 'front') {
      const h = carveLayer(o.layer === 'back' ? world.back : world.front, cx, cy, r, o, o.layer === 'back');
      if (o.layer === 'front' && o.heap !== false) world.carveHeap(cx, cy, r);
      if (h) hit();
      return h;
    }
    const frontHere = world.frontSolidAt(cx, cy);
    let hits = carveLayer(world.front, cx, cy, r, o, false);
    if (!frontHere || r >= 12 || o.through) hits += carveLayer(world.back, cx, cy, frontHere && !o.through ? r * 0.75 : r, o, true);
    if (o.heap !== false) world.carveHeap(cx, cy, r);
    if (hits || cy >= L.gy - 1) hit();
    return hits;
  };

  // Cut along a segment (slashes, beams). Returns pixels hit.
  world.carveLine = function (x0, y0, x1, y1, r, o) {
    o = o || {};
    const len = Math.hypot(x1 - x0, y1 - y0);
    const step = Math.max(0.8, r * 0.7);
    const n = Math.max(1, Math.ceil(len / step));
    const deb = o.debris === undefined ? Math.max(1, Math.round(6 * r)) : o.debris;
    let hits = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      hits += world.carve(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, Object.assign({}, o, { debris: deb, scorch: o.scorch === undefined ? 0.6 : o.scorch }));
    }
    return hits;
  };

  world.carveHeap = function (cx, cy, r) {
    const W = L.W, hp = world.heap.p, top = world.heapTop;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    let any = false;
    for (let x = x0; x <= x1; x++) {
      if (top[x] >= L.gy) continue;
      const dx = x + 0.5 - cx;
      const h = Math.sqrt(Math.max(0, r * r - dx * dx));
      const ya = Math.max(top[x], Math.floor(cy - h)), yb = Math.min(L.gy - 1, Math.ceil(cy + h));
      if (yb < ya) continue;
      let cleared = 0;
      for (let y = ya; y <= yb; y++) {
        const i = y * W + x;
        if (hp[i]) {
          if (Math.random() < 0.08 && GW.fx) GW.fx.debris(x, y, rnd(-60, 60), rnd(-120, -30), hp[i], null);
          hp[i] = 0; cleared++;
        }
      }
      if (cleared) {
        any = true;
        const col = [];
        for (let y = top[x]; y < L.gy; y++) { const i = y * W + x; if (hp[i]) col.push(hp[i]); hp[i] = 0; }
        let y = L.gy - 1;
        for (let k = col.length - 1; k >= 0; k--) hp[(y--) * W + x] = col[k];
        markHeap(x, top[x], x, L.gy - 1);
        top[x] = L.gy - col.length;
      }
    }
    if (any) hit();
  };

  // Add one rubble pixel at column x, sliding down the pile (angle of repose).
  world.heapAdd = function (x, c) {
    const W = L.W, top = world.heapTop;
    x = clamp(Math.round(x), 0, W - 1);
    for (let k = 0; k < 24; k++) {
      const h = top[x];
      const l = x > 0 ? top[x - 1] : -1, rgt = x < W - 1 ? top[x + 1] : -1;
      const canL = l - h >= 2, canR = rgt - h >= 2;
      if (canL && canR) x += Math.random() < 0.5 ? -1 : 1;
      else if (canL) x -= 1;
      else if (canR) x += 1;
      else break;
    }
    const y = top[x] - 1;
    if (y < 2) return;
    top[x] = y;
    const i = y * W + x;
    world.heap.p[i] = c;
    markHeap(x, y, x, y);
    if (world.front.lit.p[i]) { world.front.lit.p[i] = 0; markDirty(world.front, x, y, x, y); }
    world.dirtyAny = true;
  };

  // ---------- floor decals ----------
  function pxEllipse(ctx, cx, cy, rx, ry, color) {
    ctx.fillStyle = color;
    for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++) {
      const w = rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry)));
      if (w < 0.5) continue;
      ctx.fillRect(Math.round(cx - w), Math.round(cy + y), Math.round(w * 2), 1);
    }
  }
  world.pxEllipse = pxEllipse;
  world.inWater = (y) => L.waterY !== undefined && y >= L.waterY - 1;
  world.crater = function (x, y, r) {
    if (y < L.gy + 1) y = L.gy + 1 + Math.min(4, r * 0.2);
    if (world.inWater(y)) return;
    const ctx = world.decal.x;
    const rx = r * 1.15, ry = Math.max(1.5, r * 0.32);
    pxEllipse(ctx, x, y, rx + 3, ry + 1.5, 'rgba(40,32,26,0.35)');
    pxEllipse(ctx, x, y, rx, ry, '#3a332c');
    pxEllipse(ctx, x, y + ry * 0.2, rx * 0.7, ry * 0.6, '#231f1b');
    ctx.fillStyle = '#857a6b';
    for (let i = 0; i < r * 3; i++) {
      const a = Math.random() * Math.PI * 2, d = rnd(1, 1.5);
      ctx.fillRect(Math.round(x + Math.cos(a) * rx * d), Math.round(y + Math.sin(a) * ry * d), 1, 1);
    }
    hit();
  };
  world.scorchFloor = function (x, y, r) {
    if (y < L.gy || world.inWater(y)) return;
    pxEllipse(world.decal.x, x, y, r * 1.2, Math.max(1, r * 0.35), 'rgba(25,20,16,0.28)');
    hit();
  };
  world.decalDot = function (x, y, c) {
    if (y < L.gy || y >= L.H || world.inWater(y)) return;
    const ctx = world.decal.x;
    ctx.fillStyle = typeof c === 'number' ? css32(c) : c;
    ctx.fillRect(x | 0, y | 0, 1, 1);
    world.dirtyAny = true;
  };

  // ---------- structural collapse ----------
  // Support is a flood from the anchors (pixels standing on the ground) with a cost: going up
  // is free, going down costs 1 and every pixel sideways costs 3. A pixel whose cheapest load
  // path got longer than in the intact building by more than SPAN pixels of horizontal run has
  // lost its support: long cantilevers and floors bridged over big holes snap off and fall.
  const C_DN = 1, C_SIDE = 3, SPAN = 16, SLACK = SPAN * C_SIDE, NOLIM = 0xfffe;
  // Dial's algorithm needs more buckets than the dearest step (a diagonal down costs C_SIDE + C_DN = 4)
  const NB = C_SIDE + C_DN + 1;
  let BQ = null; const BN = new Int32Array(NB);
  function stressFlood(ly, lim) {
    const W = L.W, P = ly.b.p, vis = world.vis, dist = world.dist, anch = ly.anch, bb = ly.bb;
    for (let y = bb.y0; y <= bb.y1; y++) { vis.fill(0, y * W + bb.x0, y * W + bb.x1 + 1); dist.fill(0xffff, y * W + bb.x0, y * W + bb.x1 + 1); }
    BN.fill(0);
    const cap = BQ[0].length;
    for (let y = bb.y0; y <= bb.y1; y++) for (let x = bb.x0; x <= bb.x1; x++) {
      const i = y * W + x;
      if (anch[i] && (P[i] >>> 24) && BN[0] < cap) { dist[i] = 0; BQ[0][BN[0]++] = i; }
    }
    const relax = (j, nd) => {
      if (vis[j] || nd >= dist[j] || !(P[j] >>> 24)) return;
      if (lim && nd > lim[j]) return;
      dist[j] = nd;
      const q = nd % NB;
      if (BN[q] < cap) BQ[q][BN[q]++] = j;
    };
    let cur = 0, empty = 0;
    while (empty < NB) {
      const b = cur % NB, q = BQ[b];
      if (!BN[b]) { cur++; empty++; continue; }
      empty = 0;
      while (BN[b]) {
        const i = q[--BN[b]];
        if (vis[i] || dist[i] !== cur) continue;
        vis[i] = 1;
        const x = i % W, y = (i / W) | 0;
        const up = y > bb.y0, dn = y < bb.y1, lf = x > bb.x0, rt = x < bb.x1;
        if (up) relax(i - W, cur);
        if (dn) relax(i + W, cur + C_DN);
        if (lf) relax(i - 1, cur + C_SIDE);
        if (rt) relax(i + 1, cur + C_SIDE);
        // diagonal joints hold too (pixel-art outlines, circles, thin struts)
        if (up && lf) relax(i - W - 1, cur + C_SIDE);
        if (up && rt) relax(i - W + 1, cur + C_SIDE);
        if (dn && lf) relax(i + W - 1, cur + C_SIDE + C_DN);
        if (dn && rt) relax(i + W + 1, cur + C_SIDE + C_DN);
      }
      cur++;
    }
  }
  // load-path costs of the intact building: the stress limit of every pixel
  function computeLimits(ly) {
    const W = L.W, H = L.H, P = ly.b.p, dist = world.dist;
    stressFlood(ly, null);
    const lim = ly.lim = new Uint16Array(W * H).fill(NOLIM);
    const bb = ly.bb;
    for (let y = bb.y0; y <= bb.y1; y++) for (let x = bb.x0; x <= bb.x1; x++) {
      const i = y * W + x;
      if ((P[i] >>> 24) && dist[i] !== 0xffff) lim[i] = Math.min(NOLIM, dist[i] + SLACK);
    }
  }

  function structureCheck(ly) {
    const W = L.W, P = ly.b.p, vis = world.vis, st = world.stack;
    const bb = ly.bb;
    // erode one-pixel filaments around recent damage so big pieces do not hang on a thread
    const dr = ly.dmg; ly.dmg = null;
    if (dr) {
      const prot = ly.protect, kill = [];
      const ex0 = Math.max(bb.x0 + 1, dr.x0 - 3), ex1 = Math.min(bb.x1 - 1, dr.x1 + 3);
      const ey0 = Math.max(bb.y0 + 1, dr.y0 - 3), ey1 = Math.min(bb.y1 - 1, dr.y1 + 3);
      for (let y = ey0; y <= ey1; y++) for (let x = ex0; x <= ex1; x++) {
        const i = y * W + x;
        if (!(P[i] >>> 24) || prot[i]) continue;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && (P[i + dy * W + dx] >>> 24)) n++;
        if (n <= 2) kill.push(i);
      }
      for (const i of kill) {
        const x = i % W, y = (i / W) | 0;
        const c = P[i];
        if ((c >>> 24) === 255) ly.intact--;
        P[i] = 0; ly.lit.p[i] = 0;
        if (GW.fx && Math.random() < 0.6) GW.fx.debris(x + 0.5, y + 0.5, rnd(-8, 8), rnd(-6, 4), c, ly === world.back ? -1 : null);
        markDirty(ly, x, y, x, y); markDmg(ly, x, y, x, y);
      }
      if (!kill.length) ly.need = false;
    } else ly.need = false;
    // supported pixels get vis = 1
    stressFlood(ly, ly.lim);
    let sp = 0, comp = null;
    const flood = () => {
      while (sp) {
        const i = st[--sp]; const x = i % W, y = (i / W) | 0;
        if (x > bb.x0) { const j = i - 1; if (!vis[j] && (P[j] >>> 24)) { vis[j] = 2; st[sp++] = j; } }
        if (x < bb.x1) { const j = i + 1; if (!vis[j] && (P[j] >>> 24)) { vis[j] = 2; st[sp++] = j; } }
        if (y > bb.y0) { const j = i - W; if (!vis[j] && (P[j] >>> 24)) { vis[j] = 2; st[sp++] = j; } }
        if (y < bb.y1) { const j = i + W; if (!vis[j] && (P[j] >>> 24)) { vis[j] = 2; st[sp++] = j; } }
        if (x > bb.x0 && x < bb.x1 && y > bb.y0 && y < bb.y1) {
          for (const j of [i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (!vis[j] && (P[j] >>> 24)) { vis[j] = 2; st[sp++] = j; }
        }
        comp.push(i);
      }
    };
    for (let y = bb.y0; y <= bb.y1; y++) for (let x = bb.x0; x <= bb.x1; x++) {
      const i = y * W + x;
      if ((P[i] >>> 24) && !vis[i]) {
        comp = [];
        vis[i] = 2; st[sp++] = i;
        flood();
        makeChunk(ly, comp);
      }
    }
  }
  world.structureCheck = () => world.layers.forEach(structureCheck);

  // ---------- rigid debris ----------
  // Pieces that lost support are rigid bodies: they fall, hit floors and the rubble, bounce,
  // tip over their corners, break into smaller pieces on hard impacts, smash the floors they
  // land on (progressive collapse) and finally lie down as rubble that keeps their shape.
  const MAXCH = 64, GRAV = 320;
  const isGlassCol = (c) => {
    const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
    return b >= g - 4 && b - r >= 22 && b > 40;
  };
  world.isGlassCol = isGlassCol;

  // lx/ly: pixel coordinates in any local frame; (cx, cy) is where the centre of their
  // bounding box goes in the world
  function spawnChunk(lx, lyy, cols, n, o) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let q = 0; q < n; q++) { const x = lx[q], y = lyy[q]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const cv = mk(w, h);
    const img = cv.x.createImageData(w, h);
    const ip = new Uint32Array(img.data.buffer);
    const grid = new Int32Array(w * h);
    const rel = new Int16Array(n * 2), cc = new Uint32Array(n);
    for (let q = 0; q < n; q++) {
      const rx = lx[q] - x0, ry = lyy[q] - y0;
      ip[ry * w + rx] = cols[q]; grid[ry * w + rx] = q + 1;
      rel[q * 2] = rx; rel[q * 2 + 1] = ry; cc[q] = cols[q];
    }
    cv.x.putImageData(img, 0, 0);
    // contact samples: the outline, thinned to at most ~40 points, extremes always kept
    const edge = [];
    let lo = 0, le = 0, ri = 0, tp = 0;
    for (let q = 0; q < n; q++) {
      const x = rel[q * 2], y = rel[q * 2 + 1];
      const b = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !grid[y * w + x - 1] || !grid[y * w + x + 1] || !grid[(y - 1) * w + x] || !grid[(y + 1) * w + x];
      if (b) edge.push(q);
      if (y > rel[lo * 2 + 1]) lo = q;
      if (x < rel[le * 2]) le = q;
      if (x > rel[ri * 2]) ri = q;
      if (y < rel[tp * 2 + 1]) tp = q;
    }
    const step = Math.max(1, Math.ceil(edge.length / 36));
    const pick = [lo, le, ri, tp];
    for (let k = 0; k < edge.length; k += step) pick.push(edge[k]);
    const ns = pick.length, sx = new Float32Array(ns), sy = new Float32Array(ns);
    for (let k = 0; k < ns; k++) { sx[k] = rel[pick[k] * 2] - w / 2 + 0.5; sy[k] = rel[pick[k] * 2 + 1] - h / 2 + 0.5; }
    const c = {
      can: cv.c, w, h, n, rel, cols: cc, grid, back: !!o.back,
      x: o.cx, y: o.cy, vx: o.vx || 0, vy: o.vy || 0, ang: o.ang || 0, va: o.va || 0,
      t: 0, rest: 0, gen: o.gen || 0, ns, sx, sy,
      m: n, I: Math.max(1, n * (w * w + h * h) / 12), lastSt: false, hitT: 0, lastTouch: -9,
    };
    world.chunks.push(c);
    return c;
  }

  function makeChunk(ly, comp) {
    const W = L.W, P = ly.b.p, LP = ly.lit.p;
    const isBack = ly === world.back;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (const i of comp) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    for (const i of comp) if ((P[i] >>> 24) === 255) ly.intact--;
    markDirty(ly, x0, y0, x1, y1); markDmg(ly, x0, y0, x1, y1);
    if (comp.length <= 10) {
      for (const i of comp) { const x = i % W, y = (i / W) | 0; if (GW.fx) GW.fx.debris(x, y, rnd(-20, 20), rnd(-20, 5), P[i], isBack ? -1 : null); P[i] = 0; LP[i] = 0; }
      return;
    }
    const n = comp.length;
    const lx = new Int16Array(n), lyy = new Int16Array(n), cols = new Uint32Array(n);
    let crack = 0;
    for (let k = 0; k < n; k++) {
      const i = comp[k], x = i % W, y = (i / W) | 0;
      lx[k] = x; lyy[k] = y; cols[k] = P[i];
      P[i] = 0; LP[i] = 0;
      // dust where it tears away from what still stands
      if (crack < 30 && GW.fx && (world.vis[i - 1] === 1 || world.vis[i + 1] === 1 || world.vis[i + W] === 1) && Math.random() < 0.25) {
        GW.fx.smoke(x, y, 'dust', rnd(1, 2.5), rnd(-5, 5), rnd(-6, 2), rnd(1.2, 2.4)); crack++;
      }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    spawnChunk(lx, lyy, cols, n, {
      cx: x0 + w / 2, cy: y0 + h / 2, back: isBack,
      vx: rnd(-4, 4), vy: rnd(0, 6), va: rnd(-0.25, 0.25) * Math.min(1, 40 / Math.sqrt(n)),
    });
    if (crack > 4) GW.sfx.crumble(x0 + w / 2, Math.min(1500, n));
    hit();
  }
  world.makeChunk = (comp) => makeChunk(world.front, comp);

  // contact test: outline samples against the floor, the rubble and the building itself.
  // Ground and rubble contacts carry a penetration depth; contacts with the building are
  // resolved by stepping back, which suits a pixel world better than pushing out.
  const R = { n: 0, mx: 0, my: 0, pen: 0, gN: 0, stN: 0, stX: 0, stY: 0, side: 0, sideN: 0, ceil: false };
  function contact(c) {
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang);
    const P = c.back ? world.back.b.p : world.front.b.p;
    const W = L.W, top = world.heapTop, gy = L.gy;
    let n = 0, mx = 0, my = 0, pen = 0, gN = 0, stN = 0, side = 0, sideN = 0, ceil = false;
    for (let k = 0; k < c.ns; k++) {
      const rx = c.sx[k], ry = c.sy[k];
      const dxc = rx * cos - ry * sin, dyc = rx * sin + ry * cos;
      const wx = c.x + dxc, wy = c.y + dyc;
      const ix = Math.floor(wx), iy = Math.floor(wy);
      if (ix < 0 || ix >= W) continue;
      const fl = c.back ? gy : top[ix];
      if (wy >= fl) {
        let p = wy - fl + 0.5;
        if (p > 5) { if (wy < gy) continue; p = wy - gy + 0.5; } // started inside the rubble: sink to the ground
        n++; gN++; mx += dxc; my += dyc; if (p > pen) pen = p;
        continue;
      }
      if (iy < 0 || !(P[iy * W + ix] >>> 24)) continue;
      const adx = Math.abs(dxc);
      if (dyc > adx * 0.35) { n++; stN++; mx += dxc; my += dyc; R.stX = wx; R.stY = wy; }
      else if (dyc < -adx * 0.35) ceil = true;
      else { side += dxc; sideN++; }
    }
    if (!n && !sideN && !ceil) return null;
    R.n = n; R.mx = n ? mx / n : 0; R.my = n ? my / n : 0; R.pen = pen; R.gN = gN; R.stN = stN;
    R.side = sideN ? side / sideN : 0; R.sideN = sideN; R.ceil = ceil;
    return R;
  }
  // remove the building pixels the piece is cutting into (a few per step)
  function shear(c) {
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang);
    const ly = c.back ? world.back : world.front, P = ly.b.p, W = L.W;
    let n = 0;
    for (let k = 0; k < c.ns && n < 8; k++) {
      const rx = c.sx[k], ry = c.sy[k];
      const ix = Math.floor(c.x + rx * cos - ry * sin), iy = Math.floor(c.y + rx * sin + ry * cos);
      if (ix < 1 || iy < 1 || ix >= W - 1 || iy >= L.gy - 1) continue;
      const i = iy * W + ix;
      if (!(P[i] >>> 24)) continue;
      const col = removeIn(ly, ix, iy); n++;
      if (GW.fx && Math.random() < 0.5) GW.fx.debris(ix + 0.5, iy + 0.5, rnd(-25, 25), rnd(-30, 5), col, c.back ? -1 : null);
      if (GW.fx && Math.random() < 0.2) GW.fx.smoke(ix, iy, 'dust', rnd(1, 2), rnd(-6, 6), rnd(-8, 0), rnd(1, 2));
    }
    return n;
  }
  // does the piece overlap the building where it stands now? (pieces that start wedged in
  // are allowed to slide out instead of sticking)
  function overlaps(c) {
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang);
    const P = c.back ? world.back.b.p : world.front.b.p, W = L.W;
    let n = 0;
    for (let k = 0; k < c.ns; k++) {
      const rx = c.sx[k], ry = c.sy[k];
      const ix = Math.floor(c.x + rx * cos - ry * sin), iy = Math.floor(c.y + rx * sin + ry * cos);
      if (ix >= 0 && iy >= 0 && ix < W && iy < L.gy && (P[iy * W + ix] >>> 24)) n++;
    }
    return n;
  }

  let lastThud = 0;
  function impact(c, r, v) {
    const wx = c.x + r.mx, wy = c.y + r.my;
    const now = performance.now() / 1000;
    if (GW.fx) {
      const nd = Math.min(16, 1 + c.n / 140) * Math.min(1, v / 160);
      for (let i = 0; i < nd; i++) GW.fx.smoke(wx + rnd(-c.w / 3, c.w / 3), wy - rnd(0, 3), 'dust', rnd(1.5, 3.5) + (c.back ? 0.5 : 0), rnd(-18, 18), rnd(-14, -2), rnd(1.5, 3));
      if (c.n > 300) GW.fx.addShake(Math.min(4, c.n / 1500 * v / 150) * (c.back ? 0.5 : 1));
    }
    if (now - lastThud > 0.06) { lastThud = now; if (c.n > 400 && v > 120) GW.sfx.crumble(wx, c.n * 0.6); else GW.sfx.thud(wx); }
    if (!c.back && GW.actors && v > 70) GW.actors.blast(wx, Math.max(wy, L.gy + 4), c.w / 2 + 8, Math.min(200, 40 + c.n / 25), { soft: true });
    // landing on a floor of the building smashes it: heavy pieces punch through storey by storey
    if (r.stN) {
      const rr = clamp(Math.sqrt(c.n) * v / 1500, 0, 8);
      if (rr >= 1.3) world.carve(r.stX, r.stY + 1, rr, { layer: c.back ? 'back' : 'front', debris: Math.round(rr * rr * 2), speed: 40, scorch: 0, core: rr, heap: false });
    }
    const breakV = c.gen === 0 ? 80 : c.gen === 1 ? 115 : 165;
    if (c.n >= 36 && v > breakV && c.gen < 3) fracture(c, v, r);
  }

  // break a piece into a few jagged shards (Voronoi cells with noisy borders)
  function fracture(c, v, r) {
    const n = c.n, rel = c.rel, cols = c.cols;
    const k = clamp(Math.round(n / 150 + v / 160), 2, 6);
    const seeds = new Float32Array(k * 2);
    for (let s = 0; s < k; s++) { const q = (Math.random() * n) | 0; seeds[s * 2] = rel[q * 2]; seeds[s * 2 + 1] = rel[q * 2 + 1]; }
    const owner = new Uint8Array(n), counts = new Int32Array(k);
    for (let q = 0; q < n; q++) {
      const x = rel[q * 2], y = rel[q * 2 + 1];
      let best = 0, bd = 1e9;
      for (let s = 0; s < k; s++) {
        const dx = x - seeds[s * 2], dy = y - seeds[s * 2 + 1];
        const d = Math.sqrt(dx * dx + dy * dy) + hash2(x * 3 + s * 17, y * 5 + s * 29) * 4;
        if (d < bd) { bd = d; best = s; }
      }
      owner[q] = best; counts[best]++;
    }
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang);
    const pPart = c.back ? 0.04 : 0.06;
    let glass = 0;
    for (let s = 0; s < k; s++) {
      if (!counts[s]) continue;
      const lx = new Int16Array(counts[s]), lyy = new Int16Array(counts[s]), cl = new Uint32Array(counts[s]);
      let m = 0, gx0 = 1e9, gx1 = -1e9, gy0 = 1e9, gy1 = -1e9;
      for (let q = 0; q < n; q++) {
        if (owner[q] !== s) continue;
        const x = rel[q * 2], y = rel[q * 2 + 1], col = cols[q];
        const ox = x - c.w / 2 + 0.5, oy = y - c.h / 2 + 0.5;
        const wx = c.x + ox * cos - oy * sin, wy = c.y + ox * sin + oy * cos;
        if (isGlassCol(col) && (col >>> 24) === 255 && Math.random() < 0.75) {
          if (GW.fx && Math.random() < 0.35) GW.fx.debris(wx, wy, c.vx + rnd(-50, 50), rnd(-90, -20), mix32(col, 1.35), c.back ? -1 : rnd(L.gy + 2, L.gy + 40));
          glass++; continue;
        }
        if (Math.random() < pPart && GW.fx) { GW.fx.debris(wx, wy, c.vx + rnd(-45, 45), -v * rnd(0.1, 0.45), col, c.back ? -1 : null); continue; }
        lx[m] = x; lyy[m] = y; cl[m] = col; m++;
        if (x < gx0) gx0 = x; if (x > gx1) gx1 = x; if (y < gy0) gy0 = y; if (y > gy1) gy1 = y;
      }
      if (!m) continue;
      const ox = (gx0 + gx1 + 1) / 2 - c.w / 2, oy = (gy0 + gy1 + 1) / 2 - c.h / 2;
      const dxc = ox * cos - oy * sin, dyc = ox * sin + oy * cos;
      if (m < 14) {
        if (GW.fx) for (let q = 0; q < m; q++) GW.fx.debris(c.x + dxc + rnd(-1, 1), c.y + dyc + rnd(-1, 1), c.vx + rnd(-40, 40), -v * rnd(0.1, 0.4), cl[q], c.back ? -1 : null);
        continue;
      }
      const away = Math.sign(dxc - r.mx) || (Math.random() < 0.5 ? -1 : 1);
      spawnChunk(lx.subarray(0, m), lyy.subarray(0, m), cl, m, {
        cx: c.x + dxc, cy: c.y + dyc - 0.5, back: c.back, gen: c.gen + 1, ang: c.ang,
        vx: c.vx - c.va * dyc + away * rnd(10, 45) * Math.min(1.4, v / 150),
        vy: -v * rnd(0.08, 0.3),
        va: c.va * 0.5 + away * rnd(0.6, 2.6) * Math.min(1, 30 / Math.sqrt(m)),
      });
    }
    if (glass > 6) GW.sfx.glass(c.x);
    c.dead = true;
  }

  // the piece comes to rest: its pixels become rubble (or part of the floor it lies on)
  function settle(c) {
    if (c.back) { world.shatter(c); return; }
    const W = L.W, gy = L.gy, hp = world.heap.p, top = world.heapTop;
    const F = world.front, FP = F.b.p, bb = F.bb;
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang);
    const ex = (Math.abs(cos) * c.w + Math.abs(sin) * c.h) / 2 + 1, ey = (Math.abs(sin) * c.w + Math.abs(cos) * c.h) / 2 + 1;
    const xa = Math.max(0, Math.floor(c.x - ex)), xb = Math.min(W - 1, Math.ceil(c.x + ex));
    const ya = Math.max(1, Math.floor(c.y - ey)), yb = Math.min(gy - 1, Math.ceil(c.y + ey));
    const onFloor = c.lastSt;
    const colTop = new Int16Array(xb - xa + 1).fill(-1);
    const colCol = new Uint32Array(xb - xa + 1);
    let stamped = false, glass = 0;
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      // inverse mapping: which pixel of the piece covers this world pixel
      const dx = x + 0.5 - c.x, dy = y + 0.5 - c.y;
      const lx = Math.floor(dx * cos + dy * sin + c.w / 2), lyy = Math.floor(-dx * sin + dy * cos + c.h / 2);
      if (lx < 0 || lyy < 0 || lx >= c.w || lyy >= c.h) continue;
      const q = c.grid[lyy * c.w + lx];
      if (!q) continue;
      const col = c.cols[q - 1];
      // panes survive a soft landing on a storey but not a fall onto the rubble
      if (!onFloor && isGlassCol(col) && (col >>> 24) === 255 && Math.random() < 0.85) { if (Math.random() < 0.08 && GW.fx) GW.fx.debris(x, y, rnd(-30, 30), rnd(-60, -10), mix32(col, 1.35), rnd(gy + 2, gy + 30)); glass++; continue; }
      const i = y * W + x;
      if (FP[i] >>> 24) continue;
      const inBB = x >= bb.x0 && x <= bb.x1 && y >= bb.y0 && y <= bb.y1;
      if (onFloor && inBB && y < top[x]) {
        // lies on a storey: becomes loose interior material of the building
        // big sections that only slumped onto a storey keep their facade; loose bits become rubble
        if ((col >>> 24) === 255 && c.n > 600) { FP[i] = col; F.intact++; }
        else FP[i] = ((col & 0x00ffffff) | (INT_A << 24)) >>> 0;
        F.lit.p[i] = 0;
        markDirty(F, x, y, x, y); markDmg(F, x, y, x, y);
        stamped = true;
      } else {
        if (hp[i]) continue;
        hp[i] = (col | 0xff000000) >>> 0;
        if (y < top[x]) top[x] = y;
        const k = x - xa;
        if (colTop[k] < 0 || y < colTop[k]) { colTop[k] = y; colCol[k] = col; }
      }
    }
    // rubble columns stay solid down to the ground: fill the gaps under the piece with dust
    for (let k = 0; k < colTop.length; k++) {
      if (colTop[k] < 0) continue;
      const x = xa + k;
      let last = colCol[k];
      for (let y = top[x]; y < gy; y++) {
        const i = y * W + x;
        if (hp[i]) last = hp[i];
        else hp[i] = (mix32(last, 0.62) | 0xff000000) >>> 0;
      }
      markHeap(x, top[x], x, gy - 1);
    }
    if (glass > 6) GW.sfx.glass(c.x);
    world.dirtyAny = true;
    if (stamped) hit();
  }
  world.settleChunk = settle;

  // back-layer pieces (far away) end as a puff of dust instead of rubble
  world.shatter = function (c) {
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang);
    const pPart = Math.min(1, (c.back ? 220 : 420) / c.n);
    for (let k = 0; k < c.n; k++) {
      const rx = c.rel[k * 2] - c.w / 2 + 0.5, ry = c.rel[k * 2 + 1] - c.h / 2 + 0.5;
      const px = c.x + rx * cos - ry * sin, py = c.y + rx * sin + ry * cos;
      const col = c.cols[k];
      const r = Math.random();
      if (c.back) { if (r < pPart) GW.fx.debris(px, py, c.vx * 0.3 + rnd(-35, 35), rnd(-70, -10), col, -1); continue; }
      if (r < pPart) GW.fx.debris(px, py, c.vx * 0.4 + rnd(-55, 55), rnd(-110, -15), col, Math.random() < 0.75 ? null : rnd(L.gy + 2, L.gy + 30));
      else if (r < pPart + 0.45) world.heapAdd(px + rnd(-2, 2), col);
    }
    const n = Math.min(40, 3 + c.n / 50);
    for (let i = 0; i < n; i++) GW.fx.smoke(c.x + rnd(-c.w / 2, c.w / 2), Math.min(L.gy - 2, c.y + c.h / 2) - rnd(0, 6), 'dust', rnd(2, 4) + (c.back ? 1 : 0));
    GW.sfx.crumble(c.x, c.n * (c.back ? 0.6 : 1));
    GW.fx.addShake(Math.min(7, 0.8 + c.n / 500) * (c.back ? 0.6 : 1));
    if (!c.back && GW.actors) GW.actors.blast(c.x, L.gy + 6, c.w / 2 + 10, Math.min(220, 60 + c.n / 20), { soft: true });
  };

  function respond(c, r, h) {
    if (r.sideN) {
      // a wall beside the piece: kill the motion into the wall
      const s = Math.sign(r.side);
      if (c.vx * s > 0) c.vx = -c.vx * 0.2;
      c.va *= 0.9;
    }
    if (r.ceil && c.vy < 0) c.vy *= -0.2;
    if (!r.n) return;
    c.lastSt = r.stN > 0;
    if (r.gN) c.y -= Math.min(r.pen, 3);
    const dxc = r.mx, dyc = r.my, m = c.m, I = c.I;
    const vpy = c.vy + c.va * dxc, vpx = c.vx - c.va * dyc;
    if (vpy > 0) {
      if (vpy > 55 && c.hitT <= 0) { c.hitT = 0.08; impact(c, r, vpy); if (c.dead) return; }
      const e = vpy > 70 ? 0.24 : 0;
      const j = (1 + e) * vpy / (1 / m + dxc * dxc / I);
      c.vy -= j / m; c.va -= j * dxc / I;
      // friction against the floor
      let jt = -vpx / (1 / m + dyc * dyc / I);
      const lim = 0.65 * j;
      if (jt > lim) jt = lim; else if (jt < -lim) jt = -lim;
      c.vx += jt / m; c.va -= dyc * jt / I;
    }
    // contact damping: pieces lying on something lose spin and slide quickly
    c.va *= 1 - Math.min(1, 7 * h);
    c.vx *= 1 - Math.min(1, 2 * h);
    if (Math.abs(c.va) < 0.15) c.va = 0;
  }

  world.updateChunks = function (dt) {
    const arr = world.chunks;
    const field = GW.weapons && GW.weapons.hasField();
    for (let k = arr.length - 1; k >= 0; k--) {
      const c = arr[k];
      if (!c) continue;
      c.t += dt; c.hitT -= dt;
      if (c.held) { c.rest = 0; continue; } // carried by a unit or a weapon: the owner moves it
      let pulled = false;
      if (field) { const a = GW.weapons.attract(c, dt, 0.4); if (a === 'eaten') { arr.splice(k, 1); continue; } pulled = !!a; }
      c.vy += GRAV * dt;
      const sp = Math.max(Math.abs(c.vx), Math.abs(c.vy)) * dt + Math.abs(c.va) * dt * Math.max(c.w, c.h) * 0.5;
      const ns = Math.min(6, Math.max(1, Math.ceil(sp / 1.5)));
      const h = dt / ns;
      let touched = false;
      for (let s = 0; s < ns; s++) {
        const ox = c.x, oy = c.y, oa = c.ang;
        c.x += c.vx * h; c.y += c.vy * h; c.ang += c.va * h;
        let r = contact(c);
        // a heavy piece snagged on a jagged edge or balanced on a point crushes it and scrapes on
        // (not while a force field drags it: it would saw its way through the building)
        if (r && !pulled && (r.sideN || r.ceil || (r.stN && r.stN <= 2 && c.n > 150)) && !(r.stN > 2) && shear(c)) {
          c.vy *= 0.96; c.vx *= 0.96;
          if (r.gN) { r.stN = 0; r.sideN = 0; r.ceil = false; } else r = null;
        }
        if (r && (r.stN || r.sideN || r.ceil)) {
          // ran into the building: step back (keep the sideways slide if that is free)
          const nx = c.x, ny = c.y, na = c.ang;
          c.y = oy;                                  // keep the slide and the tilt (tipping over a pivot)
          if (overlaps(c)) c.ang = oa;               // then give up the tilt
          if (overlaps(c)) {
            c.x = ox;                                // then the slide too
            if (overlaps(c)) {
              if (c.t < 0.3) {
                // born wedged into what still stands: let it slide out and ignore the contact
                c.x = nx; c.y = ny; c.ang = na;
                if (r.gN) { r.stN = 0; r.sideN = 0; r.ceil = false; } else r = null;
              } else if (r.stN) c.y -= 0.5; // sank into the floor it lies on: lift it out
            }
          }
        }
        if (r) { if (r.n) touched = true; respond(c, r, h); if (c.dead) break; }
      }
      if (c.dead) { const i = arr.indexOf(c); if (i >= 0) arr.splice(i, 1); continue; }
      if (c.va > 14) c.va = 14; else if (c.va < -14) c.va = -14;
      // dust trail behind big fast pieces
      if (GW.fx && c.n > 250 && c.vy > 90 && Math.random() < dt * 14) GW.fx.smoke(c.x + rnd(-c.w / 3, c.w / 3), c.y - c.h / 3, 'dust', rnd(1.5, 3), rnd(-6, 6), rnd(-20, -6), rnd(1.5, 2.5));
      // contact is only seen when a pixel row is crossed, so "lying" means touched lately
      if (touched) c.lastTouch = c.t;
      const near = c.t - c.lastTouch < 0.25;
      if (near && !pulled && Math.abs(c.vx) < 22 && Math.abs(c.vy) < 45 && Math.abs(c.va) < 2.5) c.rest += dt;
      else c.rest = Math.max(0, c.rest - dt * 0.5);
      if (c.rest > 0.4 || c.t > 9 || (c.t > 4 && near)) { const i = arr.indexOf(c); if (i >= 0) arr.splice(i, 1); settle(c); continue; }
      if (c.y > L.H + 60 || c.x < -200 || c.x > L.W + 200) { const i = arr.indexOf(c); if (i >= 0) arr.splice(i, 1); }
    }
    // too many pieces at once: the oldest ones lie down where they are
    while (arr.length > MAXCH) settle(arr.shift());
  };

  // ---------- rebuild ----------
  world.startRebuild = function () {
    if (world.rb.active) return;
    world.rb = { active: true, phase: 0, t: 0, y: L.gy - 1 };
    GW.sfx.build();
    if (GW.fx) GW.fx.clearFires();
    if (GW.weapons && GW.weapons.onRebuild) GW.weapons.onRebuild();
  };

  world.updateRebuild = function (dt) {
    const rb = world.rb;
    if (!rb.active) return;
    const W = L.W;
    rb.t += dt;
    if (rb.phase === 0) {
      world.decalAlpha = Math.max(0, 1 - rb.t / 0.8);
      if (Math.random() < 0.6) {
        const x = rnd(L.b.bx0, L.b.bx1);
        if (world.heapTop[x | 0] < L.gy) GW.fx.smoke(x, world.heapTop[x | 0], 'dust', 3);
      }
      if (rb.t >= 0.8) {
        world.decal.x.clearRect(0, 0, W, L.H);
        world.heap.p.fill(0);
        world.heapTop.fill(L.gy);
        world.heapDirty = { x0: 0, y0: 0, x1: W - 1, y1: L.H - 1 };
        world.decalAlpha = 1;
        rb.phase = 1;
        rb.top = Math.min(world.front.bb.y0, world.back.bb.y0);
        if (GW.actors) GW.actors.restoreProps();
      }
      return;
    }
    const rows = Math.max(1, Math.round(95 * dt));
    let sparks = 0;
    for (let k = 0; k < rows && rb.y >= rb.top; k++, rb.y--) {
      const y = rb.y;
      for (const ly of world.layers) {
        if (y < ly.bb.y0 || y > ly.bb.y1) continue;
        const P = ly.b.p, O = ly.orig, LP = ly.lit.p, LO = ly.litOrig;
        for (let x = ly.bb.x0; x <= ly.bb.x1; x++) {
          const i = y * W + x;
          if (P[i] !== O[i]) {
            if (ly === world.front && !(P[i] >>> 24) && (O[i] >>> 24) && sparks < 6 && Math.random() < 0.05) { GW.fx.glow(x, y, Math.random() < 0.5 ? '#fff6b0' : '#9ff3ff'); sparks++; }
            P[i] = O[i];
          }
          LP[i] = LO[i];
        }
        markDirty(ly, ly.bb.x0, y, ly.bb.x1, y);
      }
    }
    if (rb.y < rb.top) {
      rb.active = false;
      for (const ly of world.layers) { ly.intact = ly.total; ly.dmg = null; ly.need = false; markDirty(ly, 0, 0, W - 1, L.H - 1); }
      world.dirtyAny = false;
      world.chunks.length = 0;
      if (GW.weather) GW.weather.onRebuild();
    }
  };

  // put the original building back inside a circle (healing / rewind effects)
  world.restoreArea = function (cx, cy, r) {
    const W = L.W;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(L.H - 1, Math.ceil(cy + r));
    let n = 0;
    for (const ly of world.layers) {
      const P = ly.b.p, O = ly.orig, LP = ly.lit.p, LO = ly.litOrig;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r * r) continue;
        const i = y * W + x;
        if (P[i] !== O[i]) {
          if ((O[i] >>> 24) === 255 && (P[i] >>> 24) !== 255) ly.intact++;
          P[i] = O[i]; n++;
        }
        LP[i] = LO[i];
      }
      markDirty(ly, x0, y0, x1, y1);
    }
    for (let x = x0; x <= x1; x++) {
      if (world.heapTop[x] >= L.gy) continue;
      for (let y = world.heapTop[x]; y < L.gy; y++) world.heap.p[y * W + x] = 0;
      world.heapTop[x] = L.gy;
      markHeap(x, 0, x, L.gy - 1);
    }
    return n;
  };

  world.damage = function () { const f = world.front; return f.total ? clamp(1 - f.intact / f.total, 0, 1) : 0; };
  world.damageAll = function () {
    let t = 0, i = 0;
    for (const ly of world.layers) { t += ly.total; i += ly.intact; }
    return t ? Math.max(0, 1 - i / t) : 0;
  };

  // ---------- per-frame ----------
  world.update = function (dt) {
    world.checkT -= dt;
    if (world.checkT <= 0 && world.layers.some(ly => ly.need)) {
      world.checkT = 0.07;
      for (const ly of world.layers) if (ly.need) structureCheck(ly);
    }
    world.updateChunks(dt);
    world.updateRebuild(dt);
    for (const c of world.clouds) { c.x += c.v * dt; if (c.x > L.W + 10) c.x = -c.c.width - 4; }
  };

  world.flush = function () {
    for (const ly of world.layers) {
      const d = ly.dirty;
      if (!d) continue;
      ly.can.x.putImageData(ly.b.img, 0, 0, d.x0, d.y0, d.x1 - d.x0 + 1, d.y1 - d.y0 + 1);
      ly.litCan.x.putImageData(ly.lit.img, 0, 0, d.x0, d.y0, d.x1 - d.x0 + 1, d.y1 - d.y0 + 1);
      ly.dirty = null;
    }
    const h = world.heapDirty;
    if (h) {
      world.heapCan.x.putImageData(world.heap.img, 0, 0, h.x0, h.y0, h.x1 - h.x0 + 1, h.y1 - h.y0 + 1);
      world.heapDirty = null;
    }
  };

  world.drawSky = function (ctx, t) {
    const tod = world.tod;
    if (world.scene.indoor) return;
    ctx.drawImage(world.sky.c, 0, 0);
    if (tod.dark > 0.3) {
      const a = Math.min(1, (tod.dark - 0.3) * 2);
      for (const s of world.stars) {
        const tw = 0.6 + 0.4 * Math.sin(t * 2 + s.p);
        ctx.globalAlpha = a * s.b * tw;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(s.x, s.y, 1, 1);
        if (s.big) { ctx.globalAlpha *= 0.5; ctx.fillRect(s.x - 1, s.y, 3, 1); ctx.fillRect(s.x, s.y - 1, 1, 3); }
      }
      ctx.globalAlpha = 1;
    }
    const h = tod.hour;
    const arcY = (s) => L.gy - 58 - Math.sin(s * Math.PI) * (L.gy - 80);
    if (h > 5.6 && h < 19.9) {
      const s = (h - 5.6) / 14.3;
      const x = Math.round(L.playW * (0.06 + 0.88 * s)), y = Math.round(arcY(s));
      ctx.fillStyle = 'rgba(255,240,180,0.18)';
      world.pxEllipse(ctx, x, y, 11, 11, 'rgba(255,240,180,0.16)');
      world.pxEllipse(ctx, x, y, 6.5, 6.5, tod.warm > 0.5 ? '#ffc77a' : '#fff3b8');
      world.pxEllipse(ctx, x - 1, y - 1, 3, 3, '#fffbe6');
    }
    let mh = h < 12 ? h + 24 : h;
    if (mh > 19.2 && mh < 30.5) {
      const s = (mh - 19.2) / 11.3;
      const x = Math.round(L.playW * (0.1 + 0.8 * s)), y = Math.round(arcY(s));
      world.pxEllipse(ctx, x, y, 8, 8, 'rgba(220,230,255,0.10)');
      world.pxEllipse(ctx, x, y, 5, 5, '#e9edf2');
      ctx.fillStyle = '#c9ced8';
      ctx.fillRect(x - 2, y - 1, 2, 2); ctx.fillRect(x + 1, y + 2, 1, 1); ctx.fillRect(x + 2, y - 2, 1, 1);
    }
    ctx.globalAlpha = 0.92;
    for (const c of world.clouds) ctx.drawImage(c.c, Math.round(c.x), Math.round(c.y));
    ctx.globalAlpha = 1;
  };

  world.drawStatic = function (ctx) { ctx.drawImage(world.bg.c, 0, 0); };
  world.drawBack = function (ctx) {
    ctx.drawImage(world.back.can.c, 0, 0);
    for (const c of world.chunks) if (c.back) drawChunk(ctx, c);
  };
  world.drawGround = function (ctx) {
    ctx.drawImage(world.ground.c, 0, 0);
    if (world.decalAlpha < 1) ctx.globalAlpha = world.decalAlpha;
    ctx.drawImage(world.decal.c, 0, 0);
    ctx.globalAlpha = 1;
  };
  // old name kept for callers: static background + back layer + ground
  world.drawBackground = function (ctx) { world.drawStatic(ctx); world.drawBack(ctx); world.drawGround(ctx); };

  world.drawBuilding = function (ctx, t) {
    ctx.drawImage(world.front.can.c, 0, 0);
    const b = L.b;
    if (b.poleTop != null && world.frontSolidAt(b.cx, b.poleTop) && world.frontSolidAt(b.cx, b.poleTop + 6)) {
      const fx = b.cx + 1, fy = b.poleTop;
      for (let i = 0; i < 12; i++) {
        const off = Math.round(Math.sin(t * 4.2 - i * 0.55) * (i / 11) * 1.4);
        for (let j = 0; j < 7; j++) {
          let c = j < 3 ? '#1f8a3a' : j === 3 ? '#f4f4f0' : '#d42a30';
          if (i < 2) c = (j % 2 === 0) ? '#f4f4f0' : '#e3c46a';
          ctx.fillStyle = c;
          ctx.fillRect(fx + i, fy + j + off, 1, 1);
        }
      }
    }
    if (world.decalAlpha < 1) ctx.globalAlpha = world.decalAlpha;
    ctx.drawImage(world.heapCan.c, 0, 0);
    ctx.globalAlpha = 1;
    if (world.rb.active && world.rb.phase === 1) {
      ctx.fillStyle = 'rgba(255,240,160,0.55)';
      ctx.fillRect(0, world.rb.y, L.playW, 1);
    }
  };

  // the river: rippled reflection of the city and the building, moving glints
  world.drawWater = function (ctx, t, lights, alpha) {
    if (L.waterY === undefined) return;
    const y0 = L.waterY, h = L.H - y0;
    ctx.globalAlpha = alpha;
    const srcs = lights ? [world.back.litCan.c, world.front.litCan.c] : [world.back.can.c, world.front.can.c];
    for (let k = 1; k < h; k++) {
      const sy = L.gy - 1 - Math.floor(k * 1.7);
      if (sy < 0) break;
      const off = Math.round(Math.sin(t * 1.8 + k * 0.9) * (0.6 + k * 0.05));
      for (const s of srcs) ctx.drawImage(s, 0, sy, L.W, 1, off, y0 + k, L.W, 1);
    }
    ctx.globalAlpha = 1;
    if (!lights) {
      ctx.fillStyle = 'rgba(200,235,240,0.35)';
      for (let i = 0; i < 26; i++) {
        const yy = y0 + 2 + ((i * 7) % (h - 3));
        const xx = ((i * 97 + t * (8 + (i % 4) * 3)) % (L.W + 20)) - 10;
        ctx.fillRect(Math.round(xx), yy, 3 + (i % 3), 1);
      }
    }
  };

  function drawChunk(ctx, c) {
    ctx.save();
    ctx.translate(Math.round(c.x), Math.round(c.y));
    ctx.rotate(c.ang);
    ctx.drawImage(c.can, -Math.round(c.w / 2), -Math.round(c.h / 2));
    ctx.restore();
  }
  world.drawChunks = function (ctx) { for (const c of world.chunks) if (!c.back) drawChunk(ctx, c); };
})();
