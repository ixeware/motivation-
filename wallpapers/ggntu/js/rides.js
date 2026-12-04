'use strict';
// The crew's own cars. Аппан drives through in a blue BMW 340i, Расул in a black
// Mercedes-AMG GLE 53 (W167). Their names ride above the cars; hit the car and the driver
// complains. If the car catches fire the driver bails out and walks off as himself.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util, rnd = U.rnd;

  // two-direction sheet like actors.carSprite: right-facing on the left half, mirrored right
  function sheet(p, w, h) {
    const can = U.mk(w * 2, h);
    const img = new ImageData(w * 2, h);
    const dst = new Uint32Array(img.data.buffer);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { dst[y * w * 2 + x] = p.p[y * w + x]; dst[y * w * 2 + w + (w - 1 - x)] = p.p[y * w + x]; }
    can.x.putImageData(img, 0, 0);
    return { c: can.c, w, h };
  }
  const H = U.hex32;

  // BMW 340i (G20): long hood, short deck, Hofmeister kink, angular LED headlights,
  // dark M wheels, Portimao blue
  function bmw() {
    const w = 23, h = 8, p = U.painter(w, h);
    const c = H('#1d4ea8'), cl = H('#4b82dc'), cd = H('#123372'), glass = H('#121b24'), glassL = H('#3a5466');
    const trim = H('#0d0f12'), sill = H('#0f1a2e');
    for (let x = 9; x < 15; x++) p.set(x, 0, cl);
    for (let x = 7; x < 17; x++) p.set(x, 1, x === 7 ? c : x === 16 ? cl : x === 12 ? trim : glass);
    for (let x = 6; x < 19; x++) p.set(x, 2, x === 6 || x === 7 ? c : x === 18 ? cl : x === 12 ? trim : x === 13 ? glassL : glass);
    p.set(8, 1, c); // Hofmeister kink at the C-pillar
    for (let x = 0; x < w; x++) { p.set(x, 3, x < 2 || x > 19 ? c : cl); p.set(x, 4, c); p.set(x, 5, cd); }
    for (let x = 1; x < w - 1; x++) p.set(x, 6, sill);
    p.set(w - 1, 3, H('#eaf6ff')); p.set(w - 2, 3, H('#8fd0ff')); p.set(w - 1, 4, trim);
    p.set(0, 3, H('#d42a2a')); p.set(1, 3, H('#7a1212'));
    p.set(0, 6, H('#30343a')); p.set(0, 5, H('#30343a'));
    for (const wx of [4, w - 6]) { p.rect(wx - 1, h - 3, 3, 3, H('#121212')); p.set(wx, h - 2, H('#4a4f57')); p.set(wx - 1, h - 3, H('#26292e')); }
    p.set(w - 9, 3, H('#c9ced3')); // door handle glint
    return sheet(p, w, h);
  }

  // Mercedes-AMG GLE 53 (W167): tall SUV, roof rails, chrome window line, Panamericana grille,
  // big wheels with black arches, obsidian black
  function gle() {
    const w = 22, h = 11, p = U.painter(w, h);
    const c = H('#1b1d22'), cl = H('#454b55'), cd = H('#0e0f12'), glass = H('#2a3b4a'), glassL = H('#5a7488');
    const chrome = H('#d4d9de'), rail = H('#9aa1a9'), clad = H('#08080a');
    for (let x = 5; x < 15; x++) p.set(x, 0, x % 2 ? rail : 0);
    for (let x = 4; x < 16; x++) p.set(x, 1, cl);
    for (let y = 2; y < 5; y++) for (let x = 3; x < 19; x++) {
      if (x >= 17 && x - 16 > y - 1) continue; // raked windscreen
      let col = glass;
      if (x === 3 || x === 8 || x === 13) col = c;
      if (x === 10 && y === 2) col = glassL;
      p.set(x, y, col);
    }
    for (let x = 3; x < 19; x++) p.set(x, 5, chrome);
    for (let x = 0; x < w; x++) { p.set(x, 6, x < 1 ? c : cl); p.set(x, 7, c); p.set(x, 8, cd); }
    for (let x = 1; x < w - 1; x++) p.set(x, 9, clad);
    p.set(w - 1, 6, H('#f2f8ff')); p.set(w - 2, 6, H('#a8d8ff'));
    p.set(w - 1, 7, chrome); p.set(w - 1, 8, chrome); // Panamericana grille slats
    p.set(0, 6, H('#d42a2a')); p.set(0, 7, H('#8a1414'));
    p.set(0, 9, chrome); // AMG tips
    for (const wx of [4, w - 5]) { p.rect(wx - 2, h - 4, 4, 4, H('#101010')); p.rect(wx - 1, h - 3, 2, 2, H('#5a6068')); p.set(wx - 1, h - 3, H('#b0b6be')); }
    p.set(w - 9, 6, chrome);
    return sheet(p, w, h);
  }

  const RIDES = {
    appan: { car: 'BMW 340I', sprite: bmw, v: [70, 92] },
    rasul: { car: 'GLE 53', sprite: gle, v: [55, 72], suv: true },
  };
  const R = GW.rides = { list: [], enabled: true };
  const SPR = {};
  let nextT = 6, turn = 0;

  function sayFor(key, kind) {
    const C = GW.chars;
    const lines = { appan: ['СХОД РАЗВАЛ Д1АЯЬЛ'], rasul: ['ЭЭ, МАШИНУ НЕ ТРОГАЙ!', 'ПОЛИРОВКУ ПОЦАРАПАЛ!', 'ЭТО ЖЕ АМГ!'] }[key];
    const idle = { appan: ['СХОД РАЗВАЛ Д1АЯЬЛ', '340I НА ХОДУ'], rasul: ['GLE 53 НА ХОДУ', 'АМГ - ЭТО ЗВУК'] }[key];
    const arr = kind === 'idle' ? idle : lines;
    return arr[(Math.random() * arr.length) | 0];
  }

  function canRide() {
    const sc = GW.world.scene, A = GW.actors;
    if (!sc || sc.indoor || (sc.props && sc.props.noCars) || A.water || !A.carsOn) return false;
    return !GW.chars || GW.chars.enabled !== false;
  }

  R.spawn = function (key) {
    const A = GW.actors, L = GW.world.L;
    if (!canRide() || R.list.some(r => r.key === key)) return null;
    const def = RIDES[key];
    const spr = SPR[key] || (SPR[key] = def.sprite());
    const lane = Math.random() < 0.5 ? 0 : 1, dir = lane === 0 ? -1 : 1;
    const car = { spr, lane, dir, y: lane === 0 ? L.carLaneFar : L.carLaneNear, x: dir < 0 ? L.W + 30 : -30, v: rnd(def.v[0], def.v[1]), cur: 0, state: 'drive', t: 0, ang: 0, va: 0, vx: 0, vy: 0, stopT: 0, honked: false, named: key, hp: 12 };
    car.cur = car.v;
    A.cars.push(car);
    const ride = { key, car, tag: { x: car.x, y: car.y, sheet: { fh: spr.h + 10 } }, prev: { hp: car.hp, state: car.state, burning: false, frozen: 0 }, cd: 0, out: false, talkT: rnd(2, 5) };
    R.list.push(ride);
    return ride;
  };

  R.update = function (dt) {
    const A = GW.actors, C = GW.chars;
    if (!A || !GW.world.L) return;
    if (canRide()) {
      nextT -= dt;
      if (nextT <= 0) {
        nextT = rnd(28, 60);
        const keys = Object.keys(RIDES);
        R.spawn(keys[turn++ % keys.length]);
      }
    }
    for (let i = R.list.length - 1; i >= 0; i--) {
      const r = R.list[i], c = r.car;
      if (A.cars.indexOf(c) < 0 || c.state === 'gone') { R.list.splice(i, 1); continue; }
      r.tag.x = c.x; r.tag.y = c.y - (c.state === 'fly' ? 4 : 0);
      r.cd -= dt;
      // anything that hurts the car: bullets, blasts, fire, freezing
      const hit = (c.hp !== undefined && c.hp < r.prev.hp) || (c.state !== r.prev.state && (c.state === 'fly' || c.state === 'wreck')) || (c.burning && !r.prev.burning) || ((c.frozen || 0) > (r.prev.frozen || 0) + 1);
      if (hit && r.cd <= 0 && C && !r.out) { C.sayAt(r.tag, sayFor(r.key, 'hit'), 3.2); r.cd = 2.5; }
      r.prev.hp = c.hp; r.prev.state = c.state; r.prev.burning = !!c.burning; r.prev.frozen = c.frozen || 0;
      // now and then the driver talks from the window
      r.talkT -= dt;
      if (r.talkT <= 0 && c.state === 'drive' && !r.out && C) { r.talkT = rnd(7, 14); if (c.x > 20 && c.x < GW.world.L.playW - 20) C.sayAt(r.tag, sayFor(r.key, 'idle'), 2.6); }
      // he bailed out of a burning car: the generic driver actors made becomes him
      if (c.ejected && !r.out) {
        r.out = true;
        const last = A.students[A.students.length - 1];
        if (last && !last.ch && Math.abs(last.x - c.x) < 4) A.students.pop();
        if (C && C.spawn) {
          const s = C.spawn(r.key, c.x);
          s.y = s.ly; s.state = 'flee'; s.dir = Math.random() < 0.5 ? -1 : 1; s.sp = rnd(55, 70); s.goal = 'pass';
          setTimeout(() => { if (s && C.sayText) C.sayText(s, sayFor(r.key, 'hit'), 3); }, 200);
        }
      }
    }
  };

  // name over the car, drawn with the other name tags
  R.drawOverlay = function (ctx) {
    const F = GW.font, L = GW.world.L;
    for (const r of R.list) {
      const c = r.car;
      if (r.out || c.state === 'gone' || c.x < -10 || c.x > L.playW + 10) continue;
      const name = r.key === 'appan' ? 'АППАН' : 'РАСУЛ';
      const label = name + ' ' + RIDES[r.key].car;
      const w = F.width(label);
      const x = Math.round(U.clamp(c.x - w / 2, 3, L.playW - w - 3)), y = Math.round(c.y - c.spr.h - 9);
      ctx.globalAlpha = 0.7; ctx.fillStyle = '#0c1018';
      ctx.fillRect(x - 2, y - 1, w + 4, 8);
      ctx.globalAlpha = 1;
      F.draw(ctx, label, x, y, r.key === 'appan' ? '#8fc0ff' : '#eef1f5');
    }
  };

  function hook() {
    // per-frame update: a long-lived entity of the current scene
    const W = GW.weapons;
    if (!W || !W.util) return;
    R.list = [];
    nextT = rnd(8, 18);
    W.util.add({ k: 'rides', persistent: true, update(dt) { try { R.update(dt); } catch (e) { console.error('rides', e); } return true; }, draw() {}, drawE() {} });
  }
  (GW.onSceneReady || (GW.onSceneReady = [])).push(hook);
  // name tags go with the crew's tags
  const wrapOverlay = () => {
    const C = GW.chars;
    if (!C || C._ridesWrapped) return;
    const orig = C.drawOverlay;
    C.drawOverlay = function (ctx, t) { R.drawOverlay(ctx, t); orig.call(C, ctx, t); };
    C._ridesWrapped = true;
  };
  if (GW.chars) wrapOverlay(); else window.addEventListener('load', wrapOverlay);
})();
