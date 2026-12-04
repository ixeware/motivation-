'use strict';
// What is behind the facade. Scenes register regions (a building, its floor height and what
// kind of rooms it has); at init every region is painted into an interior buffer per layer,
// floor by floor and room by room, with furniture and lights. Knocking the facade off shows
// these rooms instead of a generic fill. At night lit rooms, TVs and monitors glow.
// The studio on the 16th floor in the middle of the Shaiba is painted after a photo.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util, hash2 = U.hash2, H = U.hex32, mix32 = U.mix32;
  const INT_A = 254;
  const I = GW.interiors = {};

  // a building's rooms: { x0, x1, y0, base, fh, kind, lobby?, studio? } (x1 inclusive;
  // base is the row of the ground-floor slab, floors stack upward every fh rows)
  I.region = function (L, r) {
    (L.rooms || (L.rooms = [])).push(Object.assign({ layer: L.curLayer || 'front', seed: ((r.x0 * 7 + r.base * 3) | 0) & 1023 }, r));
  };

  // ---------- palettes ----------
  const WALLS = {
    living: ['#e8dcc6', '#d9e3e6', '#efe3d0', '#e6d6d9', '#dfe8d8', '#f0eadf'],
    bed: ['#d9d2e8', '#e8d6cf', '#d3e2ea', '#efe4cf'],
    kitchen: ['#f1efe8', '#e7efe9', '#f3ead8'],
    bath: ['#cfe3ea', '#e4ecef', '#d8e6df'],
    hall: ['#e2d8c8', '#d6d2cc'],
    kids: ['#f3dfa8', '#cfe7f3', '#f5cfd8'],
    office: ['#e4e7ea', '#dde3e8', '#eceae4'],
    class: ['#e9e3cf', '#dfe6df', '#e3dccb'],
    lab: ['#e6ecee', '#dfe8ec'],
    library: ['#d9c9a8', '#e0d3b8'],
    corridor: ['#d8d3c6', '#cfd6d2'],
    canteen: ['#f0e2c2', '#e6e9df'],
    shop: ['#f2f2f0', '#ece6dc', '#e2e8ee', '#f3e9e0'],
    cinema: ['#2a1820', '#22182a'],
    hotel: ['#e8dfd0', '#dcd6e6'],
    lobby: ['#ece6d8', '#e4e2dc'],
  };
  const FLOORS = { wood: '#8a6542', woodL: '#a47a52', tile: '#cfd3d6', carpet: '#7a5a5a', stone: '#b7b2a8', marble: '#e9e9e6', lino: '#8f9a8a', dark: '#3a2a30' };
  const SOFA = ['#4a4c52', '#5d3a2a', '#2f4a6a', '#5a6a4a', '#7a2f35', '#6b6f75'];
  const BED = ['#3f6aa8', '#c0504d', '#6a8a4a', '#d8a440', '#8a5aa8', '#e8e4dc'];
  const SCREEN = ['#4fa3ff', '#6adf7a', '#ff9a4a', '#c08aff', '#e9f3ff'];
  const BOOKS = ['#b03a2e', '#2e6db0', '#3a8a4a', '#d8a440', '#6a3a8a', '#e8e4dc', '#2a2a2a'];
  const GARMENT = ['#c0392b', '#2e6db0', '#f2f2f2', '#1c1c20', '#e8b33a', '#6a8a4a', '#d870a8', '#8a6a4a'];

  const pickH = (arr, h) => arr[Math.min(arr.length - 1, (h * arr.length) | 0)];
  const warm = (c) => { // a lit room seen at night: warm and a little dimmer
    const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
    return U.rgba32(Math.min(255, r * 0.92 + 18) | 0, Math.min(255, g * 0.86 + 10) | 0, (b * 0.7) | 0, 255);
  };

  // ---------- region painter ----------
  let W = 0, Hh = 0, BUF = null, LIT = null, CLIP = null;
  function put(x, y, col, lit) {
    if (x < CLIP.x0 || x > CLIP.x1 || y < CLIP.y0 || y > CLIP.y1 || x < 0 || y < 0 || x >= W || y >= Hh) return;
    const i = y * W + x;
    BUF[i] = ((col & 0x00ffffff) | (INT_A << 24)) >>> 0;
    LIT[i] = lit === undefined ? (CLIP.on ? warm(col) : 0) : lit;
  }
  // sprite: rows top -> bottom, '.' transparent; pal maps letters to [colour, emissive?]
  function sprite(rows, x, ybottom, pal) {
    const h = rows.length;
    for (let r = 0; r < h; r++) {
      const row = rows[r], y = ybottom - (h - 1 - r);
      for (let k = 0; k < row.length; k++) {
        const ch = row[k];
        if (ch === '.') continue;
        const p = pal[ch];
        if (!p) continue;
        put(x + k, y, p[0], p[1] ? p[0] : undefined);
      }
    }
  }
  const P = (hex, em) => [H(hex), !!em];

  // ---------- furniture (big: 9+ free rows, small: 4-8 rows) ----------
  const F = {
    sofa(x, yb, big, h) {
      const c = H(pickH(SOFA, h)), pal = { B: [mix32(c, 0.85)], A: [mix32(c, 0.7)], c: [c], l: [H('#2a2420')] };
      if (big) sprite(['.BBBBBBBB.', 'ABBBBBBBBA', 'AccccccccA', 'l........l'], x, yb, pal);
      else sprite(['ABBBA', 'AcccA'], x, yb, pal);
    },
    tv(x, yb, big, h, on) {
      const s = H(pickH(SCREEN, h));
      const pal = { K: P('#141416'), s: [on ? s : H('#20262c'), on], g: [mix32(s, 0.7), on], D: P('#3a2e26') };
      if (big) sprite(['KKKKKKK', 'KssgssK', 'KsgsssK', 'KKKKKKK', '...K...', 'DDDDDDD', 'D.....D'], x, yb, pal);
      else sprite(['ss', 'KK', 'DD'], x, yb, pal);
    },
    lamp(x, yb, big, h, on) {
      const pal = { y: [H('#ffe7a8'), on], p: [H('#3a3532')] };
      if (big) sprite(['yyy', '.p.', '.p.', '.p.', '.p.', '.p.', 'ppp'], x, yb, pal);
      else sprite(['y', 'p', 'p'], x, yb, pal);
    },
    picture(x, yb, big, h) {
      const pal = { F: P('#5a3a22'), p: [H(pickH(['#6aa0d8', '#d8a06a', '#6ad8a0', '#d86a8a'], h))], q: [H('#f2e8c8')] };
      if (big) sprite(['FFFFF', 'FpqpF', 'FppqF', 'FFFFF'], x, yb, pal);
      else sprite(['Fp'], x, yb, pal);
    },
    plant(x, yb, big) {
      const pal = { g: P('#3f8a3a'), G: P('#2c6a2a'), p: P('#b0623a') };
      if (big) sprite(['.g.', 'gGg', 'GgG', '.p.', 'ppp'], x, yb, pal);
      else sprite(['g', 'p'], x, yb, pal);
    },
    bed(x, yb, big, h) {
      const b = H(pickH(BED, h)), pal = { H: P('#5a3a22'), p: P('#f4f2ec'), b: [b], d: [mix32(b, 0.8)], l: P('#3a2a1e') };
      if (big) sprite(['H...........', 'Hppbbbbbbbbb', 'Hddddddddddd', 'l..........l'], x, yb, pal);
      else sprite(['Hpbbbb', 'Hddddd'], x, yb, pal);
    },
    wardrobe(x, yb, big) {
      const pal = { W: P('#8a6a4a'), w: P('#a47e58'), h: P('#d8c8a0') };
      if (big) sprite(['WWWWWW', 'WwwWww', 'WwwWww', 'WwhWhw', 'WwwWww', 'WwwWww', 'WwwWww', 'WWWWWW'], x, yb, pal);
      else sprite(['WWW', 'WhW', 'WwW', 'WWW'], x, yb, pal);
    },
    counter(x, yb, big, w) {
      const pal = { t: P('#cfcac0'), C: P('#f4f2ee'), h: P('#9aa0a6'), s: P('#b9c0c6'), o: P('#2a2a2c') };
      const n = big ? w : Math.max(3, w);
      const top = 't'.repeat(n), mid = ('ChC' + 'C'.repeat(Math.max(0, n - 3))).slice(0, n), base = 'C'.repeat(n);
      if (big) { sprite([top, mid, base, base], x, yb, pal); sprite(['CCCCCCCC'.slice(0, n), ('ChCChCCh' + 'C'.repeat(n)).slice(0, n)], x, yb - 6, pal); }
      else sprite([top, mid], x, yb, pal);
    },
    fridge(x, yb, big) {
      const pal = { F: P('#eef0f2'), f: P('#c9ced3'), h: P('#8a9096') };
      if (big) sprite(['FFFF', 'FFhF', 'FFFF', 'ffff', 'FFFF', 'FFhF', 'FFFF', 'FFFF', 'FFFF'], x, yb, pal);
      else sprite(['FF', 'Fh', 'FF', 'FF'], x, yb, pal);
    },
    table(x, yb, big) {
      const pal = { t: P('#8a5a34'), l: P('#5a3a22'), c: P('#a8743e') };
      if (big) sprite(['c.tttttt.c', 'c..l..l..c', 'cc.l..l.cc', 'c..l..l..c'], x, yb, pal);
      else sprite(['tttt', 'l..l'], x, yb, pal);
    },
    tub(x, yb, big) {
      const pal = { T: P('#f4f6f8'), t: P('#d8dee2'), w: P('#9fd0e8') };
      if (big) sprite(['TwwwwwwT', 'TTTTTTTT', 'tTTTTTTt'], x, yb, pal);
      else sprite(['TwwT', 'TTTT'], x, yb, pal);
    },
    toilet(x, yb, big) {
      const pal = { T: P('#f4f6f8'), t: P('#d8dee2') };
      if (big) sprite(['TT.', 'TT.', 'TTT', '.T.'], x, yb, pal);
    },
    mirror(x, yb, big) {
      const pal = { m: P('#bfe3f0'), M: P('#8ab8c8') };
      if (big) sprite(['mmm', 'mMm', 'mmm'], x, yb, pal);
    },
    shelf(x, yb, big, h) {
      const pal = { S: P('#6a4a2e') };
      const rows = big ? 8 : 4, w = big ? 5 : 3;
      for (let r = 0; r < rows; r++) for (let k = 0; k < w; k++) {
        const edge = k === 0 || k === w - 1 || r === 0 || r === rows - 1 || (big && r % 3 === 0);
        put(x + k, yb - r, edge ? pal.S[0] : H(pickH(BOOKS, hash2(x + k, r + h * 9))));
      }
    },
    desk(x, yb, big, h, on) {
      const s = H(pickH(SCREEN, h));
      const pal = { d: P('#e2ded6'), l: P('#8a8e94'), m: P('#1a1c20'), s: [on ? s : H('#20262c'), on], c: P('#2a2c30') };
      if (big) sprite(['.mmm...', '.mss...', '.m.m...', 'ddddddd', 'l.....l', 'l..c..l', 'l.ccc.l'], x, yb, pal);
      else sprite(['s...', 'dddd', 'l..l'], x, yb, pal);
    },
    board(x, yb, big, w) { // classroom blackboard with chalk
      const n = Math.max(6, w);
      for (let r = 0; r < 5; r++) for (let k = 0; k < n; k++) {
        const edge = r === 0 || r === 4 || k === 0 || k === n - 1;
        let c = edge ? H('#7a5a3a') : H('#2f4a3a');
        if (!edge && hash2(x + k, r * 7) < 0.18) c = H('#e8eee8');
        put(x + k, yb - r, c);
      }
    },
    schoolDesk(x, yb, big) {
      const pal = { d: P('#c9a46a'), l: P('#5a5f68'), c: P('#3a5a8a') };
      if (big) sprite(['dddd..', 'l..l.c', 'l..lcc', 'l..l.c'], x, yb, pal);
      else sprite(['ddd', 'l.l'], x, yb, pal);
    },
    lab(x, yb, big, h) {
      const pal = { b: P('#e4e8ea'), B: P('#5a6a7a'), f: P('#4fd0a0'), g: P('#ff7a5a'), k: P('#7ab8ff') };
      if (big) sprite(['.f.g..k.f.', '.f.g..k.f.', 'bbbbbbbbbb', 'BB..BB..BB', 'BB..BB..BB'], x, yb, pal);
      else sprite(['f.g', 'bbb'], x, yb, pal);
    },
    pumpModel(x, yb) { // a little oil pump-jack model: this is the oil university
      sprite(['.KKKKK.', 'K..K...', '...K...', '..KKK..', '.DDDDD.'], x, yb, { K: P('#2a2c30'), D: P('#d8a440') });
    },
    rack(x, yb, big, w, h) { // clothes on a rail
      const n = Math.max(4, w);
      for (let k = 0; k < n; k++) put(x + k, yb - (big ? 7 : 3), H('#9aa0a6'));
      for (let k = 1; k < n - 1; k += 2) {
        const c = H(pickH(GARMENT, hash2(x + k, h * 13)));
        const len = big ? 4 + ((hash2(k, x) * 3) | 0) : 2;
        for (let r = 0; r < len; r++) { put(x + k, yb - (big ? 6 : 2) + r, c); put(x + k + 1, yb - (big ? 6 : 2) + r, mix32(c, 0.85)); }
      }
      put(x, yb, H('#6a6e74')); put(x + n - 1, yb, H('#6a6e74'));
      for (let r = 1; r < (big ? 7 : 3); r++) { put(x, yb - r, H('#6a6e74')); put(x + n - 1, yb - r, H('#6a6e74')); }
    },
    mannequin(x, yb, big, h) {
      const c = H(pickH(GARMENT, h));
      if (big) sprite(['.s.', '.s.', 'ccc', 'ccc', '.c.', '.l.', 'lll'], x, yb, { s: P('#e8e2da'), c: [c], l: P('#9aa0a6') });
    },
    seats(x, yb, big, w) { // cinema rows
      const n = Math.max(4, w);
      for (let k = 0; k < n; k++) { const s = k % 3; if (s < 2) { put(x + k, yb, H('#7a1a22')); put(x + k, yb - 1, H('#a8242e')); if (s === 0) put(x + k, yb - 2, H('#a8242e')); } }
    },
    sign(x, y, w, h) { // shop sign under the ceiling
      const c = H(pickH(['#ff5a7a', '#5ad0ff', '#ffd23f', '#7aff8a', '#ff9a3a', '#c08aff'], h));
      for (let k = 0; k < w; k++) put(x + k, y, c, c);
    },
    cooler(x, yb) { sprite(['b', 'b', 'W', 'W', 'W'], x, yb, { b: P('#8fc8f0'), W: P('#e8ecef') }); },
    reception(x, yb, w) {
      const n = Math.max(6, w);
      const top = 'T'.repeat(n), body = 'R'.repeat(n);
      sprite([top, body, body, body], x, yb, { T: P('#e8e2d6'), R: P('#7a5a3a') });
    },
    chandelier(x, ytop, on) {
      const pal = { c: P('#c9b88a'), w: [H('#fff6d8'), on], y: [H('#ffd98a'), on] };
      sprite(['..c..', '..c..', '.wyw.', 'wywyw', '.w.w.'], x, ytop + 4, pal);
    },
  };

  // ---------- room types per building kind ----------
  const KIND = {
    flat: { w: [20, 32], ws: [11, 18], types: ['living', 'living', 'kitchen', 'bed', 'bed', 'bath', 'kids', 'hall'] },
    office: { w: [24, 38], ws: [12, 20], types: ['office', 'office', 'office', 'meeting', 'kitchen'] },
    hotel: { w: [20, 26], ws: [12, 16], types: ['hotel', 'hotel', 'hotel', 'bath'] },
    uni: { w: [30, 44], ws: [16, 24], types: ['class', 'class', 'lab', 'library', 'corridor', 'canteen', 'office', 'lecture'] },
    mall: { w: [30, 46], ws: [16, 24], types: ['shop', 'shop', 'shop', 'tech', 'cafe', 'shop', 'toys'] },
    cinema: { w: [40, 60], ws: [20, 30], types: ['cinema'] },
  };

  function paintRoom(r, rx, rw, yt, yb, f, type, on, seed) {
    const rows = yb - yt - 1; // free rows between the ceiling row and the floor row
    const big = rows >= 9, small = rows >= 4;
    const hR = hash2(rx * 3 + f, seed);
    const wallHex = pickH(WALLS[type] || WALLS.living, hR);
    const wall = H(wallHex), wallD = mix32(wall, 0.9);
    const floorHex = type === 'bath' || type === 'kitchen' || type === 'lab' || type === 'canteen' ? FLOORS.tile
      : type === 'office' || type === 'meeting' || type === 'class' || type === 'corridor' ? FLOORS.lino
        : type === 'shop' || type === 'tech' || type === 'toys' || type === 'lobby' ? FLOORS.stone
          : type === 'cinema' ? FLOORS.dark : hR < 0.5 ? FLOORS.wood : FLOORS.woodL;
    CLIP.on = on;
    // wall, ceiling, floor
    for (let y = yt; y <= yb; y++) for (let x = rx; x < rx + rw; x++) {
      let c;
      if (y === yt) c = H('#2a2522');
      else if (y === yb) c = (type === 'living' || type === 'bed') && hash2(x, f) < 0.08 ? H(FLOORS.woodL) : H(floorHex);
      else {
        c = wall;
        if ((type === 'bath' || type === 'kitchen') && ((x - rx) % 3 === 0 || (yb - y) % 3 === 0) && yb - y < (big ? 7 : 3)) c = wallD; // tiles
        else if ((type === 'living' || type === 'bed') && big && (x - rx) % 4 === 0) c = mix32(wall, 0.96); // wallpaper stripes
        else if (y === yb - 1 && big) c = mix32(wall, 0.8); // skirting
      }
      put(x, y, c, y === yt ? 0 : undefined);
    }
    // partition with a doorway
    for (let y = yt; y <= yb; y++) {
      const door = small && hash2(rx, f + 3) < 0.55 && yb - y >= 1 && yb - y <= Math.min(rows - 2, big ? 8 : 3);
      put(rx, y, door ? mix32(wall, 0.55) : H('#4a433d'), door ? 0 : undefined);
    }
    // ceiling lamp
    if (on && small) put(rx + (rw >> 1), yt, H('#fff2c0'), H('#fff2c0'));
    if (!small) { // tiny floors: a coloured box with a light
      if (on) for (let x = rx + 2; x < rx + rw - 2; x += 5) put(x, yb - 1, H('#ffe7a8'), H('#ffe7a8'));
      return;
    }
    const fy = yb - 1; // furniture stands on this row
    const x0 = rx + 2, w = rw - 3;
    const h = hR, h2 = hash2(rx + 9, f * 5 + seed);
    switch (type) {
      case 'living':
        F.sofa(x0 + (big ? 1 : 0), fy, big, h);
        if (big) { F.tv(x0 + w - 8, fy, true, h2, h2 < 0.7 && on); F.lamp(x0 + 12, fy, true, h, on); F.picture(x0 + 2, fy - 7, true, h2); if (w > 26) F.plant(x0 + w - 11, fy, true); }
        else { F.tv(x0 + w - 3, fy, false, h2, on); F.lamp(x0 + 6, fy, false, h, on); }
        break;
      case 'kitchen':
        F.fridge(x0, fy, big);
        F.counter(x0 + (big ? 5 : 3), fy, big, big ? Math.min(10, w - 16) : Math.min(5, w - 9));
        F.table(x0 + w - (big ? 10 : 4), fy, big);
        break;
      case 'bed': case 'hotel':
        F.bed(x0 + 1, fy, big, h);
        if (big) { F.wardrobe(x0 + w - 6, fy, true); F.lamp(x0 + 14, fy, true, h2, on); F.picture(x0 + 4, fy - 6, true, h); if (type === 'hotel') F.tv(x0 + w - 15, fy, true, h2, on); }
        else F.wardrobe(x0 + w - 3, fy, false);
        break;
      case 'kids':
        F.bed(x0 + 1, fy, big, h2);
        if (big) { for (let k = 0; k < 6; k++) put(x0 + 15 + k * 2, fy, H(pickH(GARMENT, hash2(k, rx)))); F.shelf(x0 + w - 5, fy, true, h); F.picture(x0 + 6, fy - 6, true, h); }
        break;
      case 'bath':
        F.tub(x0, fy, big);
        if (big) { F.toilet(x0 + 10, fy, true); F.mirror(x0 + 14, fy - 5, true); }
        break;
      case 'hall':
        F.shelf(x0, fy, big, h);
        if (big) { F.plant(x0 + 7, fy, true); F.picture(x0 + 11, fy - 5, true, h2); }
        break;
      case 'office': case 'meeting':
        if (type === 'meeting') { F.table(x0 + 2, fy, big); F.table(x0 + 12, fy, big); if (big) F.board(x0 + 4, fy - 5, true, 12); }
        else { for (let k = 0; k + (big ? 8 : 5) <= w; k += big ? 11 : 6) F.desk(x0 + k, fy, big, hash2(k, rx + f), on || h2 < 0.3); if (big) { F.plant(x0 + w - 3, fy, true); F.cooler(x0 + w - 6, fy); } }
        break;
      case 'class': {
        F.board(x0 + 1, fy - (big ? 3 : 1), big, big ? 14 : 6);
        for (let k = big ? 18 : 9; k + 4 <= w; k += big ? 7 : 4) F.schoolDesk(x0 + k, fy, big);
        break;
      }
      case 'lecture': {
        // tiers stepping up toward the back
        for (let k = 0; k < w; k++) { const step = Math.min(rows - 3, (k / 6) | 0); for (let s = 0; s <= step; s++) put(x0 + k, fy - s, H('#8a6a4a')); if (k % 6 === 3) { put(x0 + k, fy - step - 1, H('#3a5a8a')); put(x0 + k, fy - step - 2, H('#3a5a8a')); } }
        if (big) F.board(x0 + w - 14, fy - 6, true, 12);
        break;
      }
      case 'lab':
        F.lab(x0 + 1, fy, big, h);
        if (big) { F.pumpModel(x0 + 13, fy - 5); F.shelf(x0 + w - 5, fy, true, h2); }
        break;
      case 'library':
        for (let k = 0; k + 5 <= w; k += big ? 7 : 4) F.shelf(x0 + k, fy, big, hash2(k, rx));
        break;
      case 'corridor':
        for (let k = 0; k + 3 <= w - 6; k += 3) for (let rr = 0; rr < (big ? 8 : 3); rr++) put(x0 + k + (rr === 3 ? 1 : 0), fy - rr, rr === 3 ? H('#c9ced3') : H(k % 6 ? '#4f6f8f' : '#3f5f7f')); // lockers
        if (big) F.plant(x0 + w - 4, fy, true);
        break;
      case 'canteen':
        F.counter(x0, fy, big, big ? 12 : 5);
        for (let k = big ? 16 : 8; k + 10 <= w; k += 12) F.table(x0 + k, fy, big);
        break;
      case 'shop':
        F.sign(x0, yt + 1, w, h);
        for (let k = 0; k + 8 <= w; k += big ? 12 : 7) { F.rack(x0 + k, fy, big, big ? 8 : 5, hash2(k, rx)); if (big && k + 11 <= w) F.mannequin(x0 + k + 9, fy, true, h2); }
        break;
      case 'tech':
        F.sign(x0, yt + 1, w, h2);
        for (let k = 0; k + 8 <= w; k += 9) F.tv(x0 + k, fy - (big ? 4 : 1), big, hash2(k, rx), true);
        for (let k = 0; k < w; k++) put(x0 + k, fy, H('#3a3e44'));
        break;
      case 'cafe':
        F.sign(x0, yt + 1, w, h2);
        F.counter(x0, fy, big, big ? 10 : 5);
        for (let k = big ? 14 : 8; k + 10 <= w; k += 12) F.table(x0 + k, fy, big);
        break;
      case 'toys':
        F.sign(x0, yt + 1, w, h);
        for (let k = 0; k + 5 <= w; k += 7) F.shelf(x0 + k, fy, big, hash2(k, rx + 5));
        break;
      case 'cinema': {
        // the screen glows, red rows step up toward the projector
        for (let y = yt + 2; y < yt + Math.max(4, rows * 0.55); y++) for (let k = 2; k < Math.min(w, 26); k++) put(x0 + k, y, H('#dfe9ff'), H('#cfe0ff'));
        for (let k = 30, s = 0; k + 6 <= w; k += 7, s++) F.seats(x0 + k, fy - s * 2, big, 6);
        break;
      }
      case 'lobby':
        F.reception(x0 + 4, fy, Math.min(16, w - 8));
        F.plant(x0, fy, big); F.plant(x0 + w - 3, fy, big);
        if (big) F.chandelier(x0 + (w >> 1) - 2, yt + 1, true);
        break;
    }
  }

  function paintRegion(L, r) {
    const kind = KIND[r.kind] || KIND.flat;
    CLIP = { x0: r.x0, x1: r.x1, y0: r.y0, y1: Math.min(r.base, L.gy - 1), on: false };
    for (let f = 0; ; f++) {
      const yb = r.base - f * r.fh;
      if (yb < r.y0) break;
      const yt = yb - r.fh;
      const rows = yb - yt - 1;
      const range = rows >= 9 ? kind.w : kind.ws;
      let x = r.x0 - ((hash2(f, r.seed) * range[0]) | 0), ri = 0;
      while (x <= r.x1) {
        const rw = range[0] + ((hash2(ri * 13 + f, r.seed + 5) * (range[1] - range[0] + 1)) | 0);
        let type = kind.types[(hash2(ri * 7 + 1, f * 31 + r.seed) * kind.types.length) | 0];
        if (r.lobby && f < r.lobby) type = 'lobby';
        else if (r.kind === 'flat' && f === 0 && r.ground !== false) type = hash2(ri, r.seed) < 0.5 ? 'shop' : 'hall';
        const on = hash2(ri + 77, f * 3 + r.seed) < (type === 'shop' || type === 'cinema' || type === 'lobby' ? 0.95 : 0.55);
        paintRoom(r, x, rw, yt, yb, f, type, on, r.seed);
        x += rw; ri++;
      }
    }
    if (r.studio) paintStudio(L, r);
    if (r.atrium) paintAtrium(L, r);
  }

  // ---------- the studio on the 16th floor of the Shaiba (after the photo) ----------
  // Double height (16th + 17th): kitchen with white cabinets and a wood backsplash, the AC unit,
  // a crystal chandelier, the grey sofa bed, the TV with a game on, a desk with a monitor and the
  // chair with a black jacket, a glossy marble floor, a dark doorway.
  function paintStudio(L, r) {
    const yb = r.base - 15 * r.fh;          // floor slab of the 16th floor
    const yt = yb - 2 * r.fh;               // ceiling of the 17th
    const x0 = r.studio.cx - 22, x1 = r.studio.cx + 22;
    CLIP = { x0: Math.max(r.x0, x0), x1: Math.min(r.x1, x1), y0: r.y0, y1: Math.min(r.base, L.gy - 1), on: true };
    const wall = H('#eeeeea'), wallS = H('#e2e2dd');
    for (let y = yt; y <= yb; y++) for (let x = x0; x <= x1; x++) {
      let c = y === yt ? H('#cfcfca') : y === yb ? ((x * 5 + 3) % 11 === 0 || (x * 3) % 17 === 1 ? H('#bdbdb8') : H('#ecece8')) : (x - x0) % 9 === 0 ? wallS : wall;
      put(x, y, c, y === yt ? 0 : undefined);
    }
    for (let y = yt; y <= yb; y++) { put(x0, y, H('#4a433d')); put(x1, y, H('#4a433d')); }
    for (let x = x0 + 3; x < x1; x += 8) put(x, yt, H('#fff6d8'), H('#fff6d8')); // ceiling spots
    const fy = yb - 1;
    // dark doorway on the left
    for (let y = fy - 8; y <= fy; y++) for (let x = x0 + 1; x <= x0 + 3; x++) put(x, y, x === x0 + 3 ? H('#6a625a') : H('#16161a'), 0);
    // AC unit high on the wall above it
    sprite(['AAAAAA', 'AaaaaA', 'AssssA'], x0 + 1, yt + 4, { A: P('#f4f4f2'), a: P('#e2e2e0'), s: P('#8a8e94') });
    // kitchen: white upper cabinets, wood backsplash, counter, white lower cabinets
    const kx = x0 + 5, kw = 11;
    for (let k = 0; k < kw; k++) {
      for (let rr = 0; rr < 3; rr++) put(kx + k, fy - rr, rr === 1 && (k % 4 === 1) ? H('#a8adb2') : H('#f7f7f5'));
      put(kx + k, fy - 3, H('#d9d9d4'));
      for (let rr = 4; rr < 7; rr++) put(kx + k, fy - rr, ((k + rr) % 5 === 0) ? H('#7a4c2a') : H('#9a6438'));
      for (let rr = 7; rr < 10; rr++) put(kx + k, fy - rr, rr === 8 && (k % 4 === 2) ? H('#a8adb2') : (k % 4 === 0 ? H('#e6e6e3') : H('#fbfbf9')));
    }
    put(kx + 7, fy - 4, H('#c9ced3')); put(kx + 7, fy - 5, H('#c9ced3')); // tap
    // crystal chandelier hanging in the middle of the room
    F.chandelier(x0 + 17, yt + 1, true);
    // sofa bed (dark grey) facing the TV; the two guys sit on it (drawn as people on top)
    sprite(['.BBBBBBBBBBB.', 'ABBBBBBBBBBBA', 'AcccccccccccA', 'l...........l'], x0 + 15, fy, { B: P('#3c3e43'), A: P('#2f3135'), c: P('#4b4d53'), l: P('#1a1a1c') });
    // TV on a low black stand, a football game on screen
    sprite(['KKKKKKKKK', 'KgggggggK', 'KgGgwgGgK', 'KgggggggK', 'KKKKKKKKK', '....K....', '.DDDDDDD.', '.D.....D.'], x0 + 29, fy,
      { K: P('#111113'), g: [H('#3aa84a'), true], G: [H('#2a8a3a'), true], w: [H('#f4f4f4'), true], D: P('#1c1c1f') });
    // desk with a monitor and a keyboard, the chair with a black jacket on it
    sprite(['.mmmm.', '.mssm.', '..mm..', 'dddddd', 'k.....', 'l....l', 'l....l', 'l....l'], x0 + 38, fy,
      { m: P('#151518'), s: [H('#8fc8ff'), true], d: P('#f0f0ee'), k: P('#2a2a2e'), l: P('#bdbdb8') });
    sprite(['J..', 'JJ.', 'JJJ', 'cJJ', 'c..', 'cc.'], x0 + 36, fy, { J: P('#0c0c0e'), c: P('#3a3a3e') });
    L.studio = { x0, x1, yt, yb, sofaX: x0 + 15, fy };
  }

  // ---------- GGNTU atrium: a tall hall with galleries ----------
  function paintAtrium(L, r) {
    const a = r.atrium;
    CLIP = { x0: a.x0, x1: a.x1, y0: r.y0, y1: Math.min(r.base, L.gy - 1), on: true };
    const wall = H('#e9e2d2');
    for (let y = r.y0; y <= r.base; y++) for (let x = a.x0; x <= a.x1; x++) {
      let c = wall;
      if ((x - a.x0) % 12 === 0) c = H('#d6cdb8');
      put(x, y, c);
    }
    // galleries every floor: slab edge with a glass railing
    for (let f = 1; ; f++) {
      const y = r.base - f * r.fh;
      if (y < r.y0 + 6) break;
      for (let x = a.x0; x <= a.x1; x++) { put(x, y, H('#b9b2a2')); put(x, y + 1, H('#3a342e'), 0); if ((x - a.x0) % 3 === 0) put(x, y - 1, H('#9fd8e8')); put(x, y - 2, H('#c9ced3')); }
    }
    // hanging lamps and a banner
    for (let x = a.x0 + 6; x < a.x1 - 4; x += 14) { for (let y = r.y0 + 2; y < r.y0 + 8; y++) put(x, y, H('#8a8e94')); put(x - 1, r.y0 + 8, H('#ffe7a8'), H('#ffe7a8')); put(x, r.y0 + 8, H('#ffe7a8'), H('#ffe7a8')); put(x + 1, r.y0 + 8, H('#ffe7a8'), H('#ffe7a8')); }
    const by = r.base - 2 * r.fh - 8, bw = Math.min(24, a.x1 - a.x0 - 6), bx = ((a.x0 + a.x1) >> 1) - (bw >> 1);
    for (let y = by; y < by + 6; y++) for (let x = bx; x < bx + bw; x++) put(x, y, y === by || y === by + 5 ? H('#123a6a') : H('#1d4e8a'));
    const ops = { _c: 0, set fillStyle(v) { this._c = H(v); }, fillRect(x, y, w, h) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(i, j, this._c, this._c); } };
    GW.font.draw(ops, 'ГГНТУ', bx + ((bw - GW.font.width('ГГНТУ')) >> 1), by + 1, '#f4f4f0');
    // the grand staircase rising from the hall floor
    const fy = r.base - 1;
    for (let k = 0; k < r.fh; k++) for (let s = 0; s <= k; s++) put(a.x0 + 4 + k, fy - s, s === k ? H('#d8d2c4') : H('#bdb6a6'));
    F.reception(a.x1 - 20, fy, 14);
    F.plant(a.x1 - 4, fy, true); F.plant(a.x0 + 20, fy, true);
  }

  // ---------- build the buffers for one layer ----------
  I.build = function (L, ly, name) {
    W = L.W; Hh = L.H;
    BUF = ly.inner = new Uint32Array(W * Hh);
    LIT = ly.innerLit = new Uint32Array(W * Hh);
    const regs = (L.rooms || []).filter(r => r.layer === name);
    for (const r of regs) { try { paintRegion(L, r); } catch (e) { console.error('interior', e); } }
    BUF = LIT = CLIP = null;
  };

  // ---------- the two guys in the studio ----------
  // They are people, not wall paint: drawn on top where the room is open, and if the room is
  // smashed they jump out (and land on the plaza with stars, like everybody else).
  function studioGuys(sc) {
    const L = GW.world.L;
    if (!L.studio || sc.id !== 'shaiba') return;
    const st = L.studio;
    const guys = [
      { x: st.sofaX + 3, shirt: '#f2f2f0', hair: '#141010' },
      { x: st.sofaX + 8, shirt: '#16161a', hair: '#1c120c' },
    ];
    let seen = false, out = false;
    const tag = { x: st.sofaX + 6, y: st.fy - 6, sheet: { fh: 2 } };
    const open = (x, y) => { const P = GW.world.front.b.p, i = y * L.W + x; return (P[i] >>> 24) === INT_A; };
    const gone = (x, y) => !(GW.world.front.b.p[y * L.W + x] >>> 24);
    GW.weapons.util.add({
      k: 'studioGuys', persistent: true,
      onRebuild() { out = false; seen = false; },
      update() {
        if (out) return true;
        let holes = 0;
        for (const g of guys) if (gone(g.x, st.fy - 1) || gone(g.x, st.fy - 3)) holes++;
        if (holes) {
          out = true;
          for (const g of guys) {
            const s = GW.actors.baseStudent();
            s.x = g.x; s.y = st.fy; s.ly = GW.world.L.laneTop + 3 + Math.random() * 8;
            GW.actors.students.push(s);
            GW.actors.launch(s, (g.x < tag.x ? -1 : 1) * (40 + Math.random() * 40), -60, (Math.random() - 0.5) * 10);
          }
          return true;
        }
        if (!seen && open(guys[0].x, st.fy - 3) && open(guys[1].x, st.fy - 3)) {
          seen = true;
          if (GW.chars) GW.chars.sayAt(tag, 'ЭЭ, МЫ ТУТ ИГРАЕМ!', 3.5);
        }
        return true;
      },
      draw() {},
      drawE(ctx, t) {
        if (out) return;
        for (const g of guys) {
          const px = (x, y, c) => { if (open(x, y)) { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1); } };
          const bob = ((t * 3 + g.x) | 0) % 6 === 0 ? -1 : 0;
          px(g.x, st.fy - 6 + bob, g.hair); px(g.x + 1, st.fy - 6 + bob, g.hair);
          px(g.x, st.fy - 5 + bob, '#d4a27a'); px(g.x + 1, st.fy - 5 + bob, '#d4a27a');
          for (let y = st.fy - 4; y <= st.fy - 3; y++) { px(g.x, y, g.shirt); px(g.x + 1, y, g.shirt); }
          px(g.x + 2, st.fy - 3, '#26262a'); // gamepad in hands
          px(g.x + 2, st.fy - 2, '#2a3240'); px(g.x + 3, st.fy - 2, '#2a3240'); // legs toward the TV
        }
      },
    });
  }
  (GW.onSceneReady || (GW.onSceneReady = [])).push(studioGuys);
})();
