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
    // destructible layers: the city behind (back) and the main building (front)
    world.back = newLayer('back');
    if (sc.back) sc.back(L, world.back.b, world.back.lit, (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) world.back.anch[(y | 0) * W + (x | 0)] = 1; });
    finalizeLayer(world.back);
    world.front = newLayer('front');
    sc.front(L, world.front.b, world.front.lit);
    finalizeLayer(world.front);
    if (b.poleTop != null) for (let y = b.poleTop - 2; y <= b.roofApex + 1; y++) for (let x = b.cx - 1; x <= b.cx + 1; x++) world.front.protect[y * W + x] = 1;
    world.layers = [world.front, world.back];
    L.bb = world.front.bb;

    world.decal = mk(W, H);
    world.heap = painter(W, H);
    world.heapCan = mk(W, H);
    world.heapTop = new Int16Array(W).fill(L.gy);
    world.heapDirty = null;
    world.chunks = [];
    world.vis = new Uint8Array(W * H);
    world.stack = new Int32Array(W * H);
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
  world.interiorAt = interiorAt;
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
        if (d <= core + jag * 0.5 || !facade) { P[i] = 0; removed++; }
        else P[i] = interiorAt(x, y);
        LP[i] = 0;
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
    return hits;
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
  function structureCheck(ly) {
    const W = L.W, P = ly.b.p, vis = world.vis, st = world.stack, anch = ly.anch;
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
    for (let y = bb.y0; y <= bb.y1; y++) vis.fill(0, y * W + bb.x0, y * W + bb.x1 + 1);
    let sp = 0;
    for (let y = bb.y0; y <= bb.y1; y++) for (let x = bb.x0; x <= bb.x1; x++) {
      const i = y * W + x;
      if (anch[i] && (P[i] >>> 24)) { vis[i] = 1; st[sp++] = i; }
    }
    let comp = null;
    const flood = (mark) => {
      while (sp) {
        const i = st[--sp]; const x = i % W, y = (i / W) | 0;
        if (x > bb.x0) { const j = i - 1; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (x < bb.x1) { const j = i + 1; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (y > bb.y0) { const j = i - W; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (y < bb.y1) { const j = i + W; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (mark === 2) comp.push(i);
      }
    };
    flood(1);
    for (let y = bb.y0; y <= bb.y1; y++) for (let x = bb.x0; x <= bb.x1; x++) {
      const i = y * W + x;
      if ((P[i] >>> 24) && !vis[i]) {
        comp = [];
        vis[i] = 2; st[sp++] = i;
        flood(2);
        makeChunk(ly, comp);
      }
    }
  }
  world.structureCheck = () => world.layers.forEach(structureCheck);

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
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const cv = mk(w, h);
    const img = cv.x.createImageData(w, h);
    const ip = new Uint32Array(img.data.buffer);
    const rel = new Int16Array(comp.length * 2), cols = new Uint32Array(comp.length);
    comp.forEach((i, k) => {
      const x = i % W, y = (i / W) | 0;
      ip[(y - y0) * w + (x - x0)] = P[i];
      rel[k * 2] = x - x0; rel[k * 2 + 1] = y - y0; cols[k] = P[i];
      P[i] = 0; LP[i] = 0;
    });
    cv.x.putImageData(img, 0, 0);
    const n = comp.length;
    world.chunks.push({
      can: cv.c, w, h, n, rel, cols, back: isBack,
      x: x0 + w / 2, y: y0 + h / 2,
      vx: rnd(-12, 12), vy: rnd(-5, 10),
      ang: 0, va: rnd(-1, 1) * Math.min(1.6, 30 / Math.sqrt(n)),
      t: 0,
    });
    hit();
  }
  world.makeChunk = (comp) => makeChunk(world.front, comp);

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

  world.updateChunks = function (dt) {
    const arr = world.chunks;
    for (let k = arr.length - 1; k >= 0; k--) {
      const c = arr[k];
      c.t += dt;
      c.vy += 320 * dt;
      if (GW.weapons && GW.weapons.hasField() && GW.weapons.attract(c, dt, 0.4) === 'eaten') c.dead = true;
      c.x += c.vx * dt; c.y += c.vy * dt; c.ang += c.va * dt;
      if (c.dead) { arr.splice(k, 1); continue; }
      const ext = (Math.abs(Math.cos(c.ang)) * c.h + Math.abs(Math.sin(c.ang)) * c.w) / 2;
      let floor = L.gy;
      if (!c.back) {
        const xa = clamp((c.x - c.w / 3) | 0, 0, L.W - 1), xb = clamp((c.x + c.w / 3) | 0, 0, L.W - 1);
        for (let x = xa; x <= xb; x++) floor = Math.min(floor, world.heapTop[x]);
      }
      if (c.y + ext >= floor + 1 && c.vy > 0) { world.shatter(c); arr.splice(k, 1); continue; }
      if (c.y > L.H + 60 || c.x < -200 || c.x > L.W + 200) arr.splice(k, 1);
    }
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

  world.damage = function () { const f = world.front; return f.total ? Math.max(0, 1 - f.intact / f.total) : 0; };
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
