'use strict';
// Weapon pack C: 13 stand tributes (АНИМЕ) and 16 more toys for the other tabs. Registers with
// GW.weapons.register(...); see weapons.js for the entity API. Cartoon rules: people and cars are thrown,
// frozen, lifted, cloned or swallowed by a zipper and always come back. Nobody gets hurt.
var GW = window.GW || (window.GW = {});
(function () {
  const Wp = GW.weapons;
  if (!Wp || !Wp.register || !Wp.util) return;
  const U = Wp.util, GU = GW.util;
  const rnd = GU.rnd, clamp = GU.clamp, lerp = GU.lerp;
  const W = () => GW.world, FX = () => GW.fx, AC = () => GW.actors, SFX = () => GW.sfx;
  const LL = () => GW.world.L;
  const TAU = Math.PI * 2;
  const G = U.G || 380;
  // Every pack C entity goes through this: update() results are made strictly boolean (the
  // core removes an entity only on === false) and anything that is not persistent is retired
  // after MAX_AGE s, so a stuck entity can never hold Wp.busy() and block the auto-rebuild.
  const MAX_AGE = 45;
  function add(e) {
    const u = e.update;
    if (u) e.update = function (dt) {
      this.__age = (this.__age || 0) + dt;
      if (!this.persistent && this.__age > (this.maxAge || MAX_AGE)) return false;
      return !!u.call(this, dt);
    };
    return U.add(e);
  }
  const ts = () => { const t = GW.timeScale; return t === undefined ? 1 : Math.max(0, t); };
  const pan = x => (SFX().panOf ? SFX().panOf(x) : 0);
  const noise = o => { if (SFX().noise) SFX().noise(o); };
  const tone = o => { if (SFX().tone) SFX().tone(o); };
  const lastSnd = {};
  function ok(key, ms) { const n = performance.now(); if (n - (lastSnd[key] || 0) < ms) return false; lastSnd[key] = n; return true; }
  const alive = e => Wp.ents.indexOf(e) >= 0;
  const pick = a => a[(Math.random() * a.length) | 0];
  const ease = k => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
  const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
  const post = () => GW.post || (GW.post = { gray: 0, invert: 0, tint: null, tintA: 0 });
  const FS = (x, y) => (W().frontSolidAt ? W().frontSolidAt(x, y) : W().solidAt(x, y));
  const hard = (x, y) => y > -2 && (W().solidAt(x, y) || W().heapAt(x, y));
  const standing = s => s.state === 'walk' || s.state === 'idle' || s.state === 'phone' || s.state === 'flee' || s.state === 'cover' || s.state === 'approach' || s.state === 'help';
  const touchable = s => s.state !== 'inhole' && s.state !== 'enter' && s.state !== 'carried' && s.state !== 'ufo';
  const laneY = c => (c.lane === 0 ? LL().carLaneFar : LL().carLaneNear);
  function isGlass(c) { const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255; return b > r + 25 && g > r && (c >>> 24) === 255; }
  function heapTop(x) { const t = W().heapTop; return t ? t[clamp(x | 0, 0, LL().W - 1)] : LL().gy; }
  // first solid pixel (building or rubble) going down from y in column x, or the ground
  function surfaceBelow(x, y) {
    const L = LL();
    for (let yy = Math.max(0, Math.floor(y)); yy < L.gy; yy++) if (hard(x, yy)) return yy;
    return L.gy + 2;
  }

  // Entities that change global state (time, grading, borrowed actors) register a cleanup. If such an
  // entity disappears early (error, resize, scene change) the guard still restores everything.
  const guarded = new Set();
  function guard(e, fn) { e.cleanup = fn; guarded.add(e); return e; }
  function finish(e) {
    if (e.cleanup && !e.cleaned) { e.cleaned = true; try { e.cleanup(); } catch (err) { console.error(err); } }
    guarded.delete(e);
  }
  setInterval(() => { for (const e of guarded) if (!alive(e)) finish(e); }, 200);

  // ---------- drawing helpers ----------
  function pline(ctx, x0, y0, x1, y1, s) {
    s = s || 1; const o = (s - 1) >> 1;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n) - o, Math.round(y0 + (y1 - y0) * i / n) - o, s, s);
  }
  function ell(ctx, x, y, rx, ry, col) { if (rx >= 0.6 && ry >= 0.6) W().pxEllipse(ctx, x, y, rx, ry, col); }
  function ring(ctx, x, y, r, ry, col, every) {
    ctx.fillStyle = col;
    const n = Math.max(8, Math.min(700, Math.round(r * 6.3)));
    for (let i = 0; i < n; i++) {
      if (every && i % every) continue;
      const a = i / n * TAU;
      ctx.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * ry), 1, 1);
    }
  }
  function sprite(rows, pal) {
    const h = rows.length; let w = 0;
    for (const r of rows) w = Math.max(w, r.length);
    const c = GU.mk(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < rows[j].length; i++) {
      const col = pal[rows[j][i]];
      if (!col) continue;
      c.x.fillStyle = col; c.x.fillRect(i, j, 1, 1);
    }
    return { c: c.c, w, h };
  }
  function bolt(ctx, pts, core, glow) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
      for (let k = 0; k <= n; k++) {
        const px = Math.round(lerp(ax, bx, k / n)), py = Math.round(lerp(ay, by, k / n));
        ctx.globalAlpha = 0.55; ctx.fillStyle = glow; ctx.fillRect(px - 1, py, 3, 1);
        ctx.globalAlpha = 1; ctx.fillStyle = core; ctx.fillRect(px, py, 1, 1);
      }
    }
  }

  // ---------- comic text ("ORA ORA", "КЛИК", "3 FREEZE!") ----------
  const textCache = new Map();
  function textImg(str, col, sh) {
    const key = str + '|' + col + '|' + sh;
    let c = textCache.get(key);
    if (c) return c;
    const F = GW.font;
    const m = GU.mk(F.width(str) + 3, 8);
    F.draw(m.x, str, 1, 1, col, sh);
    if (textCache.size > 200) textCache.clear();
    textCache.set(key, m.c);
    return m.c;
  }
  let texts = null;
  // floating outlined text, drawn after the night tint; scale 1..3
  function say(x, y, str, col, o) {
    o = o || {};
    if (!texts || !alive(texts)) texts = add({ k: 'pcText', w: 'pc_fx', list: [], update: textsUpdate, drawE: textsDraw });
    if (texts.list.length > 40) texts.list.shift();
    texts.list.push({ x, y, str, col: col || '#ffffff', sh: o.sh || '#1a1020', s: o.s || 2, t: 0, life: o.life || 0.8, vy: o.vy === undefined ? -18 : o.vy, rot: o.rot || 0 });
  }
  function unsay(str) { if (texts && texts.list) texts.list = texts.list.filter(p => p.str !== str); }
  function textsUpdate(dt) {
    const l = this.list;
    for (let i = l.length - 1; i >= 0; i--) { const p = l[i]; p.t += dt; p.y += p.vy * dt; if (p.t >= p.life) l.splice(i, 1); }
    return l.length > 0;
  }
  function textsDraw(ctx) {
    const L = LL();
    for (const p of this.list) {
      const img = textImg(p.str, p.col, p.sh);
      const pop = p.t < 0.08 ? 1.35 : 1;
      const s = Math.max(1, Math.round(p.s * pop));
      const w = img.width * s, h = img.height * s;
      const x = clamp(Math.round(p.x - w / 2), 1, L.playW - w - 1), y = Math.round(p.y - h / 2);
      ctx.globalAlpha = clamp((p.life - p.t) / 0.25, 0, 1);
      if (p.rot) { ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(p.rot); ctx.drawImage(img, -Math.round(w / 2), -Math.round(h / 2), w, h); ctx.restore(); }
      else ctx.drawImage(img, x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- clumps: building pixels lifted out of the world (balloons, harpoon) ----------
  function grabClump(x0, y0, x1, y1, shape) {
    const L = LL(), w0 = W();
    x0 = clamp(Math.floor(x0), 0, L.W - 1); x1 = clamp(Math.ceil(x1), 0, L.W - 1);
    y0 = clamp(Math.floor(y0), 0, L.gy - 1); y1 = clamp(Math.ceil(y1), 0, L.gy - 1);
    const cols = [], rel = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (shape && !shape(x, y)) continue;
      if (!w0.solidAt(x, y)) continue;
      const c = w0.removePixel(x, y);
      if (c) { cols.push(c); rel.push(x - x0, y - y0); }
    }
    if (!cols.length) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const m = GU.mk(w, h), img = m.x.createImageData(w, h), p = new Uint32Array(img.data.buffer);
    for (let k = 0; k < cols.length; k++) p[rel[k * 2 + 1] * w + rel[k * 2]] = (cols[k] | 0xff000000) >>> 0;
    m.x.putImageData(img, 0, 0);
    return { can: m.c, w, h, n: cols.length, cols, rel, x: x0 + w / 2, y: y0 + h / 2, ang: 0, vx: 0, vy: 0, va: 0 };
  }
  function drawClump(ctx, c) {
    ctx.save();
    ctx.translate(Math.round(c.x), Math.round(c.y));
    if (c.ang) ctx.rotate(c.ang);
    ctx.drawImage(c.can, -Math.round(c.w / 2), -Math.round(c.h / 2));
    ctx.restore();
  }
  // breaks into debris that piles up as rubble where it lands
  function shatterClump(c) {
    const cos = Math.cos(c.ang), sin = Math.sin(c.ang), L = LL();
    const pPart = Math.min(1, 260 / c.n);
    for (let k = 0; k < c.n; k++) {
      const rx = c.rel[k * 2] - c.w / 2 + 0.5, ry = c.rel[k * 2 + 1] - c.h / 2 + 0.5;
      const px = c.x + rx * cos - ry * sin, py = Math.min(c.y + rx * sin + ry * cos, L.gy - 1);
      const r = Math.random();
      if (r < pPart) FX().debris(px, py, c.vx * 0.3 + rnd(-45, 45), rnd(-90, -15), c.cols[k], Math.random() < 0.8 ? null : rnd(L.gy + 2, L.gy + 30));
      else if (r < pPart + 0.5) W().heapAdd(px + rnd(-2, 2), c.cols[k]);
    }
    for (let i = 0; i < Math.min(14, 2 + c.n / 30); i++) FX().smoke(c.x + rnd(-c.w / 2, c.w / 2), Math.min(L.gy - 2, c.y) - rnd(0, 4), 'dust', rnd(2, 3.5));
    SFX().crumble(c.x, c.n);
    FX().addShake(Math.min(4, 0.5 + c.n / 200));
    AC().blast(c.x, L.gy + 6, c.w / 2 + 8, Math.min(200, 50 + c.n / 3), { soft: true });
  }

  // ---------- stands (own pixel parodies: 16 x 26, head rows + a shared muscular body) ----------
  const mirror = h => (h.length === 8 ? h + h.split('').reverse().join('') : h);
  const BODY = ['...ooooo', '..obbbbb', '.obbbdba', '.obdobbb', 'obbdobdd', 'obdo.obb', 'obdo.obd', 'oxxo.oaa', 'obbo.oax', '.oo..obb', '.....obb', '....obbo', '....obdo', '....oaao', '....obbo', '....obdo', '...obbbo', '...ooooo'];
  const HEAD = ['......oo', '.....obb', '.....obb', '.....oeb', '.....obb', '......ob', '......ob', '.....obb'];
  const STANDS = {
    // star platinum: purple, long black hair, gold headband, red scarf
    sp: {
      pal: { o: '#160f24', b: '#8a72d4', d: '#5e48a8', a: '#d8383a', x: '#f0c848', e: '#ffffff', h: '#12121c' },
      head: ['....hhhhhh......', '...hhhhhhhh.....', '..hhhoxxxxo.....', '.hhhhoebbeo.....', 'hhhhhobbbbo.....', 'hhhh..obbo......', 'hhh..aaaaaa.....', 'hh...obbbbo.....'],
      over: [[6, 10, 'x'], [9, 10, 'x']],
    },
    // killer queen: pink cat ears, skull belt
    kq: {
      pal: { o: '#2a1424', b: '#e8a2cc', d: '#be78a6', a: '#ece4f2', x: '#5a2a4a', e: '#5fd0ff', k: '#2a1424' },
      head: ['.....o..', '.....obo', '.....obb', '.....oeb', '.....oxb', '......ob', '......ob', '.....obb'],
      over: [[7, 16, 'k'], [8, 16, 'k'], [3, 10, 'x'], [12, 10, 'x'], [4, 11, 'x'], [11, 11, 'x']],
    },
    // king crimson: red, little face on the forehead, white net
    kc: {
      pal: { o: '#240a10', b: '#cc3440', d: '#90202e', a: '#f2e8ea', x: '#f0c848', e: '#ffffff', f: '#5aa452', k: '#1a2a18' },
      head: ['.....ooo', '....obbf', '....obff', '....oebb', '....obbb', '.....obb', '......ob', '.....obb'],
      over: [[7, 1, 'k'], [8, 1, 'k'], [5, 10, 'a'], [10, 10, 'a'], [6, 12, 'a'], [9, 12, 'a'], [7, 13, 'a'], [8, 13, 'a']],
    },
    // crazy diamond: pink armour, blue tubes, hearts
    cd: {
      pal: { o: '#2a1430', b: '#ea92c4', d: '#c06a9c', a: '#4fb2ea', x: '#f0d24a', e: '#ffffff', r: '#ff3a6a' },
      head: ['......oo', '.....oaa', '....aobb', '....aoeb', '.....obb', '......ob', '......ob', '.....obb'],
      over: [[3, 9, 'r'], [12, 9, 'r'], [7, 16, 'r'], [8, 16, 'r'], [2, 12, 'r'], [13, 12, 'r']],
    },
    // the hand: blue, dark visor, gold marks
    th: {
      pal: { o: '#101828', b: '#5a7ab8', d: '#3e5890', a: '#e8d070', x: '#22283a', e: '#ff5a5a' },
      head: ['......oo', '.....oxx', '.....oxx', '.....oex', '.....obb', '......ob', '......ob', '.....obb'],
      over: [[6, 10, 'a'], [9, 10, 'a'], [7, 12, 'a'], [8, 12, 'a']],
    },
    // sticky fingers: white, blue helmet, gold zippers
    sf: {
      pal: { o: '#141c30', b: '#eaeef6', d: '#a8b4d0', a: '#3a62b8', x: '#d8b440', e: '#3fc2ff' },
      head: ['......oo', '.....oaa', '.....obb', '.....oeb', '.....obb', '......ob', '......ob', '.....obb'],
      over: [[7, 9, 'x'], [7, 11, 'x'], [7, 13, 'x'], [8, 10, 'x'], [8, 12, 'x'], [8, 14, 'x'], [2, 12, 'x'], [13, 12, 'x']],
    },
    // tusk act 4: pink, round, stars
    tusk: {
      pal: { o: '#2a1030', b: '#f2a4bc', d: '#c87a94', a: '#f6e462', x: '#7a52aa', e: '#ffffff' },
      head: ['......oo', '.....obb', '....obab', '....oebb', '....obbb', '.....obb', '......ob', '.....obb'],
      over: [[7, 2, 'a'], [8, 2, 'a'], [5, 10, 'a'], [10, 10, 'a'], [3, 13, 'a'], [12, 13, 'a']],
    },
    // gold experience: gold, ladybugs, curls
    ge: {
      pal: { o: '#2a1c08', b: '#f2c842', d: '#c89a20', a: '#e23030', x: '#1a1a1a', e: '#3ee0e0' },
      head: ['.....o.o', '.....obo', '.....obb', '.....oeb', '.....obb', '......ob', '......ob', '.....obb'],
      over: [[6, 10, 'a'], [9, 10, 'a'], [7, 16, 'a'], [8, 16, 'a'], [2, 12, 'a'], [13, 12, 'a'], [6, 11, 'x'], [9, 11, 'x']],
    },
    // d4c: blue, rabbit ears, white stripes
    d4c: {
      pal: { o: '#101a38', b: '#6a8ad8', d: '#4a62b0', a: '#f2f2f2', x: '#d83444', e: '#ffe040' },
      head: ['....oo..', '....obo.', '....obo.', '.....obb', '.....oeb', '.....obb', '......ob', '.....obb'],
      over: [[5, 11, 'a'], [10, 11, 'a'], [5, 13, 'a'], [10, 13, 'a'], [6, 10, 'x'], [9, 10, 'x']],
    },
    // echoes act 3: green, pointed head, white plates
    ec: {
      pal: { o: '#0e2414', b: '#5abb72', d: '#3a8a52', a: '#f2f2ea', x: '#f0c848', e: '#ffffff' },
      head: ['.......o', '......ob', '.....obb', '.....oeb', '.....oab', '......ob', '......ob', '.....obb'],
      over: [[6, 10, 'x'], [9, 10, 'x'], [7, 12, 'a'], [8, 12, 'a']],
    },
    // weather report: puffy white cloud suit
    wr: {
      pal: { o: '#28303e', b: '#f4f6fa', d: '#c6cedc', a: '#7a8aa8', x: '#9fd6f0', e: '#384050' },
      head: ['.....ooo', '....obbb', '...obbbb', '....oeee', '....obbb', '.....obb', '......ob', '.....obb'],
      over: [[3, 10, 'x'], [12, 10, 'x'], [6, 12, 'x'], [9, 12, 'x'], [5, 9, 'a'], [10, 9, 'a']],
    },
  };
  // made in heaven: a white centaur (24 x 26)
  const MIH_ROWS = [
    '.......oooo.............',
    '......obbbbo............',
    '......oebbeo............',
    '......obbbbo............',
    '.......oaao.............',
    '....oooobbooooo.........',
    '...obbbbaaaabbbo........',
    '..obbdbbbbbbbdbbo.......',
    '..obdoobbbboodbo........',
    '.obdo.obddbo.obdo.......',
    '.oxxo.obbbbo.oxxo.......',
    '.obbo.oaaaao.obbo.......',
    '..oo..obbbbbooooooooo...',
    '......obbbbbbbbbbbbbbbo.',
    '.....obbbbbbbbbbbbbbbbbo',
    '.....obddbbbbbbbbbbdddbo',
    '......obbbbbbbbbbbbbbo.o',
    '......obbo.......obbo..o',
    '......obbo.......obbo...',
    '.....obbo.........obbo..',
    '.....obdo.........obdo..',
    '.....oaao.........oaao..',
    '.....obbo.........obbo..',
    '....obbo...........obbo.',
    '....oxxo...........oxxo.',
    '....oooo...........oooo.',
  ];
  const MIH_PAL = { o: '#1c2030', b: '#f2f2f6', d: '#bcc2cc', a: '#3ec2b0', x: '#e8c040', e: '#ff5a5a' };
  const standCache = {};
  function standSpr(id) {
    if (standCache[id]) return standCache[id];
    let s;
    if (id === 'mih') s = sprite(MIH_ROWS, MIH_PAL);
    else {
      const d = STANDS[id];
      const rows = d.head.map(mirror).concat(BODY.map(mirror)).map(r => r.split(''));
      for (const [x, y, ch] of d.over || []) if (rows[y] && rows[y][x] !== undefined) rows[y][x] = ch;
      s = sprite(rows.map(r => r.join('')), d.pal);
    }
    standCache[id] = s;
    return s;
  }
  // a stand floating at (x, y) = point under its feet; legs fade out like a ghost
  function drawStand(ctx, id, x, y, alpha, flip, bob) {
    if (alpha <= 0.02) return;
    const s = standSpr(id);
    const ox = Math.round(x - s.w / 2), oy = Math.round(y - s.h + (bob || 0));
    const cut = id === 'mih' ? 13 : 18;
    ctx.save();
    if (flip) { ctx.translate(ox + s.w, oy); ctx.scale(-1, 1); } else ctx.translate(ox, oy);
    ctx.globalAlpha = alpha;
    ctx.drawImage(s.c, 0, 0, s.w, cut, 0, 0, s.w, cut);
    ctx.globalAlpha = alpha * 0.45;
    ctx.drawImage(s.c, 0, cut, s.w, s.h - cut, 0, cut, s.w, s.h - cut);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // emissive aura around a stand
  function standAura(ctx, x, y, col, t, a) {
    ctx.globalAlpha = 0.6 * a; ctx.fillStyle = col;
    for (let i = 0; i < 14; i++) {
      const ph = (t * 1.7 + i * 0.37) % 1;
      const xx = x + Math.sin(i * 2.3 + t * 3) * 9, yy = y - 4 - ph * 26;
      ctx.fillRect(Math.round(xx), Math.round(yy), 1, ph < 0.5 ? 2 : 1);
    }
    ctx.globalAlpha = 1;
  }
  // a fist (4 x 3) in a stand's colours
  function drawFist(ctx, x, y, dir, pal) {
    x = Math.round(x); y = Math.round(y);
    ctx.fillStyle = pal.o; ctx.fillRect(x - 2, y - 2, 5, 4);
    ctx.fillStyle = pal.b; ctx.fillRect(x - 1, y - 1, 3, 2);
    ctx.fillStyle = pal.d; ctx.fillRect(x + (dir > 0 ? 1 : -1), y - 1, 1, 2);
  }
  function punchSnd(x, k) {
    if (!ok('punch', 34)) return;
    noise({ type: 'lowpass', f0: 900 + k * 300, f1: 200, dur: 0.05, gain: 0.16, pan: pan(x) });
    tone({ type: 'square', f0: 130 + Math.random() * 40, f1: 60, dur: 0.04, gain: 0.05, pan: pan(x) });
  }

  // nearest standing student / driving car to a point
  function nearestStudent(x, y, r, test) {
    let best = null, bd = r;
    for (const s of AC().students) {
      if (test && !test(s)) continue;
      const d = Math.hypot(s.x - x, (s.y - 5) - y);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  function nearestCar(x, y, r, test) {
    let best = null, bd = r;
    for (const c of AC().cars) {
      if (test && !test(c)) continue;
      const d = Math.hypot(c.x - x, (c.y - 4) - y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  // put a car back on the road as new (rewind / healing)
  function fixCar(c) {
    if (c.state === 'gone' || c.state === 'sink') return;
    c.state = 'drive'; c.ang = 0; c.va = 0; c.vx = 0; c.vy = 0; c.y = laneY(c);
    c.burning = false; c.exploded = false; c.burnT = 0; c.fade = undefined; c.frozen = 0; c.hp = undefined; c.t = 0; c.cur = 0;
  }
  // stand a student back up (rewind / healing)
  function fixStudent(s) {
    if (s.state === 'down' || s.state === 'fly') { s.state = 'walk'; s.goal = 'pass'; s.ang = 0; s.va = 0; s.vx = 0; s.vy = 0; s.y = s.ly; }
    s.charred = 0; s.frozen = 0; s.slow = 0;
  }

  // =====================================================================
  // АНИМЕ: stands
  // =====================================================================
  // alpha of a stand that fades in over fi seconds and out during the last fo seconds of its life
  const fadeA = (t, fi, end, fo) => clamp(Math.min(t / fi, (end - t) / fo), 0, 1);

  // ---------- 1. STAR PLATINUM: ORA ORA barrage along a line ----------
  const SP_T0 = 0.25, SP_T1 = 1.9, SP_END = 2.45;
  function starPlatinum(x, y) {
    const L = LL();
    const dir = x > L.playW / 2 ? -1 : 1;
    add({ k: 'pcSP', w: 'starplatinum', x, y, hx: x, dir, t: 0, acc: 0, oraT: 0.05, fists: [], blastT: 0, done: false, update: spUpdate, draw: spDraw, drawE: spDrawE });
    tone({ type: 'sawtooth', f0: 70, f1: 150, dur: 0.35, gain: 0.07, pan: pan(x) });
    noise({ type: 'bandpass', f0: 300, f1: 1800, q: 1.2, dur: 0.3, gain: 0.12, pan: pan(x) });
  }
  function spUpdate(dt) {
    const e = this;
    e.t += dt;
    const sx = e.hx - e.dir * 13;
    if (e.t > SP_T0 && e.t < SP_T1) {
      e.hx = e.x + e.dir * 62 * (e.t - SP_T0) / (SP_T1 - SP_T0);
      e.acc += dt;
      while (e.acc >= 0.022) {
        e.acc -= 0.022;
        const fx = e.hx + e.dir * rnd(0, 7), fy = e.y + rnd(-7, 7);
        e.fists.push({ x: fx, y: fy, t: 0 });
        W().carve(fx, fy, rnd(1.5, 2.4), { debris: 5, speed: 60, vx: e.dir * 70, scorch: 0.3, core: 1.3 });
        if (Math.random() < 0.4) FX().spark(fx, fy, e.dir * rnd(30, 120), rnd(-80, 20), rnd(0.1, 0.25), '#fff6c0');
        punchSnd(fx, Math.random());
      }
      e.blastT -= dt;
      if (e.blastT <= 0) {
        e.blastT = 0.12;
        AC().blast(e.hx + e.dir * 3, e.y, 11, 170, { soft: true, noPanic: true });
        for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.x - e.hx) < 10 && Math.abs(c.y - 4 - e.y) < 9) { c.state = 'fly'; c.vx = e.dir * rnd(60, 110); c.vy = rnd(-120, -60); c.va = rnd(-6, 6); c.t = 0; }
        FX().addShake(0.6);
      }
      e.oraT -= dt;
      if (e.oraT <= 0) { e.oraT = rnd(0.13, 0.2); say(sx + rnd(-24, 24), e.y - rnd(12, 30), 'ОРА', pick(['#ffffff', '#ffe14a', '#c9b6ff']), { s: 2, life: 0.55, rot: rnd(-0.25, 0.25) }); }
      FX().light(e.hx, e.y, 26, [200, 180, 255], 0.35, 0.05);
    } else if (e.t >= SP_T1 && !e.done) {
      e.done = true;
      const fx = e.hx + e.dir * 6;
      e.fists.push({ x: fx, y: e.y, t: 0, big: true });
      W().carve(fx, e.y, 7.5, { debris: 70, speed: 170, vx: e.dir * 140, scorch: 1.2, core: 5 });
      FX().ring(fx, e.y, 26, 170, '#fff2c0');
      for (let i = 0; i < 18; i++) FX().spark(fx, e.y, e.dir * rnd(60, 240), rnd(-120, 60), rnd(0.2, 0.5), '#fff6c0');
      AC().blast(fx, e.y, 28, 320);
      FX().addShake(4.5);
      SFX().boom(fx, 6);
      say(fx, e.y - 22, 'ОРА!', '#ffe14a', { s: 3, life: 1.0, vy: -10 });
    }
    for (let i = e.fists.length - 1; i >= 0; i--) { const f = e.fists[i]; f.t += dt; if (f.t > (f.big ? 0.22 : 0.09)) e.fists.splice(i, 1); }
    return e.t < SP_END;
  }
  function spDraw(ctx, t) {
    const e = this, a = fadeA(e.t, 0.2, SP_END, 0.4);
    const sx = e.hx - e.dir * 13, sh = e.y - 2;
    drawStand(ctx, 'sp', sx, e.y + 15, a, e.dir < 0, Math.round(Math.sin(t * 5) * 0.8));
    if (e.t > SP_T0 && e.t < SP_T1) {
      // the blur of a hundred fists
      ctx.globalAlpha = 0.45 * a;
      for (let i = 0; i < 7; i++) {
        const k = Math.random();
        drawFist(ctx, lerp(sx + e.dir * 5, e.hx + e.dir * 6, k), sh + rnd(-8, 8) * k, e.dir, STANDS.sp.pal);
      }
      ctx.globalAlpha = 1;
    }
    for (const f of e.fists) {
      ctx.globalAlpha = a; ctx.fillStyle = STANDS.sp.pal.d;
      pline(ctx, sx + e.dir * 5, sh, f.x - e.dir * 2, f.y);
      if (f.big) { ctx.fillStyle = STANDS.sp.pal.o; ctx.fillRect(Math.round(f.x) - 3, Math.round(f.y) - 3, 7, 6); ctx.fillStyle = STANDS.sp.pal.b; ctx.fillRect(Math.round(f.x) - 2, Math.round(f.y) - 2, 5, 4); }
      else drawFist(ctx, f.x, f.y, e.dir, STANDS.sp.pal);
    }
    ctx.globalAlpha = 1;
  }
  function spDrawE(ctx, t) {
    const e = this, a = fadeA(e.t, 0.2, SP_END, 0.4);
    standAura(ctx, e.hx - e.dir * 13, e.y + 15, '#b9a2ff', t, a);
    for (const f of e.fists) if (f.t < 0.03) { ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(f.x) - 2, Math.round(f.y), 5, 1); ctx.fillRect(Math.round(f.x), Math.round(f.y) - 2, 1, 5); }
  }

  // ---------- 2. KILLER QUEEN: touch = bomb, second click (or 5 s) = boom ----------
  let kqBomb = null;
  function kqClick(x) { tone({ type: 'square', f0: 2400, dur: 0.02, gain: 0.08, pan: pan(x) }); tone({ type: 'square', f0: 1600, dur: 0.02, gain: 0.06, delay: 0.05, pan: pan(x) }); }
  function killerQueen(x, y) {
    if (kqBomb && alive(kqBomb) && !kqBomb.det) {
      kqBomb.det = 0.22; kqBomb.dT = 0;
      kqClick(kqBomb.x); unsay('ПЕРВАЯ БОМБА');
      say(kqBomb.x, kqBomb.y - 22, 'КЛИК', '#ffb8e2', { s: 2, life: 0.6 });
      return;
    }
    const car = nearestCar(x, y, 10, c => c.state !== 'gone' && c.state !== 'sink');
    kqBomb = add({ k: 'pcKQ', w: 'killerqueen', x, y, car, t: 0, det: 0, dT: 0, tickT: 1, update: kqUpdate, draw: kqDraw, drawE: kqDrawE });
    if (car) { kqBomb.x = car.x; kqBomb.y = car.y - 5; }
    tone({ type: 'sine', f0: 1320, f1: 1500, dur: 0.12, gain: 0.08, pan: pan(x) });
    tone({ type: 'sine', f0: 220, f1: 110, dur: 0.6, gain: 0.06, pan: pan(x) });
    say(kqBomb.x, kqBomb.y - 24, 'ПЕРВАЯ БОМБА', '#ffb8e2', { s: 1, life: 1.4, vy: -8 });
  }
  function kqUpdate(dt) {
    const e = this;
    e.t += dt;
    if (e.car) { if (AC().cars.indexOf(e.car) < 0 || e.car.state === 'sink') e.car = null; else { e.x = e.car.x; e.y = e.car.y - 5; } }
    if (!e.det && e.t > 5) { e.det = 0.22; e.dT = 0; kqClick(e.x); unsay('ПЕРВАЯ БОМБА'); say(e.x, e.y - 22, 'КЛИК', '#ffb8e2', { s: 2, life: 0.6 }); }
    if (e.det) {
      e.dT += dt;
      if (e.dT >= e.det) {
        FX().explode(e.x, e.y, 12, { fireMul: 0.4, shake: 6 });
        FX().flash(0.25, '#ffd6ee');
        FX().ring(e.x, e.y, 34, 140, '#ffb8e2');
        for (let i = 0; i < 30; i++) { const a = rnd(0, TAU), s = rnd(40, 160); FX().spark(e.x, e.y, Math.cos(a) * s, Math.sin(a) * s - 30, rnd(0.3, 0.7), Math.random() < 0.5 ? '#ffb8e2' : '#ffffff'); }
        if (e.car && e.car.state !== 'gone') { const c = e.car; c.state = 'fly'; c.vx = rnd(-60, 60); c.vy = -rnd(180, 240); c.va = rnd(-7, 7); c.t = 0; c.burning = true; }
        return false;
      }
    } else {
      e.tickT -= dt;
      if (e.tickT <= 0) { e.tickT = 1; tone({ type: 'square', f0: 1800, dur: 0.015, gain: 0.03, pan: pan(e.x) }); }
    }
    return true;
  }
  function kqStandA(e) { return e.det ? clamp(e.dT / 0.08, 0, 1) : fadeA(e.t, 0.15, 1.0, 0.3); }
  function kqDraw(ctx, t) {
    const e = this, a = kqStandA(e);
    if (a > 0.02) {
      const sx = e.x + 14, flip = true;
      drawStand(ctx, 'kq', sx, e.y + 16, a, flip, Math.round(Math.sin(t * 4)));
      // the touching hand / the thumb on the switch
      ctx.globalAlpha = a; ctx.fillStyle = STANDS.kq.pal.d;
      pline(ctx, sx - 5, e.y - 1, e.x + 3, e.y);
      drawFist(ctx, e.x + 3, e.y, -1, STANDS.kq.pal);
      if (e.det) { ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(e.x) + 2, Math.round(e.y) - 3, 2, 1); }
      ctx.globalAlpha = 1;
    }
  }
  function kqDrawE(ctx, t) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y);
    const pulse = (Math.sin(t * (e.det ? 40 : 6)) + 1) / 2;
    ctx.globalAlpha = 0.35 + 0.5 * pulse;
    ctx.fillStyle = '#ff8ccf';
    ctx.fillRect(x - 1, y - 3, 3, 1); ctx.fillRect(x - 2, y - 2, 5, 3); ctx.fillRect(x - 1, y + 1, 3, 1);
    ctx.fillStyle = '#4a1838'; ctx.fillRect(x - 1, y - 1, 1, 1); ctx.fillRect(x + 1, y - 1, 1, 1);
    ctx.globalAlpha = 0.25 * pulse; ring(ctx, x, y, 5 + pulse * 2, 5 + pulse * 2, '#ffb8e2', 2);
    ctx.globalAlpha = 1;
    if (kqStandA(e) > 0.02) standAura(ctx, e.x + 14, e.y + 16, '#ff9ad6', t, kqStandA(e));
  }

  // ---------- 3. BITES THE DUST: rewind everything ----------
  const BTD_S0 = 0.45, BTD_S1 = 2.9, BTD_END = 3.6;
  function bitesDust(x, y) {
    const L = LL();
    const Rmax = Math.hypot(Math.max(x, L.W - x), Math.max(y, L.H - y)) + 6;
    const e = add({ k: 'pcBTD', w: 'bitesdust', x, y, t: 0, R: 0, Rdone: 0, Rmax, final: false, update: btdUpdate, drawE: btdDrawE });
    guard(e, () => { const p = post(); p.gray = 0; p.tint = null; p.tintA = 0; p.invert = 0; });
    kqClick(x);
    for (let i = 0; i < 26; i++) { const a = rnd(0, TAU), s = rnd(30, 110); FX().spark(x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.2, 0.5), Math.random() < 0.5 ? '#ffb8e2' : '#d9c4ff'); }
    // a reversed cymbal swell and a clock ticking backwards
    noise({ type: 'highpass', f0: 600, f1: 7000, dur: 2.6, gain: 0.16, a: 2.3, delay: 0.3 });
    tone({ type: 'sine', f0: 900, f1: 120, dur: 2.6, gain: 0.05, a: 0.4, delay: 0.3 });
    for (let i = 0; i < 9; i++) tone({ type: 'square', f0: 1700 - i * 90, dur: 0.02, gain: 0.04, delay: 0.35 + i * 0.27 });
    say(x, y - 26, 'BITES THE DUST', '#d9c4ff', { s: 1, life: 1.6, vy: -6 });
  }
  function btdRewind(e) {
    const R = e.R, R2 = R * R, x = e.x, y = e.y, w0 = W(), fx = FX();
    w0.restoreArea(x, y, R);
    const parts = fx.parts || [];
    for (const p of parts) if (p.t === 0) { const dx = p.x - x, dy = p.y - y; if (dx * dx + dy * dy < R2) p.life = 0; }
    if (fx.fires) for (let i = fx.fires.length - 1; i >= 0; i--) { const f = fx.fires[i]; if ((f.x - x) ** 2 + (f.y - y) ** 2 < R2) fx.fires.splice(i, 1); }
    if (w0.chunks) for (let i = w0.chunks.length - 1; i >= 0; i--) { const c = w0.chunks[i]; if ((c.x - x) ** 2 + (c.y - y) ** 2 < R2) w0.chunks.splice(i, 1); }
    if (w0.decal && w0.decal.x) {
      const d = w0.decal.x;
      d.save(); d.globalCompositeOperation = 'destination-out'; w0.pxEllipse(d, x, y, R, R, '#000'); d.restore();
    }
    for (const p of AC().props || []) if ((p.x - x) ** 2 + (p.y - 6 - y) ** 2 < R2) { p.burned = false; p.broken = false; }
    for (const s of AC().students) if ((s.x - x) ** 2 + (s.y - 5 - y) ** 2 < R2) fixStudent(s);
    for (const c of AC().cars) if ((c.state === 'wreck' || c.state === 'fly') && (c.x - x) ** 2 + (c.y - 4 - y) ** 2 < R2) fixCar(c);
  }
  function btdUpdate(dt) {
    const e = this, p = post(), t = (this.t += dt);
    if (t < BTD_S1) { p.gray = Math.min(0.55, t * 1.4); p.tint = '#d8c6ff'; p.tintA = Math.min(0.42, t * 1.2); p.invert = t > 0.38 && t < 0.46 ? 1 : 0; }
    else { const k = clamp((t - BTD_S1) / (BTD_END - BTD_S1), 0, 1); p.gray = 0.55 * (1 - k); p.tintA = 0.42 * (1 - k); p.invert = 0; }
    if (t > BTD_S0 && !e.final) {
      const k = clamp((t - BTD_S0) / (BTD_S1 - BTD_S0), 0, 1);
      e.R = e.Rmax * smooth(k);
      if (e.R - e.Rdone >= 9 || k >= 1) { btdRewind(e); e.Rdone = e.R; }
      if (k >= 1) {
        e.final = true;
        if (FX().clearFires) FX().clearFires();
        FX().afterglow = 0;
        FX().flash(0.35, '#f2eaff');
        tone({ type: 'sine', f0: 440, f1: 880, dur: 0.25, gain: 0.06 });
      }
      // everybody moonwalks: they keep facing forward and drift backwards
      const wdt = dt * ts();
      for (const s of AC().students) {
        if (s.state !== 'walk' && s.state !== 'flee') continue;
        if ((s.x - e.x) ** 2 + (s.y - e.y) ** 2 > e.R * e.R + 900) continue;
        s.x -= 2 * s.dir * s.sp * wdt * (s.slow > 0 ? 0.35 : 1);
      }
      for (const c of AC().cars) if (c.state === 'drive' && !c.frozen) c.x -= 2 * c.dir * c.cur * wdt;
    }
    if (t >= BTD_END) { finish(e); return false; }
    return true;
  }
  function btdDrawE(ctx, t) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y);
    const a = fadeA(e.t, 0.3, BTD_END, 0.5);
    // the rewind front
    if (!e.final && e.R > 2) {
      ctx.globalAlpha = 0.7 * a; ring(ctx, x, y, e.R, e.R, '#f2e8ff', 2);
      ctx.globalAlpha = 0.35 * a; ring(ctx, x, y, Math.max(1, e.R - 3), Math.max(1, e.R - 3), '#b48cff', 3);
    }
    // rings shrinking back into the bomb
    for (let i = 0; i < 3; i++) {
      const r = 40 * (1 - ((e.t * 0.9 + i / 3) % 1));
      ctx.globalAlpha = 0.5 * a * (r / 40); ring(ctx, x, y, r, r, '#ffb8e2', 3);
    }
    // a clock spinning backwards
    ctx.globalAlpha = 0.85 * a;
    ring(ctx, x, y, 15, 15, '#f2e8ff');
    ctx.fillStyle = '#f2e8ff';
    for (let i = 0; i < 12; i++) { const an = i / 12 * TAU; ctx.fillRect(Math.round(x + Math.cos(an) * 12), Math.round(y + Math.sin(an) * 12), 1, 1); }
    const h1 = -e.t * 9, h2 = -e.t * 2.2;
    ctx.fillStyle = '#ffffff'; pline(ctx, x, y, x + Math.cos(h1) * 11, y + Math.sin(h1) * 11);
    ctx.fillStyle = '#ffb8e2'; pline(ctx, x, y, x + Math.cos(h2) * 7, y + Math.sin(h2) * 7);
    ctx.globalAlpha = 1;
  }

  // ---------- 4. KING CRIMSON: a few seconds of time are erased ----------
  const KC_SKIP0 = 0.5, KC_SKIP1 = 0.92, KC_END = 2.0;
  function kingCrimson(x, y) {
    const e = add({ k: 'pcKC', w: 'kingcrimson', x, y, t: 0, phase: 0, bars: [], update: kcUpdate, draw: kcDraw, drawE: kcDrawE });
    guard(e, () => { GW.timeScale = 1; const p = post(); p.invert = 0; p.tint = null; p.tintA = 0; });
    tone({ type: 'sine', f0: 50, f1: 90, dur: 0.6, gain: 0.25, a: 0.4 });
    noise({ type: 'lowpass', f0: 200, f1: 900, dur: 0.5, gain: 0.1, a: 0.4 });
  }
  function kcUpdate(dt) {
    const e = this, p = post(), L = LL();
    e.t += dt;
    if (e.phase === 0 && e.t >= KC_SKIP0) {
      e.phase = 1;
      GW.timeScale = 10;
      // the chop lands inside the erased time: you only see the result
      W().carve(e.x, e.y, 11, { debris: 170, speed: 150, scorch: 1.4 });
      if (e.y >= L.gy - 2) W().crater(e.x, Math.max(e.y, L.gy + 2), 9);
      AC().blast(e.x, e.y, 42, 330);
      FX().ring(e.x, e.y, 30, 160, '#ff8090');
      p.invert = 1; p.tint = '#ff3048'; p.tintA = 0.6;
      noise({ type: 'bandpass', f0: 3000, f1: 300, q: 2, dur: 0.42, gain: 0.2 });
      tone({ type: 'sawtooth', f0: 600, f1: 40, dur: 0.42, gain: 0.06 });
    }
    if (e.phase === 1) {
      p.invert = 1; p.tint = '#ff3048'; p.tintA = 0.5 + 0.15 * Math.sin(e.t * 60);
      e.bars = [];
      for (let i = 0; i < 9; i++) e.bars.push([rnd(0, L.H), rnd(1, 4), rnd(0.2, 0.6)]);
      if (e.t >= KC_SKIP1) {
        e.phase = 2; e.bars = [];
        GW.timeScale = 1; p.invert = 0;
        FX().flash(0.5, '#ffffff');
        tone({ type: 'sine', f0: 120, f1: 60, dur: 0.5, gain: 0.25 });
        noise({ type: 'lowpass', f0: 4000, f1: 200, dur: 0.4, gain: 0.14 });
        say(e.x, e.y - 30, 'ВРЕМЯ СТЕРТО', '#ff6070', { s: 1, life: 1.2, vy: -8 });
      }
    }
    if (e.phase === 2) { p.tintA = Math.max(0, 0.6 * (1 - (e.t - KC_SKIP1) / 0.4)); if (p.tintA <= 0) p.tint = null; }
    if (e.t >= KC_END) { finish(e); return false; }
    return true;
  }
  function kcDraw(ctx, t) {
    const e = this, a = fadeA(e.t, 0.25, KC_END, 0.6);
    drawStand(ctx, 'kc', e.x + 16, e.y + 16, a, true, Math.round(Math.sin(t * 3)));
    if (e.phase === 0 && e.t > 0.2) { ctx.globalAlpha = a; ctx.fillStyle = STANDS.kc.pal.d; pline(ctx, e.x + 11, e.y - 2, e.x + 4, e.y - 1); drawFist(ctx, e.x + 3, e.y - 1, -1, STANDS.kc.pal); ctx.globalAlpha = 1; }
  }
  function kcDrawE(ctx, t) {
    const e = this, L = LL();
    standAura(ctx, e.x + 16, e.y + 16, '#ff6070', t, fadeA(e.t, 0.25, KC_END, 0.6));
    if (e.phase === 1) {
      for (const [y, h, al] of e.bars) { ctx.globalAlpha = al; ctx.fillStyle = '#2a0008'; ctx.fillRect(0, Math.round(y), L.W, Math.round(h)); }
      ctx.globalAlpha = 0.5;
      const s = standSpr('kc');
      ctx.drawImage(s.c, Math.round(e.x - s.w), Math.round(e.y - s.h * 2 + 20), s.w * 2, s.h * 2);
      ctx.globalAlpha = 1;
    }
  }

  // ---------- 5. MADE IN HEAVEN: time accelerates through a whole day ----------
  const MIH_T = 7;
  function madeInHeaven(x, y) {
    const L = LL();
    const e = add({ k: 'pcMIH', w: 'madeinheaven', x, y: clamp(y, 40, L.H - 4), t: 0, added: 0, tickT: 0, lines: [], update: mihUpdate, draw: mihDraw, drawE: mihDrawE });
    guard(e, () => { GW.timeScale = 1; GW.timeOffset = (GW.timeOffset || 0) - e.added; e.added = 0; });
    tone({ type: 'sawtooth', f0: 60, f1: 900, dur: 3.5, gain: 0.04, a: 3 });
    tone({ type: 'sawtooth', f0: 900, f1: 60, dur: 3.2, gain: 0.04, delay: 3.5 });
    noise({ type: 'bandpass', f0: 300, f1: 2500, q: 0.8, dur: 3.5, gain: 0.06, a: 3 });
    say(e.x, e.y - 34, 'ВРЕМЯ УСКОРЯЕТСЯ', '#c8fff4', { s: 1, life: 1.8, vy: -6 });
  }
  function mihUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    const k = clamp(e.t / MIH_T, 0, 1);
    const target = 24 * smooth(k);
    GW.timeOffset = (GW.timeOffset || 0) + (target - e.added); e.added = target;
    const sp = Math.sin(Math.PI * k);
    GW.timeScale = 1 + 3.2 * sp;
    e.tickT -= dt;
    if (e.tickT <= 0) { e.tickT = 0.5 / (1 + 9 * sp); tone({ type: 'square', f0: 1500 + sp * 800, dur: 0.012, gain: 0.03 }); }
    // speed lines
    const want = Math.round(28 * sp);
    while (e.lines.length < want) e.lines.push({ x: rnd(-40, L.W), y: rnd(0, L.H), len: rnd(12, 40), v: rnd(500, 900) });
    if (e.lines.length > want) e.lines.length = want;
    for (const l of e.lines) { l.x += l.v * dt; if (l.x > L.W + 10) { l.x = -l.len - rnd(0, 60); l.y = rnd(0, L.H); } }
    if (e.t >= MIH_T) { GW.timeScale = 1; finish(e); return false; }
    return true;
  }
  function mihDraw(ctx, t) {
    const e = this, a = fadeA(e.t, 0.4, MIH_T, 0.8);
    const gal = Math.round(Math.sin(t * 22) * 1.2);
    drawStand(ctx, 'mih', e.x, e.y + 14, a, false, gal);
  }
  function mihDrawE(ctx, t) {
    const e = this, a = fadeA(e.t, 0.4, MIH_T, 0.8);
    ctx.fillStyle = '#ffffff';
    for (const l of e.lines) { ctx.globalAlpha = 0.28; ctx.fillRect(Math.round(l.x), Math.round(l.y), Math.round(l.len), 1); }
    ctx.globalAlpha = 0.55 * a; ctx.fillStyle = '#c8fff4';
    for (let i = 0; i < 6; i++) ctx.fillRect(Math.round(e.x - 14 - ((t * 140 + i * 9) % 30)), Math.round(e.y - 8 + i * 3), 6, 1);
    ctx.globalAlpha = 1;
    standAura(ctx, e.x, e.y + 14, '#7ff0dc', t, a);
  }

  // ---------- 6. CRAZY DIAMOND: hold to heal (DORA DORA) ----------
  let cdE = null;
  function cdStart(x, y) {
    if (!cdE || !alive(cdE)) cdE = add({ k: 'pcCD', w: 'crazydiamond', x, y, t: 0, on: true, off: 0, acc: 0, fixT: 0, doraT: 0, fists: [], sp: [], update: cdUpdate, draw: cdDraw, drawE: cdDrawE });
    cdE.on = true; cdE.off = 0; cdE.x = x; cdE.y = y;
    tone({ type: 'sine', f0: 660, f1: 990, dur: 0.15, gain: 0.05, pan: pan(x) });
  }
  function cdTick(x, y) { if (!cdE || !alive(cdE)) cdStart(x, y); cdE.x = x; cdE.y = y; cdE.on = true; cdE.off = 0; cdE.__age = 0; }
  function cdStop() { if (cdE) cdE.on = false; }
  function cdUpdate(dt) {
    const e = this;
    e.t += dt;
    if (!e.on) { e.off += dt; e.fists.length = 0; return e.off < 0.4; }
    e.acc += dt;
    while (e.acc >= 0.05) {
      e.acc -= 0.05;
      const hx = e.x + rnd(-5, 5), hy = e.y + rnd(-5, 5);
      const n = W().restoreArea(hx, hy, 11);
      const dc = W().decal && W().decal.x;
      if (dc && W().pxEllipse) { dc.save(); dc.globalCompositeOperation = 'destination-out'; W().pxEllipse(dc, hx, hy, 11, 11, '#000'); dc.restore(); }
      e.fists.push({ x: hx, y: hy, t: 0 });
      punchSnd(hx, 0.5);
      if (n > 0 && ok('cdHeal', 90)) tone({ type: 'sine', f0: rnd(1200, 1800), dur: 0.06, gain: 0.035, pan: pan(hx) });
    }
    for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), d = rnd(12, 20); e.sp.push({ x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, t: 0, c: Math.random() < 0.5 ? '#ff9ad2' : '#8fe4ff' }); }
    // loose debris flies back into the wall
    const parts = FX().parts || [];
    for (const p of parts) {
      if (p.t !== 0) continue;
      const dx = e.x - p.x, dy = e.y - p.y, d2 = dx * dx + dy * dy;
      if (d2 > 1600) continue;
      if (d2 < 16) { p.life = 0; continue; }
      const d = Math.sqrt(d2); p.vx = dx / d * 140; p.vy = dy / d * 140 - 6;
    }
    e.fixT -= dt;
    if (e.fixT <= 0) {
      e.fixT = 0.1;
      for (const s of AC().students) if (Math.abs(s.x - e.x) < 14 && Math.abs(s.y - 5 - e.y) < 14) fixStudent(s);
      for (const c of AC().cars) if ((c.state === 'wreck' || c.state === 'fly') && Math.abs(c.x - e.x) < 16 && Math.abs(c.y - 4 - e.y) < 14) fixCar(c);
      for (const p of AC().props || []) if (Math.abs(p.x - e.x) < 16 && Math.abs(p.y - 8 - e.y) < 16) { p.burned = false; p.broken = false; }
      const fs = FX().fires;
      if (fs) for (let i = fs.length - 1; i >= 0; i--) if (Math.abs(fs[i].x - e.x) < 14 && Math.abs(fs[i].y - e.y) < 14) fs.splice(i, 1);
    }
    e.doraT -= dt;
    if (e.doraT <= 0) { e.doraT = rnd(0.16, 0.24); say(e.x + 14 + rnd(-16, 16), e.y - rnd(14, 28), 'ДОРА', pick(['#ffffff', '#ff9ad2', '#8fe4ff']), { s: 2, life: 0.5, rot: rnd(-0.25, 0.25) }); }
    for (let i = e.fists.length - 1; i >= 0; i--) { e.fists[i].t += dt; if (e.fists[i].t > 0.08) e.fists.splice(i, 1); }
    for (let i = e.sp.length - 1; i >= 0; i--) { const s = e.sp[i]; s.t += dt; s.x += (e.x - s.x) * Math.min(1, dt * 7); s.y += (e.y - s.y) * Math.min(1, dt * 7); if (s.t > 0.35) e.sp.splice(i, 1); }
    FX().light(e.x, e.y, 24, [255, 170, 220], 0.35, 0.05);
    return true;
  }
  function cdDraw(ctx, t) {
    const e = this, a = e.on ? Math.min(1, e.t / 0.15) : Math.max(0, 1 - e.off / 0.4);
    const sx = e.x + 15, sy = e.y + 17;
    drawStand(ctx, 'cd', sx, sy, a, true, Math.round(Math.sin(t * 5)));
    ctx.globalAlpha = a;
    for (const f of e.fists) { ctx.fillStyle = STANDS.cd.pal.d; pline(ctx, sx - 5, e.y - 1, f.x + 2, f.y); drawFist(ctx, f.x, f.y, -1, STANDS.cd.pal); }
    ctx.globalAlpha = 1;
  }
  function cdDrawE(ctx, t) {
    const e = this, a = e.on ? Math.min(1, e.t / 0.15) : Math.max(0, 1 - e.off / 0.4);
    standAura(ctx, e.x + 15, e.y + 17, '#ff9ad2', t, a);
    for (const s of e.sp) { ctx.globalAlpha = a; ctx.fillStyle = s.c; ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1); }
    ctx.globalAlpha = 0.5 * a; ring(ctx, e.x, e.y, 11, 11, '#ffd6ee', 2);
    ctx.globalAlpha = 1;
  }

  // ---------- 7. THE HAND: erases a swath of space and everything snaps together ----------
  // Removes rows [ya, yb] of column xc from the main building and pulls everything above down to close the gap.
  // The Hand closes the gap: in each column the strip is deleted and everything above it
  // (facade and the city behind) slides down by its height. Works on the layer pixels
  // directly, since the world has no "shift" API; falls back to a plain carve without them.
  function eraseColumn(ly, xc, ya, yb) {
    const L = LL();
    yb = Math.min(yb, L.gy - 1);
    if (yb < ya || !ly || !ly.b || !ly.b.p || !ly.bb) return false;
    if (xc < ly.bb.x0 || xc > ly.bb.x1) return false;
    const P = ly.b.p, LP = ly.lit && ly.lit.p, Wd = L.W, top = Math.max(0, ly.bb.y0 - 1), h = yb - ya + 1;
    if (yb < top) return false;
    let any = false;
    for (let y = Math.max(ya, top); y <= yb; y++) { const c = P[y * Wd + xc]; if (c >>> 24) { any = true; if (ly.intact !== undefined) ly.intact--; } }
    if (!any) return false;
    for (let y = yb; y >= top; y--) {
      const src = y - h, i = y * Wd + xc;
      P[i] = src >= top ? P[src * Wd + xc] : 0;
      if (LP) LP[i] = src >= top ? LP[src * Wd + xc] : 0;
    }
    return true;
  }
  function growBox(b, x0, y0, x1, y1) {
    if (!b) return { x0, y0, x1, y1 };
    b.x0 = Math.min(b.x0, x0); b.y0 = Math.min(b.y0, y0); b.x1 = Math.max(b.x1, x1); b.y1 = Math.max(b.y1, y1);
    return b;
  }
  function eraseDone(ly, xa, xb, ya, yb) {
    const w0 = W(), L = LL();
    if (!ly) return;
    const top = Math.max(0, (ly.bb ? ly.bb.y0 : 0) - 1);
    if (ly === w0.front && w0.markDirty) w0.markDirty(xa, top, xb, yb);
    else ly.dirty = growBox(ly.dirty, clamp(xa, 0, L.W - 1), top, clamp(xb, 0, L.W - 1), clamp(yb, 0, L.H - 1));
    ly.dmg = growBox(ly.dmg, Math.max(0, xa - 1), Math.max(0, ya - 2), Math.min(L.W - 1, xb + 1), Math.min(L.H - 1, yb + 2));
    ly.need = true;
    if (w0.hit) w0.hit(); else w0.dirtyAny = true;
  }
  const TH_SW0 = 0.35, TH_SW1 = 0.62, TH_END = 1.5;
  function theHand(x, y) {
    const L = LL();
    const dir = x > L.playW / 2 ? -1 : 1, len = 110, h = 9;
    const xa = Math.round(clamp(x - len / 2, 1, L.playW - 2)), xb = Math.round(clamp(x + len / 2, 1, L.playW - 2));
    const ya = Math.round(y - (h >> 1)), yb = ya + h - 1;
    add({ k: 'pcTH', w: 'thehand', x, y, dir, xa, xb, ya, yb, h, t: 0, done: -1, pulled: false, update: thUpdate, draw: thDraw, drawE: thDrawE });
    tone({ type: 'sine', f0: 200, f1: 320, dur: 0.3, gain: 0.05, pan: pan(x) });
  }
  function thHandX(e) {
    const k = clamp((e.t - TH_SW0) / (TH_SW1 - TH_SW0), 0, 1);
    return e.dir > 0 ? lerp(e.xa - 6, e.xb + 6, ease(k)) : lerp(e.xb + 6, e.xa - 6, ease(k));
  }
  function thUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.t >= TH_SW0 && e.done < 1) {
      if (e.done < 0) {
        e.done = 0;
        noise({ type: 'bandpass', f0: 2600, f1: 160, q: 1.4, dur: 0.45, gain: 0.25, pan: pan(e.x) });
        tone({ type: 'sine', f0: 320, f1: 50, dur: 0.5, gain: 0.2, pan: pan(e.x) });
        say(e.x, e.y - 22, 'ГАОН!', '#9fc4ff', { s: 2, life: 0.9, vy: -10 });
      }
      const hx = thHandX(e);
      const from = e.lastX === undefined ? (e.dir > 0 ? e.xa : e.xb) : e.lastX;
      const c0 = Math.round(Math.min(from, hx)), c1 = Math.round(Math.max(from, hx));
      // every column is erased exactly once (a column done twice would drop twice as far)
      const cols = [];
      if (!e.cols) e.cols = new Uint8Array(LL().W);
      for (let xc = Math.max(e.xa, c0); xc <= Math.min(e.xb, c1); xc++) if (!e.cols[xc]) { e.cols[xc] = 1; cols.push(xc); }
      const lys = W().layers || [];
      if (cols.length) for (const ly of lys) {
        let any = false, raw = !ly.b || !ly.b.p;
        for (const xc of cols) {
          if (raw) W().carve(xc + 0.5, (e.ya + e.yb) / 2 + 0.5, e.h / 2 + 0.3, { layer: ly === W().back ? 'back' : 'front', debris: 0, scorch: 0, core: 99, heap: false });
          else if (eraseColumn(ly, xc, e.ya, e.yb)) any = true;
        }
        if (any) eraseDone(ly, cols[0], cols[cols.length - 1], e.ya, e.yb);
      }
      e.lastX = hx;
      if (e.t >= TH_SW1) {
        e.done = 1;
        if (e.yb >= heapTop(e.x) - 2) for (let xc = e.xa; xc <= e.xb; xc += 6) W().carveHeap(xc, (e.ya + e.yb) / 2, e.h / 2 + 1);
        // whatever was in the erased strip is gone; things around it are pulled into the gap
        const parts = FX().parts || [];
        for (const p of parts) if (p.x >= e.xa && p.x <= e.xb && p.y >= e.ya - 1 && p.y <= e.yb + 1) p.life = 0;
        for (const s of AC().students) {
          if (!touchable(s) || s.x < e.xa - 24 || s.x > e.xb + 24 || Math.abs(s.y - 5 - e.y) > 16) continue;
          FX().smoke(s.x, s.y - 5, 'steam', 1.5);
          s.x = lerp(s.x, e.x, 0.65);
          AC().launch(s, (e.x - s.x) * 0.6 + rnd(-20, 20), rnd(-80, -40), rnd(-6, 6));
        }
        for (const c of AC().cars) {
          if (c.state === 'gone' || c.state === 'sink' || c.x < e.xa - 30 || c.x > e.xb + 30 || Math.abs(c.y - 4 - e.y) > 14) continue;
          c.x = lerp(c.x, e.x, 0.5);
          if (c.state === 'drive') { c.state = 'fly'; c.vx = rnd(-20, 20); c.vy = -rnd(50, 80); c.va = rnd(-2, 2); c.t = 0; }
        }
        FX().addShake(2.5);
        SFX().crumble(e.x, 300);
      }
    }
    return e.t < TH_END;
  }
  function thDraw(ctx, t) {
    const e = this, a = fadeA(e.t, 0.2, TH_END, 0.5);
    const swinging = e.t >= TH_SW0 && e.t < TH_SW1 + 0.15;
    const hx = swinging || e.t >= TH_SW1 ? thHandX(e) : (e.dir > 0 ? e.xa - 6 : e.xb + 6);
    const sx = hx - e.dir * 16;
    drawStand(ctx, 'th', sx, e.y + 17, a, e.dir < 0, Math.round(Math.sin(t * 4)));
    // the right hand: a big open palm
    ctx.globalAlpha = a;
    const P = STANDS.th.pal, px = Math.round(hx), py = Math.round(e.y);
    ctx.fillStyle = P.d; pline(ctx, sx + e.dir * 5, e.y - 1, hx - e.dir * 3, e.y);
    ctx.fillStyle = P.o; ctx.fillRect(px - 3, py - 4, 7, 8);
    ctx.fillStyle = P.b; ctx.fillRect(px - 2, py - 3, 5, 6);
    ctx.fillStyle = P.a; ctx.fillRect(px - 1, py - 1, 3, 2);
    ctx.fillStyle = P.o; for (let i = -2; i <= 2; i += 2) ctx.fillRect(px + i, py - 6, 1, 2);
    ctx.globalAlpha = 1;
  }
  function thDrawE(ctx, t) {
    const e = this;
    if (e.t < TH_SW0) return;
    const k = clamp((e.t - TH_SW1) / (TH_END - TH_SW1), 0, 1);
    const x0 = e.dir > 0 ? e.xa : Math.round(Math.min(e.xb, thHandX(e))), x1 = e.dir > 0 ? Math.round(Math.max(e.xa, thHandX(e))) : e.xb;
    if (x1 <= x0) return;
    // the seam where space was erased
    ctx.globalAlpha = 0.85 * (1 - k); ctx.fillStyle = '#e6f0ff';
    ctx.fillRect(x0, Math.round(e.y), x1 - x0, 1);
    ctx.globalAlpha = 0.4 * (1 - k); ctx.fillStyle = '#7fa8ff';
    ctx.fillRect(x0, Math.round(e.y) - 1, x1 - x0, 1); ctx.fillRect(x0, Math.round(e.y) + 1, x1 - x0, 1);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 10; i++) { ctx.globalAlpha = (1 - k) * Math.random(); ctx.fillRect(Math.round(rnd(x0, x1)), Math.round(e.y + rnd(-3, 3)), 1, 1); }
    ctx.globalAlpha = 1;
  }

  // ---------- 8. STICKY FINGERS: zippers ----------
  function zipPath(x0, y0, w, h) {
    const pts = [];
    for (let i = 0; i < w; i++) pts.push([x0 + i, y0]);
    for (let j = 0; j < h; j++) pts.push([x0 + w, y0 + j]);
    for (let i = w; i > 0; i--) pts.push([x0 + i, y0 + h]);
    for (let j = h; j > 0; j--) pts.push([x0, y0 + j]);
    return pts;
  }
  function stickyFingers(x, y) {
    const L = LL();
    const onWall = y < L.gy && hard(x, y);
    const e = add({ k: 'pcSF', w: 'stickyfingers', x, y, t: 0, mode: onWall ? 'wall' : (y >= L.gy ? 'floor' : 'air'), i: 0, taken: [], update: sfUpdate, draw: sfDraw, drawE: sfDrawE });
    if (e.mode !== 'floor') {
      const w = 22, h = 16;
      const x0 = Math.round(clamp(x - w / 2, 1, L.playW - w - 2)), y0 = Math.round(clamp(y - h / 2, 1, L.gy - h - 2));
      e.path = zipPath(x0, y0, w, h); e.zx = x0 + w / 2; e.zy = y0 + h / 2;
    } else {
      e.fy = clamp(y, L.gy + 3, L.H - 4);
      // open the zipper right under whoever was clicked (cars: where they will be when it opens)
      const s0 = nearestStudent(x, y, 18, standing), c0 = nearestCar(x, y, 22, c => c.state === 'drive' && !c.boat);
      if (s0 && (!c0 || Math.abs(s0.x - x) <= Math.abs(c0.x - x))) { e.x = s0.x; e.fy = clamp(s0.y, L.gy + 3, L.H - 4); }
      else if (c0) { e.x = clamp(c0.x + c0.dir * (c0.cur || 0) * 0.35, 12, L.playW - 12); e.fy = clamp(c0.y, L.gy + 3, L.H - 4); }
      e.x2 = clamp(e.x + (e.x > L.playW / 2 ? -1 : 1) * rnd(70, 130), 16, L.playW - 16);
    }
    guard(e, () => sfRelease(e));
    noise({ type: 'highpass', f0: 3000, f1: 5000, dur: 0.7, gain: 0.05, pan: pan(x) });
  }
  function sfRelease(e) {
    const L = LL();
    for (const o of e.taken) {
      if (o.spr) { if (o.state === 'carried') { o.x = e.x2; o.y = laneY(o); o.fade = undefined; o.state = 'fly'; o.vx = rnd(-30, 30); o.vy = -rnd(160, 220); o.va = rnd(-4, 4); o.t = 0; } }
      else if (o.state === 'inhole') { o.x = e.x2 + rnd(-4, 4); o.y = clamp(e.fy, L.laneTop, L.laneBot); o.ly = o.y; o.alpha = 1; o.state = 'walk'; AC().launch(o, rnd(-50, 50), -rnd(170, 230), rnd(-10, 10)); }
    }
    e.taken.length = 0;
  }
  function sfUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.mode !== 'floor') {
      const want = Math.min(e.path.length, Math.floor(Math.max(0, e.t - 0.25) / 0.85 * e.path.length));
      while (e.i < want) {
        const [px, py] = e.path[e.i++];
        if (e.mode === 'wall') { const c = W().removePixel(px, py); if (c && Math.random() < 0.15) FX().debris(px, py, rnd(-10, 10), rnd(-10, 0), c, null); }
        if (e.i % 6 === 0) tone({ type: 'square', f0: 2200 + Math.random() * 600, dur: 0.008, gain: 0.02, pan: pan(px) });
      }
      if (e.i >= e.path.length && !e.opened) {
        e.opened = true;
        noise({ type: 'bandpass', f0: 1200, f1: 400, q: 1, dur: 0.18, gain: 0.12, pan: pan(e.x) });
        say(e.zx, e.zy - 14, 'ВЖЖЖИК', '#9fd0ff', { s: 1, life: 0.9, vy: -10 });
      }
      return e.t < 4.2;
    }
    // floor: a zipper opens a hole, people drop in and pop out of a second zipper further away
    if (e.t > 0.3 && e.t < 1.6) {
      // the open zipper slurps in whoever stands at its edge
      for (const s of AC().students) {
        if (!standing(s) || e.taken.length > 8) continue;
        const dx = e.x - s.x;
        if (Math.abs(dx) > 16 || Math.abs(s.y - e.fy) > 9) continue;
        if (Math.abs(dx) > 3) { s.x += Math.sign(dx) * Math.min(Math.abs(dx), 70 * dt); continue; }
        s.state = 'inhole'; e.taken.push(s);
        FX().smoke(s.x, e.fy, 'dust', 1.5);
        if (ok('sfDrop', 120)) tone({ type: 'sine', f0: 700, f1: 200, dur: 0.25, gain: 0.08, pan: pan(s.x) });
      }
      for (const c of AC().cars) {
        if (c.state !== 'drive' || c.boat || Math.abs(c.x - e.x) > 12 || Math.abs(c.y - e.fy) > 7 || e.taken.length > 8) continue;
        c.state = 'carried'; c.fade = 0; e.taken.push(c);
        tone({ type: 'sine', f0: 400, f1: 90, dur: 0.35, gain: 0.1, pan: pan(c.x) });
      }
    }
    if (e.t >= 2.3 && !e.out) {
      e.out = true;
      if (e.taken.length) { SFX().pop(e.x2); say(e.x2, e.fy - 22, 'ВЖЖЖИК', '#9fd0ff', { s: 1, life: 0.9, vy: -10 }); }
      sfRelease(e);
    }
    if (e.t >= 3.4) { finish(e); return false; }
    return true;
  }
  function sfDraw(ctx, t) {
    const e = this;
    const a = fadeA(e.t, 0.15, e.mode === 'floor' ? 3.4 : 4.2, 0.6);
    if (e.mode !== 'floor') {
      const n = e.i;
      for (let k = 0; k < n; k++) {
        const [px, py] = e.path[k];
        const nx = k < e.path.length - 1 ? e.path[k + 1][0] - px : 0;
        ctx.globalAlpha = a;
        ctx.fillStyle = k % 2 ? '#d8b440' : '#8a7a5a';
        if (nx !== 0) { ctx.fillRect(px, py - (k % 2 ? 1 : 0) - 1, 1, 1); ctx.fillRect(px, py + (k % 2 ? 1 : 0) + 1, 1, 1); }
        else { ctx.fillRect(px - (k % 2 ? 1 : 0) - 1, py, 1, 1); ctx.fillRect(px + (k % 2 ? 1 : 0) + 1, py, 1, 1); }
      }
      if (n < e.path.length && n > 0) {
        const [px, py] = e.path[n - 1];
        ctx.fillStyle = '#f0d060'; ctx.fillRect(px - 1, py - 1, 3, 3);
        ctx.fillStyle = '#6a5420'; ctx.fillRect(px, py + 2, 1, 2);
      }
      const sa = fadeA(e.t, 0.2, 1.4, 0.4);
      if (sa > 0.02) drawStand(ctx, 'sf', e.zx + 22, e.zy + 16, sa, true, Math.round(Math.sin(t * 4)));
      ctx.globalAlpha = 1;
      return;
    }
    const L = LL();
    const hole = (hx, open) => {
      if (open <= 0.02) return;
      ctx.globalAlpha = a;
      ell(ctx, hx, e.fy, 10 * open + 0.6, 2.6 * open + 0.6, '#0e0c14');
      ctx.fillStyle = '#d8b440';
      for (let i = -11; i <= 11; i += 2) { const dy = Math.round(2.8 * open * Math.sqrt(Math.max(0, 1 - (i / 11) ** 2))); ctx.fillRect(Math.round(hx + i), Math.round(e.fy) - dy - 1, 1, 1); ctx.fillRect(Math.round(hx + i + 1), Math.round(e.fy) + dy + 1, 1, 1); }
      ctx.fillStyle = '#f0d060'; ctx.fillRect(Math.round(hx) + 11, Math.round(e.fy) - 1, 2, 3);
    };
    hole(e.x, clamp(Math.min((e.t - 0.2) / 0.3, (2.0 - e.t) / 0.4), 0, 1));
    hole(e.x2, clamp(Math.min((e.t - 2.0) / 0.25, (3.3 - e.t) / 0.4), 0, 1));
    const sa = fadeA(e.t, 0.2, 1.5, 0.4);
    if (sa > 0.02) drawStand(ctx, 'sf', e.x + 16, Math.min(e.fy + 4, L.H - 1), sa, true, Math.round(Math.sin(t * 4)));
    ctx.globalAlpha = 1;
  }
  function sfDrawE(ctx, t) {
    const e = this;
    if (e.mode === 'floor') { const sa = fadeA(e.t, 0.2, 1.5, 0.4); if (sa > 0.02) standAura(ctx, e.x + 16, e.fy + 4, '#8fc8ff', t, sa); return; }
    const sa = fadeA(e.t, 0.2, 1.4, 0.4);
    if (sa > 0.02) standAura(ctx, e.zx + 22, e.zy + 16, '#8fc8ff', t, sa);
  }

  // ---------- 9. TUSK ACT 4: an infinitely spinning hole that drills and follows the cursor ----------
  function tusk(x, y) {
    const o = U.origin();
    const e = add({ k: 'pcTusk', w: 'tusk', x: o.x, y: o.y - 6, tx: x, ty: y, t: 0, phase: 0, vx: 0, vy: 0, life: 6, sndT: 0, hitT: 0, update: tuskUpdate, draw: tuskDraw, drawE: tuskDrawE });
    const d = Math.hypot(x - e.x, y - e.y) || 1;
    e.vx = (x - e.x) / d * 330; e.vy = (y - e.y) / d * 330;
    tone({ type: 'sawtooth', f0: 300, f1: 1200, dur: 0.25, gain: 0.05, pan: pan(x) });
    say(x, y - 26, 'ВРАЩЕНИЕ', '#ffe36a', { s: 1, life: 1.2, vy: -8 });
  }
  function tuskUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.phase === 0) {
      const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
      const step = 330 * dt;
      if (d <= step) { e.x = e.tx; e.y = e.ty; e.phase = 1; e.t = 0; e.vx = 0; e.vy = 0; FX().ring(e.x, e.y, 14, 80, '#ffe36a'); }
      else { e.x += dx / d * step; e.y += dy / d * step; }
      return true;
    }
    // steer toward the cursor
    const mx = Wp.mx, my = Wp.my;
    const dx = mx - e.x, dy = my - e.y, d = Math.hypot(dx, dy) || 1;
    const sp = 48;
    e.vx += (dx / d * sp - e.vx) * Math.min(1, dt * 2.2);
    e.vy += (dy / d * sp - e.vy) * Math.min(1, dt * 2.2);
    if (d < 2) { e.vx *= 0.8; e.vy *= 0.8; }
    e.x = clamp(e.x + e.vx * dt, 2, L.playW - 2); e.y = clamp(e.y + e.vy * dt, 2, L.H - 2);
    const spin = e.t * 18;
    const n = W().carve(e.x, e.y, 3.3, { debris: 4, speed: 70, vx: Math.cos(spin) * 80, vy: Math.sin(spin) * 80, scorch: 0.6, core: 2.4 });
    if (e.y >= L.gy && Math.random() < 0.3) W().scorchFloor(e.x, e.y, 2);
    if (n > 0 && Math.random() < 0.6) FX().spark(e.x, e.y, Math.cos(spin) * 110, Math.sin(spin) * 110, rnd(0.1, 0.3), '#ffe36a');
    e.hitT -= dt;
    if (e.hitT <= 0) {
      e.hitT = 0.25;
      for (const s of AC().students) if (touchable(s) && s.state !== 'fly' && Math.abs(s.x - e.x) < 6 && Math.abs(s.y - 5 - e.y) < 8) AC().launch(s, rnd(-60, 60), rnd(-130, -80), rnd(-20, 20));
      for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.x - e.x) < 9 && Math.abs(c.y - 4 - e.y) < 7) { c.state = 'fly'; c.vx = rnd(-40, 40); c.vy = -rnd(90, 140); c.va = rnd(-12, 12); c.t = 0; }
    }
    e.sndT -= dt;
    if (e.sndT <= 0) { e.sndT = 0.11; tone({ type: 'sawtooth', f0: 180 + (n > 0 ? 60 : 0), f1: 140, dur: 0.1, gain: n > 0 ? 0.05 : 0.025, pan: pan(e.x) }); }
    FX().light(e.x, e.y, 22, [255, 220, 140], 0.4, 0.05);
    if (e.t >= e.life) { FX().ring(e.x, e.y, 18, 120, '#ffe36a'); SFX().pop(e.x); return false; }
    return true;
  }
  function tuskDraw(ctx, t) {
    const e = this;
    if (e.phase === 1) { const a = fadeA(e.t, 0.15, 1.2, 0.4); if (a > 0.02) drawStand(ctx, 'tusk', e.x + 18, e.y + 16, a, true, Math.round(Math.sin(t * 4))); }
  }
  function tuskDrawE(ctx, t) {
    const e = this, x = e.x, y = e.y;
    if (e.phase === 0) {
      ctx.fillStyle = '#ffe36a'; const a = Math.atan2(e.ty - e.y, e.tx - e.x);
      for (let k = 0; k < 6; k++) ctx.fillRect(Math.round(x - Math.cos(a) * k), Math.round(y - Math.sin(a) * k), 1, 1);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      return;
    }
    const fade = Math.min(1, (e.life - e.t) / 0.4);
    // golden spiral arms turning forever
    for (let arm = 0; arm < 3; arm++) {
      for (let k = 0; k < 14; k++) {
        const r = 1 + k * 0.62, an = -t * 14 + arm * TAU / 3 + k * 0.45;
        ctx.globalAlpha = fade * (1 - k / 16);
        ctx.fillStyle = k < 4 ? '#ffffff' : k % 3 ? '#ffe36a' : '#ff9ac0';
        ctx.fillRect(Math.round(x + Math.cos(an) * r), Math.round(y + Math.sin(an) * r), 1, 1);
      }
    }
    ctx.globalAlpha = fade; ctx.fillStyle = '#2a1030'; ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    ctx.globalAlpha = 1;
    if (e.t < 1.2) standAura(ctx, e.x + 18, e.y + 16, '#ff9ac0', t, fadeA(e.t, 0.15, 1.2, 0.4));
  }

  // ---------- 10. GOLD EXPERIENCE: rubble turns into plants, trees and butterflies ----------
  let gePlants = null;
  function plantsHolder() {
    if (!gePlants || !alive(gePlants)) gePlants = add({ k: 'pcPlants', w: 'pc_fx', persistent: true, list: [], bfs: [], update: plantsUpdate, draw: plantsDraw, onRebuild() { this.list.length = 0; } });
    return gePlants;
  }
  function plantsUpdate(dt) {
    const L = LL(), wdt = dt * ts();
    for (let i = this.list.length - 1; i >= 0; i--) { const p = this.list[i]; p.t += wdt; if (p.t > p.life) this.list.splice(i, 1); }
    for (let i = this.bfs.length - 1; i >= 0; i--) {
      const b = this.bfs[i];
      b.t += wdt; b.ph += wdt * 14;
      b.vx += rnd(-120, 120) * wdt; b.vx *= 1 - wdt * 0.8;
      b.vy += (-14 - b.vy) * wdt * 0.8 + Math.sin(b.ph * 0.4) * 30 * wdt;
      b.x += b.vx * wdt; b.y += b.vy * wdt;
      if (b.t > b.life || b.y < -6 || b.x < -6 || b.x > L.W + 6) this.bfs.splice(i, 1);
    }
    return this.list.length > 0 || this.bfs.length > 0;
  }
  function plantsDraw(ctx) {
    for (const p of this.list) {
      const g = clamp(p.t / 1.2, 0, 1), fade = clamp((p.life - p.t) / 2, 0, 1);
      ctx.globalAlpha = fade;
      const x = Math.round(p.x), y = Math.round(p.y);
      if (p.kind === 'tree') {
        const h = Math.round(p.h * g);
        ctx.fillStyle = '#6a4a2a'; ctx.fillRect(x, y - h, 1, h);
        if (g > 0.4) {
          const r = p.r * (g - 0.4) / 0.6;
          ell(ctx, x, y - h - r * 0.4, r + 0.5, r * 0.8 + 0.5, '#2f7a34');
          ell(ctx, x - r * 0.3, y - h - r * 0.6, r * 0.6 + 0.5, r * 0.5 + 0.5, '#4caf50');
          if (g >= 1) { ctx.fillStyle = p.fl; ctx.fillRect(x - 1, y - h - 2, 1, 1); ctx.fillRect(x + 2, y - h, 1, 1); }
        }
      } else {
        const h = Math.max(1, Math.round(p.h * g));
        ctx.fillStyle = '#3f9a3e'; ctx.fillRect(x, y - h, 1, h);
        if (h > 2) { ctx.fillRect(x - 1, y - h + 2, 1, 1); ctx.fillRect(x + 1, y - h + 1, 1, 1); }
        if (g >= 1) { ctx.fillStyle = p.fl; ctx.fillRect(x - 1, y - h - 1, 3, 1); ctx.fillRect(x, y - h - 2, 1, 3); ctx.fillStyle = '#ffe14a'; ctx.fillRect(x, y - h - 1, 1, 1); }
      }
    }
    for (const b of this.bfs) {
      const x = Math.round(b.x), y = Math.round(b.y), open = Math.sin(b.ph) > 0;
      ctx.globalAlpha = clamp((b.life - b.t) / 1, 0, 1);
      ctx.fillStyle = b.col;
      if (open) { ctx.fillRect(x - 2, y - 1, 2, 2); ctx.fillRect(x + 1, y - 1, 2, 2); } else { ctx.fillRect(x - 1, y - 2, 1, 2); ctx.fillRect(x + 1, y - 2, 1, 2); }
      ctx.fillStyle = '#2a1a10'; ctx.fillRect(x, y - 1, 1, 2);
    }
    ctx.globalAlpha = 1;
  }
  const FLOWER = ['#ff6fae', '#ffd23f', '#ffffff', '#b07aff', '#ff8a3c'];
  const BUTTER = ['#ffd23f', '#7fe8ff', '#ff9ad2', '#ffffff', '#b07aff'];
  function goldExp(x, y) {
    const L = LL(), R = 34;
    const e = add({ k: 'pcGE', w: 'goldexp', x, y, t: 0, done: false, mudaT: 0.1, update: geUpdate, draw: geDraw, drawE: geDrawE });
    e.sx = x + (x > L.playW / 2 ? -18 : 18); e.R = R;
    tone({ type: 'sine', f0: 523, dur: 0.3, gain: 0.05 });
  }
  function geBloom(e) {
    const L = LL(), R = e.R, x = e.x, y = e.y, H = plantsHolder();
    // debris in flight becomes butterflies
    let nb = 0;
    for (const p of FX().parts || []) {
      if (p.t !== 0 || nb > 36) continue;
      if ((p.x - x) ** 2 + (p.y - y) ** 2 > R * R * 1.6) continue;
      p.life = 0; nb++;
      H.bfs.push({ x: p.x, y: p.y, vx: rnd(-20, 20), vy: rnd(-30, -10), ph: rnd(0, 6), t: 0, life: rnd(5, 8), col: pick(BUTTER) });
    }
    // rubble piles become trees and flowers
    const top = W().heapTop;
    if (top) {
      for (let cx = Math.floor(x - R); cx <= x + R; cx += 3) {
        const xc = clamp(cx, 0, L.W - 1), h = L.gy - top[xc];
        if (h <= 0) continue;
        if (Math.abs(top[xc] - y) > R + 20 && Math.abs(cx - x) > R) continue;
        W().carveHeap(xc + 1, L.gy - h / 2, h / 2 + 2);
        if (H.list.length < 140) H.list.push({ x: xc + 1, y: L.gy - 1, t: rnd(-0.4, 0), life: rnd(24, 32), kind: h > 5 ? 'tree' : 'flower', h: h > 5 ? clamp(h * 0.8, 5, 12) : rnd(2, 4), r: rnd(3, 5), fl: pick(FLOWER) });
        if (nb < 50 && Math.random() < 0.5) { nb++; H.bfs.push({ x: xc, y: L.gy - h, vx: rnd(-20, 20), vy: rnd(-30, -10), ph: rnd(0, 6), t: 0, life: rnd(5, 8), col: pick(BUTTER) }); }
      }
    }
    // flowers on the lawn
    if (y >= L.gy - 4) for (let i = 0; i < 10; i++) H.list.push({ x: x + rnd(-R * 0.8, R * 0.8), y: clamp(Math.max(y, L.gy) + rnd(-6, 8), L.gy + 1, L.H - 2), t: rnd(-0.5, 0), life: rnd(24, 32), kind: 'flower', h: rnd(2, 4), fl: pick(FLOWER) });
    // ivy over the exposed rooms
    const w0 = W();
    for (let j = 0; j < 900; j++) {
      const a = rnd(0, TAU), d = Math.sqrt(Math.random()) * R, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      const c = w0.pixel ? w0.pixel(px, py) : 0;
      if (!c || (c >>> 24) !== 254) continue;
      w0.tintPixel(px, py, Math.random() < 0.06 ? pick(FLOWER) : (Math.random() < 0.5 ? '#2f7a34' : '#4caf50'), 0.75);
    }
    for (const p of AC().props || []) if (Math.abs(p.x - x) < R + 6) { p.burned = false; p.broken = false; }
    for (const s of AC().students) if ((s.x - x) ** 2 + (s.y - 5 - y) ** 2 < R * R) fixStudent(s);
    const fs = FX().fires;
    if (fs) for (let i = fs.length - 1; i >= 0; i--) if ((fs[i].x - x) ** 2 + (fs[i].y - y) ** 2 < R * R) fs.splice(i, 1);
    FX().light(x, y, 60, [255, 220, 120], 0.6, 0.5);
    for (let i = 0; i < 30; i++) FX().glow(x + rnd(-R, R) * 0.7, y + rnd(-R, R) * 0.5, Math.random() < 0.5 ? '#ffe14a' : '#b8ff9a', rnd(0.6, 1.2));
    [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ type: 'sine', f0: f, dur: 0.35, gain: 0.05, delay: i * 0.07 }));
  }
  function geUpdate(dt) {
    const e = this;
    e.t += dt;
    if (e.t < 0.6) {
      e.mudaT -= dt;
      if (e.mudaT <= 0) { e.mudaT = 0.16; say(e.sx + rnd(-16, 16), e.y - rnd(14, 26), 'МУДА', pick(['#ffe14a', '#ffffff']), { s: 2, life: 0.5, rot: rnd(-0.2, 0.2) }); punchSnd(e.x, 0.3); }
    }
    if (e.t >= 0.6 && !e.done) { e.done = true; geBloom(e); }
    return e.t < 1.6;
  }
  function geDraw(ctx, t) {
    const e = this, a = fadeA(e.t, 0.15, 1.6, 0.5), flip = e.sx > e.x;
    drawStand(ctx, 'ge', e.sx, e.y + 16, a, flip, Math.round(Math.sin(t * 4)));
    if (e.t < 0.6) { ctx.globalAlpha = a * 0.6; for (let i = 0; i < 4; i++) drawFist(ctx, lerp(e.sx, e.x, Math.random()), e.y + rnd(-6, 6), flip ? -1 : 1, STANDS.ge.pal); ctx.globalAlpha = 1; }
  }
  function geDrawE(ctx, t) {
    const e = this, a = fadeA(e.t, 0.15, 1.6, 0.5);
    standAura(ctx, e.sx, e.y + 16, '#ffe14a', t, a);
    if (e.done) { const k = clamp((e.t - 0.6) / 0.8, 0, 1); ctx.globalAlpha = 0.6 * (1 - k); ring(ctx, e.x, e.y, e.R * ease(k), e.R * ease(k), '#ffe14a', 2); ctx.globalAlpha = 1; }
  }

  // ---------- 11. D4C: a copy from the next world over ----------
  function d4c(x, y) {
    const L = LL();
    let tgt = nearestStudent(x, y, 26, s => !s.ch && standing(s));
    let car = nearestCar(x, y, 22, c => c.state === 'drive' && !c.boat);
    if (tgt && car) { if (Math.hypot(car.x - x, car.y - 4 - y) < Math.hypot(tgt.x - x, tgt.y - 5 - y)) tgt = null; else car = null; }
    if (!tgt && !car) tgt = nearestStudent(x, y, 70, s => !s.ch && standing(s));
    const e = add({ k: 'pcD4C', w: 'd4c', x, y, t: 0, tgt, car, clone: null, update: d4cUpdate, draw: d4cDraw, drawE: d4cDrawE });
    const side = x > L.playW / 2 ? -1 : 1;
    if (tgt) { e.px = clamp(tgt.x + side * 12, 8, L.playW - 8); e.py = tgt.y; }
    else if (car) { e.px = clamp(car.x - car.dir * (car.spr.w + 4), 8, L.W - 8); e.py = car.y; }
    else { e.px = x; e.py = clamp(y, L.laneTop, L.laneBot); }
    e.side = side;
    guard(e, () => d4cReturn(e, true));
    tone({ type: 'sawtooth', f0: 220, f1: 120, dur: 0.4, gain: 0.05, pan: pan(x) });
    noise({ type: 'bandpass', f0: 500, f1: 2500, q: 2, dur: 0.5, gain: 0.08, pan: pan(x) });
  }
  function d4cSpawn(e) {
    const A = AC(), L = LL();
    if (e.car) {
      const c = e.car, k = Object.assign({}, c);
      Object.assign(k, { x: e.px, y: laneY(c), state: 'drive', cur: 0, t: 0, ang: 0, va: 0, vx: 0, vy: 0, stopT: 0, honked: false, burning: false, exploded: false, ejected: false, hp: undefined, fade: undefined, frozen: 0, d4c: true });
      A.cars.push(k); e.clone = k;
      if (SFX().honk) { SFX().honk(c.x); setTimeout(() => SFX().honk(k.x), 250); }
      if (GW.chars && GW.chars.sayAt) GW.chars.sayAt(k, '?', 1.5);
    } else {
      const src = e.tgt;
      const s = A.baseStudent ? A.baseStudent() : null;
      if (!s) return;
      if (src) { s.sheet = src.sheet; s.female = src.female; s.umb = src.umb; s.sp = src.sp; s.ly = src.ly; }
      else s.ly = e.py;
      s.x = e.px; s.y = s.ly; s.dir = src ? (src.x > e.px ? 1 : -1) : -e.side;
      s.state = 'idle'; s.idleLeft = 2.2; s.goal = 'pass'; s.bubble = 2; s.bubbleCh = '?'; s.d4c = true;
      A.students.push(s); e.clone = s;
      if (src) { src.bubble = 2; src.bubbleCh = '?'; if (src.state === 'walk' || src.state === 'flee') { src.state = 'idle'; src.idleLeft = 2.2; } src.dir = src.x > s.x ? -1 : 1; }
    }
    tone({ type: 'sine', f0: 880, f1: 1320, dur: 0.18, gain: 0.05, pan: pan(e.px) });
    for (let i = 0; i < 16; i++) FX().glow(e.px + rnd(-4, 4), e.py - rnd(0, 14), Math.random() < 0.5 ? '#ffffff' : '#ff6a7a', rnd(0.4, 0.9));
  }
  // the copy goes home through a door of its own
  function d4cReturn(e, now) {
    const k = e.clone;
    if (!k) return;
    const A = AC();
    if (k.spr) { const i = A.cars.indexOf(k); if (i >= 0) A.cars.splice(i, 1); }
    else { const i = A.students.indexOf(k); if (i >= 0) A.students.splice(i, 1); }
    if (!now) for (let i = 0; i < 14; i++) FX().glow(k.x + rnd(-4, 4), k.y - rnd(0, 12), Math.random() < 0.5 ? '#ffffff' : '#6a8ad8', rnd(0.4, 0.9));
    e.clone = null;
  }
  function d4cUpdate(dt) {
    const e = this;
    e.t += dt;
    if (e.t >= 0.6 && !e.spawned) { e.spawned = true; d4cSpawn(e); }
    const k = e.clone;
    if (k && e.t > 9 && !e.back) {
      const A = AC();
      const there = k.spr ? A.cars.indexOf(k) >= 0 : A.students.indexOf(k) >= 0;
      if (!there) e.clone = null;
      else if (e.t > 15 || (k.spr ? (k.state === 'drive' || k.state === 'wreck') : (standing(k) || k.state === 'down'))) {
        e.back = { x: k.x, y: k.spr ? k.y : k.y, t: 0 };
        tone({ type: 'sawtooth', f0: 120, f1: 220, dur: 0.4, gain: 0.05, pan: pan(k.x) });
      }
    }
    if (e.back) { e.back.t += dt; if (e.back.t >= 0.4 && e.clone) d4cReturn(e, false); }
    const doneT = e.back ? e.back.t > 1.0 : (e.spawned && !e.clone && e.t > 1.5);
    if (doneT || e.t > 17) { finish(e); return false; }
    return true;
  }
  function d4cDoor(ctx, x, y, open) {
    if (open <= 0.02) return;
    const w = Math.max(1, Math.round(10 * open)), h = 16;
    const x0 = Math.round(x - w / 2), y0 = Math.round(y - h + 1);
    ctx.fillStyle = '#0c0c18'; ctx.fillRect(x0, y0, w, h);
    // flag-striped flaps
    for (let j = 0; j < h; j++) {
      ctx.fillStyle = j % 3 === 0 ? '#f2f2f2' : '#d83444';
      ctx.fillRect(x0 - 2, y0 + j, 2, 1); ctx.fillRect(x0 + w, y0 + j, 2, 1);
    }
    ctx.fillStyle = '#2a3a8a'; ctx.fillRect(x0 - 2, y0, 2, 4); ctx.fillRect(x0 + w, y0, 2, 4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x0 - 1, y0 + 1, 1, 1); ctx.fillRect(x0 + w + 1, y0 + 2, 1, 1);
  }
  function d4cDraw(ctx, t) {
    const e = this;
    const open = clamp(Math.min(e.t / 0.3, (1.3 - e.t) / 0.3), 0, 1);
    d4cDoor(ctx, e.px, e.py, open);
    if (e.back) d4cDoor(ctx, e.back.x, e.back.y, clamp(Math.min(e.back.t / 0.2, (0.9 - e.back.t) / 0.3), 0, 1));
    const a = fadeA(e.t, 0.2, 1.8, 0.5);
    if (a > 0.02) drawStand(ctx, 'd4c', e.px + e.side * 16, e.py + 4, a, e.side > 0, Math.round(Math.sin(t * 4)));
  }
  function d4cDrawE(ctx, t) {
    const e = this, a = fadeA(e.t, 0.2, 1.8, 0.5);
    if (a > 0.02) standAura(ctx, e.px + e.side * 16, e.py + 4, '#9fb8ff', t, a);
  }

  // ---------- 12. ECHOES ACT 3: 3 FREEZE makes things unbearably heavy ----------
  function echoes(x, y) {
    const L = LL();
    const e = add({ k: 'pcEcho', w: 'echoes', x, y, t: 0, phase: 0, vy: 0, pressed: [], sndT: 0, update: echoUpdate, draw: echoDraw, drawE: echoDrawE });
    e.sx = x + (x > L.playW / 2 ? -14 : 14); e.sy = Math.min(y, L.H - 30);
    e.floorY = y >= L.gy ? clamp(y, L.gy + 2, L.H - 3) : L.gy + 3;
    say(e.sx, e.sy - 24, '3 FREEZE!', '#b8ffb0', { s: 2, life: 1.0, vy: -10 });
    tone({ type: 'square', f0: 90, f1: 60, dur: 0.25, gain: 0.08, pan: pan(x) });
  }
  function echoPress(e) {
    const L = LL(), x = e.x, y = Math.min(e.y, L.H - 2);
    FX().addShake(5);
    tone({ type: 'sine', f0: 70, f1: 28, dur: 0.6, gain: 0.35, pan: pan(x) });
    noise({ type: 'lowpass', f0: 500, f1: 60, dur: 0.5, gain: 0.25, pan: pan(x) });
    if (y >= L.gy) {
      W().crater(x, y, 7);
      for (let c = 0; c < 8; c++) { const a = c / 8 * TAU + rnd(-0.2, 0.2); for (let i = 4; i < 16; i++) W().decalDot(x + Math.cos(a) * i * 1.3, y + Math.sin(a) * i * 0.4, '#2e2924'); }
    }
    for (let i = 0; i < 16; i++) FX().smoke(x + rnd(-10, 10), y - rnd(0, 3), 'dust', rnd(2, 3.5), rnd(-30, 30), rnd(-14, -4));
    for (const s of AC().students) {
      if (!touchable(s) || Math.abs(s.x - x) > 22 || Math.abs(s.y - y) > 14) continue;
      if (s.state === 'fly') { s.vy = Math.max(s.vy, 320); continue; }
      s.frozen = 4; s.bubble = 1.5; s.bubbleCh = '!';
      e.pressed.push(s);
    }
    for (const c of AC().cars) {
      if (c.state === 'gone' || c.state === 'sink' || Math.abs(c.x - x) > 26 || Math.abs(c.y - y) > 14) continue;
      if (c.state === 'fly') { c.vy = Math.max(c.vy, 320); continue; }
      c.frozen = 5; c.cur = 0; e.pressed.push(c);
    }
    AC().blast(x, y, 30, 40, { soft: true, noPanic: true });
  }
  function echoUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.phase === 0) {
      if (e.t < 0.35) return true;
      e.phase = 1;
      if (e.y >= L.gy) { e.phase = 2; e.pt = 0; echoPress(e); return true; }
    }
    if (e.phase === 1) {
      // the heavy spot sinks through floors (or drops through air) to the ground
      const inWall = hard(e.x, e.y + 2);
      e.vy = inWall ? 46 : Math.min(e.vy + 600 * dt, 260);
      const ny = e.y + e.vy * dt;
      if (inWall || W().anySolidNear(e.x | 0, ny | 0, 3)) {
        W().carve(e.x, ny, 4, { debris: 4, speed: 30, vy: 120, lift: 0, scorch: 1.4, core: 3.2 });
        for (const sd of [-1, 1]) if (Math.random() < 0.3) { const cx = e.x + sd * rnd(4, 8), cy = ny + rnd(-2, 2); W().scorchPixel(cx, cy, 0.7); W().removePixel(cx + sd, cy); }
        e.sndT -= dt;
        if (e.sndT <= 0) { e.sndT = 0.18; SFX().crumble(e.x, 60); FX().addShake(0.8); }
      }
      e.y = ny;
      if (e.y >= L.gy + 1 || (!inWall && heapTop(e.x) <= e.y && e.y < L.gy)) {
        e.y = Math.max(e.y, L.gy + 2);
        e.phase = 2; e.pt = 0; echoPress(e);
      }
      if (e.t > 6) { e.phase = 2; e.pt = 0; }
      return true;
    }
    e.pt += dt;
    return e.pt < 4.2;
  }
  function echoDraw(ctx, t) {
    const e = this, a = fadeA(e.t, 0.15, 1.6, 0.5);
    if (a > 0.02) drawStand(ctx, 'ec', e.sx, e.sy + 16, a, e.sx > e.x, Math.round(Math.sin(t * 5)));
    if (e.t < 0.4 && a > 0.02) { ctx.globalAlpha = a; ctx.fillStyle = STANDS.ec.pal.d; pline(ctx, e.sx, e.sy - 1, e.x, e.y); drawFist(ctx, e.x, e.y, e.sx > e.x ? -1 : 1, STANDS.ec.pal); ctx.globalAlpha = 1; }
  }
  function echoDrawE(ctx, t) {
    const e = this, a = fadeA(e.t, 0.15, 1.6, 0.5);
    if (a > 0.02) standAura(ctx, e.sx, e.sy + 16, '#8fff9a', t, a);
    const x = Math.round(e.x), y = Math.round(e.y);
    if (e.phase === 1) {
      ctx.fillStyle = '#b8ffb0'; ctx.fillRect(x - 2, y - 1, 5, 3);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y, 3, 1);
      for (let i = 0; i < 3; i++) { ctx.globalAlpha = 0.6; ctx.fillRect(x - 3 + i * 3, y - 6 - ((t * 30 + i * 2) % 5 | 0), 1, 3); }
      ctx.globalAlpha = 1;
    }
    if (e.phase === 2) {
      const k = clamp(1 - e.pt / 4.2, 0, 1);
      for (const o of e.pressed) {
        const ox = Math.round(o.x), oy = Math.round(o.y);
        const w = o.spr ? o.spr.w : 7, h = o.spr ? o.spr.h : 11;
        ctx.globalAlpha = 0.7 * k; ctx.fillStyle = '#8fff9a';
        for (let i = 0; i < 3; i++) { const yy = oy - h - 4 + ((t * 18 + i * 3) % 6 | 0); ctx.fillRect(ox - 2 + i * 2, yy, 1, 2); }
        ctx.fillStyle = '#b8ffb0'; ctx.fillRect(ox - (w >> 1) - 1, oy + 1, w + 2, 1);
        ctx.drawImage(textImg('3', '#b8ffb0', '#0e2414'), ox + (w >> 1), oy - h - 6);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---------- 13. WEATHER REPORT: a storm of your own ----------
  function weatherReport(x, y) {
    const L = LL();
    const cx = clamp(x, 40, L.playW - 40);
    const e = add({ k: 'pcWR', w: 'weatherreport', x: cx, ty: y, t: 0, life: 8, drops: [], acc: 0, boltT: 1.4, bolts: [], windT: 0, loop: 'rain', update: wrUpdate, draw: wrDraw, drawE: wrDrawE });
    const c = GU.mk(84, 22);
    for (let i = 0; i < 12; i++) W().pxEllipse(c.x, rnd(12, 72), rnd(7, 14), rnd(6, 10), rnd(4, 7), i % 3 === 0 ? '#3c4250' : i % 3 === 1 ? '#4a5160' : '#565e6e');
    W().pxEllipse(c.x, 42, 15, 38, 4, '#2e3340');
    e.img = c.c;
    add({ k: 'pcWRw', w: 'pc_fx', loop: 'wind', owner: e, update() { return alive(this.owner); } });
    noise({ type: 'lowpass', f0: 200, f1: 500, dur: 1.2, gain: 0.12, a: 1 });
  }
  function wrUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    const on = e.t > 1 && e.t < e.life - 1.2;
    if (on) {
      e.acc += dt * 260;
      while (e.acc >= 1) {
        e.acc -= 1;
        if (e.drops.length < 320) e.drops.push({ x: e.x + rnd(-38, 38), y: 30 + rnd(0, 6), vy: rnd(230, 290), f: Math.random() < 0.7 ? L.gy + rnd(1, 44) : rnd(L.gy + 1, L.H - 2) });
      }
    }
    for (let i = e.drops.length - 1; i >= 0; i--) {
      const d = e.drops[i];
      d.x -= 30 * dt; d.y += d.vy * dt;
      const fs = d.y < L.gy && W().solidAt(d.x, d.y);
      if (d.y >= d.f || fs) {
        if (Math.random() < 0.35) FX().drop(d.x, Math.min(d.y, d.f), rnd(-25, 25), rnd(-50, -20), '#bfe6ee');
        if (!fs && Math.random() < 0.05) W().decalDot(d.x, d.f, '#5a6a7a');
        e.drops[i] = e.drops[e.drops.length - 1]; e.drops.pop();
      }
    }
    if (on) {
      e.boltT -= dt;
      if (e.boltT <= 0) { e.boltT = rnd(0.6, 1.2); wrStrike(e); }
      e.windT -= dt;
      if (e.windT <= 0) {
        e.windT = 0.4;
        for (const s of AC().students) if (Math.abs(s.x - e.x) < 46 && (s.state === 'walk' || s.state === 'idle' || s.state === 'phone')) AC().flee(s, e.x + 60);
        const fs = FX().fires;
        if (fs) for (let i = fs.length - 1; i >= 0; i--) if (Math.abs(fs[i].x - e.x) < 42) fs.splice(i, 1);
      }
    }
    for (let i = e.bolts.length - 1; i >= 0; i--) { e.bolts[i].t += dt; if (e.bolts[i].t > 0.32) e.bolts.splice(i, 1); }
    return e.t < e.life || e.drops.length > 0;
  }
  function wrStrike(e) {
    const L = LL();
    let tx = e.x + rnd(-36, 36), ty;
    const r = Math.random();
    const s = r < 0.3 ? nearestStudent(e.x, L.gy + 12, 40, st => touchable(st) && st.state !== 'fly') : null;
    const c = !s && r < 0.55 ? nearestCar(e.x, L.carLaneFar, 50, cc => cc.state === 'drive') : null;
    if (s) { tx = s.x; ty = s.y - 6; }
    else if (c) { tx = c.x; ty = c.y - 6; }
    else ty = surfaceBelow(tx, 34);
    const pts = U.boltPath(tx + rnd(-10, 10), 32, tx, ty, 12, 5);
    e.bolts.push({ pts, t: 0 });
    FX().flash(0.25, '#e8f0ff');
    SFX().thunder(tx);
    if (ty < L.gy) W().carve(tx, ty, 3.5, { debris: 24, scorch: 2 });
    else W().scorchFloor(tx, ty, 3);
    for (let i = 0; i < 14; i++) FX().spark(tx, ty, rnd(-110, 110), rnd(-140, 10), rnd(0.2, 0.5), '#dfe9ff');
    AC().touch(tx, ty, 10, 'zap');
    if (c) { c.frozen = 1.5; c.cur = 0; for (let i = 0; i < 8; i++) FX().spark(c.x, c.y - 6, rnd(-70, 70), rnd(-90, 0), rnd(0.2, 0.4), '#dfe9ff'); }
    FX().light(tx, ty, 60, [200, 210, 255], 0.9, 0.3);
  }
  function wrDraw(ctx, t) {
    const e = this;
    const a = clamp(Math.min(e.t / 1, (e.life - e.t) / 1.2), 0, 1);
    ctx.globalAlpha = a;
    ctx.drawImage(e.img, Math.round(e.x - 42 + Math.sin(t * 0.7) * 2), 12);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#9fc8e0';
    for (const d of e.drops) ctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 3);
    const sa = fadeA(e.t, 0.5, 3, 0.8);
    if (sa > 0.02) drawStand(ctx, 'wr', e.x - 30, 66, sa, false, Math.round(Math.sin(t * 2) * 2));
  }
  function wrDrawE(ctx, t) {
    const e = this;
    for (const b of e.bolts) if (((b.t * 30) | 0) % 3 !== 2) bolt(ctx, b.pts, '#ffffff', '#9db8ff');
    const sa = fadeA(e.t, 0.5, 3, 0.8);
    if (sa > 0.02) standAura(ctx, e.x - 30, 66, '#cfe8ff', t, sa);
  }

  // =====================================================================
  // shared: lobbed things and things that settle on a support
  // =====================================================================
  function lobStart(e, x, y) {
    const o = U.origin();
    e.fl = { x0: o.x, y0: o.y - 4, tx: x, ty: y, t: 0, tt: clamp(Math.hypot(x - o.x, y - o.y) / 300, 0.45, 1.0) };
    e.fl.arc = 30 + Math.hypot(x - o.x, y - o.y) * 0.22;
    e.x = o.x; e.y = o.y - 4; e.flying = true; e.vy = 0;
    SFX().throwIt(x);
  }
  // returns true while still flying / falling
  function lobStep(e, dt) {
    const L = LL();
    if (e.flying) {
      const f = e.fl; f.t += dt;
      const k = Math.min(1, f.t / f.tt);
      e.x = lerp(f.x0, f.tx, k); e.y = lerp(f.y0, f.ty, k) - f.arc * 4 * k * (1 - k);
      if (k < 1) return true;
      e.flying = false; e.falling = e.y < L.gy && !hard(e.x, e.y) && !hard(e.x, e.y + 1);
      SFX().thud(e.x);
      return e.falling;
    }
    if (e.falling) {
      e.vy = Math.min((e.vy || 0) + G * dt, 400);
      let dy = e.vy * dt;
      while (dy > 0) {
        const s = Math.min(1, dy); dy -= s; e.y += s;
        if (hard(e.x, e.y + 1) || e.y >= L.gy + 2) { e.falling = false; e.vy = 0; SFX().thud(e.x); return false; }
      }
      return true;
    }
    return false;
  }

  // =====================================================================
  // СТВОЛЫ
  // =====================================================================

  // ---------- harpoon gun: hooks a chunk of wall (or a car) and yanks it out ----------
  function harpoon(x, y) {
    const o = U.origin();
    // a car under the cursor is tracked: the hook leads it instead of landing where it was
    const tcar = nearestCar(x, y, 16, c => c.state === 'drive' || c.state === 'wreck');
    add({ k: 'pcHarp', w: 'harpoon', ox: o.x - 2, oy: o.y - 8, x: o.x - 2, y: o.y - 8, tx: x, ty: y, t: 0, phase: 0, clump: null, car: null, tcar, update: harpUpdate, draw: harpDraw });
    SFX().shot(x, true);
    noise({ type: 'lowpass', f0: 900, f1: 200, dur: 0.12, gain: 0.15, pan: pan(x) });
  }
  function harpHook(e) {
    const L = LL();
    const tc = e.tcar && (e.tcar.state === 'drive' || e.tcar.state === 'wreck') && AC().cars.indexOf(e.tcar) >= 0 ? e.tcar : null;
    const car = tc || nearestCar(e.tx, e.ty, 10, c => c.state === 'drive' || c.state === 'wreck');
    e.phase = 1; e.t = 0;
    if (car) { e.car = car; e.kind = 'car'; car.cur = 0; car.frozen = 0.4; SFX().thud(car.x); return; }
    if (e.ty < L.gy && hard(e.tx, e.ty)) {
      e.kind = 'wall';
      for (let i = 0; i < 8; i++) FX().spark(e.tx, e.ty, rnd(-80, 80), rnd(-80, 20), rnd(0.1, 0.3));
      SFX().ricochet(e.tx);
      return;
    }
    e.kind = e.ty >= L.gy ? 'ground' : 'miss';
    if (e.kind === 'ground') { W().crater(e.tx, e.ty, 2.5); SFX().thud(e.tx); }
  }
  function harpUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.phase === 0) {
      if (e.tcar && e.tcar.state === 'drive') { e.tx = e.tcar.x; e.ty = e.tcar.y - 4; }
      const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy), step = 560 * dt;
      if (d <= step) { e.x = e.tx; e.y = e.ty; harpHook(e); } else { e.x += dx / d * step; e.y += dy / d * step; }
      return true;
    }
    if (e.phase === 1) {
      if (e.kind === 'car' && e.car) { e.x = e.car.x; e.y = e.car.y - 4; }
      if (e.t < 0.3) return true;
      e.phase = 2; e.t = 0;
      tone({ type: 'sawtooth', f0: 90, f1: 260, dur: 0.4, gain: 0.06, pan: pan(e.x) });
      const ux = e.ox - e.x, uy = e.oy - e.y, d = Math.hypot(ux, uy) || 1;
      e.ux = ux / d; e.uy = uy / d;
      if (e.kind === 'wall') {
        const r = 6.5;
        e.clump = grabClump(e.tx - r, e.ty - r, e.tx + r, e.ty + r, (px, py) => (px + 0.5 - e.tx) ** 2 + (py + 0.5 - e.ty) ** 2 <= r * r);
        if (e.clump) { SFX().crumble(e.tx, e.clump.n); for (let i = 0; i < 8; i++) FX().smoke(e.tx, e.ty, 'dust', rnd(2, 3)); e.clump.va = rnd(-6, 6); }
      } else if (e.kind === 'car' && e.car && e.car.state !== 'gone') {
        const c = e.car; c.state = 'fly'; c.vx = e.ux * 190; c.vy = -150; c.va = rnd(-4, 4); c.t = 0; e.car = null;
      } else if (e.kind === 'ground') {
        for (let i = 0; i < 26; i++) FX().debris(e.tx, e.ty - 1, e.ux * rnd(60, 160) + rnd(-30, 30), rnd(-140, -60), GU.hex32(pick(['#6b5a45', '#544636', '#7d6a52'])), clamp(e.ty + rnd(4, 30), L.gy + 2, L.H - 2));
        FX().smoke(e.tx, e.ty, 'dust', 3);
      }
    }
    if (e.phase === 2) {
      // reel in: the harpoon (and the clump) fly back toward the gun
      const sp = 320;
      e.x += e.ux * sp * dt; e.y += e.uy * sp * dt;
      const c = e.clump;
      if (c && !c.free) {
        c.x = e.x; c.y = e.y; c.ang += c.va * dt;
        if (e.t > 0.42) { c.free = true; c.vx = e.ux * sp * 0.7; c.vy = e.uy * sp * 0.4 - 90; c.floor = clamp(Math.max(e.y + 30, L.gy + 6), L.gy + 4, L.H - 6); }
      }
      if (Math.hypot(e.ox - e.x, e.oy - e.y) < 10 || e.t > 2) { e.phase = 3; e.t = 0; }
    }
    const c = e.clump;
    if (c && c.free && !c.done) {
      c.vy += G * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.ang += c.va * dt;
      if (c.y >= c.floor) { c.done = true; c.y = c.floor; shatterClumpFloor(c); }
    }
    // done once the line is back and any lifted clump has landed; hard cap in case it never does
    if (e.phase === 3 && e.t > 6) return false;
    if ((e.life = (e.life || 0) + dt) > 10) return false;
    return e.phase < 3 || !!(c && c.free && !c.done);
  }
  // a clump that lands out on the plaza: fragments scatter on the floor
  function shatterClumpFloor(c) {
    const L = LL();
    for (let k = 0; k < c.n; k++) {
      if (Math.random() < 0.55) FX().debris(c.x + rnd(-c.w / 2, c.w / 2), c.y - rnd(0, 4), c.vx * 0.2 + rnd(-60, 60), rnd(-90, -20), c.cols[k], clamp(c.y + rnd(-3, 4), L.gy + 1, L.H - 2));
    }
    for (let i = 0; i < 8; i++) FX().smoke(c.x + rnd(-5, 5), c.y - 2, 'dust', rnd(2, 3));
    SFX().crumble(c.x, c.n); SFX().thud(c.x);
    AC().blast(c.x, c.y, 14, 160, { soft: true });
    FX().addShake(1.5);
  }
  function harpDraw(ctx) {
    const e = this;
    if (e.phase < 3) {
      // rope
      ctx.fillStyle = '#d8cfb4';
      const n = Math.ceil(Math.hypot(e.x - e.ox, e.y - e.oy) / 2);
      const sag = e.phase === 1 ? 0 : 6;
      for (let i = 0; i <= n; i += 1) {
        const k = i / n;
        ctx.fillRect(Math.round(lerp(e.ox, e.x, k)), Math.round(lerp(e.oy, e.y, k) + Math.sin(k * Math.PI) * sag), 1, 1);
      }
      // harpoon head
      const a = Math.atan2(e.ty - e.oy, e.tx - e.ox), ux = Math.cos(a), uy = Math.sin(a);
      ctx.fillStyle = '#7a8088';
      for (let k = 0; k < 8; k++) ctx.fillRect(Math.round(e.x - ux * k), Math.round(e.y - uy * k), 1, 1);
      ctx.fillStyle = '#c9ced6';
      ctx.fillRect(Math.round(e.x + ux), Math.round(e.y + uy), 1, 1);
      ctx.fillRect(Math.round(e.x - ux * 2 - uy * 2), Math.round(e.y - uy * 2 + ux * 2), 1, 1);
      ctx.fillRect(Math.round(e.x - ux * 2 + uy * 2), Math.round(e.y - uy * 2 - ux * 2), 1, 1);
    }
    if (e.clump && !e.clump.done) drawClump(ctx, e.clump);
  }

  // ---------- ricochet laser: bounces around the screen cutting thin lines ----------
  function ricochet(x, y) {
    const L = LL(), o = U.origin();
    const x0 = o.x - 4, y0 = o.y - 8;
    let dx = x - x0, dy = y - y0; const d0 = Math.hypot(dx, dy) || 1; dx /= d0; dy /= d0;
    const segs = [[x0, y0, x, y]];
    // the first hit kicks it off like a mirror
    if (y >= L.gy) dy = -Math.abs(dy); else { dx = -dx; dy += rnd(-0.25, 0.25); }
    let px = x, py = y, left = 900;
    const xmin = 2, xmax = L.playW - 2, ymin = 2, ymax = Math.min(L.H - 3, L.gy + 40);
    for (let b = 0; b < 6 && left > 0; b++) {
      const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
      let tmin = 1e9, axis = 0;
      if (dx < 0) { const tt = (xmin - px) / dx; if (tt < tmin) { tmin = tt; axis = 0; } }
      if (dx > 0) { const tt = (xmax - px) / dx; if (tt < tmin) { tmin = tt; axis = 0; } }
      if (dy < 0) { const tt = (ymin - py) / dy; if (tt < tmin) { tmin = tt; axis = 1; } }
      if (dy > 0) { const tt = (ymax - py) / dy; if (tt < tmin) { tmin = tt; axis = 1; } }
      tmin = Math.max(0.5, Math.min(tmin, left));
      const nx = px + dx * tmin, ny = py + dy * tmin;
      segs.push([px, py, nx, ny]);
      left -= tmin; px = nx; py = ny;
      if (axis === 0) dx = -dx; else dy = -dy;
    }
    const e = add({ k: 'pcRico', w: 'ricochet', segs, t: 0, update: ricoUpdate, drawE: ricoDraw });
    for (let i = 1; i < segs.length; i++) {
      const [ax, ay, bx, by] = segs[i];
      W().carveLine(ax, ay, bx, by, 1.2, { debris: 1, speed: 40, scorch: 1.1, core: 0.8 });
      const len = Math.hypot(bx - ax, by - ay);
      for (let s = 0; s <= len; s += 5) {
        const sx = lerp(ax, bx, s / len), sy = lerp(ay, by, s / len);
        if (sy >= L.gy && Math.random() < 0.2) W().scorchFloor(sx, sy, 1);
      }
      for (let s = 0; s <= len; s += 6) AC().touch(lerp(ax, bx, s / len), lerp(ay, by, s / len), 3, 'zap');
      for (let k = 0; k < 8; k++) FX().spark(ax, ay, rnd(-120, 120), rnd(-120, 60), rnd(0.15, 0.4), '#ffb0c0');
      tone({ type: 'triangle', f0: 2600 - i * 150, f1: 1400, dur: 0.08, gain: 0.04, delay: i * 0.035, pan: pan(ax) });
    }
    W().carve(x, y, 2, { debris: 10, scorch: 1.4 });
    tone({ type: 'square', f0: 1800, f1: 400, dur: 0.16, gain: 0.06, pan: pan(x) });
    SFX().zap(x);
    return e;
  }
  function ricoUpdate(dt) { this.t += dt; return this.t < 0.4; }
  function ricoDraw(ctx) {
    const e = this, k = e.t / 0.4;
    for (let i = 0; i < e.segs.length; i++) {
      const [ax, ay, bx, by] = e.segs[i];
      const a = clamp(1 - k * 1.2 + i * 0.04, 0, 1);
      if (a <= 0) continue;
      ctx.globalAlpha = 0.45 * a; ctx.fillStyle = '#ff3a6a'; pline(ctx, ax, ay, bx, by, 3);
      ctx.globalAlpha = a; ctx.fillStyle = '#ffd0dc'; pline(ctx, ax, ay, bx, by, 1);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(bx) - 1, Math.round(by), 3, 1); ctx.fillRect(Math.round(bx), Math.round(by) - 1, 1, 3);
    }
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // БЛИЖНИЙ
  // =====================================================================

  // ---------- giant mallet from the sky ----------
  let malletSpr = null;
  function buildMallet() {
    const rows = [
      'kkkkkkkkkkkkkkkkkkkkkkkk',
      'kbbbbbbbbbbbbbbbbbbbbbbk',
      'kbnbbbbbbbbbbbbbbbbbbnbk',
      'kbnbbbbbbbbbbbbbbbbbbnbk',
      'kRRRRRRRRRRRRRRRRRRRRRRk',
      'kbbbbbbbbbbbbbbbbbbbbbbk',
      'kbbbbbbbbbbbbbbbbbbbbbbk',
      'kbnbbbbbbbbbbbbbbbbbbnbk',
      'kRRRRRRRRRRRRRRRRRRRRRRk',
      'kbnbbbbbbbbbbbbbbbbbbnbk',
      'kbbbbbbbbbbbbbbbbbbbbbbk',
      'knnnnnnnnnnnnnnnnnnnnnnk',
      'kkkkkkkkkkkkkkkkkkkkkkkk',
    ];
    return sprite(rows, { k: '#2a1c10', b: '#b07a44', n: '#7a5028', R: '#c0392b' });
  }
  function skyHammer(x, y) {
    const L = LL();
    if (!malletSpr) malletSpr = buildMallet();
    const ty = y >= L.gy ? clamp(y, L.gy + 2, L.H - 8) : y;
    const px = x + 70, py = -70;
    const len = Math.hypot(x - px, ty - py) - 6;
    const a1 = Math.atan2(ty - py, x - px), a0 = a1 - 1.5;
    add({ k: 'pcMallet', w: 'skyhammer', x, y: ty, px, py, len, a0, a1, ang: a0, t: 0, hit: false, update: malletUpdate, draw: malletDraw });
    noise({ type: 'bandpass', f0: 200, f1: 900, q: 0.8, dur: 0.5, gain: 0.12, a: 0.4, pan: pan(x) });
  }
  const MAL_DOWN = 0.5, MAL_END = 1.6;
  function malletUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.t < MAL_DOWN) { const k = e.t / MAL_DOWN; e.ang = lerp(e.a0, e.a1, k * k * k); }
    else if (!e.hit) {
      e.hit = true; e.ang = e.a1;
      const x = e.x, y = e.y;
      W().carve(x, y, 13, { debris: 240, speed: 130, vy: 40, scorch: 1.6, core: 9 });
      W().carve(x - 9, y + 2, 8, { debris: 40, speed: 90, scorch: 1, core: 6 });
      W().carve(x + 9, y + 2, 8, { debris: 40, speed: 90, scorch: 1, core: 6 });
      if (y >= L.gy - 4) { W().crater(x, Math.max(y, L.gy + 2), 14); for (let i = 0; i < 24; i++) FX().smoke(x + rnd(-24, 24), Math.max(y, L.gy + 2) - rnd(0, 4), 'dust', rnd(2.5, 4), rnd(-60, 60), rnd(-20, -4)); }
      FX().ring(x, y, 60, 220, '#fff2d0');
      AC().blast(x, y, 64, 380);
      FX().addShake(9);
      SFX().boom(x, 9); SFX().thud(x);
      tone({ type: 'sine', f0: 90, f1: 30, dur: 0.5, gain: 0.35, pan: pan(x) });
      say(x, y - 30, 'БАМ!', '#ffe14a', { s: 3, life: 1.0, vy: -12 });
    } else if (e.t > MAL_DOWN + 0.35) {
      const k = clamp((e.t - MAL_DOWN - 0.35) / (MAL_END - MAL_DOWN - 0.35), 0, 1);
      e.ang = lerp(e.a1, e.a0, k * k);
    }
    return e.t < MAL_END;
  }
  function malletDraw(ctx) {
    const e = this, s = malletSpr;
    const hx = e.px + Math.cos(e.ang) * e.len, hy = e.py + Math.sin(e.ang) * e.len;
    const a = e.t > MAL_END - 0.3 ? clamp((MAL_END - e.t) / 0.3, 0, 1) : 1;
    ctx.globalAlpha = a;
    ctx.fillStyle = '#8a5a2c'; pline(ctx, e.px, e.py, hx, hy, 3);
    ctx.fillStyle = '#c08a50'; pline(ctx, e.px - 1, e.py, hx - 1, hy, 1);
    ctx.save();
    ctx.translate(Math.round(hx), Math.round(hy));
    ctx.rotate(e.ang - Math.PI / 2);
    ctx.drawImage(s.c, -Math.round(s.w / 2), -Math.round(s.h / 2));
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ---------- boxing glove on a spring ----------
  function glove(x, y) {
    const L = LL();
    const dir = x < L.playW / 2 ? 1 : -1;
    const bx = dir > 0 ? -6 : L.playW + 6;
    add({ k: 'pcGlove', w: 'glove', bx, x, y, dir, ext: 0, full: Math.abs(x - bx), phase: 0, t: 0, update: gloveUpdate, draw: gloveDraw });
    tone({ type: 'sine', f0: 180, f1: 620, dur: 0.22, gain: 0.1, pan: pan(x) });
  }
  function gloveUpdate(dt) {
    const e = this;
    e.t += dt;
    if (e.phase === 0) {
      e.ext = Math.min(e.full, e.ext + 1100 * dt);
      if (e.ext >= e.full) {
        e.phase = 1; e.t = 0;
        const x = e.x + e.dir * 3;
        W().carve(x, e.y, 6.5, { debris: 70, speed: 150, vx: e.dir * 170, scorch: 0.8, core: 4.5 });
        AC().blast(e.x - e.dir * 4, e.y, 18, 420, { soft: false });
        for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.x - e.x) < 12 && Math.abs(c.y - 4 - e.y) < 8) { c.state = 'fly'; c.vx = e.dir * 220; c.vy = -160; c.va = e.dir * 8; c.t = 0; }
        FX().ring(x, e.y, 16, 140, '#ffffff');
        FX().addShake(3);
        SFX().thud(x);
        noise({ type: 'lowpass', f0: 1200, f1: 200, dur: 0.12, gain: 0.25, pan: pan(x) });
        tone({ type: 'sine', f0: 620, f1: 240, dur: 0.3, gain: 0.1, delay: 0.05, pan: pan(x) });
        say(e.x, e.y - 16, 'БОИНГ!', '#ffffff', { s: 2, life: 0.7 });
      }
    } else if (e.phase === 1) { if (e.t > 0.18) { e.phase = 2; e.t = 0; } }
    else { e.ext -= 800 * dt; if (e.ext <= 0) return false; }
    return true;
  }
  function gloveDraw(ctx) {
    const e = this, y = Math.round(e.y);
    const gx = e.bx + e.dir * e.ext;
    // scissor spring
    ctx.fillStyle = '#9aa0a8';
    const seg = 6, n = Math.max(1, Math.floor((e.ext - 5) / seg));
    const step = (e.ext - 5) / n;
    for (let i = 0; i < n; i++) {
      const xa = e.bx + e.dir * i * step, xb = e.bx + e.dir * (i + 1) * step;
      pline(ctx, xa, y - 3, xb, y + 3); pline(ctx, xa, y + 3, xb, y - 3);
    }
    // glove
    const x = Math.round(gx), d = e.dir;
    ctx.fillStyle = '#5a0e0c'; ctx.fillRect(x - 4, y - 5, 9, 10);
    ctx.fillStyle = '#d42a24'; ctx.fillRect(x - 3, y - 4, 7, 8);
    ctx.fillStyle = '#ff6a5a'; ctx.fillRect(x + (d > 0 ? 1 : -3), y - 3, 2, 2);
    ctx.fillStyle = '#a81c18'; ctx.fillRect(x - 3, y + 1, 7, 1);
    ctx.fillStyle = '#f2efe6'; ctx.fillRect(x - d * 5 - (d > 0 ? 1 : 0), y - 4, 2, 8);
  }

  // =====================================================================
  // ВЗРЫВЫ
  // =====================================================================

  // ---------- controlled demolition: charges along one floor, the section above drops neatly ----------
  function demolition(x, y) {
    const L = LL(), w0 = W();
    const front = w0.frontSolidAt(x, y);
    if (y >= L.gy - 1 || !w0.solidAt(x, y)) {
      // nothing to bring down: a single charge
      add({ k: 'pcDemo', w: 'demolition', charges: [{ x, y: Math.min(y, L.H - 3), done: false }], xa: x, xb: x, y, t: 0, layer: null, seen: new Set(), update: demoUpdate, draw: demoDraw, drawE: demoDrawE });
      return;
    }
    const solid = front ? (xx, yy) => w0.frontSolidAt(xx, yy) : (xx, yy) => w0.solidAt(xx, yy) && !w0.frontSolidAt(xx, yy);
    // the storey floor under the click (rooms are 13 px tall, counted up from the ground line)
    let fy = L.gy - 1 - Math.floor((L.gy - 1 - y) / 13) * 13;
    if (!solid(x, fy)) fy = Math.round(y);
    let xa = Math.round(x), xb = Math.round(x), gap = 0;
    while (xa > 1 && gap <= 3 && x - xa < 90) { xa--; if (solid(xa, fy)) gap = 0; else gap++; }
    xa += gap; gap = 0;
    while (xb < L.W - 2 && gap <= 3 && xb - x < 90) { xb++; if (solid(xb, fy)) gap = 0; else gap++; }
    xb -= gap;
    const charges = [];
    for (let cx = xa + 3; cx <= xb - 2; cx += 9) charges.push({ x: cx, y: fy, done: false });
    if (!charges.length) charges.push({ x: Math.round(x), y: fy, done: false });
    add({ k: 'pcDemo', w: 'demolition', charges, xa, xb, y: fy, t: 0, layer: front ? 'front' : 'back', seen: new Set(), update: demoUpdate, draw: demoDraw, drawE: demoDrawE });
    tone({ type: 'square', f0: 880, dur: 0.06, gain: 0.04, pan: pan(x) });
  }
  const DEMO_FIRE = 2.4;
  function demoUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.t < DEMO_FIRE) {
      const n = Math.floor(e.t / 0.8);
      if (n !== e.beep) { e.beep = n; tone({ type: 'square', f0: 990, dur: 0.08, gain: 0.05, pan: pan(e.charges[0].x) }); say((e.xa + e.xb) / 2, e.y - 18, String(3 - n), '#ff4a3a', { s: 2, life: 0.6, vy: -6 }); }
      return true;
    }
    // charges fire in a quick ripple from the middle out
    const mid = (e.xa + e.xb) / 2, span = Math.max(1, (e.xb - e.xa) / 2);
    let all = true;
    for (const c of e.charges) {
      if (c.done) continue;
      if (e.t - DEMO_FIRE < 0.35 * Math.abs(c.x - mid) / span) { all = false; continue; }
      c.done = true;
      W().carve(c.x, c.y, 3.2, { debris: 10, speed: 90, scorch: 1.5, core: 2.5, layer: e.layer || undefined });
      for (let i = 0; i < 6; i++) FX().fire(c.x, c.y, rnd(-50, 50), rnd(-40, 20), rnd(0.15, 0.3), 1);
      FX().smoke(c.x, c.y, 'dark', 2.5);
      FX().light(c.x, c.y, 18, [255, 190, 110], 0.7, 0.2);
      SFX().boom(c.x, 3);
    }
    if (all && !e.cut) {
      e.cut = true; e.cutT = e.t;
      if (e.layer) {
        // cut the slab clean through so the section above loses its footing
        for (let dy = -2; dy <= 2; dy++) W().carveLine(e.xa - 1, e.y + dy, e.xb + 1, e.y + dy, 1.0, { debris: 1, speed: 30, scorch: 0.5, core: 99, layer: e.layer });
        FX().addShake(3);
        SFX().crumble((e.xa + e.xb) / 2, 600);
      }
    }
    // whatever breaks loose above the cut falls straight down instead of tumbling
    if (e.cut && e.layer && e.t - e.cutT < 0.6) {
      for (const c of W().chunks || []) {
        if (e.seen.has(c) || c.x < e.xa - 4 || c.x > e.xb + 4 || c.y > e.y) continue;
        e.seen.add(c); c.vx = 0; c.va = rnd(-0.03, 0.03); c.vy = Math.max(c.vy, 5);
      }
    }
    if (e.cut && e.t - e.cutT > 0.9 && !e.dust) {
      e.dust = true;
      for (let xx = e.xa; xx <= e.xb; xx += 4) FX().smoke(xx, L.gy - rnd(1, 5), 'dust', rnd(3, 5), rnd(-25, 25), rnd(-12, -2), rnd(3, 5));
    }
    return !e.cut || e.t - e.cutT < 1.6;
  }
  function demoDraw(ctx) {
    const e = this;
    for (const c of e.charges) {
      if (c.done) continue;
      const x = Math.round(c.x), y = Math.round(c.y);
      ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x - 1, y - 3, 3, 3);
      ctx.fillStyle = '#c84a2a'; ctx.fillRect(x - 1, y - 3, 3, 1);
    }
    if (e.charges.length > 1 && e.t < DEMO_FIRE) { ctx.fillStyle = '#d8c040'; ctx.fillRect(Math.round(e.charges[0].x), Math.round(e.y) - 1, Math.round(e.charges[e.charges.length - 1].x - e.charges[0].x), 1); }
  }
  function demoDrawE(ctx, t) {
    const e = this;
    if (e.t >= DEMO_FIRE) return;
    ctx.fillStyle = (t * 6 | 0) % 2 ? '#ff3a2a' : '#5a1010';
    for (const c of e.charges) ctx.fillRect(Math.round(c.x), Math.round(c.y) - 4, 1, 1);
  }

  // ---------- magnet bomb: pulls in debris, chunks and cars, then lets go with a bang ----------
  function magnetBomb(x, y) {
    const e = add({ k: 'pcMag', w: 'magnetbomb', t: 0, on: false, range: 95, pullT: 0, sndT: 0, update: magUpdate, draw: magDraw, drawE: magDrawE, field: magField, grab: magGrab });
    lobStart(e, x, y);
  }
  function magField(o, dt) {
    if (!this.on) return 0;
    const isCar = !!o.spr, isChunk = !!o.can, isDeb = o.t === 0 && o.c !== undefined;
    if (!isCar && !isChunk && !isDeb) return 0;
    const oy = isCar ? o.y - 4 : o.y;
    const dx = this.x - o.x, dy = this.y - 3 - oy, d = Math.hypot(dx, dy) + 0.01;
    if (d > this.range) return 0;
    const a = Math.min(1100, 40000 / (d * d + 120)) * (isCar ? 1.2 : 1);
    o.vx += dx / d * a * dt; o.vy += dy / d * a * dt - (isCar ? 400 : isChunk ? 320 : 380) * dt * 0.9;
    const damp = d < 12 ? 6 : 1.5;
    o.vx *= 1 - Math.min(0.9, dt * damp); o.vy *= 1 - Math.min(0.9, dt * damp);
    return 1;
  }
  function magGrab(s) { return this.on && !!s.spr && !s.boat && s.state === 'drive' && Math.hypot(s.x - this.x, s.y - 4 - this.y) < this.range * 0.75; }
  function magUpdate(dt) {
    const e = this;
    e.t += dt;
    if (lobStep(e, dt)) return true;
    if (!e.on && !e.boom) { e.on = true; e.onT = e.t; tone({ type: 'sine', f0: 300, f1: 900, dur: 0.4, gain: 0.06, pan: pan(e.x) }); }
    if (e.on) {
      const k = e.t - e.onT;
      // rip loose bits off nearby walls
      for (let i = 0; i < 4; i++) {
        const a = rnd(0, TAU), d = rnd(6, 26), px = e.x + Math.cos(a) * d, py = e.y + Math.sin(a) * d;
        if (W().solidAt(px, py) && Math.random() < 0.5) { const c = W().removePixel(px, py); if (c) FX().debris(px, py, -Math.cos(a) * 40, -Math.sin(a) * 40, c, null); }
      }
      e.sndT -= dt;
      if (e.sndT <= 0) { e.sndT = 0.12; tone({ type: 'square', f0: 70 + k * 30, dur: 0.11, gain: 0.03, pan: pan(e.x) }); }
      FX().light(e.x, e.y, 30, [255, 90, 90], 0.25 + 0.15 * Math.sin(e.t * 20), 0.05);
      if (k > 3.2) {
        e.on = false; e.boom = true;
        FX().explode(e.x, e.y - 2, 11, { fireMul: 0.5, shake: 6 });
        const R2 = 40 * 40;
        for (const p of FX().parts || []) {
          if (p.t !== 0) continue;
          const dx = p.x - e.x, dy = p.y - e.y, d2 = dx * dx + dy * dy;
          if (d2 > R2) continue;
          const d = Math.sqrt(d2) + 0.5; p.vx = dx / d * rnd(120, 260); p.vy = dy / d * rnd(120, 260) - 80;
        }
        for (const c of W().chunks || []) { const dx = c.x - e.x, dy = c.y - e.y, d = Math.hypot(dx, dy) + 0.5; if (d < 50) { c.vx = dx / d * 160; c.vy = dy / d * 160 - 100; } }
        return false;
      }
    }
    return true;
  }
  function magDraw(ctx) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y);
    // horseshoe magnet
    ctx.fillStyle = '#2a1414'; ctx.fillRect(x - 3, y - 6, 7, 6);
    ctx.fillStyle = '#d42a24'; ctx.fillRect(x - 2, y - 5, 2, 4); ctx.fillRect(x + 1, y - 5, 2, 4); ctx.fillRect(x - 2, y - 5, 5, 2);
    ctx.fillStyle = '#c9ced6'; ctx.fillRect(x - 2, y - 2, 2, 2); ctx.fillRect(x + 1, y - 2, 2, 2);
    ctx.fillStyle = '#2a1414'; ctx.fillRect(x, y - 3, 1, 3);
  }
  function magDrawE(ctx, t) {
    const e = this;
    if (!e.on) return;
    // field lines rippling inward
    for (let i = 0; i < 3; i++) {
      const r = 6 + ((1 - ((t * 1.4 + i / 3) % 1)) * 36);
      ctx.globalAlpha = 0.4 * (1 - r / 44);
      ring(ctx, e.x, e.y - 3, r, r * 0.8, i % 2 ? '#ff7a7a' : '#9fd0ff', 3);
    }
    ctx.globalAlpha = 1;
    if ((t * 10 | 0) % 2) { ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(e.x + rnd(-5, 5)), Math.round(e.y - 3 + rnd(-5, 5)), 1, 1); }
  }

  // ---------- shockwave grenade: no fire, just a wall of air that bursts windows ----------
  function shockwave(x, y) {
    const e = add({ k: 'pcShock', w: 'shockwave', t: 0, fuse: 0.45, boomed: false, bt: 0, update: shockUpdate, draw: shockDraw, drawE: shockDrawE });
    lobStart(e, x, y);
  }
  function shockBlast(e) {
    const L = LL(), x = e.x, y = e.y, R = 72, w0 = W();
    W().carve(x, y, 3.5, { debris: 12, speed: 120, scorch: 0.6 });
    // every window in range bursts
    const x0 = Math.max(0, Math.floor(x - R)), x1 = Math.min(L.W - 1, Math.ceil(x + R));
    const y0 = Math.max(0, Math.floor(y - R)), y1 = Math.min(L.gy - 1, Math.ceil(y + R));
    let shards = 0;
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      const d2 = (xx - x) ** 2 + (yy - y) ** 2;
      if (d2 > R * R) continue;
      const c = w0.pixel ? w0.pixel(xx, yy) : 0;
      if (!c || !isGlass(c)) continue;
      if (Math.random() > 1.15 - Math.sqrt(d2) / R) continue;
      w0.removePixel(xx, yy);
      if (shards < 500 && Math.random() < 0.6) { shards++; const d = Math.sqrt(d2) + 1; FX().debris(xx, yy, (xx - x) / d * rnd(60, 160), (yy - y) / d * rnd(40, 120) - 40, c, Math.random() < 0.5 ? null : rnd(L.gy + 2, L.gy + 40)); }
    }
    if (shards) SFX().glass(x);
    AC().blast(x, y, 86, 340);
    for (const p of AC().props || []) if (p.k === 'umbrella' && Math.abs(p.x - x) < 60) p.burned = true;
    for (let i = 0; i < 26; i++) { const a = rnd(0, TAU); FX().smoke(x + Math.cos(a) * rnd(4, 14), Math.max(y, L.gy + 2) + Math.sin(a) * 3, 'dust', rnd(2, 3.5), Math.cos(a) * rnd(40, 90), rnd(-14, -2), rnd(1, 2)); }
    FX().ring(x, y, 110, 320, '#eef6ff');
    FX().ring(x, y, 70, 200, '#bcd8ff');
    FX().flash(0.12, '#eef6ff');
    FX().addShake(6);
    tone({ type: 'sine', f0: 70, f1: 25, dur: 0.6, gain: 0.4, pan: pan(x) });
    noise({ type: 'lowpass', f0: 1800, f1: 100, dur: 0.5, gain: 0.3, pan: pan(x) });
  }
  function shockUpdate(dt) {
    const e = this;
    e.t += dt;
    if (lobStep(e, dt)) return true;
    if (!e.boomed) { e.fuse -= dt; if (e.fuse <= 0) { e.boomed = true; shockBlast(e); } return true; }
    e.bt += dt;
    return e.bt < 0.45;
  }
  function shockDraw(ctx, t) {
    const e = this;
    if (e.boomed) return;
    const x = Math.round(e.x), y = Math.round(e.y);
    ctx.fillStyle = '#1e2a3a'; ctx.fillRect(x - 1, y - 3, 3, 4);
    ctx.fillStyle = '#6fa8e8'; ctx.fillRect(x - 1, y - 2, 3, 1);
    ctx.fillStyle = '#c9ced6'; ctx.fillRect(x, y - 4, 1, 1);
    if (!e.flying && (t * 10 | 0) % 2) { ctx.fillStyle = '#9fd0ff'; ctx.fillRect(x, y - 1, 1, 1); }
  }
  function shockDrawE(ctx) {
    const e = this;
    if (!e.boomed) return;
    const k = e.bt / 0.45, r = 8 + k * 90;
    ctx.globalAlpha = 0.5 * (1 - k); ring(ctx, e.x, e.y, r, r * 0.75, '#ffffff');
    ctx.globalAlpha = 0.3 * (1 - k); ring(ctx, e.x, e.y, r - 4, (r - 4) * 0.75, '#9fd0ff', 2);
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // ТЯЖЁЛОЕ
  // =====================================================================

  // ---------- catapult: rolls in and lobs three boulders ----------
  function catapult(x, y) {
    const L = LL();
    const side = x < L.playW / 2 ? 1 : -1;
    const cx = side > 0 ? L.playW - 34 : 34;
    add({ k: 'pcCata', w: 'catapult', x: cx, y: L.gy + 15, tx: x, ty: y, side, t: 0, shots: 0, arm: 0, stones: [], update: cataUpdate, draw: cataDraw });
    noise({ type: 'lowpass', f0: 300, f1: 200, dur: 0.6, gain: 0.08 });
  }
  function cataUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    const cycle = 1.1, k = e.t - 0.5;
    if (k > 0 && e.shots < 3) {
      const ph = k - e.shots * cycle;
      e.arm = ph < 0.15 ? -ph / 0.15 * 0.3 : ph < 0.3 ? lerp(-0.3, 1.6, (ph - 0.15) / 0.15) : Math.max(0, 1.6 - (ph - 0.3) * 2.2);
      if (ph >= 0.3 && !e['f' + e.shots]) {
        e['f' + e.shots] = true;
        const sx = e.x + e.side * -8, sy = e.y - 16;
        const tx = e.tx + rnd(-10, 10) * e.shots, ty = e.ty + rnd(-6, 6) * e.shots;
        const tt = 1.1;
        e.stones.push({ x: sx, y: sy, vx: (tx - sx) / tt, vy: (ty - sy) / tt - 0.5 * G * tt, tx, ty, t: 0, tt, ang: 0, done: false });
        tone({ type: 'sawtooth', f0: 140, f1: 60, dur: 0.2, gain: 0.06, pan: pan(e.x) });
        noise({ type: 'bandpass', f0: 600, f1: 200, q: 1, dur: 0.25, gain: 0.08, pan: pan(e.x) });
      }
      if (ph >= cycle) e.shots++;
    } else e.arm = Math.max(0, e.arm - dt * 2);
    for (const s of e.stones) {
      if (s.done) continue;
      s.t += dt; s.vy += G * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.ang += dt * 9;
      if (s.t >= s.tt) {
        s.done = true; s.x = s.tx; s.y = s.ty;
        const n = W().carve(s.x, s.y, 7, { debris: 90, speed: 110, vx: s.vx * 0.3, scorch: 0.6, core: 5 });
        if (s.y >= L.gy - 2) W().crater(s.x, Math.max(s.y, L.gy + 2), 6);
        for (let i = 0; i < 16; i++) FX().debris(s.x, s.y - 1, rnd(-90, 90), rnd(-150, -40), GU.hex32(pick(['#7d7a72', '#9a968c', '#5f5c56'])), s.y >= L.gy ? clamp(s.y + rnd(-4, 6), L.gy + 1, L.H - 2) : null);
        for (let i = 0; i < 8; i++) FX().smoke(s.x, s.y, 'dust', rnd(2.5, 4));
        AC().blast(s.x, s.y, 22, 240);
        FX().addShake(n > 0 ? 3.5 : 2);
        SFX().thud(s.x); SFX().crumble(s.x, 200 + n);
      }
    }
    if (e.shots >= 3 && e.stones.every(s => s.done)) { e.fade = (e.fade || 0) + dt; return e.fade < 0.6; }
    return true;
  }
  function cataDraw(ctx) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y), s = e.side;
    const roll = clamp(e.t / 0.5, 0, 1);
    const ox = Math.round((1 - roll) * s * 40);
    ctx.globalAlpha = e.fade ? Math.max(0, 1 - e.fade / 0.6) : 1;
    const X = v => x + ox + v * s;
    // frame
    ctx.fillStyle = '#5a3a1c';
    for (let i = -10; i <= 10; i++) ctx.fillRect(X(i), y - 4, 1, 2);
    pline(ctx, X(-6), y - 4, X(-2), y - 13); pline(ctx, X(2), y - 4, X(-2), y - 13);
    ctx.fillStyle = '#9a6a35'; ctx.fillRect(Math.min(X(-10), X(10)), y - 5, 21, 1);
    // throwing arm (pivot at the top of the frame)
    const a = -Math.PI / 2 - e.arm * s * 0.9 + s * 0.9;
    const px = X(-2), py = y - 12;
    const ax = px + Math.cos(a) * -14 * s, ay = py + Math.sin(a) * 14;
    ctx.fillStyle = '#7a5028'; pline(ctx, px, py, ax, ay, 2);
    ctx.fillStyle = '#3e2a1e'; ctx.fillRect(Math.round(ax) - 2, Math.round(ay) - 1, 4, 2);
    // wheels
    for (const wx of [-7, 7]) { ell(ctx, X(wx), y - 1, 3, 3, '#2a1c10'); ctx.fillStyle = '#9a6a35'; ctx.fillRect(X(wx), y - 1, 1, 1); }
    ctx.globalAlpha = 1;
    for (const st of e.stones) {
      if (st.done) continue;
      const sx = Math.round(st.x), sy = Math.round(st.y);
      ell(ctx, sx, sy, 3, 3, '#5f5c56');
      ctx.fillStyle = '#9a968c'; ctx.fillRect(sx - 1 + Math.round(Math.cos(st.ang)), sy - 1 + Math.round(Math.sin(st.ang)), 1, 1);
      ctx.fillStyle = '#3e3c38'; ctx.fillRect(sx + Math.round(Math.cos(st.ang + 2) * 1.5), sy + Math.round(Math.sin(st.ang + 2) * 1.5), 1, 1);
    }
  }

  // ---------- pile driver: hammers a steel pile into the ground, the whole block shakes ----------
  function pileDriver(x, y) {
    const L = LL();
    const gx = clamp(x, 10, L.playW - 10);
    const base = y >= L.gy ? clamp(y, L.gy + 3, L.H - 6) : L.gy + 4;
    add({ k: 'pcPile', w: 'piledriver', x: gx, base, t: 0, hits: 0, ram: 0, depth: 0, update: pileUpdate, draw: pileDraw });
    noise({ type: 'lowpass', f0: 300, f1: 150, dur: 0.8, gain: 0.08 });
  }
  function pileUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    const k = e.t - 0.6;
    if (k > 0 && e.hits < 6) {
      const ph = k - e.hits * 0.55;
      e.ram = ph < 0.4 ? ph / 0.4 : Math.max(0, 1 - (ph - 0.4) / 0.08);
      if (ph >= 0.48 && !e['h' + e.hits]) {
        e['h' + e.hits] = true;
        e.depth += 2;
        FX().addShake(3.5);
        SFX().thud(e.x);
        tone({ type: 'sine', f0: 80, f1: 35, dur: 0.35, gain: 0.3, pan: pan(e.x) });
        noise({ type: 'bandpass', f0: 2400, f1: 1200, q: 3, dur: 0.12, gain: 0.08, pan: pan(e.x) });
        W().crater(e.x, e.base, 3 + e.hits);
        for (let i = 0; i < 10; i++) FX().smoke(e.x + rnd(-6, 6), e.base - 1, 'dust', rnd(2, 3), rnd(-40, 40), rnd(-14, -4));
        AC().blast(e.x, e.base, 30, 110, { soft: true });
        // the shock travels into the nearest building: cracks and falling bits
        const b = L.b, w0 = W();
        for (let i = 0; i < 26; i++) {
          let cx = clamp(e.x + rnd(-60, 60), b.bx0, b.bx1), cy = L.gy - 1 - rnd(0, 40) * Math.random();
          let a = -Math.PI / 2 + rnd(-0.9, 0.9);
          for (let s = 0; s < rnd(3, 9); s++) {
            if (w0.solidAt(cx, cy)) { const c = w0.removePixel(cx, cy); if (c && Math.random() < 0.3) FX().debris(cx, cy, rnd(-15, 15), rnd(-10, 0), c, null); w0.scorchPixel(cx + 1, cy, 0.8); }
            cx += Math.cos(a); cy += Math.sin(a); a += rnd(-0.5, 0.5);
          }
        }
        if (e.hits >= 2) W().carve(clamp(e.x + rnd(-40, 40), b.bx0, b.bx1), L.gy - rnd(4, 30), rnd(2, 3.5), { debris: 14, speed: 40 });
      }
      if (ph >= 0.55) e.hits++;
    }
    return e.t < 0.6 + 6 * 0.55 + 0.6;
  }
  function pileDraw(ctx) {
    const e = this, x = Math.round(e.x), base = Math.round(e.base);
    const end = 0.6 + 6 * 0.55 + 0.6;
    const a = clamp(Math.min(e.t / 0.4, (end - e.t) / 0.5), 0, 1);
    ctx.globalAlpha = a;
    const top = base - 58;
    // mast
    ctx.fillStyle = '#c8a028'; ctx.fillRect(x - 6, top, 2, 58); ctx.fillRect(x + 5, top, 2, 58);
    ctx.fillStyle = '#7a6018'; for (let yy = top + 2; yy < base; yy += 5) { ctx.fillRect(x - 4, yy, 9, 1); }
    ctx.fillStyle = '#2a2d33'; ctx.fillRect(x - 8, base - 3, 17, 3);
    // the pile
    const pileTop = base - 14 + e.depth;
    ctx.fillStyle = '#6d737c'; ctx.fillRect(x - 1, pileTop, 3, base - pileTop);
    ctx.fillStyle = '#a9b0bb'; ctx.fillRect(x - 1, pileTop, 1, base - pileTop);
    // the ram block
    const ry = Math.round(lerp(pileTop - 7, top + 4, e.ram));
    ctx.fillStyle = '#1e2026'; ctx.fillRect(x - 4, ry, 9, 7);
    ctx.fillStyle = '#e8b923'; ctx.fillRect(x - 3, ry + 1, 7, 2);
    ctx.fillStyle = '#9aa0a8'; ctx.fillRect(x, top, 1, ry - top);
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // СТИХИИ
  // =====================================================================

  // ---------- termites: a swarm that eats the facade ----------
  const SAWDUST = GU.hex32('#c8b08a');
  function termites(x, y) {
    const w0 = W();
    // the colony sticks to what was clicked: the facade, or a tower of the city behind it
    const front = w0.frontSolidAt(x, y) || !w0.solidAt(x, y);
    const e = add({ k: 'pcTerm', w: 'termites', x, y, t: 0, life: 11, front, bugs: [], sndT: 0, update: termUpdate, draw: termDraw });
    for (let i = 0; i < 56; i++) e.bugs.push({ x: x + rnd(-5, 5), y: y + rnd(-5, 5), vy: 0, eat: rnd(0, 0.3), dir: rnd(0, TAU), fall: false, ground: false });
    noise({ type: 'highpass', f0: 3000, f1: 6000, dur: 0.4, gain: 0.04, pan: pan(x) });
  }
  function termUpdate(dt) {
    const e = this, L = LL(), w0 = W(), wdt = dt * ts();
    const S = e.front ? (x, y) => w0.frontSolidAt(x, y) : (x, y) => w0.solidAt(x, y) && !w0.frontSolidAt(x, y);
    e.t += wdt;
    let ate = 0;
    for (const b of e.bugs) {
      if (b.gone) continue;
      if (b.ground) {
        // on the ground: wander back toward the nest and climb the first wall
        if (Math.random() < wdt * 2) b.dir = Math.random() < 0.65 ? (e.x > b.x ? 0 : Math.PI) : (Math.random() < 0.5 ? 0 : Math.PI);
        b.x = clamp(b.x + Math.cos(b.dir) * 12 * wdt, 1, L.playW - 1);
        b.y += ((L.gy + 2) - b.y) * Math.min(1, wdt * 2);
        if (S(b.x, L.gy - 1)) { b.ground = false; b.y = L.gy - 1; }
        continue;
      }
      const near = S(b.x, b.y) || S(b.x + 1, b.y) || S(b.x - 1, b.y) || S(b.x, b.y + 1) || S(b.x, b.y - 1);
      if (!near) {
        b.vy = Math.min(b.vy + G * wdt, 200); b.y += b.vy * wdt;
        if (b.y >= L.gy + 1) { b.y = L.gy + 2; b.vy = 0; b.ground = true; b.dir = Math.random() < 0.5 ? 0 : Math.PI; }
        else if (w0.solidAt(b.x, b.y + 1) || w0.heapAt(b.x, b.y + 1)) b.vy = 0;
        continue;
      }
      b.vy = 0;
      // crawl: prefer steps that land on (or next to) something to chew; stay near the nest
      b.dir += rnd(-1, 1) * wdt * 7;
      const hx = e.x - b.x, hy = e.y - b.y;
      if (hx * hx + hy * hy > 44 * 44) b.dir = Math.atan2(hy, hx) + rnd(-0.6, 0.6);
      let moved = false;
      for (let k = 0; k < 4 && !moved; k++) {
        const a = b.dir + (k === 0 ? 0 : rnd(-2.2, 2.2));
        const nx = b.x + Math.cos(a) * 16 * wdt, ny = b.y + Math.sin(a) * 16 * wdt;
        if (S(nx, ny) || S(nx + Math.cos(a), ny + Math.sin(a))) { b.x = clamp(nx, 1, L.W - 2); b.y = clamp(ny, 1, L.gy - 1); b.dir = a; moved = true; }
      }
      b.eat -= wdt;
      if (b.eat <= 0 && e.t < e.life - 1) {
        b.eat = rnd(0.14, 0.32);
        const ex = b.x + Math.cos(b.dir), ey = b.y + Math.sin(b.dir);
        const c = (S(ex, ey) && w0.removePixel(ex, ey)) || (S(b.x, b.y) && w0.removePixel(b.x, b.y));
        if (c) { ate++; if (Math.random() < 0.25) FX().debris(ex, ey, rnd(-8, 8), rnd(-6, 2), Math.random() < 0.5 ? SAWDUST : c, null); }
      }
    }
    e.sndT -= dt;
    if (ate && e.sndT <= 0) { e.sndT = 0.07; noise({ type: 'highpass', f0: 3500, f1: 2500, dur: 0.03, gain: 0.03 + Math.min(0.04, ate * 0.004), pan: pan(e.x) }); }
    if (e.t > e.life) for (const b of e.bugs) if (!b.gone && Math.random() < dt * 3) b.gone = true;
    return e.t < e.life + 1.5 && e.bugs.some(b => !b.gone);
  }
  function termDraw(ctx, t) {
    const e = this;
    for (const b of e.bugs) {
      if (b.gone) continue;
      const x = Math.round(b.x), y = Math.round(b.y);
      ctx.fillStyle = '#2a1a0e'; ctx.fillRect(x, y, 1, 1);
      ctx.fillStyle = '#d8b878'; ctx.fillRect(x + Math.round(Math.cos(b.dir)), y + Math.round(Math.sin(b.dir)), 1, 1);
    }
  }

  // ---------- sandstorm: a wall of sand rolls across the screen ----------
  const SAND = ['#d8b880', '#c9a66b', '#e6c995', '#b8945a'];
  const SAND32 = SAND.map(GU.hex32);
  function sandstorm(x) {
    const L = LL();
    const dir = x < L.playW / 2 ? 1 : -1;
    const e = add({ k: 'pcSand', w: 'sandstorm', dir, t: 0, life: 10, front: dir > 0 ? -30 : L.playW + 30, grains: [], acc: 0, chewT: 0, loop: 'wind', update: sandUpdate, drawE: sandDraw });
    guard(e, () => { const p = post(); if (p.tint === '#e0b070') { p.tint = null; p.tintA = 0; } });
    noise({ type: 'lowpass', f0: 300, f1: 1200, dur: 2.5, gain: 0.14, a: 2 });
  }
  function sandUpdate(dt) {
    const e = this, L = LL(), p = post();
    e.t += dt;
    const inten = clamp(Math.min(e.t / 2, (e.life - e.t) / 2), 0, 1);
    p.tint = '#e0b070'; p.tintA = 0.42 * inten;
    e.front += e.dir * 150 * dt;
    const behind = x => (e.dir > 0 ? x < e.front : x > e.front);
    // grains
    e.acc += dt * 420 * inten;
    while (e.acc >= 1 && e.grains.length < 520) {
      e.acc -= 1;
      const sx = e.dir > 0 ? rnd(-20, Math.min(L.playW, e.front)) : rnd(Math.max(0, e.front), L.playW + 20);
      e.grains.push({ x: sx, y: rnd(0, L.H), vx: e.dir * rnd(180, 300), vy: rnd(-15, 25), c: pick(SAND), life: rnd(0.6, 1.6) });
    }
    for (let i = e.grains.length - 1; i >= 0; i--) {
      const g = e.grains[i];
      g.life -= dt; g.x += g.vx * dt; g.y += g.vy * dt;
      if (g.life <= 0 || g.x < -30 || g.x > L.W + 30) { e.grains[i] = e.grains[e.grains.length - 1]; e.grains.pop(); }
    }
    if (inten > 0.3) {
      const w0 = W();
      // sandblast: the windward edges of walls wear away and sand settles at their foot
      for (let i = 0; i < 40; i++) {
        const x = rnd(0, L.playW), y = rnd(L.b.top - 40, L.gy - 1);
        if (!behind(x) || !w0.solidAt(x, y) || w0.solidAt(x - e.dir, y)) continue;
        if (Math.random() < 0.25) { const c = w0.removePixel(x, y); if (c) FX().debris(x, y, e.dir * rnd(30, 80), rnd(-20, 10), c, null); }
        else w0.tintPixel(x, y, pick(SAND), 0.25);
      }
      e.chewT -= dt;
      if (e.chewT <= 0) {
        e.chewT = 0.05;
        const x = rnd(0, L.playW);
        if (behind(x)) {
          w0.heapAdd(x, pick(SAND32));
          w0.decalDot(x + rnd(-3, 3), rnd(L.gy + 1, L.H - 2), pick(SAND));
        }
        for (const s of AC().students) if (behind(s.x) && (s.state === 'walk' || s.state === 'idle' || s.state === 'phone')) AC().flee(s, s.x - e.dir * 30);
        for (const c of AC().cars) if (behind(c.x) && c.state === 'drive') c.cur *= 0.9;
        const fs = FX().fires; if (fs && fs.length && Math.random() < 0.3) fs.splice((Math.random() * fs.length) | 0, 1);
      }
      if (Math.random() < dt * 6) FX().smoke(e.dir > 0 ? rnd(0, Math.min(L.playW, e.front)) : rnd(Math.max(0, e.front), L.playW), rnd(L.gy - 40, L.gy + 20), 'dust', rnd(4, 7), e.dir * rnd(60, 120), rnd(-10, 5), rnd(1.5, 3));
    }
    if (e.t >= e.life) { finish(e); return false; }
    return true;
  }
  function sandDraw(ctx) {
    const e = this, L = LL();
    for (const g of e.grains) { ctx.fillStyle = g.c; ctx.fillRect(Math.round(g.x), Math.round(g.y), Math.abs(g.vx) > 240 ? 2 : 1, 1); }
    // the rolling front
    const inten = clamp(Math.min(e.t / 2, (e.life - e.t) / 2), 0, 1);
    if (e.front > -40 && e.front < L.playW + 40) {
      // a billowing wall: thick haze behind a lumpy, darker leading edge
      for (let y = 0; y < L.H; y += 3) {
        const wob = Math.sin(y * 0.13 + e.t * 3) * 6 + Math.sin(y * 0.31 - e.t * 5) * 3;
        const edge = Math.round(e.front + e.dir * wob);
        const thick = 0.45 + 0.55 * y / L.H;   // denser near the ground
        const band = (w, col, a) => { ctx.globalAlpha = a * inten * thick; ctx.fillStyle = col; ctx.fillRect(e.dir > 0 ? edge - w : edge, y, w, 3); };
        band(170, '#d8b880', 0.12);
        band(70, '#d0ad74', 0.14);
        band(28, '#c9a66b', 0.18);
        band(8 + Math.round(Math.abs(wob)), '#b8945a', 0.24);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---------- geyser: the ground cracks and a column of water and steam throws everything up ----------
  function geyser(x, y) {
    const L = LL();
    const by = y >= L.gy ? clamp(y, L.gy + 3, L.H - 4) : L.gy + 6;
    add({ k: 'pcGeyser', w: 'geyser', x, by, t: 0, h: 0, drops: [], acc: 0, hitT: 0, loop: null, update: geyUpdate, draw: geyDraw });
    tone({ type: 'sine', f0: 40, f1: 60, dur: 0.9, gain: 0.25, a: 0.7, pan: pan(x) });
  }
  const GEY_ON = 0.9, GEY_OFF = 4.2, GEY_END = 6;
  function geyUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    if (e.t < GEY_ON) {
      FX().shake = Math.max(FX().shake, 1.2);
      if (Math.random() < dt * 20) FX().smoke(e.x + rnd(-5, 5), e.by, 'steam', rnd(1.5, 2.5), rnd(-6, 6), rnd(-20, -8));
      if (Math.random() < dt * 30) W().decalDot(e.x + rnd(-8, 8), e.by + rnd(-1.5, 1.5), '#2e2924');
      return true;
    }
    if (!e.burst) {
      e.burst = true; e.loop = 'rain';
      W().crater(e.x, e.by, 5);
      noise({ type: 'lowpass', f0: 1200, f1: 3000, dur: 3.2, gain: 0.2, a: 0.1 });
      SFX().thud(e.x);
      if (heapTop(e.x) < L.gy) W().carveHeap(e.x, L.gy - 4, 7);
    }
    const on = e.t < GEY_OFF;
    const target = on ? Math.min(150, e.by - 10) * (0.85 + 0.15 * Math.sin(e.t * 9)) : 0;
    e.h += (target - e.h) * Math.min(1, dt * (on ? 5 : 2.5));
    if (!on && e.loop && e.h < 10) e.loop = null;
    const top = e.by - e.h;
    if (e.h > 4) {
      e.acc += dt * 160 * (e.h / 150);
      while (e.acc >= 1 && e.drops.length < 360) {
        e.acc -= 1;
        e.drops.push({ x: e.x + rnd(-3, 3), y: top + rnd(0, 8), vx: rnd(-70, 70), vy: rnd(-70, 10), f: e.by + rnd(-6, 12) });
      }
      if (Math.random() < dt * 14) FX().smoke(e.x + rnd(-4, 4), top + rnd(0, 10), 'steam', rnd(2, 4), rnd(-12, 12), rnd(-18, -4), rnd(1.5, 3));
      e.hitT -= dt;
      if (e.hitT <= 0) {
        e.hitT = 0.15;
        for (const s of AC().students) if (touchable(s) && s.state !== 'fly' && Math.abs(s.x - e.x) < 8) AC().launch(s, rnd(-40, 40), -rnd(260, 340), rnd(-10, 10));
        for (const c of AC().cars) if (c.state === 'drive' && !c.boat && Math.abs(c.x - e.x) < 10) { c.state = 'fly'; c.vx = rnd(-30, 30); c.vy = -rnd(230, 290); c.va = rnd(-5, 5); c.t = 0; }
        const fs = FX().fires; if (fs) for (let i = fs.length - 1; i >= 0; i--) if (Math.abs(fs[i].x - e.x) < 30) fs.splice(i, 1);
      }
    }
    for (let i = e.drops.length - 1; i >= 0; i--) {
      const d = e.drops[i];
      d.vy += G * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.vy > 0 && d.y >= d.f) {
        if (Math.random() < 0.12) W().decalDot(d.x, d.f, '#4a5a66');
        e.drops[i] = e.drops[e.drops.length - 1]; e.drops.pop();
      }
    }
    return e.t < GEY_END || e.drops.length > 0;
  }
  function geyDraw(ctx, t) {
    const e = this;
    if (e.h > 1) {
      const top = e.by - e.h;
      for (let y = Math.round(top); y < e.by; y++) {
        const k = (y - top) / Math.max(1, e.h);
        const w = 2 + k * 3 + Math.sin(y * 0.6 + t * 30) * 1;
        ctx.fillStyle = (y + (t * 40 | 0)) % 4 === 0 ? '#ffffff' : '#bfe6f4';
        ctx.fillRect(Math.round(e.x - w), y, Math.round(w * 2) + 1, 1);
        ctx.fillStyle = '#7fc3dc'; ctx.fillRect(Math.round(e.x - w), y, 1, 1);
      }
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 8; i++) { const a = t * 6 + i * 0.8; ctx.fillRect(Math.round(e.x + Math.cos(a) * (5 + i % 3)), Math.round(top + Math.sin(a) * 2), 2, 1); }
    }
    ctx.fillStyle = '#d8f2fa';
    for (const d of e.drops) ctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 1);
  }

  // =====================================================================
  // SCI-FI
  // =====================================================================

  // ---------- tesla tower: built on the spot, zaps everything around for a while ----------
  function tesla(x, y) {
    const L = LL();
    const by = y >= L.gy ? clamp(y, L.gy + 2, L.H - 4) : surfaceBelow(x, y);
    const e = add({ k: 'pcTesla', w: 'tesla', x, by, t: 0, zapT: 0.1, bolts: [], loop: null, update: teslaUpdate, draw: teslaDraw, drawE: teslaDrawE });
    SFX().thud(x);
    tone({ type: 'sawtooth', f0: 60, f1: 240, dur: 1.0, gain: 0.05, a: 0.8, pan: pan(x) });
    return e;
  }
  const TS_BUILD = 0.6, TS_ON = 1.1, TS_OFF = 7.5, TS_END = 8.1;
  function teslaPick(e) {
    const L = LL(), tx = e.x, ty = e.by - 28;
    const r = Math.random();
    if (r < 0.28) { const s = nearestStudent(tx, ty + 20, 90, st => touchable(st) && st.state !== 'fly'); if (s) return { x: s.x, y: s.y - 6, s }; }
    if (r < 0.45) { const c = nearestCar(tx, ty + 30, 100, cc => cc.state === 'drive'); if (c) return { x: c.x, y: c.y - 5, c }; }
    for (let k = 0; k < 10; k++) {
      const a = rnd(0, TAU), d = rnd(14, 80), px = tx + Math.cos(a) * d, py = ty + Math.sin(a) * d * 0.9;
      if (py < L.gy && W().solidAt(px, py)) return { x: px, y: py, wall: true };
    }
    const gx = tx + rnd(-60, 60);
    return { x: gx, y: Math.max(L.gy + 2, e.by + rnd(-4, 8)), ground: true };
  }
  function teslaUpdate(dt) {
    const e = this, L = LL();
    e.t += dt;
    const top = e.by - 28;
    if (e.t >= TS_ON && e.t < TS_OFF) {
      e.loop = 'fizz';
      e.zapT -= dt;
      if (e.zapT <= 0) {
        e.zapT = rnd(0.1, 0.24);
        const tg = teslaPick(e);
        e.bolts.push({ pts: U.boltPath(e.x, top, tg.x, tg.y, 7, 4), t: 0 });
        if (tg.wall) W().carve(tg.x, tg.y, 2.2, { debris: 8, speed: 60, scorch: 1.6, core: 1.2 });
        else if (tg.ground) W().scorchFloor(tg.x, tg.y, 1.5);
        if (tg.s) AC().touch(tg.x, tg.y + 6, 3, 'zap');
        if (tg.c) { tg.c.cur = 0; tg.c.frozen = 0.8; }
        for (let i = 0; i < 5; i++) FX().spark(tg.x, tg.y, rnd(-80, 80), rnd(-100, 10), rnd(0.1, 0.3), '#cfe2ff');
        if (ok('tesla', 70)) SFX().zap(tg.x);
      }
      FX().light(e.x, top, 46, [170, 200, 255], 0.45 + 0.25 * Math.random(), 0.06);
    } else e.loop = null;
    if (e.t >= TS_OFF && !e.popped) {
      e.popped = true;
      FX().explode(e.x, top + 2, 6, { fire: false, shake: 3 });
      for (let i = 0; i < 30; i++) FX().debris(e.x + rnd(-2, 2), top + rnd(0, 26), rnd(-80, 80), rnd(-150, -40), GU.hex32(pick(['#6d737c', '#a9b0bb', '#b87333'])), e.by >= L.gy ? clamp(e.by + rnd(-3, 6), L.gy + 1, L.H - 2) : null);
    }
    for (let i = e.bolts.length - 1; i >= 0; i--) { e.bolts[i].t += dt; if (e.bolts[i].t > 0.12) e.bolts.splice(i, 1); }
    return e.t < TS_END;
  }
  function teslaDraw(ctx) {
    const e = this;
    if (e.popped) return;
    const x = Math.round(e.x), by = Math.round(e.by);
    const h = Math.round(28 * clamp(e.t / TS_BUILD, 0, 1));
    if (h < 1) return;
    const top = by - h;
    // lattice mast
    ctx.fillStyle = '#4a4e56';
    for (let y = top; y < by; y++) { const k = (y - top) / 28, w = Math.round(1 + k * 3); ctx.fillRect(x - w, y, 1, 1); ctx.fillRect(x + w, y, 1, 1); if ((y - top) % 3 === 0) ctx.fillRect(x - w, y, w * 2 + 1, 1); }
    ctx.fillStyle = '#2a2d33'; ctx.fillRect(x - 5, by - 1, 11, 2);
    if (h >= 28) {
      // copper coil and the sphere on top
      ctx.fillStyle = '#b87333'; for (let i = 0; i < 4; i++) ctx.fillRect(x - 2, top + 3 + i * 2, 5, 1);
      ell(ctx, x, top - 1, 3.5, 3, '#a9b0bb');
      ctx.fillStyle = '#e8ecf2'; ctx.fillRect(x - 2, top - 3, 2, 1);
    }
  }
  function teslaDrawE(ctx, t) {
    const e = this;
    for (const b of e.bolts) bolt(ctx, b.pts, '#ffffff', '#8fb0ff');
    if (e.t >= TS_ON - 0.4 && !e.popped) {
      const top = e.by - 29, pulse = (Math.sin(t * 30) + 1) / 2;
      ctx.globalAlpha = 0.5 + 0.5 * pulse; ctx.fillStyle = '#cfe2ff';
      ctx.fillRect(Math.round(e.x) - 1, Math.round(top) - 1, 3, 2);
      ctx.globalAlpha = 1;
    }
  }

  // ---------- vacuum cannon: hold to suck up debris (and people, who are dropped again) ----------
  let vac = null;
  function vacStart(x, y) {
    if (!vac || !alive(vac)) vac = add({ k: 'pcVac', w: 'vacuum', x, y, t: 0, on: true, off: 0, store: [], suckT: 0, field: vacField, grab: vacGrab, update: vacUpdate, drawE: vacDrawE, draw: vacDraw });
    vac.on = true; vac.off = 0; vac.x = x; vac.y = y;
    const o = U.origin(); vac.nx = Math.min(o.x - 6, LL().playW - 10); vac.ny = o.y - 6;
    tone({ type: 'sawtooth', f0: 80, f1: 160, dur: 0.3, gain: 0.05 });
  }
  function vacTick(x, y) { if (!vac || !alive(vac)) vacStart(x, y); vac.x = x; vac.y = y; vac.on = true; vac.off = 0; vac.__age = 0; }
  function vacStop() {
    const e = vac;
    if (!e || !e.on) return;
    e.on = false;
    // let go: the bag empties back out of the mouth in a burst
    const n = Math.min(e.store.length, 400);
    for (let i = 0; i < n; i++) {
      const a = rnd(-Math.PI, 0), sp = rnd(60, 220);
      FX().debris(e.x + rnd(-2, 2), e.y + rnd(-2, 2), Math.cos(a) * sp, Math.sin(a) * sp, e.store[i], null);
    }
    if (n) { SFX().pop(e.x); noise({ type: 'bandpass', f0: 600, f1: 2000, q: 1, dur: 0.3, gain: 0.12, pan: pan(e.x) }); FX().addShake(Math.min(3, n / 80)); }
    e.store.length = 0;
  }
  function vacField(o, dt) {
    if (!this.on) return 0;
    const isActor = !!o.sheet && !o.spr;
    const ax = this.x, ay = this.y;
    if (isActor || o.spr) {
      // people and cars only swirl around the nozzle mouth (the cursor); they drop when you let go
      const oy = o.spr ? o.y - 4 : o.y - 5;
      const dx = ax - o.x, dy = ay - 6 - oy, d = Math.hypot(dx, dy) + 0.01;
      if (d > 40) return 0;
      o.vx += (dx / d * 500 - dy / d * 160) * dt; o.vy += (dy / d * 500 + dx / d * 160) * dt - 420 * dt;
      o.vx *= 1 - Math.min(0.9, dt * 4); o.vy *= 1 - Math.min(0.9, dt * 4);
      return 1;
    }
    if (o.grid && o.cols) {
      // falling pieces of building are swallowed at the mouth, not dragged down the hose
      // through the walls (a dragged chunk would grind through everything on the way)
      const dx = ax - o.x, dy = ay - o.y, d = Math.hypot(dx, dy) + 0.01, rad = Math.max(o.w, o.h) / 2;
      if (d > 30 + rad) return 0;
      if (d < 8 + rad) { for (let i = 0; i < o.cols.length && this.store.length < 600; i += 3) this.store.push(o.cols[i]); for (let i = 0; i < 6; i++) FX().smoke(o.x + rnd(-rad, rad), o.y + rnd(-rad, rad), 'dust', 2); return 2; }
      o.vx += dx / d * 420 * dt; o.vy += (dy / d * 420 - 380) * dt;
      o.vx *= 1 - Math.min(0.9, dt * 3); o.vy *= 1 - Math.min(0.9, dt * 3);
      return 1;
    }
    // loose debris and dust are drawn into the mouth and go down the hose
    const dx = ax - o.x, dy = ay - o.y, d = Math.hypot(dx, dy) + 0.01;
    if (d > 34) return 0;
    if (d < 4) { if (o.c !== undefined && this.store.length < 600) this.store.push(o.c); return 2; }
    const pull = 520 + (34 - d) * 30;
    o.vx += (dx / d * pull - dy / d * 120) * dt; o.vy += (dy / d * pull + dx / d * 120) * dt - 300 * dt;
    o.vx *= 1 - Math.min(0.9, dt * 3); o.vy *= 1 - Math.min(0.9, dt * 3);
    return 1;
  }
  function vacGrab(s) {
    if (!this.on) return false;
    if (s.spr) return s.state === 'drive' && !s.boat && Math.hypot(s.x - this.x, s.y - 4 - this.y) < 16;
    return standing(s) && Math.hypot(s.x - this.x, s.y - 5 - this.y) < 14;
  }
  function vacUpdate(dt) {
    const e = this;
    e.t += dt;
    if (!e.on) { e.off += dt; return e.off < 0.3; }
    e.suckT -= dt;
    if (e.suckT <= 0) {
      e.suckT = 0.03;
      const w0 = W();
      for (let i = 0; i < 6; i++) {
        const a = rnd(0, TAU), d = rnd(0, 7), px = e.x + Math.cos(a) * d, py = e.y + Math.sin(a) * d;
        if (!w0.solidAt(px, py)) continue;
        const exposed = !w0.solidAt(px + 1, py) || !w0.solidAt(px - 1, py) || !w0.solidAt(px, py + 1) || !w0.solidAt(px, py - 1);
        if (!exposed || Math.random() < 0.4) continue;
        const c = w0.removePixel(px, py);
        if (c) FX().debris(px, py, (e.x - px) * 6, (e.y - py) * 6, c, null);
      }
      if (heapTop(e.x) <= e.y + 6 && heapTop(e.x) < LL().gy) w0.carveHeap(e.x, e.y, 4);
      if (Math.random() < 0.3) { const a = rnd(0, TAU); FX().smoke(e.x + Math.cos(a) * 12, e.y + Math.sin(a) * 12, 'dust', 1.5, -Math.cos(a) * 30, -Math.sin(a) * 30, 0.4); }
    }
    return true;
  }
  function hosePt(e, k) {
    const mx = (e.nx + e.x) / 2, my = Math.max(e.ny, e.y) + 26;   // the hose sags between machine and mouth
    const u = 1 - k;
    return [u * u * e.nx + 2 * u * k * mx + k * k * e.x, u * u * e.ny + 2 * u * k * my + k * k * e.y];
  }
  function vacDraw(ctx, t) {
    const e = this;
    const a = e.on ? 1 : Math.max(0, 1 - e.off / 0.3);
    if (a <= 0.02) return;
    ctx.globalAlpha = a;
    // the machine in the corner
    const nx = Math.round(e.nx), ny = Math.round(e.ny);
    ctx.fillStyle = '#2a2d33'; ctx.fillRect(nx - 7, ny - 6, 14, 9);
    ctx.fillStyle = '#d42a24'; ctx.fillRect(nx - 6, ny - 5, 12, 2);
    ctx.fillStyle = '#9aa2ad'; ctx.fillRect(nx - 5, ny + 3, 3, 2); ctx.fillRect(nx + 2, ny + 3, 3, 2);
    // the hose, with a ripple running along it while it sucks
    const n = Math.max(12, Math.round(Math.hypot(e.x - e.nx, e.y - e.ny) / 2));
    for (let i = 0; i <= n; i++) {
      const k = i / n, [px, py] = hosePt(e, k);
      const bulge = e.on && Math.abs(((t * 1.6) % 1) - (1 - k)) < 0.04 ? 1 : 0;
      ctx.fillStyle = '#3a3f47'; ctx.fillRect(Math.round(px) - 1 - bulge, Math.round(py) - 1 - bulge, 3 + 2 * bulge, 3 + 2 * bulge);
      if (i % 3 === 0) { ctx.fillStyle = '#6c7480'; ctx.fillRect(Math.round(px), Math.round(py) - 1, 1, 1); }
    }
    // the mouth: a funnel facing away from the hose
    const [qx, qy] = hosePt(e, 0.9);
    const ang = Math.atan2(e.y - qy, e.x - qx), ux = Math.cos(ang), uy = Math.sin(ang);
    for (let k = -1; k <= 4; k++) {
      const half = k < 1 ? 1.5 : 1.5 + (k - 1) * 1.1;
      for (let s = -Math.ceil(half); s <= Math.ceil(half); s++) {
        ctx.fillStyle = Math.abs(s) >= Math.ceil(half) - 0.5 ? '#d42a24' : (k === 4 ? '#111216' : '#2a2d33');
        ctx.fillRect(Math.round(e.x - ux * (4 - k) - uy * s), Math.round(e.y - uy * (4 - k) + ux * s), 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }
  function vacDrawE(ctx, t) {
    const e = this;
    if (!e.on) return;
    // air rushing into the mouth from all around
    for (let i = 0; i < 22; i++) {
      const k = (t * 2.4 + i / 22) % 1, a = i * 2.39996 + t * 0.7, r = 30 * (1 - k) + 3;
      ctx.globalAlpha = 0.25 + 0.55 * k; ctx.fillStyle = i % 3 ? '#e8f2ff' : '#9fd0ff';
      ctx.fillRect(Math.round(e.x + Math.cos(a) * r), Math.round(e.y + Math.sin(a) * r), r > 14 ? 2 : 1, 1);
    }
    ctx.globalAlpha = 0.45;
    const rr = 10 + 6 * (1 - ((t * 3) % 1));
    ring(ctx, e.x, e.y, rr, rr, '#e8f2ff', 1);
    ctx.globalAlpha = 1;
  }

  // ---------- laser grid: dices a block of wall into falling cubes ----------
  function laserGrid(x, y) {
    const L = LL();
    const gw = 72, gh = 54, step = 9;
    const x0 = Math.round(clamp(x - gw / 2, 2, L.playW - gw - 2)), y0 = Math.round(clamp(y - gh / 2, 2, L.gy - 2 - gh));
    add({ k: 'pcGrid', w: 'lasergrid', x0, y0, gw, gh, step, t: 0, cutH: false, cutV: false, update: gridUpdate, drawE: gridDraw });
    tone({ type: 'sine', f0: 220, f1: 440, dur: 0.8, gain: 0.04, a: 0.6, pan: pan(x) });
    tone({ type: 'square', f0: 110, dur: 0.8, gain: 0.015, a: 0.6, pan: pan(x) });
  }
  function gridCut(e, horiz) {
    const w0 = W(), L = LL();
    let n = 0;
    if (horiz) {
      for (let yy = e.y0; yy <= e.y0 + e.gh; yy += e.step) for (let xx = e.x0; xx <= e.x0 + e.gw; xx++) { const c = w0.removePixel(xx, yy); if (c) { n++; if (Math.random() < 0.05) FX().spark(xx, yy, rnd(-40, 40), rnd(-40, 10), rnd(0.1, 0.3), '#ff6a6a'); } }
    } else {
      for (let xx = e.x0; xx <= e.x0 + e.gw; xx += e.step) for (let yy = e.y0; yy <= Math.min(L.gy - 1, e.y0 + e.gh); yy++) { const c = w0.removePixel(xx, yy); if (c) { n++; if (Math.random() < 0.05) FX().spark(xx, yy, rnd(-40, 40), rnd(-40, 10), rnd(0.1, 0.3), '#ff6a6a'); } }
    }
    noise({ type: 'highpass', f0: 5000, f1: 2000, dur: 0.15, gain: 0.1, pan: pan(e.x0 + e.gw / 2) });
    tone({ type: 'sawtooth', f0: 1800, f1: 600, dur: 0.12, gain: 0.04, pan: pan(e.x0 + e.gw / 2) });
    for (const s of AC().students) if (s.x > e.x0 && s.x < e.x0 + e.gw && s.y - 5 > e.y0 && s.y - 11 < e.y0 + e.gh) AC().touch(s.x, s.y - 5, 2, 'burn');
    return n;
  }
  function gridUpdate(dt) {
    const e = this;
    e.t += dt;
    if (e.t > 0.9 && !e.cutH) { e.cutH = true; if (gridCut(e, true)) SFX().crumble(e.x0 + e.gw / 2, 150); }
    if (e.t > 1.15 && !e.cutV) { e.cutV = true; if (gridCut(e, false)) { SFX().crumble(e.x0 + e.gw / 2, 400); FX().addShake(2); } }
    return e.t < 1.9;
  }
  function gridDraw(ctx, t) {
    const e = this;
    const app = clamp(e.t / 0.6, 0, 1), fade = clamp((1.9 - e.t) / 0.5, 0, 1);
    const flick = e.t < 0.6 ? (Math.random() < 0.7 ? 1 : 0.3) : 1;
    const cut = (e.t > 0.9 && e.t < 0.98) || (e.t > 1.15 && e.t < 1.23);
    ctx.globalAlpha = (cut ? 1 : 0.55) * app * fade * flick;
    ctx.fillStyle = cut ? '#ffffff' : '#ff3a3a';
    for (let yy = e.y0; yy <= e.y0 + e.gh; yy += e.step) ctx.fillRect(e.x0, yy, Math.round(e.gw * app) + 1, 1);
    for (let xx = e.x0; xx <= e.x0 + e.gw; xx += e.step) ctx.fillRect(xx, e.y0, 1, Math.round(e.gh * app) + 1);
    ctx.globalAlpha = app * fade;
    ctx.fillStyle = '#2a2d33';
    ctx.fillRect(e.x0 - 3, e.y0 - 3, 4, 4); ctx.fillRect(e.x0 + e.gw, e.y0 - 3, 4, 4); ctx.fillRect(e.x0 - 3, e.y0 + e.gh, 4, 4); ctx.fillRect(e.x0 + e.gw, e.y0 + e.gh, 4, 4);
    ctx.fillStyle = (t * 8 | 0) % 2 ? '#ff3a3a' : '#ffb0b0';
    ctx.fillRect(e.x0 - 2, e.y0 - 2, 2, 2); ctx.fillRect(e.x0 + e.gw + 1, e.y0 - 2, 2, 2); ctx.fillRect(e.x0 - 2, e.y0 + e.gh + 1, 2, 2); ctx.fillRect(e.x0 + e.gw + 1, e.y0 + e.gh + 1, 2, 2);
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // ПРИКОЛЫ
  // =====================================================================

  // ---------- balloons: lift a car, a person or a piece of wall, then let it down ----------
  const BAL = ['#e0302a', '#ffd23f', '#4caf50', '#2f86c8', '#ff6fae', '#b07aff', '#ff8a1c'];
  function balloons(x, y) {
    const L = LL();
    const car = nearestCar(x, y, 14, c => (c.state === 'drive' || c.state === 'wreck') && !c.boat);
    const st = car ? null : nearestStudent(x, y, 12, s => standing(s) || s.state === 'down');
    const e = add({ k: 'pcBal', w: 'balloons', t: 0, obj: null, kind: 'none', bal: [], phase: 0, vy: 0, update: balUpdate, draw: balDraw });
    const n = car ? 5 : 3;
    for (let i = 0; i < n; i++) e.bal.push({ col: pick(BAL), dx: (i - (n - 1) / 2) * 4 + rnd(-1, 1), dy: -rnd(14, 20), ph: rnd(0, 6), popped: false });
    if (car) { e.obj = car; e.kind = 'car'; car.state = 'carried'; car.ang = 0; car.y = car.y; e.ox = car.x; e.oy = car.y - car.spr.h; }
    else if (st) { e.obj = st; e.kind = 'student'; st.state = 'carried'; st.ang = 0; st.alpha = 1; st.bubble = 2; st.bubbleCh = '!'; e.ox = st.x; e.oy = st.y - 11; }
    else if (y < L.gy && hard(x, y)) {
      const c = grabClump(x - 7, y - 6, x + 7, y + 6);
      if (c) { e.obj = c; e.kind = 'clump'; e.ox = c.x; e.oy = c.y - c.h / 2; SFX().crumble(x, c.n); }
    }
    if (!e.obj) { e.ox = x; e.oy = y; }
    e.ty = rnd(28, 60);
    guard(e, () => balRelease(e, true));
    tone({ type: 'sine', f0: 300, f1: 700, dur: 0.3, gain: 0.05, pan: pan(x) });
    noise({ type: 'highpass', f0: 2000, f1: 4000, dur: 0.4, gain: 0.04, pan: pan(x) });
  }
  // put whatever hangs under the balloons back into the world
  function balRelease(e, fall) {
    const o = e.obj, L = LL();
    if (!o) return;
    e.obj = null;
    if (e.kind === 'car' && o.state === 'carried') {
      if (fall) { o.state = 'fly'; o.vx = rnd(-20, 20); o.vy = 0; o.va = rnd(-2, 2); o.t = 0; } else fixCar(o);
    } else if (e.kind === 'student' && o.state === 'carried') {
      if (fall) AC().launch(o, rnd(-20, 20), 0, rnd(-6, 6)); else { o.y = o.ly; o.state = 'walk'; o.goal = 'pass'; o.ang = 0; }
    } else if (e.kind === 'clump') { o.vx = rnd(-20, 20); o.vy = 0; o.va = rnd(-3, 3); if (fall) { o.y = Math.min(o.y, L.gy - 1); shatterClump(o); } }
  }
  function balUpdate(dt) {
    const e = this, L = LL(), o = e.obj;
    e.t += dt;
    const live = e.bal.filter(b => !b.popped).length;
    if (e.phase === 0) {
      // rise and drift
      const sway = Math.sin(e.t * 1.3) * 10;
      const rate = e.kind === 'none' ? 60 : 22;
      e.oy = Math.max(e.ty, e.oy - rate * dt);
      e.ox += (sway * 0.6) * dt + (e.kind === 'none' ? 8 * dt : 0);
      if (e.kind === 'none' && e.oy <= e.ty + 1) e.oy -= 30 * dt;
      if (e.t > 5.5 && e.kind !== 'none') e.phase = 1;
      if (e.kind === 'none' && e.t > 6) return false;
    } else if (e.phase === 1) {
      // balloons pop one by one; the last one floats the load gently down
      e.popT = (e.popT || 0) - dt;
      if (e.popT <= 0 && live > 1) {
        e.popT = 0.5;
        const b = e.bal.find(bb => !bb.popped); b.popped = true;
        SFX().pop(e.ox + b.dx);
        for (let i = 0; i < 10; i++) FX().spark(e.ox + b.dx, e.oy + b.dy - 6, rnd(-60, 60), rnd(-60, 20), rnd(0.2, 0.4), b.col);
        e.vy = 0;
      }
      if (live <= 1) e.phase = 2;
    } else {
      e.vy = Math.min(e.vy + 30 * dt, 26);
      e.oy += e.vy * dt;
      const ground = e.kind === 'car' ? laneY(o) - o.spr.h : e.kind === 'student' ? o.ly - 11 : L.gy - (o ? o.h : 0);
      if (e.kind === 'clump') {
        if (e.oy + o.h >= heapTop(e.ox) - 1 || e.oy + o.h >= L.gy - 1) { balRelease(e, true); finish(e); return false; }
      } else if (e.oy >= ground) {
        const b = e.bal.find(bb => !bb.popped); if (b) { b.popped = true; SFX().pop(e.ox); }
        balRelease(e, false); finish(e); return false;
      }
    }
    // the load follows the bunch
    if (o) {
      if (e.kind === 'car') {
        if (o.state !== 'carried' || AC().cars.indexOf(o) < 0) { e.obj = null; e.kind = 'none'; }
        else { o.x = clamp(e.ox, 6, L.W - 6); o.y = e.oy + o.spr.h; o.ang = Math.sin(e.t * 1.6) * 0.12; }
      } else if (e.kind === 'student') {
        if (o.state !== 'carried' || AC().students.indexOf(o) < 0) { e.obj = null; e.kind = 'none'; }
        else { o.x = clamp(e.ox, 4, L.playW - 4); o.y = e.oy + 11; o.anim += dt; }
      } else if (e.kind === 'clump') { o.x = e.ox; o.y = e.oy + o.h / 2; o.ang = Math.sin(e.t * 1.4) * 0.15; }
    }
    return e.t < 30;
  }
  function balDraw(ctx, t) {
    const e = this, o = e.obj;
    if (e.kind === 'clump' && o) drawClump(ctx, o);
    const ax = e.ox, ay = e.oy;
    for (const b of e.bal) {
      if (b.popped) continue;
      const bx = ax + b.dx + Math.sin(t * 2 + b.ph) * 1.2, by = ay + b.dy + Math.cos(t * 1.7 + b.ph) * 0.8;
      ctx.fillStyle = '#e8e8e8'; pline(ctx, ax, ay, bx, by + 3);
      ell(ctx, bx, by, 2.6, 3.2, b.col);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(bx) - 1, Math.round(by) - 2, 1, 1);
      ctx.fillStyle = b.col; ctx.fillRect(Math.round(bx), Math.round(by) + 3, 1, 1);
    }
  }

  // ---------- super ball: a giant bouncy ball that never wants to stop ----------
  // The ball lives in front of the building: thrown at the facade it smashes a dent, drops
  // to the plaza, bounces off it at another spot of the facade, and so on, until it pops.
  function sbAim(e, tx, ty, tt) {
    e.tx = tx; e.ty = ty; e.tt = tt; e.st = 0; e.mode = 'fly';
    e.vx = (tx - e.x) / tt; e.vy = (ty - e.y) / tt - 0.5 * G * tt;
  }
  function superball(x, y) {
    const L = LL(), o = U.origin();
    const x0 = Math.min(o.x - 6, L.playW - 11), y0 = o.y - 12;
    const floor = y >= L.gy ? clamp(y, L.gy + 6, L.H - 6) : L.gy + 12;
    const e = add({ k: 'pcBall', w: 'superball', x: x0, y: y0, vx: 0, vy: 0, r: 5, floor, t: 0, life: 7, ang: 0, hitT: 0, hits: 0, update: sbUpdate, draw: sbDraw });
    sbAim(e, x, y, clamp(Math.hypot(x - x0, y - y0) / 320, 0.35, 1.1));
    tone({ type: 'sine', f0: 300, f1: 900, dur: 0.15, gain: 0.06, pan: pan(x) });
  }
  function sbSolid(x, y) { return y < LL().gy && hard(x, y); }
  function sbBounce(e, x, y, big) {
    const sp = Math.hypot(e.vx, e.vy);
    if (big) {
      W().carve(x, y, 5.5, { debris: 30, speed: 80 + sp * 0.2, scorch: 0.3, core: 3.5 });
      FX().addShake(Math.min(3, 1 + sp / 250));
      FX().ring(x, y, 10, 60, '#ffffff');
    }
    if (ok('sb', 50)) tone({ type: 'sine', f0: 140 + sp * 0.8, f1: 420 + sp * 1.4, dur: 0.12, gain: Math.min(0.12, 0.03 + sp / 4000), pan: pan(x) });
  }
  // a new spot on the building to bounce at (or a high arc if there is nothing left to hit)
  function sbNext(e) {
    const L = LL();
    for (let k = 0; k < 12; k++) {
      const tx = clamp(e.x + rnd(-110, 110), 12, L.playW - 12), ty = rnd(Math.max(10, (L.b ? L.b.top : 60) - 10), L.gy - 12);
      if (sbSolid(tx, ty)) return sbAim(e, tx, ty, rnd(0.5, 0.75));
    }
    sbAim(e, clamp(e.x + rnd(-80, 80), 12, L.playW - 12), rnd(60, 120), rnd(0.5, 0.7));
  }
  function sbUpdate(dt) {
    const e = this, L = LL(), r = e.r;
    e.t += dt; e.st += dt;
    e.vy += G * dt; e.x += e.vx * dt; e.y += e.vy * dt;
    e.ang += e.vx * dt / r;
    if (e.mode === 'fly' && e.st >= e.tt) {
      if (sbSolid(e.tx, e.ty)) {
        e.x = e.tx; e.y = e.ty;
        sbBounce(e, e.x, e.y, true);
        e.hits++;
        e.mode = 'drop'; e.vx = -e.vx * 0.25 + rnd(-30, 30); e.vy = -rnd(40, 90);
      } else e.mode = 'drop';
    }
    if (e.mode === 'drop' && e.vy > 0 && e.y >= e.floor - r) {
      e.y = e.floor - r;
      sbBounce(e, e.x, e.floor, false);
      FX().smoke(e.x, e.floor, 'dust', 2);
      if (e.t < e.life - 0.8) sbNext(e); else { e.vy = -160; e.vx *= 0.5; }
    }
    if (e.x < 4 + r || e.x > L.playW - 4 - r) { e.x = clamp(e.x, 4 + r, L.playW - 4 - r); e.vx = -e.vx; }
    e.hitT -= dt;
    if (e.hitT <= 0) {
      e.hitT = 0.1;
      if (e.y > L.gy - 14) AC().blast(e.x, e.y, 10, 180, { soft: true, noPanic: true });
      for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.x - e.x) < 8 && Math.abs(c.y - 4 - e.y) < 8) { c.state = 'fly'; c.vx = e.vx * 0.5; c.vy = -150; c.va = rnd(-6, 6); c.t = 0; }
    }
    if (e.t >= e.life) {
      SFX().pop(e.x);
      for (let i = 0; i < 30; i++) { const a = rnd(0, TAU), s = rnd(40, 140); FX().spark(e.x, e.y, Math.cos(a) * s, Math.sin(a) * s - 30, rnd(0.3, 0.7), pick(BAL)); }
      FX().ring(e.x, e.y, 16, 100, '#ffffff');
      say(e.x, e.y - 12, 'ПУФ!', '#ffffff', { s: 2, life: 0.7 });
      return false;
    }
    return true;
  }
  function sbDraw(ctx) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y), r = e.r;
    ell(ctx, x, y, r + 0.5, r + 0.5, '#2a1430');
    const cols = ['#e0302a', '#ffd23f', '#4caf50', '#2f86c8'];
    for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
      if (xx * xx + yy * yy > r * r - 1) continue;
      const a = Math.atan2(yy, xx) + e.ang;
      ctx.fillStyle = cols[((a / TAU * 4 % 4) + 4 | 0) % 4];
      ctx.fillRect(x + xx, y + yy, 1, 1);
    }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 2, y - 3, 2, 1); ctx.fillRect(x - 3, y - 2, 1, 1);
  }

  // =====================================================================
  // registration (menu order inside each category = order here)
  // =====================================================================
  const reg = def => { try { Wp.register(def); } catch (err) { console.error('pack C: ' + def.id, err); } };

  reg({
    id: 'harpoon', cat: 'gun', ru: 'ГАРПУН', en: 'HARPOON GUN', cd: 0.9, max: 2, fire: harpoon,
    icon: ['.........sl.', '........slls', '.......lls..', '......ggl...', '.....gg.....', '....gg......', '...gg.......', '..ww........', '.w..w.......', 'w....w..w...', '.......w.w..', '......w...w.'],
  });
  reg({
    id: 'ricochet', cat: 'gun', ru: 'РИКОШЕТ-ЛАЗЕР', en: 'RICOCHET LASER', cd: 0.6, fire: ricochet,
    icon: ['l.........wl', 'l........a.l', 'l.......a..l', 'l......a...l', 'l.....a....l', 'lw...a.....l', 'l.a.a......l', 'l..w.......l', 'l.a.a......l', 'la...a.....l', 'l.....a....l', 'llllllllllll'],
    iconPal: { a: '#ff5a8a' },
  });

  reg({
    id: 'skyhammer', cat: 'melee', ru: 'МОЛОТ С НЕБА', en: 'SKY MALLET', cd: 2, max: 1, fire: skyHammer,
    icon: ['....kbnk....', '....kbnk....', '....kbnk....', '....kbbk....', '.kkkkbbkkkk.', 'kbbbbbbbbbbk', 'krrrrrrrrrrk', 'kbbbbbbbbbbk', 'knnnnnnnnnnk', '.kkkkkkkkkk.', 'y.y......y.y', '.y.y....y.y.'],
  });
  reg({
    id: 'glove', cat: 'melee', ru: 'БОКС-ПРУЖИНА', en: 'SPRING GLOVE', cd: 0.5, max: 2, fire: glove,
    icon: ['', '......kkkk..', '.....krrrrk.', '....krwrrrrk', '....krrrrrrk', 'l.l.krrrrrrk', '.l.lkrrrrrrk', 'l.l.kwwrrrrk', '.l.lkwwrrrk.', '....kkkkkk..'],
  });

  reg({
    id: 'demolition', cat: 'boom', ru: 'ПОДРЫВ ЭТАЖА', en: 'DEMOLITION', cd: 1.5, max: 2, fire: demolition,
    icon: ['kkkkkkkkkkkk', 'ksCsCssCsCsk', 'kssssssssssk', 'ksCsCssCsCsk', 'kssssssssssk', 'kkkkkkkkkkkk', 'rRrRrRrRrRr.', '............', '.y...y...y..', '.y...y...y..', 'yyy.yyy.yyy.', '.y...y...y..'],
  });
  reg({
    id: 'magnetbomb', cat: 'boom', ru: 'МАГНИТНАЯ БОМБА', en: 'MAGNET BOMB', cd: 1.2, max: 2, fire: magnetBomb,
    icon: ['..kkkkkkkk..', '.krrrrrrrrk.', 'krrrkkkkrrrk', 'krrk....krrk', 'krrk....krrk', 'krrk....krrk', 'kssk....kssk', 'kssk....kssk', 'kkkk....kkkk', '............', '.c.c....c.c.', 'c.c......c.c'],
  });
  reg({
    id: 'shockwave', cat: 'boom', ru: 'УДАРНАЯ ВОЛНА', en: 'SHOCKWAVE GRENADE', cd: 0.7, fire: shockwave,
    icon: ['..cc....cc..', '.c...kk...c.', 'c...kllk...c', 'c..kCCCCk..c', 'c..kCcCCk..c', 'c..kCCCCk..c', 'c..kCCCCk..c', '.c..kkkk..c.', '..cc....cc..', '............', '.w.w.ww.w.w.', 'w.w.w..w.w.w'],
  });

  reg({
    id: 'catapult', cat: 'heavy', ru: 'КАТАПУЛЬТА', en: 'CATAPULT', cd: 2.5, max: 1, fire: catapult,
    icon: ['.........kk.', '........kggk', '.......kn.k.', '......kn....', '.....kn.....', '....kn......', '.knkn.......', '.bbbbbbbbbb.', '.bnbbbbbbnb.', '.kk......kk.', 'kvvk....kvvk', '.kk......kk.'],
  });
  reg({
    id: 'piledriver', cat: 'heavy', ru: 'СВАЕБОЙ', en: 'PILE DRIVER', cd: 2, max: 1, fire: pileDriver,
    icon: ['.yk....ky...', '.yk....ky...', '.ykkkkkky...', '.yk.ll.ky...', '.ykkkkkky...', '.ykyyyyky...', '.ykkkkkky...', '.yk.gg.ky...', '.yk.gg.ky...', '.yk.gg.ky...', 'mmmmggmmmmmm', 'vvvvggvvvvvv'],
  });

  reg({
    id: 'termites', cat: 'nature', ru: 'ТЕРМИТЫ', en: 'TERMITES', cd: 1, max: 3, fire: termites,
    icon: ['...k....k...', '....k..k....', '....nnnn....', '..k.nnnn.k..', '...kbssbk...', '..k.bssb.k..', '...kbssbk...', '..k.bssb.k..', '....bssb....', '....bssb....', '.....bb.....', '............'],
  });
  reg({
    id: 'sandstorm', cat: 'nature', ru: 'ПЕСЧАНАЯ БУРЯ', en: 'SANDSTORM', cd: 3, max: 1, fire: sandstorm,
    icon: ['............', '..aaaa......', '.a....a.....', '.....a..aaa.', 'aaaaa..a...a', '.........a..', '.aaaaaaaa...', 'a........a..', '..aaaaa...a.', '.......aaa..', 'aaaa........', 'dddddddddddd'],
    iconPal: { a: '#e6c995', d: '#b8945a' },
  });
  reg({
    id: 'geyser', cat: 'nature', ru: 'ГЕЙЗЕР', en: 'GEYSER', cd: 1.5, max: 3, fire: geyser,
    icon: ['...c.w..c...', '..c.wcw.w.c.', '....cwwc....', '.....wc.....', '.....cw.....', '.....wc.....', '....cwwc....', '....wccw....', '...cwccwc...', 'mmmmkwwkmmmm', 'vvvkvkkvkvvv', 'vvvvvvvvvvvv'],
  });

  reg({
    id: 'tesla', cat: 'scifi', ru: 'ТЕСЛА-БАШНЯ', en: 'TESLA TOWER', cd: 1.5, max: 2, fire: tesla,
    icon: ['y....ll....y', '.y..lsll..y.', '..y.llll.y..', '.....oo.....', '....koook...', '.....oo.....', '....kook....', '....k..k....', '...k.kk.k...', '...k....k...', '..k.kkkk.k..', '.kkkkkkkkkk.'],
  });
  reg({
    id: 'vacuum', cat: 'scifi', ru: 'ВАКУУМНАЯ ПУШКА', en: 'VACUUM CANNON', tick: vacTick, start: vacStart, stop: vacStop, loop: 'wind',
    icon: ['.l..........', '..l.l.......', '.l...l......', '...l..kkk...', '......krrk..', '.....kgggk..', '....kgggk...', '...kgggk....', '..kgggk.....', '.kgggk......', 'kgggk.......', 'kkkk........'],
  });
  reg({
    id: 'lasergrid', cat: 'scifi', ru: 'ЛАЗЕРНАЯ СЕТКА', en: 'LASER GRID', cd: 2, max: 1, fire: laserGrid,
    icon: ['k..........k', '.rrrrrrrrrr.', '.r..r..r..r.', '.r..r..r..r.', '.rrrrrrrrrr.', '.r..r..r..r.', '.r..r..r..r.', '.rrrrrrrrrr.', '.r..r..r..r.', '.r..r..r..r.', '.rrrrrrrrrr.', 'k..........k'],
  });

  reg({
    id: 'balloons', cat: 'fun', ru: 'ВОЗДУШНЫЕ ШАРЫ', en: 'BALLOONS', cd: 0.6, max: 4, fire: balloons,
    icon: ['..rr....yy..', '.rwrr..ywyy.', '.rrrr..yyyy.', '.rrrr..yyyy.', '..rr.GG.yy..', '...rGwGG.y..', '...rGGGG.y..', '....GGGGy...', '....wGGy....', '.....w.y....', '......wy....', '......kk....'],
  });
  reg({
    id: 'superball', cat: 'fun', ru: 'ПОПРЫГУНЧИК', en: 'SUPER BALL', cd: 0.6, max: 3, fire: superball,
    icon: ['....kkkk....', '..kkrrrrkk..', '.kwwrrrryyk.', '.kwrrrryyyk.', 'kCrrrrryyyyk', 'kCCCrryyyyyk', 'kCCCCCGGyyyk', 'kCCCCCGGGGGk', '.kCCCCGGGGk.', '.kCCCGGGGGk.', '..kkCGGGkk..', '....kkkk....'],
  });

  // the stands
  reg({
    id: 'starplatinum', cat: 'anime', ru: 'СТАР ПЛАТИНУМ', en: 'STAR PLATINUM', cd: 2.6, max: 1, fire: starPlatinum,
    icon: ['..kkkkkkkk..', '.kkkkkkkkkk.', 'kkyyyyyyyykk', 'kkppppppppkk', 'kkpwkppwkpkk', 'kkppppppppk.', 'kkkppPPppk..', 'kk.kppppk...', 'k...kkkk....', '.rrrrrrrrrr.', 'rrRrrrrrrRrr', '.r.......r..'],
  });
  reg({
    id: 'killerqueen', cat: 'anime', ru: 'КИЛЛЕР КВИН', en: 'KILLER QUEEN', cd: 0.25, fire: killerQueen,
    icon: ['.k........k.', 'kak......kak', 'kaak....kaak', 'kaaakkkkaaak', 'kaaaaaaaaaak', 'kacckaakccak', 'kaaaaaaaaaak', 'kadaaaaaadak', '.kaaaaaaaak.', '..kaawwaak..', '...kwkkwk...', '....kkkk....'],
    iconPal: { a: '#e8a2cc', d: '#be78a6' },
  });
  reg({
    id: 'bitesdust', cat: 'anime', ru: 'БАЙТС ЗА ДАСТ', en: 'BITES THE DUST', cd: 8, max: 1, fire: bitesDust,
    icon: ['...PPPPPP...', '..PssssssP..', '.PsssPssssP.', 'PssssPsssssP', 'PssssPsssssP', 'PssssPPPPssP', 'PssssssssssP', 'PssssssssssP', '.PssssssssP.', 'p.PssssssP..', 'pp.PPPPPP...', 'ppp.........'],
  });
  reg({
    id: 'kingcrimson', cat: 'anime', ru: 'КИНГ КРИМСОН', en: 'KING CRIMSON', cd: 5, max: 1, fire: kingCrimson,
    icon: ['..kkkkkkkk..', '.krrrrrrrrk.', 'krrrGGGGrrrk', 'krrrGkkGrrrk', 'krrrrGGrrrrk', 'krwwrrrrwwrk', 'krrrrrrrrrrk', 'kRrrrrrrrrRk', '.kRrrkkrrRk.', '..kRrrrrRk..', '...kkkkkk...', '............'],
  });
  reg({
    id: 'madeinheaven', cat: 'anime', ru: 'МЕЙД ИН ХЕВЕН', en: 'MADE IN HEAVEN', cd: 9, max: 1, fire: madeInHeaven,
    icon: ['.....kkkkk..', '....kwwwwwk.', 'c..kwwwkwwwk', '...kwwwkwwwk', 'cc.kwwwkkkwk', '...kwwwwwwwk', 'c..kwwwwwwwk', '....kwwwwwk.', '.....kkkkk..', '............', '.cc.cc.cc...', '..cc.cc.cc..'],
  });
  reg({
    id: 'crazydiamond', cat: 'anime', ru: 'КРЕЙЗИ ДАЙМОНД', en: 'CRAZY DIAMOND', tick: cdTick, start: cdStart, stop: cdStop,
    icon: ['.kkk...kkk..', 'kaaak.kaaak.', 'kawaakaaaak.', 'kaaaaaaaaak.', 'kaaaaaaaaak.', '.kaaaaaaak..', '..kaaaaak...', '...kaaak..c.', '....kak..ccc', '.....k..ccwc', '.........cc.', '............'],
    iconPal: { a: '#ff8ac8' },
  });
  reg({
    id: 'thehand', cat: 'anime', ru: 'ЗЕ ХЭНД', en: 'THE HAND', cd: 1.2, max: 1, fire: theHand,
    icon: ['..k.k.k.....', '.khkhkhk....', '.khkhkhkk...', '.khkhkhkhk..', '.khhhhhkhk..', 'yyyyyyyyyyyy', '.khhhhhhk...', '..khhhhhk...', '..khhhhk....', '...khhhk....', '...khhhk....', '...kkkkk....'],
    iconPal: { h: '#6a8ad8' },
  });
  reg({
    id: 'stickyfingers', cat: 'anime', ru: 'СТИКИ ФИНГЕРС', en: 'STICKY FINGERS', cd: 0.7, max: 3, fire: stickyFingers,
    icon: ['....kyyk....', '....kyyk....', '.....yy.....', '....lyyl....', '....ylly....', '...ly..yl...', '...yl..ly...', '..ly.PP.yl..', '..yl.PP.ly..', '.ly.PPPP.yl.', '.yl.PPPP.ly.', 'ly.PPPPPP.yl'],
  });
  reg({
    id: 'tusk', cat: 'anime', ru: 'ТАСК АКТ 4', en: 'TUSK ACT 4', cd: 1.2, max: 2, fire: tusk,
    icon: ['...yyyyyy...', '..y......y..', '.y..aaaa..y.', 'y..a....a..y', 'y.a..yy..a.y', 'y.a.y.wy.a.y', 'y.a.y..y.a.y', 'y.a.y.y..a.y', 'y..a.....a.y', '.y..aaaaa..y', '..y.......y.', '...yyyyyyy..'],
    iconPal: { a: '#ff9ac0' },
  });
  reg({
    id: 'goldexp', cat: 'anime', ru: 'ГОЛД ЭКСПИРИЕНС', en: 'GOLD EXPERIENCE', cd: 1, max: 3, fire: goldExp,
    icon: ['.......GG...', '......GDG...', '.....GDG....', '....kGk.....', '..kkrrrkk...', '.krrkrrrrk..', 'krrrkrkrrrk.', 'krkrkrrrkrk.', 'krrrkrrkrrk.', '.krrkrrrrk..', '..kkyyykk...', '....kkk.....'],
  });
  reg({
    id: 'd4c', cat: 'anime', ru: 'D4C', en: 'D4C', cd: 1.2, max: 3, fire: d4c,
    icon: ['..kk....kk..', '.kCCk..kCCk.', '.kCCk..kCCk.', '.kCCk..kCCk.', '..kCCkkCCk..', '..kCCCCCCk..', '.kCyCCCCyCk.', '.kCCCCCCCCk.', '.kCwrwrwrCk.', '..kCCCCCCk..', '...kkkkkk...', '............'],
  });
  reg({
    id: 'echoes', cat: 'anime', ru: 'ЭХО АКТ 3', en: 'ECHOES ACT 3', cd: 0.9, max: 3, fire: echoes,
    icon: ['.kkkkkkkkk..', '.kGGGGGGGGk.', '.kkkkkkkGGk.', '.....kkGGk..', '...kkGGGk...', '...kGGGGGk..', '.....kkkGGk.', '.kkkkkkkGGk.', '.kGGGGGGGGk.', '.kkkkkkkkkk.', '............', 'lllllllllll.'],
  });
  reg({
    id: 'weatherreport', cat: 'anime', ru: 'УЭЗЕР РЕПОРТ', en: 'WEATHER REPORT', cd: 3, max: 1, fire: weatherReport,
    icon: ['....wwww....', '..wwsssswww.', '.wssssssssw.', 'wssssssssssw', '.wwwwwwwwww.', '..c.yy..c...', '.c..yy.c..c.', '...yyy...c..', '.c..yy.c....', '...yy.....c.', '..y...c.....', '............'],
  });
})();
