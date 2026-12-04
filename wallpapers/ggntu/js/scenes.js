'use strict';
// Locations. Each scene lays out the main building (front destructible layer), the
// destructible city behind it (back layer) and optional indestructible landmarks.
var GW = window.GW || (window.GW = {});

(function () {
  const { rgba32, hex32, mk, rnd, clamp, lerp, hash2, mix32, lerpHex, painter } = GW.util;
  const SC = GW.scenes = {};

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


  // ======================= ГГНТУ =======================
  SC.ggntu = { id: 'ggntu', ru: 'ГГНТУ', en: 'GSTOU', props: { pump: true } };
  SC.ggntu.layout = function (L) {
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
  };
  SC.ggntu.back = function (L, pb, pl, anchor) {
    const { W, H, gy } = L; const b = L.b;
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
    for (let x = tx - 9; x <= tx + 9; x++) anchor(x, tBase + 5);

    // classical dome building (left)
    const dx0 = b.bx0 + 30, dw = 50, dTop = gy - 86, dcx = dx0 + 25;
    const wh = hex32('#e4e2dc'), whD = hex32('#c6c4bd'), col = hex32('#f4f2ec');
    pb.rect(dx0, dTop, dw, 30, wh);
    for (let x = dx0; x < dx0 + dw; x++) anchor(x, dTop + 29);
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
    for (let x = ox - 10; x <= ox + 10; x++) anchor(x, oBase);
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
      for (let x = x0; x < x0 + w; x++) anchor(x, gy - 41);
      pb.rect(x0 + (w >> 1), top - 8, 1, 8, hex32('#9aa6ae'));
      pl.set(x0 + (w >> 1), top - 8, hex32('#ff4a3a'));
    }
  };
  SC.ggntu.front = function (L, pb, pl) {
    const { W, H, gy } = L; const b = L.b;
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

  };

  // ======================= shared builders =======================
  function painterOps(L, pb, pl) {
    const { W, H } = L;
    const P = pb.p, Lp = pl.p;
    return {
      set: (x, y, c) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) P[y * W + x] = c; },
      lit: (x, y, c) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) Lp[y * W + x] = c; },
    };
  }
  const LIT = [hex32('#ffd98a'), hex32('#ffe9b5'), hex32('#d9ecff'), hex32('#ffe4a6')];
  const litPick = (a, b) => LIT[(hash2(a, b) * LIT.length) | 0];

  // Glass skyscraper: fins, floor bands, tapered crown, spire.
  function glassTower(L, pb, pl, x0, w, top, base, o) {
    o = o || {};
    const { set, lit } = painterOps(L, pb, pl);
    const g0 = hex32(o.glass || '#4f86a8'), gL = hex32(o.glassL || '#73a6c4'), gD = hex32(o.glassD || '#3a6886'), fin = hex32(o.fin || '#d3dde3'), band = hex32(o.band || '#e8eef2');
    const crown = o.crown || 10, step = o.fin === null ? 99 : (o.finStep || 3);
    for (let y = top; y <= base; y++) {
      const rt = y - top;
      const inset = rt < crown ? Math.round((crown - rt) / (o.sharp ? 1.2 : 2.5)) : 0;
      for (let x = x0 + inset; x < x0 + w - inset; x++) {
        const i = x - x0;
        let c = g0;
        if (i % step === 0) c = fin;
        else if (i - inset < 2) c = gL;
        else if (x > x0 + w - inset - 3) c = gD;
        const fl = rt - crown;
        if (fl >= 0 && fl % 4 === 0) c = (o.bands && ((fl / 4) | 0) % 4 === 0) ? band : (c === fin ? fin : mix32(c, 0.86));
        if (((x * 2 + y) % 41) < 2 && c !== fin) c = mix32(c, 1.18);
        set(x, y, c);
        if (c !== fin && c !== band && fl > 0 && fl % 4 !== 0 && hash2(((i / step) | 0) + x0 * 7, ((fl / 4) | 0) + x0) < (o.litP || 0.33)) lit(x, y, litPick(x0 + ((i / step) | 0), (fl / 4) | 0));
      }
    }
    if (o.spire !== false) {
      const sx = x0 + (w >> 1);
      for (let y = top - (o.spire || 8); y < top; y++) set(sx, y, hex32('#b9c3ca'));
      lit(sx, top - (o.spire || 8), hex32('#ff4a3a'));
    }
  }

  // Residential block: wall, window grid with balconies, roof edge.
  function block(L, pb, pl, x0, w, top, base, o) {
    o = o || {};
    const { set, lit } = painterOps(L, pb, pl);
    const wall = hex32(o.wall || '#e4dccb'), wallD = mix32(wall, 0.86), win = hex32(o.win || '#3f5f78'), rail = hex32(o.rail || '#b9b4aa'), roof = hex32(o.roof || '#6e6a66');
    const fh = o.fh || 7;
    for (let y = top; y <= base; y++) for (let x = x0; x < x0 + w; x++) {
      const i = x - x0, r = y - top;
      let c = (i === w - 1 || i === w - 2) ? wallD : wall;
      if (r < 2) c = roof;
      else {
        const fr = (base - y) % fh, fi = ((base - y) / fh) | 0;
        const wi = (i - 2) % 6;
        if (i > 1 && i < w - 2 && wi >= 0 && wi < 3 && fr >= 2 && fr <= 5 && fi > 0) {
          c = win;
          if (hash2(x0 + ((i / 6) | 0), fi + x0) < (o.litP || 0.4)) lit(x, y, litPick(x0 + i, fi));
        }
        if (o.balcony && fr === 1 && i > 1 && i < w - 2 && fi > 0 && (i - 2) % 6 < 4) c = rail;
      }
      set(x, y, c);
    }
  }

  // ЖК «Шайба»: a puck standing on its edge. The front is a tall ellipse cut by the ground,
  // fully glazed with a diagonal lattice, a thick white rim and white arched ribs on the side.
  function shaiba(L, pb, pl, cx, base, s, opts) {
    opts = opts || {};
    const { set, lit } = painterOps(L, pb, pl);
    const a = Math.round(54 * s), b = Math.round(88 * s), cut = 0.72;
    const cy = base - Math.round(cut * b);
    const top = cy - b;
    const half = (y) => { const k = (y - cy) / b; return k * k >= 1 ? -1 : a * Math.sqrt(1 - k * k); };
    const rimW = Math.max(2, Math.round(4 * s));
    const rimL = hex32('#f1f3f4'), rimM = hex32('#dde1e4'), rimD = hex32('#b9c0c6');
    const lat = hex32('#cbd5de'), latD = hex32('#3a6593');
    // side ribs (depth), drawn first so the face covers them
    for (let k = 3; k >= 1; k--) {
      const off = Math.round(k * 4 * s);
      for (let y = top + Math.round(k * 2 * s); y <= base; y++) {
        const h = half(y - Math.round(k * 2 * s));
        if (h < 0) continue;
        const xr = Math.round(cx + h) + off;
        for (let x = xr - Math.max(1, Math.round(2 * s)); x <= xr; x++) set(x, y, k === 3 ? rimD : rimM);
        for (let x = Math.round(cx + h); x < xr - 1; x++) { set(x, y, (y % 3) ? hex32('#2c4f73') : hex32('#5d7f9c')); if (y % 7 > 2 && hash2(x >> 1, (y / 7) | 0) < 0.4) lit(x, y, litPick(x, y)); }
      }
    }
    const pod = Math.max(6, Math.round(12 * s));
    for (let y = top; y <= base; y++) {
      const h = half(y);
      if (h < 0) continue;
      const x0 = Math.round(cx - h), x1 = Math.round(cx + h);
      for (let x = x0; x <= x1; x++) {
        const dl = x - x0, dr = x1 - x;
        const edgeY = (() => { const hh = half(y - rimW); return hh < 0 || Math.abs(x - cx) > hh; })();
        let c;
        if (dl < rimW || dr < rimW || edgeY) c = dl < rimW && dl < 1 ? rimL : dr < rimW && dr < 2 ? rimD : rimM;
        else if (y > base - pod) {
          // glazed lobby on the ground floor
          const r = base - y;
          c = r === pod - 1 ? rimL : ((x - cx) % 8 === 0 ? rimM : hex32('#1c3442'));
          if (c !== rimL && c !== rimM) lit(x, y, hex32('#ffd78a'));
        } else {
          const u = x - cx, v = y - cy;
          const g = 1 - (y - top) / (base - top);
          let rgb = [lerp(44, 78, g), lerp(84, 124, g), lerp(132, 182, g)];
          if (((x - y * 0.55) % 37 + 37) % 37 < 4) rgb = [rgb[0] + 30, rgb[1] + 34, rgb[2] + 30];
          c = rgba32(rgb[0] | 0, rgb[1] | 0, rgb[2] | 0);
          const p1 = ((u + v * 0.62) % 16 + 16) % 16, p2 = ((-u + v * 0.62) % 16 + 16) % 16;
          if (p1 < 1 || p2 < 1) c = lat;
          else if ((((u + v * 0.62) % 4 + 4) % 4) < 0.5 || (((-u + v * 0.62) % 4 + 4) % 4) < 0.5) c = mix32(c, 0.86);
          else if (((base - y) % 7) === 0) c = latD;
          if (c !== lat && ((base - y) % 7) > 1 && hash2(((u + 300) / 6) | 0, ((base - y) / 7) | 0) < (opts.litP || 0.42)) lit(x, y, litPick(((u + 300) / 6) | 0, ((base - y) / 7) | 0));
        }
        set(x, y, c);
      }
    }
    return { top, a, cy, base };
  }

  // Heart of Chechnya mosque (indestructible, drawn into the static background).
  function mosque(L, pb, pl, cx, base, s) {
    s = s || 1;
    const { set, lit } = painterOps(L, pb, pl);
    const white = hex32('#eef0ec'), shade = hex32('#cdd2d4'), arch = hex32('#3b4a63'), dome = hex32('#c9d3da'), domeL = hex32('#eaf0f3'), domeD = hex32('#97a3ad'), gold = hex32('#e3c46a');
    const hw = Math.round(36 * s), hh = Math.round(24 * s);
    for (let y = base - hh; y <= base; y++) for (let x = cx - hw; x <= cx + hw; x++) {
      let c = x > cx + hw - 3 ? shade : white;
      const ax = (x - (cx - hw) - 3) % 7, ay = base - y;
      if (ay > 4 && ay < hh - 5 && ax >= 0 && ax < 3 && x < cx + hw - 3) { c = arch; if (ay < hh - 7) lit(x, y, hex32('#ffd98a')); }
      if (ay === hh - 3 || ay === 2) c = shade;
      set(x, y, c);
    }
    const dr = Math.round(17 * s), dcy = base - hh - Math.round(5 * s);
    for (let y = dcy; y <= base - hh; y++) for (let x = cx - dr - 1; x <= cx + dr + 1; x++) set(x, y, (x - cx) % 4 === 0 ? shade : white);
    for (let y = -dr; y <= 0; y++) for (let x = -dr; x <= dr; x++) {
      if (x * x + y * y > dr * dr) continue;
      set(cx + x, dcy + y, x < -dr * 0.35 && y < -dr * 0.3 ? domeL : x > dr * 0.45 ? domeD : dome);
    }
    for (let y = dcy - dr - 5; y < dcy - dr; y++) set(cx, y, gold);
    set(cx - 1, dcy - dr - 6, gold); set(cx + 1, dcy - dr - 6, gold); set(cx - 1, dcy - dr - 7, gold);
    const mh = Math.round(92 * s);
    for (const mx of [cx - hw - 3, cx - hw + 5, cx + hw - 5, cx + hw + 3]) {
      for (let y = base - mh; y <= base; y++) {
        const fromTop = y - (base - mh);
        const wdt = fromTop < 6 ? 0 : 1;
        for (let x = mx - wdt; x <= mx + wdt; x++) set(x, y, x > mx ? shade : white);
        if (fromTop === 22 || fromTop === 44) { for (let x = mx - 2; x <= mx + 2; x++) set(x, y, shade); lit(mx, y - 1, hex32('#fff0c0')); }
      }
      set(mx, base - mh - 1, gold); set(mx, base - mh - 2, gold);
      lit(mx, base - mh + 8, hex32('#fff0c0'));
    }
  }

  // ======================= ГРОЗНЫЙ-СИТИ =======================
  SC.city = { id: 'city', ru: 'ГРОЗНЫЙ-СИТИ', en: 'GROZNY CITY', props: {} };
  SC.city.layout = function (L) {
    const cx = L.cx = Math.round(L.playW / 2);
    const half = Math.min(195, Math.floor((L.playW - 16) / 2));
    const b = L.b = { cx, bx0: cx - half, bx1: cx + half, ax0: cx - 22, ax1: cx + 22 };
    b.podTop = L.gy - 28;
    b.towers = [
      { x0: cx - 152, w: 46, top: Math.max(16, L.gy - 168), o: { glass: '#4b7fa6', bands: true, crown: 8 } },
      { x0: cx - 36, w: 72, top: Math.max(12, L.gy - 200), o: { glass: '#3f7aa0', glassL: '#6aa3c6', crown: 18, sharp: true, spire: 10, bands: true } },
      { x0: cx + 104, w: 44, top: Math.max(20, L.gy - 150), o: { glass: '#5389ab', crown: 8, bands: true } },
    ].filter(t => t.x0 >= b.bx0 - 2 && t.x0 + t.w <= b.bx1 + 2);
    b.top = Math.min(...b.towers.map(t => t.top)) - 12;
    b.glassTop = b.podTop;
    b.doorX0 = cx - 10; b.doorX1 = cx + 10;
  };
  SC.city.staticBg = function (L, pb, pl) { mosque(L, pb, pl, L.cx - 80, L.gy - 30, 0.95); };
  SC.city.back = function (L, pb, pl) {
    const gy = L.gy, b = L.b;
    let x = 0;
    while (x < L.W) {
      const w = 26 + ((hash2(x, 9) * 20) | 0), h = 50 + ((hash2(x, 3) * 50) | 0);
      if (Math.abs(x + w / 2 - (L.cx - 80)) > 55) block(L, pb, pl, x, w, gy - h, gy - 1, { wall: hash2(x, 1) < 0.5 ? '#ddd3c0' : '#c9cfd4', balcony: true, litP: 0.35 });
      x += w + 4 + ((hash2(x, 5) * 10) | 0);
    }
    shaiba(L, pb, pl, Math.min(L.playW - 34, b.bx1 - 26), gy - 1, 0.48);
  };
  SC.city.front = function (L, pb, pl) {
    const { set, lit } = painterOps(L, pb, pl);
    const gy = L.gy, b = L.b;
    for (const t of b.towers) glassTower(L, pb, pl, t.x0, t.w, t.top, b.podTop, Object.assign({ litP: 0.38 }, t.o));
    // podium mall
    const stone = hex32('#5a5f68'), stoneL = hex32('#737983'), glass = hex32('#244a5c'), glassL = hex32('#3d6f86'), band = hex32('#d9dde0');
    for (let y = b.podTop; y < gy; y++) for (let x = b.bx0; x < b.bx1; x++) {
      const r = y - b.podTop;
      let c = stone;
      if (r === 0) c = stoneL;
      else if (r >= 3 && r <= 9) c = band;
      else if (r > 11 && (x - b.bx0) % 9 > 1) { c = (gy - y) % 7 === 0 ? stone : ((x + y) % 23 < 2 ? glassL : glass); lit(x, y, hex32('#ffe0a0')); }
      set(x, y, c);
    }
    // sign on the podium
    const label = 'ГРОЗНЫЙ-СИТИ';
    const ops = { _c: 0, set fillStyle(v) { this._c = hex32(v); }, fillRect(x, y, w, h) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { set(i, j, this._c); lit(i, j, this._c); } } };
    GW.font.draw(ops, label, b.cx - Math.round(GW.font.width(label) / 2), b.podTop + 4, '#1d2a44');
    // entrance
    for (let y = gy - 12; y < gy; y++) for (let x = b.ax0; x < b.ax1; x++) {
      set(x, y, (x - b.ax0) % 8 === 0 || y === gy - 12 ? hex32('#2e555d') : hex32('#0f252b'));
      lit(x, y, hex32('#ffcf7a'));
    }
    for (let x = b.ax0 - 5; x < b.ax1 + 5; x++) { set(x, gy - 14, stoneL); set(x, gy - 13, hex32('#3e4148')); }
  };

  // ======================= ЖК «ШАЙБА», ЛОРСАНОВА 14 =======================
  SC.shaiba = { id: 'shaiba', ru: 'ЖК ШАЙБА', en: 'SHAIBA TOWER', props: {} };
  SC.shaiba.layout = function (L) {
    const cx = L.cx = Math.round(L.playW / 2);
    const b = L.b = { cx, ax0: cx - 12, ax1: cx + 12 };
    const s = Math.min(1, (L.gy - 30) / 160);
    b.s = s;
    b.a = Math.round(54 * s);
    b.top = L.gy - 1 - Math.round(1.72 * Math.round(88 * s)) - 2;
    b.wingW = Math.min(96, Math.floor((L.playW - 2 * b.a - 60) / 2));
    b.bx0 = cx - b.a - 18 - b.wingW; b.bx1 = cx + b.a + 22 + b.wingW;
    b.glassTop = b.top;
    b.doorX0 = cx - 8; b.doorX1 = cx + 8;
  };
  SC.shaiba.staticBg = function (L, pb, pl) { mosque(L, pb, pl, L.cx + 120, L.gy - 34, 0.8); };
  SC.shaiba.back = function (L, pb, pl, anchor) {
    const gy = L.gy, b = L.b;
    glassTower(L, pb, pl, b.cx - 170, 30, gy - 175, gy - 1, { crown: 10, bands: true });
    glassTower(L, pb, pl, b.cx - 132, 22, gy - 140, gy - 1, { crown: 6 });
    glassTower(L, pb, pl, b.cx + 150, 26, gy - 160, gy - 1, { crown: 10, sharp: true });
    let x = 0;
    while (x < L.W) {
      const w = 24 + ((hash2(x, 11) * 18) | 0), h = 40 + ((hash2(x, 13) * 40) | 0);
      block(L, pb, pl, x, w, gy - h, gy - 1, { wall: hash2(x, 2) < 0.5 ? '#d8cfbd' : '#c2c9cf', litP: 0.35 });
      x += w + 6 + ((hash2(x, 7) * 16) | 0);
    }
  };
  SC.shaiba.front = function (L, pb, pl) {
    const { set, lit } = painterOps(L, pb, pl);
    const gy = L.gy, b = L.b;
    // plain white blocks around, like the real neighbourhood
    block(L, pb, pl, b.bx0, b.wingW, gy - 9 * 7 - 2, gy - 1, { wall: '#eceeed', win: '#4e6475', roof: '#9aa0a4', litP: 0.42 });
    block(L, pb, pl, b.bx1 - b.wingW, b.wingW, gy - 11 * 7 - 2, gy - 1, { wall: '#eceeed', win: '#4e6475', roof: '#9aa0a4', litP: 0.42 });
    shaiba(L, pb, pl, b.cx, gy - 1, b.s);
    // lobby doors
    for (let y = gy - 9; y < gy; y++) for (let x = b.cx - 8; x < b.cx + 8; x++) { set(x, y, (x - b.cx) % 4 === 0 ? hex32('#8fa3ae') : hex32('#0f2630')); lit(x, y, hex32('#ffcf7a')); }
    // address plaque by the door
    const label = 'ЛОРСАНОВА 14';
    const w = GW.font.width(label) + 4, px = b.cx - Math.round(w / 2), py = gy - 21;
    for (let y = py; y < py + 8; y++) for (let x = px; x < px + w; x++) { const brd = y === py || y === py + 7 || x === px || x === px + w - 1; set(x, y, brd ? hex32('#1d2a44') : hex32('#2f5c8a')); lit(x, y, brd ? hex32('#1d2a44') : hex32('#3d72a8')); }
    const ops = { _c: 0, set fillStyle(v) { this._c = hex32(v); }, fillRect(x, y, ww, hh) { for (let j = y; j < y + hh; j++) for (let i = x; i < x + ww; i++) { set(i, j, this._c); lit(i, j, this._c); } } };
    GW.font.draw(ops, label, px + 2, py + 2, '#f4f4f0');
  };
})();
