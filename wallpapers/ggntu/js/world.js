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

  // ---------- palette ----------
  const C = {};
  const PAL = {
    stone: '#dccaa6', stoneL: '#eadcbb', stoneD: '#bfac89', joint: '#cfbd99', stoneDD: '#a39272',
    base: '#b19f80', baseD: '#8e7f66',
    cap: '#565961', capD: '#3e4148', capL: '#767a83',
    glass: '#1d6c78', glassL: '#2b8a95', glassH: '#7fd0d4', glassD: '#124651', mull: '#0b2c34',
    wglass: '#2b6f93', wglassL: '#3d8db2', wglassH: '#94cfe4', wglassD: '#173f5a',
    silver: '#c3c9cf', silverD: '#8b939b', silverL: '#e6eaee', band: '#b4bbc2', bandDot: '#4a5058',
    door: '#0f252b', doorL: '#2e555d', soffit: '#d8d3ca',
    sign: '#efe6cc', navy: '#1d2a44', red: '#d42a30', white: '#f6f6f2',
    turret: '#b8a483', turretD: '#9a8869',
    litWarm: '#ffd98a', litWarm2: '#ffe9b5', litCool: '#d9ecff', litAtr: '#fff0c0', litDoor: '#ffcf7a',
  };
  for (const k in PAL) C[k] = hex32(PAL[k]);

  // ---------- init ----------
  world.init = function (W, H, menuW) {
    L = world.L = { W, H, menuW, playW: W - menuW };
    L.gy = H - 56;
    const avail = L.playW - 14;
    L.cx = Math.round(L.playW / 2);
    const aw = 58, pw = 30, corner = 14;
    const wingMax = Math.floor((Math.min(avail, 520) - aw - 2 * pw) / 2);
    const modules = clamp(Math.floor((wingMax - corner) / 10), 3, 18);
    const wingLen = modules * 10 + corner;
    const cx = L.cx;
    const b = L.b = {
      cx, aw, pw, corner, modules, wingLen,
      ax0: cx - 29, ax1: cx + 29,
      lpx0: cx - 29 - pw, rpx1: cx + 29 + pw,
    };
    b.bx0 = b.lpx0 - wingLen; b.bx1 = b.rpx1 + wingLen;
    b.glassTop = L.gy - 112;
    b.archH = 22;
    b.wingTop = L.gy - 72;
    b.pylonTop = L.gy - 98;
    b.cornerTop = L.gy - 80;
    b.roofApex = b.glassTop - b.archH - 4;
    b.poleTop = b.roofApex - 17;
    b.top = b.poleTop - 1;
    b.doorX0 = cx - 8; b.doorX1 = cx + 8;
    L.bb = { x0: Math.max(0, b.bx0 - 2), x1: Math.min(W - 1, b.bx1 + 2), y0: Math.max(0, b.top), y1: L.gy - 1 };

    // lanes
    L.laneTop = L.gy + 7; L.laneBot = L.gy + 18;
    L.carLaneFar = L.gy + 36; L.carLaneNear = L.gy + 45;

    world.sky = mk(W, H);
    world.skyKey = '';
    world.genStars();
    world.genClouds();
    world.genBackground();
    world.genGround();
    world.genBuilding();

    world.decal = mk(W, H);
    world.heap = painter(W, H);
    world.heapCan = mk(W, H);
    world.heapTop = new Int16Array(W).fill(L.gy);
    world.heapDirty = null;
    world.chunks = [];
    world.vis = new Uint8Array(W * H);
    world.stack = new Int32Array(W * H);
    world.needCheck = false; world.checkT = 0;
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
    const { W, H, gy } = L; const b = L.b;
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

    // Vainakh battle tower on the hill (left)
    const tx = Math.max(6, b.bx0 + 8);
    const tBase = gy - 64, tTop = tBase - 30;
    const tw = hex32('#8d887d'), twD = hex32('#6f6b62'), twL = hex32('#a6a194');
    for (let y = tTop; y < tBase; y++) {
      const k = (y - tTop) / (tBase - tTop);
      const half = Math.round(3 + k * 2);
      for (let x = tx - half; x <= tx + half; x++) pb.set(x, y, x === tx - half ? twL : x === tx + half ? twD : tw);
    }
    for (let i = 0; i < 6; i++) for (let x = tx - 3 + (i >> 1); x <= tx + 3 - (i >> 1); x++) pb.set(x, tTop - 1 - i, i % 2 ? twD : tw);
    pb.set(tx, tTop - 7, twD);
    pb.rect(tx - 1, tTop + 8, 1, 3, hex32('#2c2a26')); pb.rect(tx + 1, tTop + 16, 1, 3, hex32('#2c2a26'));
    for (let y = tBase; y < tBase + 6; y++) for (let x = tx - 9; x <= tx + 9; x++) if (Math.abs(x - tx) < 9 - (tBase + 6 - y)) pb.set(x, y, hex32('#7e9a86'));

    // classical dome building (left)
    const dx0 = b.bx0 + 30, dw = 50, dTop = gy - 86, dcx = dx0 + 25;
    const wh = hex32('#e4e2dc'), whD = hex32('#c6c4bd'), col = hex32('#f4f2ec');
    pb.rect(dx0, dTop, dw, 30, wh);
    pb.rect(dx0 - 2, dTop - 2, dw + 4, 2, whD);
    for (let x = dx0 + 2; x < dx0 + dw - 2; x += 4) pb.rect(x, dTop + 2, 2, 24, col);
    for (let x = dx0 + 2; x < dx0 + dw - 2; x += 4) pb.rect(x + 2, dTop + 2, 1, 24, whD);
    pb.rect(dcx - 9, dTop - 9, 18, 7, wh);
    for (let x = dcx - 8; x < dcx + 8; x += 3) pb.rect(x, dTop - 8, 1, 5, whD);
    const domeC = hex32('#7d978f'), domeL = hex32('#a7bcb4'), domeD = hex32('#61786f');
    for (let y = -11; y < 0; y++) for (let x = -11; x <= 11; x++) {
      if (x * x / 121 + y * y / 121 <= 1) pb.set(dcx + x, dTop - 9 + y, x < -4 ? domeL : x > 5 ? domeD : domeC);
    }
    pb.rect(dcx, dTop - 25, 1, 5, hex32('#c7b26a'));

    // oil derrick
    const ox = b.bx0 + 124, oBase = gy - 56, oTop = gy - 132;
    const st = hex32('#5a4a46'), stL = hex32('#7d6a62');
    const plotLine = (x0, y0, x1, y1, c) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= n; i++) pb.set(Math.round(lerp(x0, x1, i / n)), Math.round(lerp(y0, y1, i / n)), c);
    };
    plotLine(ox - 9, oBase, ox - 1, oTop, st); plotLine(ox + 9, oBase, ox + 1, oTop, st);
    for (let y = oBase; y > oTop + 6; y -= 9) {
      const k1 = (oBase - y) / (oBase - oTop), k2 = (oBase - y + 9) / (oBase - oTop);
      const xl1 = Math.round(lerp(ox - 9, ox - 1, k1)), xr1 = Math.round(lerp(ox + 9, ox + 1, k1));
      const y2 = Math.max(oTop, y - 9);
      const xl2 = Math.round(lerp(ox - 9, ox - 1, Math.min(1, k2))), xr2 = Math.round(lerp(ox + 9, ox + 1, Math.min(1, k2)));
      plotLine(xl1, y, xr1, y, stL);
      plotLine(xl1, y, xr2, y2, st); plotLine(xr1, y, xl2, y2, st);
    }
    pb.rect(ox - 3, oTop - 2, 7, 2, st);
    pl.set(ox, oTop - 3, hex32('#ff3a2a'));
    pb.set(ox, oTop - 3, hex32('#a03028'));

    // Grozny-City-like glass towers (right)
    const towers = [[b.cx + 54, 22, 194], [b.cx + 84, 17, 158], [b.cx + 110, 26, 176], [b.cx + 145, 16, 136], [b.bx0 + 88, 14, 118]];
    for (const [x0, w, hgt] of towers) {
      const top = Math.max(6, gy - hgt);
      const g0 = hex32('#5f8ba7'), gL = hex32('#7ea7c0'), gD = hex32('#46708b'), fin = hex32('#c7d2da');
      for (let y = top; y < gy - 40; y++) {
        const rowTop = y - top;
        let inset = rowTop < 8 ? Math.round((8 - rowTop) / 2.5) : 0;
        for (let x = x0 + inset; x < x0 + w - inset; x++) {
          const i = x - x0;
          let c = g0;
          if (i % 3 === 0) c = fin;
          else if (i < 3) c = gL;
          else if (i > w - 4) c = gD;
          if (rowTop > 8 && rowTop % 4 === 0 && c !== fin) c = mix32(c, 0.88);
          pb.set(x, y, c);
          if (c !== fin && rowTop > 8 && rowTop % 4 !== 0 && hash2(((i / 3) | 0) + x0 * 7, ((rowTop / 4) | 0) + x0) < 0.33) pl.set(x, y, hex32(hash2(x0, rowTop) < 0.6 ? '#ffe4a6' : '#d4e8ff'));
        }
      }
      pb.rect(x0 + (w >> 1), top - 8, 1, 8, hex32('#9aa6ae'));
      pl.set(x0 + (w >> 1), top - 8, hex32('#ff4a3a'));
    }
    world.bg = mk(W, H); world.bg.x.putImageData(pb.img, 0, 0);
    world.bgLit = mk(W, H); world.bgLit.x.putImageData(pl.img, 0, 0);
  };

  // ---------- ground: plaza, steps, lawn, road, sidewalk ----------
  world.genGround = function () {
    const { W, H, gy } = L; const b = L.b;
    const p = painter(W, H);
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
  world.genBuilding = function () {
    const { W, H, gy } = L; const b = L.b;
    const pb = painter(W, H), pl = painter(W, H);
    const P = pb.p, Lp = pl.p;
    const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) P[y * W + x] = c; };
    const lit = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) Lp[y * W + x] = c; };
    const litCol = (seed) => { const h = hash2(seed, 77); return h < 0.55 ? C.litWarm : h < 0.8 ? C.litWarm2 : C.litCool; };

    // stone with subtle brick-bond joints
    const stoneAt = (x, y, x0) => {
      const r = gy - y;
      if (r % 6 === 0) return C.joint;
      if (((x - x0) + (((r / 6) | 0) % 2) * 5) % 10 === 0) return C.joint;
      return hash2(x, y) > 0.94 ? C.stoneD : C.stone;
    };
    // window glass column: frame + panes + spandrels per floor
    const glassCol = (x, y, i, x0col, floorSeed, litOn) => {
      const fr = (gy - 13 - y);
      const inFloor = ((fr % 13) + 13) % 13;
      if (i === 0 || i === 5) return C.wglassD;
      if (inFloor >= 11) return C.wglassD; // spandrel
      let c = inFloor > 7 ? C.wglassL : C.wglass;
      if (((x * 2 + y) % 37) < 3) c = C.wglassH;
      if (litOn) lit(x, y, litCol(floorSeed));
      return c;
    };

    // wings
    const wing = (side) => {
      const xs = side < 0 ? b.bx0 : b.rpx1;
      const xe = side < 0 ? b.lpx0 : b.bx1;
      const cornerX0 = side < 0 ? b.bx0 : b.bx1 - b.corner;
      const cornerX1 = cornerX0 + b.corner;
      for (let x = xs; x < xe; x++) {
        const isCorner = x >= cornerX0 && x < cornerX1;
        const top = isCorner ? b.cornerTop : b.wingTop;
        for (let y = top; y < gy; y++) {
          const r = y - top;
          let c;
          if (r < 3) c = r === 0 ? C.capL : C.cap;
          else if (r < 7 && !isCorner) c = r === 6 ? C.stoneD : C.stoneL;
          else if (y >= gy - 13) {
            // base storey
            c = (gy - y) === 1 ? C.baseD : C.base;
            const m = side < 0 ? (x - (b.bx0 + b.corner)) : (x - b.rpx1);
            const inMod = ((m % 10) + 10) % 10;
            const glassI = side < 0 ? inMod - 4 : inMod;
            if (!isCorner && glassI >= 0 && glassI < 6 && y >= gy - 11 && y < gy - 2) {
              c = (y === gy - 11) ? C.doorL : C.door;
              if (glassI === 0 || glassI === 5) c = C.baseD;
              else if (hash2(m / 10 | 0, side) < 0.6) lit(x, y, C.litWarm);
            }
          } else if (isCorner) {
            c = stoneAt(x, y, cornerX0);
            const ix = x - cornerX0;
            const fr = (gy - 13 - y);
            const inFloor = fr % 13;
            if ((ix >= 3 && ix < 6) || (ix >= 8 && ix < 11)) {
              if (inFloor >= 3 && inFloor < 9) {
                c = (ix === 3 || ix === 8 || inFloor === 8) ? C.wglassD : C.wglass;
                if (c === C.wglass && hash2((ix > 6 ? 1 : 0) + cornerX0 * 3, ((fr / 13) | 0) + side * 9) < 0.45) lit(x, y, litCol(cornerX0 + (ix > 6 ? 1 : 0) + ((fr / 13) | 0) * 5));
              }
            }
            if (x === cornerX0) c = C.stoneL;
            if (x === cornerX1 - 1) c = C.stoneD;
          } else {
            const m = side < 0 ? (x - (b.bx0 + b.corner)) : (x - b.rpx1);
            const inMod = ((m % 10) + 10) % 10;
            const glassI = side < 0 ? inMod - 4 : inMod;
            if (glassI >= 0 && glassI < 6) {
              const floor = ((gy - 13 - y) / 13) | 0;
              const seed = ((m / 10) | 0) * 31 + floor * 7 + side * 1000;
              c = glassCol(x, y, glassI, 0, seed, hash2(seed, 3) < 0.42);
            } else {
              const pi = side < 0 ? inMod : inMod - 6;
              c = pi === 0 ? C.stoneL : pi === 3 ? C.stoneD : stoneAt(x, y, 0);
            }
          }
          set(x, y, c);
        }
      }
      // Vainakh-style turret on the corner pavilion
      const tx0 = cornerX0 + 2, top = b.cornerTop;
      for (let y = top - 9; y < top; y++) for (let x = tx0 + 1; x < tx0 + 9; x++) set(x, y, x === tx0 + 1 ? C.stoneL : x === tx0 + 8 ? C.turretD : C.turret);
      for (let x = tx0; x < tx0 + 10; x++) { set(x, top - 10, C.turretD); set(x, top - 11, C.turret); }
      for (let x = tx0; x < tx0 + 10; x++) if ((x - tx0) % 4 < 2) { set(x, top - 12, C.turret); set(x, top - 13, C.turret); }
      set(tx0 + 4, top - 6, C.door); set(tx0 + 4, top - 5, C.door); set(tx0 + 4, top - 4, C.door);
      set(tx0 + 5, top - 6, C.door); set(tx0 + 5, top - 5, C.door); set(tx0 + 5, top - 4, C.door);
    };
    wing(-1); wing(1);

    // pylons (beige blocks with a dark cap) on both sides of the atrium
    const pylon = (x0, side) => {
      for (let x = x0; x < x0 + b.pw; x++) {
        for (let y = b.pylonTop; y < gy; y++) {
          const r = y - b.pylonTop;
          let c;
          if (r < 12) {
            c = r === 0 ? C.capL : r === 11 ? C.capD : ((x - x0) % 5 === 0 ? C.capD : C.cap);
          } else if (y >= gy - 13) {
            c = (gy - y) === 1 ? C.baseD : C.base;
            if ((gy - y) % 4 === 0) c = C.baseD;
          } else {
            c = stoneAt(x, y, x0);
            const gi = side < 0 ? x - (x0 + 5) : x - (x0 + b.pw - 11);
            if (gi >= 0 && gi < 6 && r >= 16 && y < gy - 15) {
              const floor = ((gy - 13 - y) / 13) | 0;
              const seed = floor * 13 + side * 500 + 77;
              c = glassCol(x, y, gi, 0, seed, hash2(seed, 5) < 0.5);
            }
            if (x === x0 && side < 0) c = C.stoneL;
            if (x === x0 + b.pw - 1 && side > 0) c = C.stoneD;
          }
          set(x, y, c);
        }
      }
    };
    pylon(b.lpx0, -1); pylon(b.ax1, 1);

    // atrium: vault roof, arch band, glass curtain wall
    const cx = b.cx, halfW = 29;
    const archTopAt = (x) => {
      const d = (x + 0.5 - cx) / (halfW + 0.5);
      return b.glassTop - Math.round(b.archH * Math.sqrt(Math.max(0, 1 - d * d)));
    };
    const roofTopAt = (x) => {
      const d = (x + 0.5 - cx) / (halfW + 3.5);
      if (Math.abs(d) >= 1) return null;
      return b.glassTop + 2 - Math.round((b.archH + 6) * Math.sqrt(1 - d * d));
    };
    for (let x = b.ax0 - 3; x < b.ax1 + 3; x++) {
      const rt = roofTopAt(x);
      if (rt === null) continue;
      const inAtr = x >= b.ax0 && x < b.ax1;
      const at = inAtr ? archTopAt(x) : b.glassTop + 2;
      for (let y = rt; y < at; y++) set(x, y, y === rt ? C.silverL : ((x - cx) % 4 === 0 ? C.silverD : C.silver));
    }
    for (let x = b.ax0; x < b.ax1; x++) {
      const at = archTopAt(x);
      for (let y = at; y < gy - 25; y++) {
        let c;
        if (y < at + 3 || (y < b.glassTop + 1 && (x === b.ax0 || x === b.ax1 - 1))) {
          c = C.band;
          if (y === at + 1 && Math.abs(x - cx) < 23 && hash2(x, 9) < 0.55) c = C.bandDot;
        } else if (x === b.ax0 || x === b.ax1 - 1) c = C.cap;
        else {
          const ix = x - b.ax0, iy = gy - y;
          if (ix % 6 === 0 || iy % 9 === 0) c = C.mull;
          else {
            const cell = ((ix / 6) | 0) * 37 + ((iy / 9) | 0);
            c = hash2(cell, 1) < 0.5 ? C.glass : C.glassL;
            if (((x - y * 0.7) % 29 + 29) % 29 < 4) c = C.glassH;
            if (y > gy - 40) c = mix32(c, 0.9);
            if (hash2(cell, 2) < 0.66) lit(x, y, hash2(cell, 4) < 0.6 ? C.litAtr : C.litWarm);
          }
        }
        set(x, y, c);
      }
    }
    // emblem (shield) in the arch
    const EMB = [
      'wwwwwwwwww',
      'wnnnnnnnnw',
      'wnwwwrnwnw',
      'wnwnnrnwnw',
      'wnwnnnnwnw',
      'wnwnwwnwnw',
      'wnwwwwwwnw',
      'wnnnnnnnnw',
      '.wnnnnnnw.',
      '..wnnnnw..',
      '...wwww...',
    ];
    const ec = { w: C.white, n: C.navy, r: C.red };
    const ex = cx - 5, ey = b.glassTop - 15;
    EMB.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (ec[row[i]]) set(ex + i, ey + j, ec[row[i]]); });

    // entrance: sign, canopy, doors, columns
    for (let y = gy - 25; y < gy; y++) for (let x = b.ax0; x < b.ax1; x++) set(x, y, C.cap);
    for (let y = gy - 25; y < gy - 16; y++) for (let x = cx - 21; x < cx + 21; x++) {
      const border = y === gy - 25 || y === gy - 17 || x === cx - 21 || x === cx + 20;
      set(x, y, border ? C.navy : C.sign);
      if (!border) lit(x, y, C.sign);
    }
    const sp = { p: P, w: W, h: H, rect(x, y, ww, hh, c) { for (let j = y; j < y + hh; j++) for (let i = x; i < x + ww; i++) { set(i, j, c); lit(i, j, c); } } };
    const sctx = { _c: 0, set fillStyle(v) { this._c = hex32(v); }, fillRect(x, y, ww, hh) { sp.rect(x, y, ww, hh, this._c); } };
    const label = 'ГГНТУ';
    GW.font.draw(sctx, label, cx - Math.round(GW.font.width(label) / 2), gy - 23, PAL.navy);
    for (let x = b.ax0 - 8; x < b.ax1 + 8; x++) {
      set(x, gy - 16, C.capL); set(x, gy - 15, C.cap); set(x, gy - 14, C.capD);
      if (x >= b.ax0 - 7 && x < b.ax1 + 7) set(x, gy - 13, C.soffit);
    }
    for (let y = gy - 12; y < gy; y++) for (let x = b.ax0 + 1; x < b.ax1 - 1; x++) {
      let c = y === gy - 12 ? C.doorL : C.door;
      if ((x - b.ax0) % 7 === 0) c = C.doorL;
      if (x >= cx - 5 && x < cx + 5) c = (x === cx - 5 || x === cx + 4 || x === cx) ? C.doorL : hex32('#1c3d45');
      set(x, y, c);
      lit(x, y, y === gy - 12 ? C.litWarm2 : C.litDoor);
    }
    for (const colX of [b.ax0 - 7, b.ax1 + 4]) for (let y = gy - 13; y < gy; y++) for (let x = colX; x < colX + 3; x++) set(x, y, x === colX + 2 ? C.stoneD : C.stoneL);

    // flag pole on top of the vault
    for (let y = b.poleTop; y < b.roofApex + 1; y++) set(cx, y, C.silverL);
    set(cx - 1, b.roofApex, C.silver); set(cx + 1, b.roofApex, C.silver);
    b.poleBase = b.roofApex - 1;

    world.b = pb; world.lit = pl;
    // pixels that are thin by design (flag pole, ornaments) must not erode
    const prot = world.protect = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!(P[i] >>> 24)) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && (P[i + dy * W + dx] >>> 24)) n++;
      if (n <= 3) prot[i] = 1;
    }
    for (let y = b.poleTop - 2; y <= b.roofApex + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) prot[y * W + x] = 1;
    world.bOrig = new Uint32Array(P);
    world.litOrig = new Uint32Array(Lp);
    world.bCan = mk(W, H); world.bCan.x.putImageData(pb.img, 0, 0);
    world.litCan = mk(W, H); world.litCan.x.putImageData(pl.img, 0, 0);
    world.dirty = null; world.litDirty = null;
    let n = 0; for (let i = 0; i < P.length; i++) if (P[i] >>> 24) n++;
    world.total = n; world.intact = n;
  };

  // ---------- pixel access & damage ----------
  function markDirty(x0, y0, x1, y1) {
    x0 = clamp(x0 | 0, 0, L.W - 1); x1 = clamp(Math.ceil(x1), 0, L.W - 1);
    y0 = clamp(y0 | 0, 0, L.H - 1); y1 = clamp(Math.ceil(y1), 0, L.H - 1);
    const d = world.dirty;
    if (!d) world.dirty = { x0, y0, x1, y1 };
    else { d.x0 = Math.min(d.x0, x0); d.y0 = Math.min(d.y0, y0); d.x1 = Math.max(d.x1, x1); d.y1 = Math.max(d.y1, y1); }
  }
  world.markDirty = markDirty;
  function markHeap(x0, y0, x1, y1) {
    x0 = clamp(x0 | 0, 0, L.W - 1); x1 = clamp(Math.ceil(x1), 0, L.W - 1);
    y0 = clamp(y0 | 0, 0, L.H - 1); y1 = clamp(Math.ceil(y1), 0, L.H - 1);
    const d = world.heapDirty;
    if (!d) world.heapDirty = { x0, y0, x1, y1 };
    else { d.x0 = Math.min(d.x0, x0); d.y0 = Math.min(d.y0, y0); d.x1 = Math.max(d.x1, x1); d.y1 = Math.max(d.y1, y1); }
  }

  world.solidAt = function (x, y) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= L.W || y >= L.H) return false;
    return (world.b.p[y * L.W + x] >>> 24) !== 0;
  };
  world.heapAt = function (x, y) {
    x |= 0; y |= 0;
    if (x < 0 || x >= L.W) return false;
    return y >= world.heapTop[x];
  };
  world.anySolidNear = function (x, y, r) {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (world.solidAt(x + i, y + j)) return true;
    return false;
  };
  world.pixel = function (x, y) { return world.b.p[(y | 0) * L.W + (x | 0)]; };

  // world.quiet is set while fires burn: slow fire damage does not reset the rebuild timer
  function hit() { if (!world.quiet) world.lastHit = performance.now() / 1000; world.dirtyAny = true; }
  function markDmg(x0, y0, x1, y1) {
    const d = world.dmgRect;
    if (!d) world.dmgRect = { x0, y0, x1, y1 };
    else { d.x0 = Math.min(d.x0, x0); d.y0 = Math.min(d.y0, y0); d.x1 = Math.max(d.x1, x1); d.y1 = Math.max(d.y1, y1); }
  }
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

  // Remove one building pixel. Returns its colour (0 if it was empty).
  world.removePixel = function (x, y) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= L.W || y >= L.H) return 0;
    const i = y * L.W + x; const c = world.b.p[i];
    if (!(c >>> 24)) return 0;
    if (isFacade(c)) world.intact--;
    world.b.p[i] = 0; world.lit.p[i] = 0;
    markDirty(x, y, x, y); markDmg(x, y, x, y);
    world.needCheck = true; hit();
    return c;
  };

  function scorched(c, k) {
    const r = (c & 255) * k * 1.02, g = ((c >>> 8) & 255) * k * 0.95, bl = ((c >>> 16) & 255) * k * 0.88;
    return rgba32(Math.max(14, r | 0), Math.max(12, g | 0), Math.max(10, bl | 0), (c >>> 24) & 255);
  }
  world.scorchPixel = function (x, y, k) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= L.W || y >= L.H) return;
    const i = y * L.W + x; const c = world.b.p[i];
    if (!(c >>> 24)) return;
    world.b.p[i] = scorched(c, k);
    world.lit.p[i] = 0;
    markDirty(x, y, x, y); hit();
  };

  world.tintPixel = function (x, y, hex, t) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= L.W || y >= L.H) return;
    const i = y * L.W + x; const c = world.b.p[i];
    if (!(c >>> 24)) return;
    world.b.p[i] = ((blend32(c, hex, t) & 0x00ffffff) | (c & 0xff000000)) >>> 0; world.lit.p[i] = 0;
    markDirty(x, y, x, y); hit();
  };

  // Circular blast. Inside `core` everything goes; between core and r the facade is
  // knocked off and the rooms behind it show. Already-exposed interior is removed.
  world.carve = function (cx, cy, r, o) {
    o = o || {};
    const W = L.W, P = world.b.p, LP = world.lit.p;
    const scorch = o.scorch === undefined ? 2.2 : o.scorch;
    const core = o.core === undefined ? r * 0.55 : o.core;
    const R = r + scorch + 1;
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(L.H - 1, Math.ceil(cy + R));
    const maxDeb = o.debris === undefined ? Math.min(360, 16 + r * r * 1.3) : o.debris;
    const pSpawn = Math.min(1, maxDeb / (3.3 * r * r + 2));
    const speed = o.speed === undefined ? (50 + r * 9) : o.speed;
    let removed = 0, hits = 0;
    const onFloor = cy >= L.gy - 1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; const c = P[i];
      if (!(c >>> 24)) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const jag = r > 2.5 ? (hash2(x, y) * 1.8 - 0.9) : 0;
      if (d <= r + jag) {
        hits++;
        const facade = isFacade(c);
        if (facade) world.intact--;
        if (d <= core + jag * 0.5 || !facade) { P[i] = 0; removed++; }
        else P[i] = interiorAt(x, y);
        LP[i] = 0;
        if (Math.random() < pSpawn && GW.fx) {
          const nx = d > 0.01 ? dx / d : rnd(-1, 1), ny = d > 0.01 ? dy / d : rnd(-1, 1);
          const s = speed * rnd(0.3, 1.1);
          const vx = (o.vx || 0) + nx * s + rnd(-15, 15);
          const vy = (o.vy || 0) + ny * s - rnd(10, 60) * (o.lift === undefined ? 1 : o.lift);
          const floorY = Math.random() < 0.72 ? null : rnd(L.gy + 2, L.gy + 44);
          GW.fx.debris(x + 0.5, y + 0.5, vx, vy, c, floorY);
        }
      } else if (scorch > 0 && d <= r + jag + scorch) {
        P[i] = scorched(c, 0.5 + 0.35 * ((d - r) / scorch));
        LP[i] = 0;
      }
    }
    // rubble heap too
    if (o.heap !== false) world.carveHeap(cx, cy, r);
    markDirty(x0, y0, x1, y1);
    if (removed) { world.needCheck = true; markDmg(x0, y0, x1, y1); }
    if (hits || onFloor) hit();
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
        // let the column settle: compact remaining pixels downward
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
    world.heap.p[y * W + x] = c;
    markHeap(x, y, x, y);
    if (world.lit.p[y * W + x]) { world.lit.p[y * W + x] = 0; markDirty(x, y, x, y); }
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
  world.crater = function (x, y, r) {
    if (y < L.gy + 1) y = L.gy + 1 + Math.min(4, r * 0.2);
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
    if (y < L.gy) return;
    pxEllipse(world.decal.x, x, y, r * 1.2, Math.max(1, r * 0.35), 'rgba(25,20,16,0.28)');
    hit();
  };
  world.decalDot = function (x, y, c) {
    if (y < L.gy || y >= L.H) return;
    const ctx = world.decal.x;
    ctx.fillStyle = typeof c === 'number' ? css32(c) : c;
    ctx.fillRect(x | 0, y | 0, 1, 1);
    world.dirtyAny = true;
  };

  // ---------- structural collapse ----------
  world.structureCheck = function () {
    const W = L.W, P = world.b.p, vis = world.vis, st = world.stack;
    const bb = L.bb;
    // erode one-pixel filaments around recent damage so big pieces do not hang on a thread
    const dr = world.dmgRect; world.dmgRect = null;
    if (dr) {
      const prot = world.protect, kill = [];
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
        if ((c >>> 24) === 255) world.intact--;
        P[i] = 0; world.lit.p[i] = 0;
        if (GW.fx && Math.random() < 0.6) GW.fx.debris(x + 0.5, y + 0.5, rnd(-8, 8), rnd(-6, 4), c, null);
        markDirty(x, y, x, y); markDmg(x, y, x, y);
      }
      if (kill.length) world.needCheck = true;
    }
    for (let y = bb.y0; y <= bb.y1; y++) vis.fill(0, y * W + bb.x0, y * W + bb.x1 + 1);
    let sp = 0;
    const by = bb.y1;
    for (let x = bb.x0; x <= bb.x1; x++) { const i = by * W + x; if (P[i] >>> 24) { vis[i] = 1; st[sp++] = i; } }
    const flood = (mark) => {
      while (sp) {
        const i = st[--sp]; const x = i % W, y = (i / W) | 0;
        if (x > bb.x0) { const j = i - 1; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (x < bb.x1) { const j = i + 1; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (y > bb.y0) { const j = i - W; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (y < bb.y1) { const j = i + W; if (!vis[j] && (P[j] >>> 24)) { vis[j] = mark; st[sp++] = j; } }
        if (mark === 2) world._comp.push(i);
      }
    };
    flood(1);
    for (let y = bb.y0; y <= bb.y1; y++) for (let x = bb.x0; x <= bb.x1; x++) {
      const i = y * W + x;
      if ((P[i] >>> 24) && !vis[i]) {
        world._comp = [];
        vis[i] = 2; st[sp++] = i;
        flood(2);
        world.makeChunk(world._comp);
      }
    }
  };

  world.makeChunk = function (comp) {
    const W = L.W, P = world.b.p, LP = world.lit.p;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (const i of comp) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    for (const i of comp) if ((P[i] >>> 24) === 255) world.intact--;
    markDirty(x0, y0, x1, y1); markDmg(x0, y0, x1, y1);
    if (comp.length <= 10) {
      for (const i of comp) { const x = i % W, y = (i / W) | 0; if (GW.fx) GW.fx.debris(x, y, rnd(-20, 20), rnd(-20, 5), P[i], null); P[i] = 0; LP[i] = 0; }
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
      can: cv.c, w, h, n, rel, cols,
      x: x0 + w / 2, y: y0 + h / 2,
      vx: rnd(-12, 12), vy: rnd(-5, 10),
      ang: 0, va: rnd(-1, 1) * Math.min(1.6, 30 / Math.sqrt(n)),
      t: 0,
    });
    hit();
  };

  world.shatter = function (c) {
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang);
    const pPart = Math.min(1, 420 / c.n);
    for (let k = 0; k < c.n; k++) {
      const rx = c.rel[k * 2] - c.w / 2 + 0.5, ry = c.rel[k * 2 + 1] - c.h / 2 + 0.5;
      const px = c.x + rx * cos - ry * sin, py = c.y + rx * sin + ry * cos;
      const col = c.cols[k];
      const r = Math.random();
      if (r < pPart) GW.fx.debris(px, py, c.vx * 0.4 + rnd(-55, 55), rnd(-110, -15), col, Math.random() < 0.75 ? null : rnd(L.gy + 2, L.gy + 30));
      else if (r < pPart + 0.45) world.heapAdd(px + rnd(-2, 2), col);
    }
    const n = Math.min(40, 3 + c.n / 50);
    for (let i = 0; i < n; i++) GW.fx.smoke(c.x + rnd(-c.w / 2, c.w / 2), Math.min(L.gy - 2, c.y + c.h / 2) - rnd(0, 6), 'dust', rnd(2, 4));
    GW.sfx.crumble(c.x, c.n);
    GW.fx.addShake(Math.min(7, 0.8 + c.n / 500));
    if (GW.actors) GW.actors.blast(c.x, L.gy + 6, c.w / 2 + 10, Math.min(220, 60 + c.n / 20), { soft: true });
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
      const xa = clamp((c.x - c.w / 3) | 0, 0, L.W - 1), xb = clamp((c.x + c.w / 3) | 0, 0, L.W - 1);
      let floor = L.gy;
      for (let x = xa; x <= xb; x++) floor = Math.min(floor, world.heapTop[x]);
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
        if (GW.actors) GW.actors.restoreProps();
      }
      return;
    }
    const P = world.b.p, O = world.bOrig, LP = world.lit.p, LO = world.litOrig;
    const rows = Math.max(1, Math.round(95 * dt));
    const x0 = L.bb.x0, x1 = L.bb.x1;
    let sparks = 0;
    for (let k = 0; k < rows && rb.y >= L.bb.y0; k++, rb.y--) {
      const y = rb.y;
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (P[i] !== O[i]) {
          if (!(P[i] >>> 24) && (O[i] >>> 24) && sparks < 6 && Math.random() < 0.05) { GW.fx.glow(x, y, Math.random() < 0.5 ? '#fff6b0' : '#9ff3ff'); sparks++; }
          P[i] = O[i];
        }
        LP[i] = LO[i];
      }
    }
    markDirty(x0, Math.max(L.bb.y0, rb.y), x1, L.bb.y1);
    if (rb.y < L.bb.y0) {
      rb.active = false;
      world.intact = world.total;
      world.dirtyAny = false;
      world.dmgRect = null; world.needCheck = false;
      world.chunks.length = 0;
      markDirty(0, 0, W - 1, L.H - 1);
    }
  };

  world.damage = function () { return world.total ? Math.max(0, 1 - world.intact / world.total) : 0; };

  // ---------- per-frame ----------
  world.update = function (dt) {
    world.checkT -= dt;
    if (world.needCheck && world.checkT <= 0) {
      world.needCheck = false; world.checkT = 0.07;
      world.structureCheck();
    }
    world.updateChunks(dt);
    world.updateRebuild(dt);
    for (const c of world.clouds) { c.x += c.v * dt; if (c.x > L.W + 10) c.x = -c.c.width - 4; }
  };

  world.flush = function () {
    const d = world.dirty;
    if (d) {
      world.bCan.x.putImageData(world.b.img, 0, 0, d.x0, d.y0, d.x1 - d.x0 + 1, d.y1 - d.y0 + 1);
      world.litCan.x.putImageData(world.lit.img, 0, 0, d.x0, d.y0, d.x1 - d.x0 + 1, d.y1 - d.y0 + 1);
      world.dirty = null;
    }
    const h = world.heapDirty;
    if (h) {
      world.heapCan.x.putImageData(world.heap.img, 0, 0, h.x0, h.y0, h.x1 - h.x0 + 1, h.y1 - h.y0 + 1);
      world.heapDirty = null;
    }
  };

  world.drawSky = function (ctx, t) {
    const tod = world.tod;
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

  world.drawBackground = function (ctx) {
    ctx.drawImage(world.bg.c, 0, 0);
    ctx.drawImage(world.ground.c, 0, 0);
    if (world.decalAlpha < 1) ctx.globalAlpha = world.decalAlpha;
    ctx.drawImage(world.decal.c, 0, 0);
    ctx.globalAlpha = 1;
  };

  world.drawBuilding = function (ctx, t) {
    ctx.drawImage(world.bCan.c, 0, 0);
    // flag
    const b = L.b;
    if (world.solidAt(b.cx, b.poleTop) && world.solidAt(b.cx, b.poleTop + 6)) {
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
    // rebuild scanline
    if (world.rb.active && world.rb.phase === 1) {
      ctx.fillStyle = 'rgba(255,240,160,0.55)';
      ctx.fillRect(L.bb.x0, world.rb.y, L.bb.x1 - L.bb.x0, 1);
    }
  };

  world.drawChunks = function (ctx) {
    for (const c of world.chunks) {
      ctx.save();
      ctx.translate(Math.round(c.x), Math.round(c.y));
      ctx.rotate(c.ang);
      ctx.drawImage(c.can, -Math.round(c.w / 2), -Math.round(c.h / 2));
      ctx.restore();
    }
  };

  world.drawLights = function (ctx, a) {
    if (a <= 0.01) return;
    ctx.globalAlpha = a;
    ctx.drawImage(world.bgLit.c, 0, 0);
    ctx.drawImage(world.litCan.c, 0, 0);
    ctx.globalAlpha = 1;
  };
})();
