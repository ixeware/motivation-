'use strict';
// Students, cars and props (trees, lamps, the pump jack). Students never get hurt:
// blasts throw them around cartoon-style, they get up dizzy and run away.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util;
  const rnd = U.rnd, clamp = U.clamp;
  const A = GW.actors = {};
  let L = null;
  A.students = []; A.cars = []; A.props = [];
  A.density = 1; A.carsOn = true;
  let spawnAcc = 0, exitAcc = 0, carAcc = 0, evacQ = 0, evacT = 0, evacCd = 0;

  // ---------- student sprites (7x11, facing right, row 0 is for raised hands) ----------
  const MALE = {
    stand: ['.......', '...HHH.', '...HSS.', '...SSS.', '..BTTT.', '..BTTT.', '..BTTT.', '...PPP.', '...P.P.', '...P.P.', '...F.F.'],
    walkA: ['.......', '...HHH.', '...HSS.', '...SSS.', '..BTTT.', '..BTTTA', '..BTTT.', '...PPP.', '..PP.P.', '..P...P', '..F...F'],
    walkB: ['.......', '...HHH.', '...HSS.', '...SSS.', '..BTTT.', '..BTTT.', '..BTTT.', '...PPP.', '...PP..', '...PP..', '...FF..'],
  };
  const FEMALE = {
    stand: ['.......', '...CCC.', '..CCSS.', '..CCSS.', '..CDDD.', '...DDD.', '...DDD.', '...KKK.', '...KKK.', '...KKK.', '...F.F.'],
    walkA: ['.......', '...CCC.', '..CCSS.', '..CCSS.', '..CDDD.', '...DDDA', '...DDD.', '...KKK.', '...KKK.', '..KKKK.', '..F..F.'],
    walkB: ['.......', '...CCC.', '..CCSS.', '..CCSS.', '..CDDD.', '...DDD.', '...DDD.', '...KKK.', '...KKK.', '...KKK.', '...FF..'],
  };
  function withRows(frame, rows) { const f = frame.slice(); for (const k in rows) f[k] = rows[k]; return f; }
  function framesFor(set, female) {
    const arms = female ? { 0: '..A...A', 1: '..DCCCD', 2: '..DCSSD' } : { 0: '..A...A', 1: '..THHHT', 2: '..THSST' };
    const phone = female ? { 2: '..CCSSQ', 3: '..CCSSA' } : { 2: '...HSSQ', 3: '...SSSA' };
    return [set.stand, set.walkA, set.walkB, withRows(set.walkA, arms), withRows(set.walkB, arms), withRows(set.stand, phone)];
  }
  const SKIN = ['#e8b98f', '#dcaa80', '#c99067', '#f0c8a0', '#b98258'];
  const HAIR = ['#17110d', '#24180f', '#33231a', '#120c09', '#4a3324'];
  const SCARF = ['#2c3e66', '#7a2a3a', '#e7dccb', '#1f1f22', '#5b7c6e', '#9e6c8c', '#c9b27c', '#3d6d8c', '#b85a4a'];
  const COAT = ['#2b2d35', '#4b3b5b', '#6b5a4a', '#1f3b56', '#3c4a3e', '#7b6f63', '#5a2f37'];
  const SKIRT = ['#1d2030', '#2b2d35', '#3b2e2a', '#24364a', '#4a4440'];
  const SHIRT = ['#f2f2f0', '#20232a', '#3d5a80', '#7a8a99', '#d8d0c0', '#2f4f3f', '#8a2f2f', '#e6e1d3'];
  const PANTS = ['#1b1d22', '#2a2f38', '#3b3f46', '#222a3a'];
  const BAG = ['#2a2a2e', '#5a3a2a', '#3a4a6a', '#6a2a2a', '#2f4f3f', '#c9a227'];
  const pick = a => a[(Math.random() * a.length) | 0];

  function makeSheet(female) {
    const map = female
      ? { C: pick(SCARF), S: pick(SKIN), D: pick(COAT), K: pick(SKIRT), F: '#151515', A: null, Q: '#0d0d10' }
      : { H: pick(HAIR), S: pick(SKIN), T: pick(SHIRT), B: Math.random() < 0.75 ? pick(BAG) : null, P: pick(PANTS), F: '#151515', A: null, Q: '#0d0d10' };
    map.A = map.S;
    if (!female && !map.B) map.B = map.T;
    return buildSheet(framesFor(female ? FEMALE : MALE, female), map);
  }
  // frames: [stand, walkA, walkB, panicA, panicB, phone], each an array of 7-char rows (any height)
  function buildSheet(frames, map) {
    const fh = frames[0].length;
    const c = U.mk(7 * 6, fh * 4);
    const ctx = c.x;
    for (let row = 0; row < 4; row++) {
      const flip = row % 2 === 1, charred = row >= 2;
      frames.forEach((fr, fi) => {
        for (let y = 0; y < fh; y++) for (let x = 0; x < 7; x++) {
          const ch = fr[y][x];
          if (ch === '.' || ch === undefined) continue;
          let col = map[ch];
          if (!col) continue;
          if (charred) col = ch === 'S' || ch === 'A' ? '#3a3330' : '#1f1d1c';
          ctx.fillStyle = col;
          ctx.fillRect(fi * 7 + (flip ? 6 - x : x), row * fh + y, 1, 1);
        }
        if (charred) { ctx.fillStyle = '#ffffff'; ctx.fillRect(fi * 7 + (flip ? 1 : 5), row * fh + 2, 1, 1); }
      });
    }
    c.c.fh = fh;
    return c.c;
  }
  A.buildSheet = buildSheet;
  A.withRows = withRows;
  A.MALE = MALE;

  // ---------- cars ----------
  const CAR_COLS = ['#ecebe7', '#ecebe7', '#1c1d20', '#1c1d20', '#a9aeb4', '#4b4f55', '#6e1e28', '#2f4a3a', '#e8c547', '#ecebe7'];
  function carSprite(suv, colHex) {
    const w = suv ? 20 : 17, h = suv ? 9 : 8;
    const p = U.painter(w, h);
    const c = U.hex32(colHex), cd = U.mix32(c, 0.72), cl = U.mix32(c, 1.15);
    const glass = U.hex32('#1b2a33'), glassL = U.hex32('#3f5866'), tire = U.hex32('#141414'), rim = U.hex32('#9a9a9a');
    const head = U.hex32('#ffe9a0'), tail = U.hex32('#d42a2a');
    if (!suv) {
      for (let x = 5; x < 12; x++) p.set(x, 0, cl);
      for (let x = 4; x < 13; x++) p.set(x, 1, x === 4 || x === 12 || x === 8 ? c : glass);
      for (let x = 3; x < 14; x++) p.set(x, 2, x === 3 || x === 13 || x === 8 ? c : (x === 9 ? glassL : glass));
      for (let y = 3; y < 6; y++) for (let x = 0; x < w; x++) p.set(x, y, y === 3 ? cl : y === 5 ? cd : c);
      for (let x = 0; x < w; x++) p.set(x, 6, cd);
      p.set(w - 1, 4, head); p.set(0, 4, tail);
    } else {
      for (let x = 2; x < w - 3; x++) p.set(x, 0, cl);
      for (let y = 1; y < 4; y++) for (let x = 2; x < w - 2; x++) p.set(x, y, (x === 2 || x === w - 3 || x === 8 || x === 13 || y === 3) ? c : glass);
      for (let y = 4; y < 7; y++) for (let x = 0; x < w; x++) p.set(x, y, y === 4 ? cl : y === 6 ? cd : c);
      for (let x = 0; x < w; x++) p.set(x, 7, cd);
      p.set(w - 1, 5, head); p.set(0, 5, tail);
    }
    const wy = h - 2;
    for (const wx of [3, w - 5]) {
      p.rect(wx - 1, wy - 1, 3, 3, tire); p.set(wx, wy, rim);
    }
    const can = U.mk(w * 2, h);
    const img = new ImageData(w * 2, h);
    const dst = new Uint32Array(img.data.buffer);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { dst[y * w * 2 + x] = p.p[y * w + x]; dst[y * w * 2 + w + (w - 1 - x)] = p.p[y * w + x]; }
    can.x.putImageData(img, 0, 0);
    return { c: can.c, w, h };
  }

  // ---------- props ----------
  const TREE_COLS = {
    summer: ['#3d7a2e', '#5a9a40', '#2c5a22'], spring: ['#4f9a3a', '#f2b8d0', '#3a7a2c'],
    autumn: ['#c9772a', '#e8b33a', '#9a4a22'], burned: ['#2a2420', '#3c332c', '#1a1614'],
  };
  const hash = x => U.hash2(x | 0, 77);
  function boatSprite(colHex) {
    const w = 22, h = 9;
    const p = U.painter(w, h);
    const hull = U.hex32('#f2f2ee'), hullD = U.hex32('#c9ccce'), stripe = U.hex32('#2f5c9a'), roof = U.hex32(colHex), glass = U.hex32('#1b2a33'), rail = U.hex32('#9aa0a6');
    for (let x = 6; x < 15; x++) { p.set(x, 0, roof); p.set(x, 1, x === 6 || x === 14 ? roof : glass); p.set(x, 2, x === 6 || x === 14 || x === 10 ? hull : glass); }
    for (let x = 2; x < 19; x++) p.set(x, 3, x % 3 === 0 ? rail : 0);
    for (let r = 4; r < 8; r++) {
      const cut = r - 4;
      for (let x = 0; x < w - cut * 2; x++) p.set(x, r, r === 5 ? stripe : r === 7 ? hullD : hull);
    }
    p.set(0, 3, roof); p.set(0, 2, roof);
    const can = U.mk(w * 2, h);
    const img = new ImageData(w * 2, h);
    const dst = new Uint32Array(img.data.buffer);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { dst[y * w * 2 + x] = p.p[y * w + x]; dst[y * w * 2 + w + (w - 1 - x)] = p.p[y * w + x]; }
    can.x.putImageData(img, 0, 0);
    return { c: can.c, w, h };
  }

  function treeSprite(burned, season) {
    const p = U.painter(13, 16);
    const key = burned ? 'burned' : season || 'summer';
    if (key === 'winter') {
      // bare branches with snow
      const br = U.hex32('#4a3424'), sn = U.hex32('#f4f8fb');
      const lines = [[6, 15, 6, 4], [6, 9, 2, 4], [6, 8, 10, 3], [6, 6, 4, 1], [6, 6, 9, 1], [3, 6, 1, 3], [9, 5, 12, 5]];
      for (const [x0, y0, x1, y1] of lines) {
        const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
        for (let i = 0; i <= n; i++) { const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n); p.set(x, y, br); if (y > 0 && U.hash2(x, y) < 0.5) p.set(x, y - 1, sn); }
      }
      const c = U.mk(13, 16); c.x.putImageData(p.img, 0, 0); return c.c;
    }
    const tc = TREE_COLS[key];
    const c0 = U.hex32(tc[0]), c1 = U.hex32(tc[1]), c2 = U.hex32(tc[2]);
    for (let y = 0; y < 12; y++) for (let x = 0; x < 13; x++) {
      const dx = x - 6, dy = (y - 6) * 1.1;
      if (dx * dx + dy * dy <= 36 - (U.hash2(x, y) < 0.2 ? 6 : 0)) {
        if (burned && U.hash2(x + 3, y) < 0.45) continue;
        let c = dy < -1 && dx < 1 ? c1 : dy > 2 || dx > 3 ? c2 : c0;
        if (key === 'spring') c = U.hash2(x * 5, y * 3) < 0.35 ? c1 : (dy > 2 || dx > 3 ? c2 : c0);
        p.set(x, y, c);
      }
    }
    for (let y = 10; y < 16; y++) { p.set(6, y, U.hex32(burned ? '#141210' : '#5a3a22')); p.set(7, y, U.hex32(burned ? '#0e0c0b' : '#432a18')); }
    const c = U.mk(13, 16); c.x.putImageData(p.img, 0, 0); return c.c;
  }

  A.init = function () {
    L = GW.world.L;
    A.students = []; A.cars = []; A.props = [];
    A.treeImgs = {}; for (const s of ['summer', 'spring', 'autumn', 'winter']) A.treeImgs[s] = treeSprite(false, s);
    A.treeImg = A.treeImgs.summer; A.treeBurn = treeSprite(true);
    const b = L.b;
    const sp = (GW.world.scene && GW.world.scene.props) || {};
    A.water = !!sp.water;
    for (let x = 14; x < L.playW + 30; x += 44 + ((x * 7) % 9)) {
      if (Math.abs(x - b.cx) < 34) continue;
      A.props.push({ k: 'tree', x, y: L.gy + (A.water ? 19 : 25), burned: false, ph: rnd(0, 6), planter: A.water });
    }
    for (let x = 36; x < L.playW; x += 66) {
      if (Math.abs(x - b.cx) < 24) continue;
      A.props.push({ k: 'lamp', x, y: L.gy + (A.water ? 20 : 21) });
    }
    if (sp.umbrellas) {
      // riverside cafe terraces
      const cols = ['#c0392b', '#c0392b', '#e8e2d0', '#2f6a5a'];
      for (let x = b.bx0 + 52; x < b.bx1 - 20; x += 15) {
        if (Math.abs(x - b.cx) < 36 || hash(x) < 0.25) continue;
        A.props.push({ k: 'umbrella', x, y: L.gy + 5, col: cols[(hash(x * 3) * cols.length) | 0] });
      }
    }
    if (sp.pump) {
      const pjx = clamp(b.bx0 + 52, 30, L.playW - 40);
      A.props = A.props.filter(p => Math.abs(p.x - pjx) > 18);
      A.props.push({ k: 'pump', x: pjx, y: L.gy + 26, ph: 0, broken: false });
    }
    // initial crowd so the plaza is not empty at start
    const n = Math.round(7 * A.density);
    for (let i = 0; i < n; i++) { const s = spawnWalker(); if (s) s.x = rnd(10, L.playW - 10); }
    for (let i = 0; i < 3 * (A.carsOn ? 1 : 0); i++) { const c = spawnCar(); if (c) c.x = rnd(20, L.W - 20); }
  };

  A.restoreProps = function () {
    for (const p of A.props) { p.burned = false; p.broken = false; }
  };

  // ---------- spawning ----------
  function schedule(h) {
    if (h < 6) return [0.03, 0.2, 0.0];
    if (h < 7.5) return [0.16, 0.7, 0.02];
    if (h < 9.5) return [0.55, 0.88, 0.05];
    if (h < 12.5) return [0.25, 0.6, 0.12];
    if (h < 14) return [0.32, 0.5, 0.28];
    if (h < 16.5) return [0.25, 0.5, 0.2];
    if (h < 18.5) return [0.2, 0.22, 0.5];
    if (h < 21.5) return [0.14, 0.15, 0.12];
    return [0.05, 0.1, 0.03];
  }

  function baseStudent() {
    const female = Math.random() < 0.48;
    return {
      female, sheet: makeSheet(female), sp: rnd(16, 24), state: 'walk', t: 0, anim: rnd(0, 1),
      x: 0, y: 0, ly: rnd(L.laneTop, L.laneBot), dir: 1, alpha: 1, ang: 0, va: 0, vx: 0, vy: 0,
      charred: 0, bubble: 0, bubbleCh: '!', goal: 'pass', idleIn: rnd(4, 14),
      umb: Math.random() < 0.6 ? pick(['#1d2030', '#8a2f2f', '#2f5c8a', '#3c6e47', '#6b4a8a', '#c9a227']) : null,
    };
  }
  function doorBlocked() {
    const W = GW.world, b = L.b;
    if (W.damage() > 0.3) return true;
    let missing = 0;
    for (let x = b.doorX0; x < b.doorX1; x += 2) if (!W.solidAt(x, L.gy - 6)) missing++;
    if (missing > 2) return true;
    if (W.heapTop[b.cx] < L.gy - 5) return true;
    return false;
  }
  A.doorBlocked = doorBlocked;
  function spawnWalker() {
    if (A.students.length > 46 * A.density + 4) return null;
    const s = baseStudent();
    const fromLeft = Math.random() < 0.5;
    s.dir = fromLeft ? 1 : -1;
    s.x = fromLeft ? -6 : L.playW + 6;
    s.y = s.ly;
    const sch = schedule(A.hour);
    if (!doorBlocked() && Math.random() < sch[1]) { s.goal = 'enter'; s.tx = L.b.cx + rnd(-6, 6); }
    A.students.push(s);
    return s;
  }
  function spawnExit(flee) {
    if (A.students.length > 60) return null;
    const s = baseStudent();
    s.state = 'exit'; s.alpha = 0;
    s.x = L.b.cx + rnd(-6, 6); s.y = L.gy + 1;
    s.dir = Math.random() < 0.5 ? -1 : 1;
    s.flee = !!flee;
    if (flee) { s.bubble = 1.2; s.bubbleCh = '!'; }
    A.students.push(s);
    return s;
  }
  function spawnCar() {
    if (A.cars.length > 9) return null;
    const scp = (GW.world.scene && GW.world.scene.props) || {};
    if (scp.noCars || GW.world.scene.indoor) return null;
    const lane = Math.random() < 0.5 ? 0 : 1;
    const suv = Math.random() < 0.3;
    const spr = A.water ? boatSprite(pick(['#2f5c9a', '#c0392b', '#e0ad35', '#3c6e47'])) : carSprite(suv, pick(CAR_COLS));
    const dir = lane === 0 ? -1 : 1;
    const car = { spr, lane, dir, y: lane === 0 ? L.carLaneFar : L.carLaneNear, x: dir < 0 ? L.W + 24 : -24, v: rnd(38, 62), cur: 0, state: 'drive', t: 0, ang: 0, va: 0, vx: 0, vy: 0, stopT: 0, honked: false };
    if (A.water) { car.boat = true; car.v = rnd(12, 22); car.ph = rnd(0, 6); }
    car.cur = car.v;
    A.cars.push(car);
    return car;
  }

  // ---------- reactions ----------
  function launch(s, vx, vy, va) {
    if (s.state === 'enter' || s.state === 'inhole') return;
    if (s.ch && s.ch.heavy) { vx *= 0.45; vy *= 0.45; }
    s.state = 'fly'; s.vx = vx; s.vy = vy; s.va = va === undefined ? rnd(-12, 12) : va; s.t = 0;
    s.t0 = Math.hypot(vx, vy);
    s.alpha = 1;
    if (Math.random() < 0.6) { s.bubble = 1; s.bubbleCh = '!'; }
  }
  A.launch = launch;
  function flee(s, fromX) {
    if (s.state === 'fly' || s.state === 'down' || s.state === 'inhole' || s.state === 'enter') return;
    if (s.ch && s.ch.noFlee) { if (GW.chars) GW.chars.react(s, fromX); return; }
    s.state = 'flee';
    s.dir = s.x < fromX ? -1 : 1;
    s.sp = s.ch && s.ch.fast ? 170 : rnd(52, 72);
    if (Math.random() < 0.5) { s.bubble = 1; s.bubbleCh = '!'; }
  }
  A.flee = flee;

  A.blast = function (x, y, r, power, o) {
    o = o || {};
    for (const s of A.students) {
      if (s.state === 'inhole' || s.state === 'enter') continue;
      const dx = s.x - x, dy = (s.y - 5) - y;
      const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
      if (d < r) {
        const f = power * (1 - d / r) * (o.soft ? 0.6 : 1) * rnd(0.8, 1.2);
        if (f < 25 && s.state !== 'fly') { flee(s, x); continue; }
        launch(s, dx / d * f + rnd(-20, 20), -Math.abs(f) * rnd(0.45, 0.85) + Math.min(0, dy / d * f * 0.3) - 30, rnd(-14, 14));
      } else if (!o.noPanic) {
        if (s.ch && GW.chars) GW.chars.nearBlast(s, x, y, power, o);
        if (d < r * 4 + 60) flee(s, x);
        else if ((s.state === 'walk' || s.state === 'idle') && Math.random() < 0.4) { s.state = 'phone'; s.phoneLeft = rnd(2.5, 5); s.dir = s.x < x ? 1 : -1; }
      }
    }
    for (const c of A.cars) {
      if (c.state === 'gone') continue;
      const dx = c.x - x, dy = (c.y - 4) - y;
      const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
      if (d < r) {
        const f = power * (1 - d / r) * 0.45 * (o.soft ? 0.5 : 1);
        if (f > 35) {
          c.state = 'fly'; c.vx = dx / d * f; c.vy = -f * rnd(0.6, 1); c.va = rnd(-5, 5); c.t = 0;
          if (!c.burning && power > 140) c.burning = true;
        } else if (c.state === 'drive') c.cur = 0;
      }
    }
    if (!o.soft && power > 100) {
      if (evacCd <= 0 && !doorBlocked() && y < L.gy + 4 && Math.abs(x - L.b.cx) < 200) { evacQ += Math.round(rnd(3, 7)); evacCd = 14; }
    }
  };

  // shots nearby: people within earshot duck, then run away from the shooting
  A.gunfire = function (x, y) {
    for (const s of A.students) {
      if (s.state !== 'walk' && s.state !== 'idle' && s.state !== 'phone' && s.state !== 'approach') continue;
      if (Math.abs(s.x - x) > 110) continue;
      if (s.ch && s.ch.noFlee) { if (GW.chars) GW.chars.react(s, x); continue; }
      s.state = 'cover'; s.coverT = rnd(0.8, 2.2); s.coverFrom = x;
      if (Math.random() < 0.3) { s.bubble = 0.8; s.bubbleCh = '!'; }
    }
    for (const c of A.cars) {
      if (c.state !== 'drive' || c.burning) continue;
      if (Math.abs(c.x - x) < 6 && Math.abs(c.y - 4 - y) < 6) {
        c.hp = (c.hp === undefined ? 8 : c.hp) - 1;
        for (let i = 0; i < 4; i++) GW.fx.spark(x, y, rnd(-70, 70), rnd(-90, 0), rnd(0.1, 0.3));
        if (c.hp <= 0) { c.burning = true; c.cur = 0; c.burnT = 0; ejectDriver(c); }
      }
    }
  };
  function ejectDriver(c) {
    if (c.ejected || c.boat) return;
    c.ejected = true;
    const s = baseStudent();
    s.x = c.x; s.y = c.y; s.ly = c.y; s.state = 'flee'; s.sp = rnd(55, 75);
    s.dir = Math.random() < 0.5 ? -1 : 1; s.bubble = 1; s.bubbleCh = '!';
    A.students.push(s);
  }
  A.ejectDriver = ejectDriver;
  A.baseStudent = baseStudent;

  A.touch = function (x, y, r, kind) {
    for (const s of A.students) {
      if (s.state === 'inhole' || s.state === 'enter') continue;
      if (Math.abs(s.x - x) > r + 3 || (y < s.y - 11 - r) || (y > s.y + r)) continue;
      if (kind === 'burn') { if (s.charred <= 0) { s.charred = 4; flee(s, x); s.bubble = 1; s.bubbleCh = '!'; } }
      else if (kind === 'zap') { s.charred = 4; launch(s, rnd(-60, 60), rnd(-120, -60)); GW.fx.smoke(s.x, s.y - 10, 'smoke', 2); }
      else if (kind === 'acid') { if (s.state === 'walk' || s.state === 'idle' || s.state === 'phone') flee(s, x + rnd(-10, 10)); }
      else if (kind === 'freeze') { s.frozen = 4; }
      else if (kind === 'slow') { s.slow = 6; if (s.state === 'walk' || s.state === 'idle') flee(s, x); }
      else if (kind === 'stun') { launch(s, rnd(-30, 30), rnd(-90, -50), rnd(-6, 6)); }
    }
    if (kind === 'freeze') for (const c of A.cars) if (Math.abs(c.x - x) < r + c.spr.w / 2 && Math.abs(c.y - 4 - y) < r + 6) { c.frozen = 4; c.cur = 0; }
  };

  A.scorchProps = function (x, y, r) {
    for (const p of A.props) {
      const d = Math.hypot(p.x - x, p.y - 6 - y);
      if (d > r) continue;
      if (p.k === 'umbrella' && !p.burned) { p.burned = true; for (let i = 0; i < 4; i++) GW.fx.fire(p.x + rnd(-4, 4), p.y - 12, rnd(-6, 6), rnd(-20, -8), rnd(0.3, 0.6), 1); }
      if (p.k === 'tree' && !p.burned) { p.burned = true; for (let i = 0; i < 10; i++) GW.fx.leaf(p.x + rnd(-5, 5), p.y - 10 + rnd(-4, 4), Math.random() < 0.5); }
      if (p.k === 'pump' && !p.broken) { p.broken = true; GW.fx.fireAt(p.x, p.y - 4, 6); }
    }
  };

  // ---------- update ----------
  A.update = function (dt, hour) {
    A.hour = hour;
    const sch = schedule(hour);
    const blocked = doorBlocked();
    spawnAcc += dt * sch[0] * A.density;
    while (spawnAcc >= 1) { spawnAcc -= 1; spawnWalker(); }
    if (!blocked) {
      exitAcc += dt * sch[2] * A.density;
      while (exitAcc >= 1) { exitAcc -= 1; spawnExit(false); }
    }
    evacCd -= dt;
    if (evacQ > 0) {
      evacT -= dt;
      if (evacT <= 0) { evacT = rnd(0.15, 0.5); evacQ--; if (!doorBlocked()) spawnExit(true); else evacQ = 0; }
    }
    if (A.carsOn) {
      carAcc += dt * (hour > 6 && hour < 22 ? 0.3 : 0.1);
      while (carAcc >= 1) { carAcc -= 1; spawnCar(); }
    }

    const field = GW.weapons && GW.weapons.hasField();
    const arr = A.students;
    for (let i = arr.length - 1; i >= 0; i--) {
      const s = arr[i];
      s.t += dt; s.anim += dt;
      if (s.charred > 0) s.charred -= dt;
      if (s.bubble > 0) s.bubble -= dt;
      if (s.slow > 0) s.slow -= dt;
      if (s.frozen > 0) { s.frozen -= dt; if (s.state !== 'fly') continue; }
      let remove = false;
      if (field && s.state !== 'enter') {
        const r = GW.weapons.attractActor(s, dt);
        if (r === 'eaten') { s.state = 'inhole'; continue; }
      }
      switch (s.state) {
        case 'walk': {
          s.x += s.dir * s.sp * dt * (s.slow > 0 ? 0.35 : 1) * (GW.weather && GW.weather.rain > 0.3 ? 1.25 : 1);
          s.y += (s.ly - s.y) * Math.min(1, dt * 3);
          if (s.goal === 'enter') {
            if (blocked) { s.goal = 'pass'; s.bubble = 1.5; s.bubbleCh = '?'; if (Math.random() < 0.5) s.dir *= -1; }
            else if ((s.dir > 0 && s.x >= s.tx) || (s.dir < 0 && s.x <= s.tx)) { s.state = 'approach'; }
          }
          s.idleIn -= dt;
          if (s.idleIn <= 0 && s.goal === 'pass') { s.idleIn = rnd(8, 20); if (Math.random() < 0.35) { s.state = 'idle'; s.idleLeft = rnd(1.5, 4); } }
          if (s.x < -12 || s.x > L.playW + 14) remove = true;
          break;
        }
        case 'approach': {
          if (blocked) { s.state = 'walk'; s.goal = 'pass'; s.bubble = 1.5; s.bubbleCh = '?'; break; }
          const ty = L.gy + 2;
          s.y -= s.sp * 0.6 * dt;
          if (s.y <= ty) { s.y = ty; s.state = 'enter'; s.t = 0; }
          break;
        }
        case 'enter':
          s.alpha -= dt * 2.5; s.y -= 3 * dt;
          if (s.alpha <= 0) remove = true;
          break;
        case 'exit':
          s.alpha = Math.min(1, s.alpha + dt * 3);
          s.y += (s.flee ? 26 : 12) * dt;
          if (s.y >= s.ly) { s.y = s.ly; if (s.flee) { s.state = 'flee'; s.sp = rnd(52, 70); s.dir = Math.random() < 0.5 ? -1 : 1; } else s.state = 'walk'; s.goal = 'pass'; }
          break;
        case 'idle':
          s.idleLeft -= dt;
          if (s.idleLeft <= 0) s.state = 'walk';
          break;
        case 'phone':
          s.phoneLeft -= dt;
          if (Math.random() < dt * 0.6) s.flash = 0.08;
          if (s.flash > 0) s.flash -= dt;
          if (s.phoneLeft <= 0) { s.state = 'walk'; s.goal = 'pass'; }
          break;
        case 'flee':
          s.x += s.dir * s.sp * dt * (s.slow > 0 ? 0.35 : 1);
          s.y += (s.ly - s.y) * Math.min(1, dt * 3);
          if (s.x < -12 || s.x > L.playW + 14) remove = true;
          break;
        case 'fly': {
          s.vy += 420 * dt;
          s.x += s.vx * dt; s.y += s.vy * dt; s.ang += s.va * dt;
          if (s.y >= s.ly && s.vy > 0) {
            s.y = s.ly; s.vy *= -0.32; s.vx *= 0.55; s.va *= 0.4;
            if (Math.abs(s.vy) < 35) {
              if (s.ch && s.ch.chad) { s.state = 'walk'; s.ang = 0; s.vx = 0; if (GW.chars) GW.chars.say(s, 'land'); }
              else {
                s.state = 'down'; s.t = 0; s.side = Math.random() < 0.5 ? -1 : 1;
                // hard landings knock people out for a while; someone may come to help
                s.downFor = s.t0 > 260 && Math.random() < 0.6 ? rnd(5, 10) : rnd(1.4, 2.8);
                s.helped = false;
              }
            }
          }
          if (s.x < -40 || s.x > L.W + 40 || s.y > L.H + 30 || s.y < -400) remove = true;
          break;
        }
        case 'down':
          if (s.t > s.downFor) { s.state = 'flee'; s.ang = 0; s.sp = rnd(45, 65); s.dir = Math.random() < 0.5 ? -1 : 1; s.bubble = 0.8; s.bubbleCh = '!'; }
          break;
        case 'inhole':
        case 'carried':
          break;
        case 'cover':
          s.coverT -= dt;
          if (s.coverT <= 0) { s.state = 'walk'; flee(s, s.coverFrom); }
          break;
        case 'help': {
          const v = s.target;
          if (!v || v.state !== 'down') { s.state = 'walk'; break; }
          const dx = v.x - s.x;
          if (Math.abs(dx) > 5) { s.dir = dx > 0 ? 1 : -1; s.x += s.dir * 30 * dt; s.y += (v.y - s.y) * Math.min(1, dt * 3); }
          else { s.helpT = (s.helpT || 0) + dt; if (s.helpT > 1.4) { v.downFor = v.t + 0.2; v.helped = true; s.state = 'walk'; s.goal = 'pass'; } }
          break;
        }
      }
      // a passer-by helps somebody who is knocked out
      if (s.state === 'walk' && !s.ch && Math.random() < dt * 0.6) {
        const v = arr.find(o => o.state === 'down' && !o.helped && o.downFor > 4 && !o.helper && Math.abs(o.x - s.x) < 80);
        if (v) { v.helper = s; s.state = 'help'; s.target = v; s.helpT = 0; }
      }
      if (remove) { arr[i] = arr[arr.length - 1]; arr.pop(); }
    }

    // cars
    const cars = A.cars;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      c.t += dt;
      if (field && c.state !== 'gone') {
        const r = GW.weapons.attractActor(c, dt, 0.35);
        if (r === 'eaten') { c.state = 'gone'; }
      }
      if (c.state === 'gone') { cars.splice(i, 1); continue; }
      if (c.frozen > 0) { c.frozen -= dt; if (c.state === 'drive') continue; }
      if (c.state === 'drive') {
        let ahead = 1e9;
        for (const o of cars) {
          if (o === c || o.lane !== c.lane) continue;
          const d = (o.x - c.x) * c.dir;
          if (d > 0 && d < ahead) ahead = d;
        }
        const gap = ahead - c.spr.w - 3;
        const target = gap < 2 ? 0 : gap < 14 ? c.v * (gap / 14) : c.v;
        c.cur += (target - c.cur) * Math.min(1, dt * 3);
        c.x += c.dir * c.cur * dt;
        if (c.cur < 2) { c.stopT += dt; if (c.stopT > 3 && !c.honked) { c.honked = true; GW.sfx.honk(c.x); } } else c.stopT = 0;
        if (c.x < -40 || c.x > L.W + 40) { cars.splice(i, 1); continue; }
      } else if (c.state === 'fly') {
        c.vy += 400 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.ang += c.va * dt;
        const ground = c.lane === 0 ? L.carLaneFar : L.carLaneNear;
        if (c.y >= ground && c.vy > 0) {
          c.y = ground; c.vy *= -0.25; c.vx *= 0.5; c.va *= 0.5;
          if (c.boat) { c.state = 'sink'; c.t = 0; for (let k = 0; k < 24; k++) GW.fx.drop(c.x + rnd(-8, 8), c.y, rnd(-50, 50), rnd(-140, -40), '#bfe6ee'); GW.sfx.thud(c.x); }
          else if (Math.abs(c.vy) < 30) {
            c.state = 'wreck'; c.t = 0; c.ang = Math.round(c.ang / Math.PI) * Math.PI; GW.sfx.thud(c.x);
            if (Math.abs(c.ang) < 0.1) ejectDriver(c);
            for (const o of cars) if (o !== c && o.state === 'drive' && o.lane === c.lane && Math.abs(o.x - c.x) < (o.spr.w + c.spr.w) / 2) { o.state = 'wreck'; o.t = 0; o.burning = Math.random() < 0.5; ejectDriver(o); GW.sfx.crumble(o.x, 200); }
          }
        }
        if (c.x < -60 || c.x > L.W + 60 || c.y > L.H + 40) { cars.splice(i, 1); continue; }
      } else if (c.state === 'sink') {
        c.y += 5 * dt; c.fade = Math.max(0, 1 - c.t / 3);
        if (Math.random() < dt * 8) GW.fx.drop(c.x + rnd(-6, 6), c.y - 3, rnd(-10, 10), rnd(-40, -10), '#bfe6ee');
        if (c.t > 3) { cars.splice(i, 1); continue; }
      } else if (c.state === 'drive' && c.burning) {
        c.cur = 0; c.burnT = (c.burnT || 0) + dt;
        if (Math.random() < dt * 25) GW.fx.fire(c.x + rnd(-5, 5), c.y - 6 + rnd(-2, 2), rnd(-4, 4), rnd(-25, -10), rnd(0.3, 0.6), 1);
        if (Math.random() < dt * 5) GW.fx.smoke(c.x + rnd(-4, 4), c.y - 8, 'dark', 2);
        if (c.burnT > 5) { GW.fx.explode(c.x, c.y - 4, 8, { sound: true, crater: 0.6 }); c.state = 'wreck'; c.t = 0; c.exploded = true; c.vy = -60; }
      } else if (c.state === 'wreck') {
        if (c.burning && !c.exploded) { c.burnT = (c.burnT || 0) + dt; if (c.burnT > 6) { c.exploded = true; GW.fx.explode(c.x, c.y - 4, 8, { crater: 0.6 }); } }
        if (Math.random() < dt * 4) GW.fx.smoke(c.x + rnd(-4, 4), c.y - 6, 'dark', 2);
        if (c.burning && Math.random() < dt * 25) GW.fx.fire(c.x + rnd(-5, 5), c.y - 5 + rnd(-2, 2), rnd(-4, 4), rnd(-25, -10), rnd(0.3, 0.6), 1);
        if (c.t > 14) { c.fade = (c.fade || 1) - dt * 0.8; if (c.fade <= 0) { cars.splice(i, 1); continue; } }
      }
    }

    for (const p of A.props) if (p.k === 'pump' && !p.broken) p.ph += dt * 1.6;
    if (A.season === 'autumn' && Math.random() < dt * 0.8) {
      const trees = A.props.filter(p => p.k === 'tree' && !p.burned);
      if (trees.length) { const tr = pick(trees); GW.fx.leaf(tr.x + rnd(-5, 5), tr.y - 12 + rnd(-3, 3), 'autumn'); }
    }
  };

  // ---------- drawing ----------
  function drawLine(ctx, x0, y0, x1, y1, col) {
    ctx.fillStyle = col;
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), 1, 1);
  }
  A.drawLine = drawLine;

  function drawPump(ctx, p, t) {
    const x = Math.round(p.x), y = Math.round(p.y);
    ctx.fillStyle = '#8b8680'; ctx.fillRect(x - 15, y - 1, 30, 2);
    ctx.fillStyle = '#6f6a64'; ctx.fillRect(x - 15, y, 30, 1);
    const px = x + 1, py = y - 14;
    drawLine(ctx, x - 3, y - 1, px, py, '#4a4d55');
    drawLine(ctx, x + 5, y - 1, px, py, '#4a4d55');
    const ang = p.broken ? 0.45 : Math.sin(p.ph) * 0.28;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const hx = px - 13 * ca, hy = py - 13 * sa, tx = px + 11 * ca, ty = py + 11 * sa;
    drawLine(ctx, hx, hy, tx, ty, '#3a3d44');
    drawLine(ctx, hx, hy + 1, tx, ty + 1, '#2c2e33');
    ctx.fillStyle = '#d0a52a';
    for (let k = -3; k <= 3; k++) ctx.fillRect(Math.round(hx - 1 - Math.abs(k) * 0.3), Math.round(hy + k), 2, 1);
    drawLine(ctx, hx - 1, hy + 3, x - 13, y - 1, '#9aa0a6');
    ctx.fillStyle = '#5c5f66'; ctx.fillRect(x - 14, y - 3, 3, 2);
    const cx = x + 10, cy = y - 5;
    const crank = p.broken ? 1 : p.ph;
    const kx = cx + Math.cos(crank) * 3, ky = cy + Math.sin(crank) * 3;
    ctx.fillStyle = '#8a2d22'; ctx.fillRect(Math.round(kx) - 2, Math.round(ky) - 2, 4, 4);
    drawLine(ctx, tx, ty, kx, ky, '#55585f');
    ctx.fillStyle = '#4a4d55'; ctx.fillRect(cx - 1, cy, 3, y - cy);
    if (p.broken && Math.random() < 0.15) GW.fx.smoke(x + rnd(-6, 6), y - 10, 'dark', 2);
  }

  function drawStudent(ctx, s, t) {
    if (s.state === 'inhole') return;
    const d = s.dir > 0 ? 0 : 1;
    const row = (s.charred > 0 ? 2 : 0) + d;
    let f = 0;
    if (s.state === 'walk' || s.state === 'approach' || s.state === 'exit') f = ((s.anim * (s.sp / 5)) | 0) % 2 ? 1 : 2;
    else if (s.state === 'flee') f = ((s.anim * 10) | 0) % 2 ? 3 : 4;
    else if (s.state === 'phone') f = 5;
    else if (s.state === 'help') f = Math.abs((s.target ? s.target.x : s.x) - s.x) > 5 ? (((s.anim * 6) | 0) % 2 ? 1 : 2) : 5;
    else if (s.state === 'fly') f = 3;
    if (s.ch && s.ch.skate && (s.state === 'walk' || s.state === 'flee')) f = 0;
    const fh = s.sheet.fh || 11;
    const sx = f * 7, sy = row * fh;
    if (s.alpha < 1) ctx.globalAlpha = Math.max(0, s.alpha);
    if (s.state === 'fly' || s.state === 'down') {
      ctx.save();
      if (s.state === 'down') { ctx.translate(Math.round(s.x), Math.round(s.y) - 3); ctx.rotate(s.side * Math.PI / 2); }
      else { ctx.translate(Math.round(s.x), Math.round(s.y) - 5); ctx.rotate(s.ang); }
      ctx.drawImage(s.sheet, sx, sy, 7, fh, -4, -Math.round(fh / 2), 7, fh);
      ctx.restore();
      if (s.state === 'down') {
        ctx.fillStyle = '#ffe14a';
        for (let k = 0; k < 2; k++) {
          const a = t * 6 + k * Math.PI;
          ctx.fillRect(Math.round(s.x + s.side * 4 + Math.cos(a) * 3), Math.round(s.y - 6 + Math.sin(a) * 1.2), 1, 1);
        }
      }
    } else if (s.state === 'cover') {
      ctx.drawImage(s.sheet, 0, sy, 7, fh, Math.round(s.x) - 3, Math.round(s.y) - Math.round(fh * 0.6) + 1, 7, Math.round(fh * 0.6));
    } else {
      ctx.drawImage(s.sheet, sx, sy, 7, fh, Math.round(s.x) - 3, Math.round(s.y) - fh + 1 + (s.hop || 0), 7, fh);
      if (s.ch && GW.chars) GW.chars.drawItem(ctx, s, t);
    }
    ctx.globalAlpha = 1;
    const Wx = GW.weather;
    if (s.umb && Wx && Wx.rain > 0.3 && (s.state === 'walk' || s.state === 'idle' || s.state === 'approach' || s.state === 'exit' || s.state === 'phone')) {
      const ux = Math.round(s.x) + (s.dir > 0 ? 1 : -1), uy = Math.round(s.y) - 14;
      ctx.fillStyle = s.umb;
      ctx.fillRect(ux - 1, uy, 3, 1); ctx.fillRect(ux - 3, uy + 1, 7, 1); ctx.fillRect(ux - 4, uy + 2, 9, 1);
      ctx.fillStyle = '#2a2a2a'; ctx.fillRect(ux, uy + 3, 1, 3);
    }
    if (s.frozen > 0 && s.state !== 'fly' && s.state !== 'down') {
      ctx.globalAlpha = 0.55; ctx.fillStyle = '#bfefff';
      ctx.fillRect(Math.round(s.x) - 4, Math.round(s.y) - 11, 9, 12);
      ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(s.x) - 4, Math.round(s.y) - 11, 9, 1); ctx.fillRect(Math.round(s.x) - 4, Math.round(s.y) - 11, 1, 12);
    }
    if (s.slow > 0 && s.state !== 'fly') {
      ctx.fillStyle = '#f4fbff';
      for (let k = 0; k < 3; k++) ctx.fillRect(Math.round(s.x) - 2 + k * 2, Math.round(s.y) - 12 - ((t * 6 + k * 3) % 4 | 0), 1, 1);
    }
    if (s.bubble > 0 && s.state !== 'enter') {
      const bx = Math.round(s.x) - 1, by = Math.round(s.y) - (s.state === 'down' ? 12 : 18);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - 1, by, 5, 7); ctx.fillRect(bx, by + 7, 1, 1);
      ctx.fillStyle = s.bubbleCh === '!' ? '#d42a30' : '#1d2a44';
      if (s.bubbleCh === '!') { ctx.fillRect(bx + 1, by + 1, 1, 3); ctx.fillRect(bx + 1, by + 5, 1, 1); }
      else { ctx.fillRect(bx, by + 1, 2, 1); ctx.fillRect(bx + 2, by + 2, 1, 1); ctx.fillRect(bx + 1, by + 3, 1, 1); ctx.fillRect(bx + 1, by + 5, 1, 1); }
    }
  }

  function drawCar(ctx, c) {
    const w = c.spr.w, h = c.spr.h;
    const sx = c.dir > 0 ? 0 : w;
    if (c.fade !== undefined) ctx.globalAlpha = Math.max(0, c.fade);
    if (c.state === 'drive') {
      const bob = c.boat ? Math.round(Math.sin(GW.realT * 2 + c.ph) * 0.8) : 0;
      ctx.drawImage(c.spr.c, sx, 0, w, h, Math.round(c.x - w / 2), Math.round(c.y - h + 1) + bob, w, h);
      if (c.boat) { ctx.fillStyle = 'rgba(220,245,250,0.6)'; ctx.fillRect(Math.round(c.x - c.dir * (w / 2 + 2)) - 2, Math.round(c.y), 5, 1); }
      if (c.frozen > 0) { ctx.globalAlpha = 0.5; ctx.fillStyle = '#bfefff'; ctx.fillRect(Math.round(c.x - w / 2), Math.round(c.y - h + 1), w, h); ctx.globalAlpha = 1; }
    } else {
      ctx.save();
      ctx.translate(Math.round(c.x), Math.round(c.y - h / 2));
      ctx.rotate(c.ang);
      if (c.state === 'wreck') ctx.filter = 'brightness(0.45)';
      ctx.drawImage(c.spr.c, sx, 0, w, h, -Math.round(w / 2), -Math.round(h / 2), w, h);
      ctx.filter = 'none';
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawProp(ctx, p, t) {
    if (p.k === 'umbrella') {
      const x = Math.round(p.x), y = Math.round(p.y);
      ctx.fillStyle = '#5a4a3a'; ctx.fillRect(x - 3, y - 4, 7, 1); ctx.fillRect(x - 3, y - 3, 1, 3); ctx.fillRect(x + 3, y - 3, 1, 3);
      ctx.fillStyle = '#3a3d44'; ctx.fillRect(x, y - 12, 1, 8);
      ctx.fillStyle = p.col; ctx.fillRect(x - 1, y - 14, 3, 1); ctx.fillRect(x - 3, y - 13, 7, 1); ctx.fillRect(x - 5, y - 12, 11, 1);
      ctx.fillStyle = '#f2efe6'; ctx.fillRect(x - 5, y - 11, 1, 1); ctx.fillRect(x - 1, y - 11, 1, 1); ctx.fillRect(x + 3, y - 11, 1, 1);
      if (p.burned) { ctx.fillStyle = '#2a2420'; ctx.fillRect(x - 5, y - 12, 11, 1); }
      return;
    }
    if (p.k === 'tree') {
      const sway = p.burned ? 0 : Math.round(Math.sin(t * 0.9 + p.ph) * 0.6);
      if (p.planter) { ctx.fillStyle = '#8f8a80'; ctx.fillRect(Math.round(p.x) - 4, Math.round(p.y) - 3, 9, 3); ctx.fillStyle = '#b5b0a5'; ctx.fillRect(Math.round(p.x) - 4, Math.round(p.y) - 3, 9, 1); }
      ctx.drawImage(p.burned ? A.treeBurn : (A.treeImgs[A.season] || A.treeImg), Math.round(p.x) - 6 + sway, Math.round(p.y) - 15);
    } else if (p.k === 'lamp') {
      ctx.fillStyle = '#4b4e55'; ctx.fillRect(p.x, p.y - 18, 1, 18);
      ctx.fillRect(p.x - 2, p.y - 18, 5, 1);
      ctx.fillStyle = '#d9d9d0'; ctx.fillRect(p.x - 2, p.y - 17, 1, 1); ctx.fillRect(p.x + 2, p.y - 17, 1, 1);
    } else if (p.k === 'pump') drawPump(ctx, p, t);
  }

  A.draw = function (ctx, t) {
    const list = [];
    for (const s of A.students) list.push([s.state === 'fly' ? Math.max(s.ly, s.y) : s.y, 0, s]);
    for (const p of A.props) list.push([p.y, 1, p]);
    for (const c of A.cars) list.push([c.state === 'drive' || c.state === 'wreck' ? c.y : (c.lane === 0 ? L.carLaneFar : L.carLaneNear), 2, c]);
    list.sort((a, b) => a[0] - b[0]);
    for (const [, k, o] of list) {
      if (k === 0) drawStudent(ctx, o, t);
      else if (k === 1) drawProp(ctx, o, t);
      else drawCar(ctx, o);
    }
  };

  // Lamps, headlights, camera flashes: drawn after the night tint.
  A.drawEmissive = function (ctx, dark, t) {
    if (dark > 0.25) {
      const a = Math.min(1, (dark - 0.25) * 2);
      ctx.globalCompositeOperation = 'lighter';
      for (const p of A.props) {
        if (p.k !== 'lamp') continue;
        const g = ctx.createRadialGradient(p.x, p.y - 16, 0, p.x, p.y - 16, 16);
        g.addColorStop(0, 'rgba(255,210,140,' + (0.45 * a).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,210,140,0)');
        ctx.fillStyle = g; ctx.fillRect(p.x - 16, p.y - 32, 32, 32);
      }
      for (const c of A.cars) {
        if (c.state !== 'drive' || c.boat) continue;
        const fx0 = c.x + c.dir * c.spr.w / 2, fy = c.y - (c.spr.h > 8 ? 3 : 3);
        ctx.fillStyle = 'rgba(255,236,170,' + (0.16 * a).toFixed(3) + ')';
        for (let k = 1; k < 26; k++) ctx.fillRect(Math.round(fx0 + c.dir * k), Math.round(fy - k * 0.15), 1, Math.max(1, Math.round(1 + k * 0.3)));
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = a;
      ctx.fillStyle = '#fff2c0';
      for (const p of A.props) if (p.k === 'lamp') { ctx.fillRect(p.x - 2, p.y - 17, 1, 1); ctx.fillRect(p.x + 2, p.y - 17, 1, 1); }
      for (const c of A.cars) {
        if (c.state !== 'drive' || c.boat) continue;
        const hx = c.dir > 0 ? Math.round(c.x - c.spr.w / 2) + c.spr.w - 1 : Math.round(c.x - c.spr.w / 2);
        const ty = Math.round(c.y - c.spr.h + 1) + (c.spr.h > 8 ? 5 : 4);
        ctx.fillStyle = '#fff2c0'; ctx.fillRect(hx, ty, 1, 1);
        ctx.fillStyle = '#ff4030'; ctx.fillRect(c.dir > 0 ? Math.round(c.x - c.spr.w / 2) : Math.round(c.x - c.spr.w / 2) + c.spr.w - 1, ty, 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    for (const s of A.students) {
      if (s.state === 'phone' && s.flash > 0) {
        ctx.fillStyle = '#ffffff';
        const x = Math.round(s.x) + (s.dir > 0 ? 3 : -3), y = Math.round(s.y) - 8;
        ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3);
      }
    }
  };
})();
