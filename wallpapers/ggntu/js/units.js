'use strict';
// Units (menu tab ЮНИТЫ): persistent characters you place and then drive.
// Mouse only (Lively forwards the mouse), with a unit tool selected:
//   click the ground                 -> the active unit walks / runs there (hold and drag to steer);
//   click a rubble pile or a ledge   -> it climbs up there (auto jumps);
//   click a building, the sky, a person or a car -> it attacks there (hold = keep attacking);
//   click the active unit            -> its special; click another unit -> drive that one.
//   Picking a unit icon makes that kind active (or arms a placement if there is none);
//   picking the already selected icon again arms one more placement.
// Keyboard bonus: A/D or arrows move, W/Up/Space jump, S/Down hop off a roof, F attack toward
//   the mouse (hold), G special, E door, Q next unit.
// Nobody dies: people and cars get thrown cartoon-style, units get knocked over and get up.
var GW = window.GW || (window.GW = {});

(function () {
  const Ut = GW.util, rnd = Ut.rnd, clamp = Ut.clamp, lerp = Ut.lerp;
  const Wp = GW.weapons, WU = Wp.util;
  const G = WU.G || 380;
  const Wd = () => GW.world, FX = () => GW.fx, A = () => GW.actors;
  let L = null;
  const UN = GW.units = { list: [], active: null, armed: null, hintT: 0, TYPES: null };
  const MAX_UNITS = 12;
  const lang = () => (GW.ui && GW.ui.lang === 'en' ? 'en' : 'ru');
  const sgn = v => (v < 0 ? -1 : 1);
  const pan = x => (GW.sfx && GW.sfx.panOf ? GW.sfx.panOf(x) : 0);
  const tone = o => { if (GW.sfx && GW.sfx.tone) GW.sfx.tone(o); };
  const noise = o => { if (GW.sfx && GW.sfx.noise) GW.sfx.noise(o); };
  function say(u, ru, en, dur) { if (GW.chars && GW.chars.sayAt) GW.chars.sayAt(u, lang() === 'en' ? en : ru, dur || 1.6); }

  // own(u, fn): blasts made inside fn do not knock unit u itself
  let selfSrc = null;
  function own(u, fn) { const p = selfSrc; selfSrc = u; try { fn(); } finally { selfSrc = p; } }

  // ---------- pixel helpers ----------
  function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); }
  function line(ctx, x0, y0, x1, y1, w, c) {
    ctx.fillStyle = c;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const o = Math.floor(w / 2);
    for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n) - o, Math.round(y0 + (y1 - y0) * i / n) - o, w, w);
  }
  // sprite sheet from rows of palette chars; row 0 faces right, row 1 is mirrored
  function sheet(frames, pal, ax) {
    const w = frames[0][0].length, h = frames[0].length, n = frames.length;
    const c = Ut.mk(w * n, h * 2);
    for (let f = 0; f < n; f++) for (let y = 0; y < h; y++) {
      const row = frames[f][y] || '';
      for (let x = 0; x < w; x++) {
        const col = pal[row[x]];
        if (!col) continue;
        c.x.fillStyle = col;
        c.x.fillRect(f * w + x, y, 1, 1);
        c.x.fillRect(f * w + (w - 1 - x), h + y, 1, 1);
      }
    }
    return { c: c.c, w, h, ax };
  }
  // local coords: feet centre at (0, 0)
  function blit(ctx, S, f, face) {
    const ax = face > 0 ? S.ax : S.w - 1 - S.ax;
    ctx.drawImage(S.c, f * S.w, face > 0 ? 0 : S.h, S.w, S.h, -ax, -S.h + 1, S.w, S.h);
  }
  function withLocal(ctx, u, fn) {
    ctx.save();
    ctx.translate(Math.round(u.x), Math.round(u.y) + Math.round(u.hopY || 0));
    if (u.ang) { const hh = Math.round(u.T.h / 2); ctx.translate(0, -hh); ctx.rotate(u.ang); ctx.translate(0, hh); }
    try { fn(); } finally { ctx.restore(); }
  }

  // ---------- ground: building pixels and rubble are walkable from above ----------
  function sup(x, y) {
    x = Math.round(x); y = y | 0;
    if (y >= L.gy || y < 0 || x < 0 || x >= L.W) return false;
    const w = Wd();
    return y >= w.heapTop[x] || w.solidAt(x, y);
  }
  const top1 = (x, y) => sup(x, y + 1) && !sup(x, y);
  function topAt(u, y) { const k = u.T.foot; return top1(u.x, y) || (k > 0 && (top1(u.x - k, y) || top1(u.x + k, y))); }
  function onSomething(u) { const k = u.T.foot, y = Math.round(u.y) + 1; return sup(u.x, y) || (k > 0 && (sup(u.x - k, y) || sup(u.x + k, y))); }
  function floorNear(x, y, up, down) {
    for (let d = 0; d <= Math.max(up, down); d++) {
      if (d <= down && top1(x, y + d)) return y + d;
      if (d > 0 && d <= up && top1(x, y - d)) return y - d;
    }
    return null;
  }
  // the tank keeps to the road, unless a river takes its place (then the embankment will do)
  function laneMin(T) {
    const m = L.gy + (T.yMin || 4);
    return L.waterY !== undefined && L.waterY !== null ? Math.min(m, Math.max(L.gy + 4, L.waterY - 4)) : m;
  }
  function laneMax(T) {
    let m = L.H - 3;
    if (L.waterY !== undefined && L.waterY !== null) m = Math.min(m, L.waterY - 2);
    return Math.max(laneMin(T) + 1, m);
  }
  const clampLane = (T, y) => clamp(y, laneMin(T), laneMax(T));
  // click on a rubble pile or just above a ledge: where to stand
  function climbSpot(x, y) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || x >= L.W || y >= L.gy) return null;
    const ht = Wd().heapTop[x];
    if (ht < L.gy && y >= ht - 6) return { x, y: ht - 1 };
    if (Wd().solidAt(x, y)) return null;
    for (let d = 0; d <= 5; d++) if (top1(x, y + d)) return { x, y: y + d };
    return null;
  }

  // ---------- sounds ----------
  function bleat(x, big) {
    const p = pan(x), base = big ? 360 : rnd(430, 520);
    for (let i = 0; i < (big ? 9 : 6); i++) tone({ type: 'sawtooth', f0: base * (i % 2 ? 1.07 : 0.96), f1: base * 0.9, dur: 0.07, gain: 0.04, delay: i * 0.055, pan: p });
    noise({ type: 'bandpass', f0: base * 2.3, q: 3, dur: big ? 0.5 : 0.33, gain: 0.03, pan: p });
  }
  function boing(x) { tone({ type: 'sine', f0: 260, f1: 760, dur: 0.14, gain: 0.12, pan: pan(x) }); }
  function dust(x, y, w, n) { for (let i = 0; i < (n || 4); i++) FX().smoke(x + rnd(-w, w), y - 1, 'dust', rnd(1.5, 2.6), rnd(-18, 18), rnd(-12, -3), rnd(0.5, 1.1)); }

  // ---------- small projectiles and effects ----------
  function tracer(x0, y0, x1, y1, col) {
    WU.add({
      k: 'utracer', w: 'unit_fx', x0, y0, x1, y1, col, t: 0.06, update(dt) { this.t -= dt; return this.t > 0; },
      drawE(ctx) {
        const k1 = 1 - this.t / 0.06, k0 = Math.max(0, k1 - 0.45);
        const n = Math.ceil(Math.max(Math.abs(this.x1 - this.x0), Math.abs(this.y1 - this.y0)) * (k1 - k0));
        ctx.fillStyle = this.col; ctx.globalAlpha = 0.85;
        for (let i = 0; i <= n; i++) {
          const k = k0 + (k1 - k0) * (n ? i / n : 1);
          ctx.fillRect(Math.round(lerp(this.x0, this.x1, k)), Math.round(lerp(this.y0, this.y1, k)), 1, 1);
        }
        ctx.globalAlpha = 1;
      },
    });
  }
  function lobGrenade(u, x, y) {
    const hx = u.x + u.face * 3, hy = u.y - 10;
    const d = Math.hypot(x - hx, y - hy), T = clamp(d / 210, 0.4, 1.0);
    if (GW.sfx.throwIt) GW.sfx.throwIt(hx);
    WU.add({
      k: 'ugren', w: 'unit_soldier', x: hx, y: hy, vx: (x - hx) / T, vy: (y - hy) / T - 0.5 * G * T, t: 0, T, tx: x, ty: y, landed: false, fuse: 1.7, falling: false, vy2: 0,
      update(dt) {
        const e = this;
        e.t += dt; e.fuse -= dt;
        if (!e.landed) {
          e.vy += G * dt; e.x += e.vx * dt; e.y += e.vy * dt;
          if (e.t >= e.T) { e.x = e.tx; e.y = e.ty; e.landed = true; e.falling = e.y < L.gy && !sup(e.x, e.y + 1); GW.sfx.thud(e.x); }
        } else if (e.falling) {
          e.vy2 += G * dt;
          const ny = e.y + e.vy2 * dt;
          for (let yy = Math.floor(e.y); yy <= Math.floor(ny); yy++) if (yy >= L.gy + 3 || top1(e.x, yy)) { e.falling = false; e.y = Math.min(yy, L.gy + 3); break; }
          if (e.falling) e.y = ny;
        }
        if (e.fuse <= 0) { FX().explode(e.x, e.y, 10); return false; }
        return true;
      },
      draw(ctx) {
        const x = Math.round(this.x), y = Math.round(this.y);
        rect(ctx, x - 1, y - 2, 3, 3, '#2f4a2a'); rect(ctx, x - 1, y - 2, 1, 1, '#4c6b3e'); rect(ctx, x, y - 3, 1, 1, '#9aa0a6');
      },
      drawE(ctx, t) { if (this.landed && (t * 8 | 0) % 2) rect(ctx, this.x, this.y - 3, 1, 1, '#ff3a2a'); },
    });
  }
  function rocketEnt(w, x, y, tx, ty, r, col) {
    WU.add({
      k: 'urocket', w, x, y, tx, ty, v: 190, t: 0, dx: sgn(tx - x), dy: 0,
      update(dt) {
        const e = this;
        e.t += dt; e.v = Math.min(390, e.v + 520 * dt);
        const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy), step = e.v * dt;
        if (d > 0.01) { e.dx = dx / d; e.dy = dy / d; }
        if (d <= step || e.t > 3) { FX().explode(e.tx, e.ty, r); return false; }
        e.x += e.dx * step; e.y += e.dy * step;
        FX().smoke(e.x - e.dx * 4, e.y - e.dy * 4, 'smoke', 1.5, rnd(-3, 3), rnd(-6, 0), rnd(0.9, 1.8));
        FX().fire(e.x - e.dx * 4, e.y - e.dy * 4, -e.dx * 40, -e.dy * 40, rnd(0.06, 0.14), 1);
        return true;
      },
      draw(ctx) {
        ctx.fillStyle = '#8a9098';
        for (let k = 0; k < 5; k++) ctx.fillRect(Math.round(this.x - this.dx * k), Math.round(this.y - this.dy * k), 1, 1);
        ctx.fillStyle = col; ctx.fillRect(Math.round(this.x), Math.round(this.y), 1, 1);
      },
      drawE(ctx, t) { rect(ctx, this.x - this.dx * 5, this.y - this.dy * 5, 1, 1, (t * 30 | 0) % 2 ? '#ffc23d' : '#ff7b1c'); },
    });
  }

  // ---------- the unit object ----------
  let uid = 0;
  function makeUnit(type, x, y) {
    const T = TYPES[type];
    const u = {
      k: 'unit', w: 'unit_' + type, persistent: true, type, T, id: ++uid,
      x, y, vx: 0, vy: 0, ly: y, air: true, surf: false, face: x < L.playW / 2 ? 1 : -1,
      st: 'ok', ang: 0, va: 0, t: 0, walkP: 0, moving: 0, want: 0, kb: 0, kbDown: false,
      tx: null, ty: null, tsurf: false, navJ: 0, dropLane: false, dblUsed: false, dblWant: false,
      aimX: x + (x < L.playW / 2 ? 60 : -60), aimY: y - 20, aimT: 0, cdA: 0, cdS: 0, flashT: 0, markT: 0,
      downT: 0, upT: 0, bounce: 0, spawn: true, hopY: 0,
      sheet: { fh: T.h + 12 }, fh: T.h + 12,
      update: unitUpdate, draw: unitDraw, drawE: unitDrawE, onRebuild() { this.rebuilt = true; },
    };
    if (T.init) T.init(u);
    return u;
  }

  function place(type, x, y) {
    L = GW.world.L;
    const T = TYPES[type];
    const gx = clamp(Math.round(x), 8, L.playW - 8);
    let sy = null, onSurf = false;
    if (y < L.gy && !T.noClimb) {
      for (let yy = Math.max(0, Math.round(y)); yy < L.gy; yy++) if (top1(gx, yy)) { sy = yy; onSurf = true; break; }
    }
    const lane = clampLane(T, y >= L.gy ? y : L.laneTop + 3);
    const u = makeUnit(type, gx, (onSurf ? sy : lane) - 70);
    u.ly = lane;
    u.dropLane = !onSurf;
    u.vy = 60;
    if (UN.list.length >= MAX_UNITS) {
      const old = UN.list.find(o => o !== UN.active) || UN.list[0];
      removeUnit(old);
    }
    UN.list.push(u);
    WU.add(u);
    setActive(u, true);
    UN.hintT = 7;
    for (let i = 0; i < 8; i++) FX().glow(gx + rnd(-6, 6), u.y + rnd(-6, 6), '#fff2b0', rnd(0.3, 0.6));
    tone({ type: 'triangle', f0: 520, f1: 980, dur: 0.18, gain: 0.08, pan: pan(gx) });
    return u;
  }
  function removeUnit(u) {
    if (!u) return;
    if (u.tongue) releaseTongue(u, false);
    u.dead = true;
    for (let i = 0; i < 6; i++) FX().smoke(u.x + rnd(-5, 5), u.y - u.T.h / 2, 'dust', rnd(2, 3));
    const i = UN.list.indexOf(u);
    if (i >= 0) UN.list.splice(i, 1);
    if (UN.active === u) setActive(UN.list[UN.list.length - 1] || null, true);
  }

  // ---------- active unit, tool sync ----------
  let internalSel = false;
  function setActive(u, syncTool) {
    if (UN.active && UN.active !== u) endHold(UN.active);
    UN.active = u || null;
    if (!u) return;
    u.selT = 0.6;
    if (syncTool) {
      const cur = Wp.LIST[Wp.sel];
      if (cur && cur.cat === 'unit' && cur.unitType !== u.type) {
        internalSel = true;
        try { Wp.selectId('unit_' + u.type); } finally { internalSel = false; }
      }
    }
  }
  function endHold(u) {
    if (!u) return;
    if (u.tongue && !u.tongue.retract) releaseTongue(u, false);
    u.auto = false; u.bar = 0; u.queue = 0;
  }
  function cycle() {
    const arr = UN.list.filter(u => !u.dead);
    if (!arr.length) return;
    const i = arr.indexOf(UN.active);
    setActive(arr[(i + 1) % arr.length], true);
    tone({ type: 'square', f0: 660, f1: 880, dur: 0.06, gain: 0.04 });
    UN.hintT = Math.max(UN.hintT, 3);
  }
  // wrap select: picking a unit icon activates that kind or arms a placement
  const oSelect = Wp.select;
  Wp.select = function (i) {
    const prev = Wp.sel;
    const r = oSelect.apply(this, arguments);
    if (!internalSel) { try { onToolSelected(prev, Wp.sel); } catch (e) { console.error('units', e); } }
    return r;
  };
  function onToolSelected(prev, cur) {
    const w = Wp.LIST[cur];
    if (!w || w.cat !== 'unit') { UN.armed = null; return; }
    const type = w.unitType;
    const mine = UN.list.filter(u => u.type === type && !u.dead);
    if (prev === cur || !mine.length) UN.armed = type;
    else { UN.armed = null; setActive(mine.includes(UN.active) ? UN.active : mine[mine.length - 1], false); }
    UN.hintT = 7;
  }

  // ---------- mouse input (through the unit tools: start / tick / stop) ----------
  const P = { mode: null, t: 0, u: null };
  function unitAt(x, y) {
    for (let i = UN.list.length - 1; i >= 0; i--) {
      const u = UN.list[i];
      if (u.dead || u.st === 'gone') continue;
      const T = u.T, lying = u.st === 'down' || u.st === 'rag';
      const hw = (lying ? Math.max(T.hw, T.h / 2) : T.hw) + 2, top = lying ? T.h * 0.7 + 3 : T.h + 3;
      if (x >= u.x - hw && x <= u.x + hw && y >= u.y - top && y <= u.y + 3) return u;
    }
    return null;
  }
  function thingAt(x, y) {
    const AA = A();
    for (const s of AA.students) {
      if (s.state === 'inhole' || s.state === 'enter' || (s.alpha !== undefined && s.alpha < 0.4)) continue;
      if (Math.abs(s.x - x) <= 4 && y >= s.y - 12 && y <= s.y + 2) return true;
    }
    for (const c of AA.cars) {
      if (c.state === 'gone' || !c.spr) continue;
      if (Math.abs(c.x - x) <= c.spr.w / 2 + 1 && y >= c.y - c.spr.h - 1 && y <= c.y + 2) return true;
    }
    return false;
  }
  function onPress(type, x, y) {
    L = GW.world.L;
    P.mode = null; P.t = 0; P.u = null;
    const hit = unitAt(x, y);
    if (hit) {
      if (hit === UN.active) doSpecial(hit, x, y);
      else { setActive(hit, true); UN.armed = null; tone({ type: 'square', f0: 660, f1: 990, dur: 0.06, gain: 0.05, pan: pan(x) }); }
      P.mode = 'none';
      return;
    }
    if (UN.armed === type || !UN.list.some(u => u.type === type && !u.dead)) {
      UN.armed = null;
      place(type, x, y);
      P.mode = 'none';
      return;
    }
    let u = UN.active;
    if (!u || u.dead) { u = UN.list.filter(o => o.type === type).pop(); setActive(u, false); }
    if (!u) return;
    if (u.st === 'down') mash(u);
    P.u = u;
    if (thingAt(x, y) || (y < L.gy && !climbSpot(x, y))) { P.mode = 'attack'; attackPress(u, x, y); return; }
    P.mode = 'move';
    if (y >= L.gy) moveTo(u, x, y, false);
    else { const cs = climbSpot(x, y); moveTo(u, cs.x, cs.y, true); }
  }
  function onHold(x, y, dt) {
    const u = P.u;
    if (!u || u.dead || !P.mode || P.mode === 'none') return;
    P.t += dt;
    if (P.mode === 'move') { if (y >= L.gy && P.t > 0.15) moveTo(u, x, y, false, true); }
    else if (P.mode === 'attack') attackHold(u, x, y, dt, P.t);
  }
  function onRelease() {
    const u = P.u, m = P.mode, t = P.t;
    P.mode = null; P.u = null;
    if (u && !u.dead && m === 'attack') attackRelease(u, Wp.mx, Wp.my, t);
  }

  // knocked down: every click or key press helps it get back up sooner
  function mash(u) { u.downT -= 0.3; u.wiggle = 0.15; }
  function attackPress(u, x, y) {
    u.aimX = x; u.aimY = y; u.aimT = 0.9;
    if (!u.T.noAimFace && u.st === 'ok') u.face = x >= u.x ? 1 : -1;
    if (u.st !== 'ok') return;
    u.T.press(u, x, y);
  }
  function attackHold(u, x, y, dt, ht) {
    u.aimX = x; u.aimY = y; u.aimT = 0.5;
    if (u.st !== 'ok') return;
    if (u.T.hold) u.T.hold(u, x, y, dt, ht);
  }
  function attackRelease(u, x, y, ht) { if (u.T.release) u.T.release(u, x, y, ht); }
  function doSpecial(u, x, y) {
    if (u.dead || u.st === 'gone') return;
    if (u.st !== 'ok' && !u.T.anyState) return;
    if (u.cdS > 0) { u.wiggle = 0.2; return; }
    // clicking the unit itself means "at the last aim"; a key press aims at the mouse
    const onSelf = Math.hypot(x - u.x, y - (u.y - u.T.h / 2)) < u.T.h / 2 + 6;
    const ax = onSelf ? u.aimX : x, ay = onSelf ? u.aimY : y;
    if (u.T.special(u, ax, ay, onSelf) !== false) u.cdS = u.T.cdS || 1;
  }

  function moveTo(u, x, y, surf, quiet) {
    const T = u.T;
    x = clamp(x, 4 + (T.noClimb ? T.hw : 0), L.playW - 4 - (T.noClimb ? T.hw : 0));
    if (!surf || T.noClimb) { surf = false; y = clampLane(T, y >= L.gy ? y : u.ly); }
    u.tx = x; u.ty = y; u.tsurf = surf; u.navJ = 0; u.kb = 0;
    if (!quiet) u.markT = 0.9;
    if (!surf && (u.surf || (u.air && u.y < L.gy))) hopDown(u, y);
  }
  // off a roof or a pile, forward onto the plaza (this is a side view: the plaza is in front)
  function hopDown(u, laneY) {
    if (u.st !== 'ok') return;
    if (!u.air) u.vy = -70;
    u.air = true; u.surf = false; u.dropLane = true;
    u.ly = clampLane(u.T, laneY);
  }

  // ---------- movement ----------
  function jumpNow(u, v) {
    if (u.st !== 'ok') return;
    const T = u.T;
    if (u.air) {
      if (T.dbl && !u.dblUsed && !u.anchored) {
        u.dblUsed = true; u.vy = -T.jump2;
        for (let i = 0; i < 5; i++) FX().smoke(u.x + rnd(-4, 4), u.y, 'dust', rnd(1.2, 2), rnd(-20, 20), rnd(5, 20), 0.6);
        tone({ type: 'sine', f0: 500, f1: 900, dur: 0.1, gain: 0.06, pan: pan(u.x) });
      }
      return;
    }
    u.vy = -(v || T.jump); u.air = true; u.surf = false; u.dblUsed = false; u.dropLane = false;
    dust(u.x, u.y, T.hw, 3);
    tone({ type: 'sine', f0: 240, f1: 520, dur: 0.09, gain: 0.05, pan: pan(u.x) });
    if (T.onJump) T.onJump(u);
  }
  function autoJump(u, tx, ty) {
    const T = u.T;
    if (u.navJ >= 4) { u.tx = null; return; }
    u.navJ++;
    const up = Math.max(6, u.y - ty + 7);
    let v = Math.sqrt(2 * G * up), dbl = false;
    if (v > T.jump) { dbl = !!T.dbl; v = T.jump; }
    const apex = v * v / (2 * G) + (dbl ? T.jump2 * T.jump2 / (2 * G) : 0);
    const fall = Math.max(1, apex - (u.y - ty));
    const tt = v / G + (dbl ? T.jump2 / G : 0) + Math.sqrt(2 * fall / G);
    jumpNow(u, v);
    u.vx = clamp((tx - u.x) / Math.max(0.2, tt), -T.air * 1.3, T.air * 1.3);
    u.dblWant = dbl;
  }
  function navigate(u, dt) {
    const T = u.T, dx = u.tx - u.x;
    if (!u.tsurf) {
      if (u.air) { u.want = Math.abs(dx) > 1.5 ? sgn(dx) : 0; return; }
      if (u.surf) { hopDown(u, u.ty); return; }
      const dy = u.ty - u.y, d = Math.hypot(dx, dy);
      if (d < 1.2) { u.tx = null; return; }
      const sp = (d > 40 ? T.run : T.speed) * dt;
      const k = Math.min(1, sp / d);
      u.x += dx * k; u.y += dy * k; u.ly = u.y;
      if (Math.abs(dx) > 0.3) u.navFace = sgn(dx);
      return;
    }
    const dy = u.ty - u.y;
    if (!u.air && Math.abs(dx) < 2.5 && Math.abs(dy) < 4) { u.tx = null; return; }
    if (u.air) { u.want = Math.abs(dx) > 1.5 ? sgn(dx) : 0; return; }
    if (dy < -3 && Math.abs(dx) <= T.reach) { autoJump(u, u.tx, u.ty); return; }
    if (Math.abs(dx) < 2.5) { u.tx = null; return; }
    u.want = sgn(dx);
    u.wantSp = Math.abs(dx) > 40 ? T.run : T.speed;
    u.navFace = u.want;
  }
  function airMove(u, dt, noLand) {
    const y0 = u.y;
    u.vy = Math.min(560, u.vy + G * (u.T.grav || 1) * dt);
    u.vx = clamp(u.vx, -560, 560);
    u.x += u.vx * dt; u.y += u.vy * dt;
    const m = 3 + (u.T.noClimb ? u.T.hw : 0);
    if (u.x < m) { u.x = m; u.vx = Math.abs(u.vx) * 0.45; } else if (u.x > L.playW - m) { u.x = L.playW - m; u.vx = -Math.abs(u.vx) * 0.45; }
    if (u.y < -260) { u.y = -260; u.vy = Math.max(u.vy, 0); }
    if (u.vy <= 0 || noLand) return null;
    const a = Math.floor(y0), b = Math.floor(u.y);
    for (let yy = a; yy <= b; yy++) {
      if (yy >= u.ly) return { y: u.ly, surf: false };
      if (!u.dropLane && !u.T.noClimb && yy >= 0 && yy < L.gy && topAt(u, yy)) return { y: yy, surf: true };
    }
    return null;
  }
  function land(u, y, surf) {
    const v = u.vy, T = u.T;
    u.y = surf ? y : clampLane(T, y);
    u.air = false; u.surf = surf; u.vy = 0; u.dropLane = false; u.dblUsed = false; u.dblWant = false;
    if (!surf) u.ly = u.y;
    if (!u.dash) u.vx *= 0.25;
    if (v > 150 || u.spawn) { dust(u.x, u.y, T.hw, u.spawn ? 8 : 4); GW.sfx.thud(u.x); }
    if (u.spawn) {
      u.spawn = false;
      u.aimX = u.x + u.face * 60; u.aimY = u.y - 4;
      FX().ring(u.x, u.y - 2, 14, 60, '#fff2c0');
      if (T.onSpawn) T.onSpawn(u);
    }
    if (u.butt) u.butt = null;
    if (T.onLand) T.onLand(u, v);
  }
  function walkSurface(u, dt) {
    const T = u.T;
    const base = u.want ? u.want * (u.tx !== null ? (u.wantSp || T.speed) : T.run) : 0;
    const v = base + u.vx;
    if (Math.abs(v) < 0.5) return;
    const nx = clamp(u.x + v * dt, 3, L.playW - 3);
    const ix = Math.round(nx), iy = Math.round(u.y);
    if (ix === Math.round(u.x)) { u.x = nx; return; }
    const f = floorNear(ix, iy, T.step, 2);
    if (f !== null) { u.x = nx; u.y = f; return; }
    if (sup(ix, iy) || sup(ix, iy - 1)) {
      // a wall taller than a step: hop over it when driven by a target
      u.vx = 0; u.blocked = true;
      if (u.want && u.tx !== null && u.tsurf) {
        let h = 1;
        while (h < 90 && !top1(ix, iy - h)) h++;
        if (h < 90) autoJump(u, ix + u.want * 3, iy - h); else u.tx = null;
      }
      return;
    }
    u.x = nx;
  }
  function checkSupport(u) {
    const ix = Math.round(u.x), iy = Math.round(u.y);
    if (sup(ix, iy)) {
      // buried by a rebuild or rubble: pop up to the nearest surface
      for (let d = 1; d <= 14; d++) if (top1(ix, iy - d)) { u.y = iy - d; return; }
      u.air = true; u.surf = false; u.vy = 0;
      return;
    }
    if (!onSomething(u)) { u.air = true; u.surf = false; u.vy = Math.max(0, u.vy); }
  }
  function move(u, dt) {
    const T = u.T;
    if (u.air) {
      let tv = null;
      if (u.want) tv = u.want * T.air;
      if (u.tx !== null && u.tsurf) tv = clamp((u.tx - u.x) * 2.5, -T.air * 1.3, T.air * 1.3);
      if (tv !== null && !u.dash && !u.butt && !u.anchored) u.vx += (tv - u.vx) * Math.min(1, dt * 2.5);
      if (u.dblWant && u.vy > -30) { u.dblWant = false; jumpNow(u); }
      const hit = airMove(u, dt, u.anchored);
      if (hit) land(u, hit.y, hit.surf);
    } else if (u.surf) {
      walkSurface(u, dt);
      u.vx *= Math.max(0, 1 - dt * 8);
      if (u.surf && !u.air) checkSupport(u);
    } else {
      const sp = u.tx !== null ? (u.wantSp || T.speed) : T.run;
      if (u.want) u.x += u.want * sp * dt;
      if (u.kbDown) u.y += T.speed * 0.7 * dt;
      if (Math.abs(u.vx) > 0.5) { u.x += u.vx * dt; u.vx *= Math.max(0, 1 - dt * 6); } else u.vx = 0;
      const m = 3 + (T.noClimb ? T.hw : 0);
      u.x = clamp(u.x, m, L.playW - m);
      u.y = u.ly = clampLane(T, u.y);
    }
  }

  // ---------- knockback, ragdoll, getting up ----------
  function ragdoll(u, vx, vy, va, flop) {
    if (u.dead || u.st === 'gone') return;
    if (u.tongue && !u.tongue.retract) releaseTongue(u, false);
    u.dash = null; u.butt = null; u.slam = false; u.nitro = 0; u.anchored = false;
    u.st = 'rag'; u.flop = !!flop;
    u.vx = clamp(vx, -520, 520); u.vy = clamp(vy, -560, 400);
    u.va = va === undefined ? rnd(-11, 11) / Math.sqrt(u.T.mass) : va;
    u.air = true; u.surf = false; u.dropLane = false; u.tx = null; u.bounce = 0; u.dblWant = false;
  }
  function restAngle(u) {
    const a = ((u.ang % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    if (u.type === 'goat' && u.flop) return Math.PI;
    if (u.type === 'tank') return Math.abs(a) > Math.PI / 2 ? Math.PI : 0;
    return a >= 0 ? Math.PI / 2 : -Math.PI / 2;
  }
  function ragUpdate(u, dt) {
    if (u.licked) return;
    u.ang += u.va * dt;
    const hit = airMove(u, dt, false);
    if (!hit) return;
    const v = u.vy;
    u.y = hit.surf ? hit.y : clampLane(u.T, hit.y);
    if (!hit.surf) u.ly = u.y;
    if (v > 95 && u.bounce < 4) {
      u.bounce++; u.vy = -v * 0.38; u.vx *= 0.62; u.va *= 0.6;
      dust(u.x, u.y, u.T.hw, 3);
      if (v > 160) GW.sfx.thud(u.x);
      return;
    }
    u.air = false; u.surf = hit.surf; u.vx = 0; u.vy = 0; u.va = 0;
    u.st = 'down';
    u.downT = (u.flop ? rnd(1.5, 2.3) : rnd(0.8, 1.5)) * (u.T.mass > 2 ? 1.4 : 1);
    u.ang = restAngle(u);
  }
  function unitBlast(x, y, r, power, o) {
    for (const u of UN.list) {
      if (u.dead || u.st === 'gone' || u === selfSrc || u.licked) continue;
      const cx = u.x, cy = u.y - u.T.h * 0.5;
      const dx = cx - x, dy = cy - y, d = Math.hypot(dx, dy) + 0.01;
      const rr = r + u.T.hw * 0.5;
      if (d >= rr) continue;
      const f = power * (1 - d / rr) * (o.soft ? 0.6 : 1) * rnd(0.85, 1.15) / u.T.mass;
      if (f > 75) ragdoll(u, dx / d * f + rnd(-15, 15), -Math.abs(f) * rnd(0.55, 0.8) - 40);
      else if (f > 12 && u.st === 'ok') { u.vx += dx / d * f * 0.6; if (u.tongue && u.tongue.anchor) u.vy -= f * 0.3; }
    }
  }
  const oBlast = GW.actors.blast;
  GW.actors.blast = function (x, y, r, power, o) {
    const res = oBlast.apply(this, arguments);
    try { if (UN.list.length) unitBlast(x, y, r, power, o || {}); } catch (e) { console.error('units blast', e); }
    return res;
  };
  function vanish(u) {
    if (u.tongue) releaseTongue(u, false);
    u.st = 'gone'; u.goneT = 2.4; u.air = false; u.licked = false; u.anchored = false;
  }
  function respawn(u) {
    const T = u.T;
    u.st = 'ok'; u.ang = 0; u.va = 0; u.vx = 0; u.vy = 40; u.air = true; u.surf = false;
    u.x = clamp(u.x, 12 + T.hw, L.playW - 12 - T.hw); u.y = -16;
    u.ly = clampLane(T, L.laneTop + 3); u.dropLane = true; u.spawn = true; u.tx = null;
  }
  function fieldPull(u, dt) {
    if (!Wp.hasField || !Wp.hasField()) return;
    const r = Wp.attract(u, dt, 0.8 / u.T.mass);
    if (r === 'eaten') { vanish(u); return; }
    if (u.st === 'rag' || u.air) {
      // a black hole's own pull is tuned for light people; give units a real tug toward the core
      if (r === 'pulled') for (const e of Wp.ents) {
        if (e.k !== 'hole' || !(e.str > 0)) continue;
        const dx = e.x - u.x, dy = e.y - u.y, d = Math.hypot(dx, dy) + 0.01;
        if (d > e.range) continue;
        const k = e.str / Math.sqrt(u.T.mass), a = 330 * k;
        u.vy -= G * 0.7 * k * dt;
        u.vx += dx / d * a * dt; u.vy += dy / d * a * dt;
      }
      return;
    }
    if (r === 'pulled' && (u.vy < -45 || Math.abs(u.vx) > 110 || fieldGrabs(u))) ragdoll(u, u.vx, Math.min(u.vy, -60));
    else u.vy = 0;
  }
  // the same "close enough to be lifted" rules the fields use for people and cars (heavy units count as cars)
  function fieldGrabs(u) {
    const T = u.T;
    const pr = T.heavy ? { x: u.x, y: u.y, spr: { w: T.hw * 2, h: T.h }, state: 'drive' } : { x: u.x, y: u.y, state: 'walk' };
    for (const e of Wp.ents) {
      if (!(e.k === 'hole' || e.k === 'tornado' || e.field)) continue;
      let near = false;
      try {
        if (e.grab) near = e.grab(pr);
        else if (e.k === 'hole') near = Math.hypot(e.x - u.x, e.y - (u.y - 5)) < e.range * 0.7 * (e.str || 0) / Math.sqrt(T.mass);
        else if (e.k === 'tornado') near = Math.abs(u.x - e.x) < Wp.util.twW(0) + 8 && Math.abs(u.y - e.base) < 14 && e.t > 0.8 && e.t < e.life - 1;
      } catch (err) { near = false; }
      if (near) return true;
    }
    return false;
  }

  // ---------- people and cars ----------
  function bumpable(s) {
    return s.state !== 'fly' && s.state !== 'inhole' && s.state !== 'enter' && s.state !== 'licked' && s.state !== 'carried' && s.state !== 'down' && s.state !== 'gone' && (s.alpha === undefined || s.alpha > 0.5);
  }
  function crush(c) {
    c.state = 'wreck'; c.t = 0; c.ang = 0; c.vx = 0; c.vy = 0; c.va = 0; c.crushed = true;
    if (A().ejectDriver) A().ejectDriver(c);
    for (let i = 0; i < 10; i++) FX().spark(c.x + rnd(-6, 6), c.y - 4, rnd(-80, 80), rnd(-110, -20), rnd(0.15, 0.4));
    for (let i = 0; i < 4; i++) FX().smoke(c.x + rnd(-6, 6), c.y - 3, 'dust', rnd(2, 3));
    GW.sfx.crumble(c.x, 160); if (GW.sfx.glass) GW.sfx.glass(c.x); FX().addShake(1.5);
  }
  function contact(u, dt) {
    const T = u.T, AA = A();
    if (u.st === 'rag' && !u.licked) {
      // a flying unit bowls people over
      const sp = Math.hypot(u.vx, u.vy), cy = u.y - T.h * 0.5;
      if (sp > 110) for (const s of AA.students) {
        if (!bumpable(s)) continue;
        if (Math.abs(s.x - u.x) > T.hw + 3 || Math.abs((s.y - 5) - cy) > T.h * 0.5 + 5) continue;
        AA.launch(s, u.vx * 0.7 + sgn(s.x - u.x) * 40, -rnd(120, 190), rnd(-12, 12));
      }
      return;
    }
    if (u.st !== 'ok' || u.air || u.surf) return;
    const push = T.push ? T.push(u) : 0;
    if (push > 0) for (const s of AA.students) {
      if (!bumpable(s) || Math.abs(s.y - u.y) > (T.depth || 5)) continue;
      const dx = s.x - u.x;
      if (Math.abs(dx) > T.hw + 2) continue;
      AA.launch(s, sgn(dx) * push * rnd(0.8, 1.1), -rnd(push * 0.7, push), rnd(-10, 10));
    }
    for (const c of AA.cars) {
      if (c.state !== 'drive' || c.boat || !c.spr) continue;
      if (Math.abs(c.y - u.y) > 6) continue;
      const hwC = c.spr.w / 2, gap = (u.x - c.x) * c.dir - hwC - T.hw;
      if (T.heavy) {
        if (gap > -2 && gap < 26) c.cur = Math.min(c.cur, Math.max(0, gap - 3) * 2.5);
        if (Math.abs(u.x - c.x) < hwC + T.hw - 3 && u.moving > 3) crush(c);
      } else {
        if (c.brakesFor === undefined) c.brakesFor = Math.random() < 0.5;
        if (c.brakesFor && gap > 0 && gap < 24) c.cur = Math.min(c.cur, Math.max(0, gap - 4) * 2.2);
        else if (gap < 1 && gap > -(hwC + T.hw) && c.cur > 16) {
          // hit by a car: off it flies, cartoon-style
          ragdoll(u, c.dir * (c.cur * 2.2 + 60), -rnd(150, 210));
          c.cur = 0;
          GW.sfx.thud(u.x); if (GW.sfx.honk) GW.sfx.honk(c.x);
          if (u.type === 'goat') bleat(u.x, true);
        }
      }
    }
  }
  function scare(dt) {
    UN.scareT = (UN.scareT || 0) - dt;
    if (UN.scareT > 0) return;
    UN.scareT = 0.3;
    const AA = A();
    for (const u of UN.list) {
      if (u.dead || u.st === 'gone') continue;
      const R = u.T.fear;
      for (const s of AA.students) {
        if (!(s.state === 'walk' || s.state === 'idle' || s.state === 'phone' || s.state === 'approach' || s.state === 'help')) continue;
        const dx = Math.abs(s.x - u.x), dy = Math.abs(s.y - u.y);
        if (u.type === 'goat') {
          // people film the goat
          if (dx < 70 && dx > 18 && dy < 30 && s.state === 'walk' && Math.random() < 0.08) { s.state = 'phone'; s.phoneLeft = rnd(2, 4); s.dir = s.x < u.x ? 1 : -1; continue; }
        }
        if (dx > R || dy > R * 0.6 + 12) continue;
        AA.flee(s, u.x);
      }
    }
  }

  // ---------- per-unit frame ----------
  function unitUpdate(dt) {
    const u = this;
    if (u.dead) return false;
    L = GW.world.L;
    try { step(u, dt); } catch (e) { console.error('unit ' + u.type, e); u.errN = (u.errN || 0) + 1; if (u.errN > 30) removeUnit(u); }
    return !u.dead;
  }
  function step(u, dt) {
    const T = u.T;
    u.t += dt;
    u.cdA -= dt; u.cdS -= dt; u.flashT -= dt; u.aimT -= dt; u.markT -= dt; u.selT -= dt;
    if (u.wiggle > 0) u.wiggle -= dt;
    if (u.st === 'gone') { u.goneT -= dt; if (u.goneT <= 0) respawn(u); return; }
    fieldPull(u, dt);
    if (u.st === 'gone') return;
    if (u.x < -40 || u.x > L.W + 40 || u.y > L.H + 40) { u.x = clamp(u.x, 10, L.playW - 10); respawn(u); }
    if (u.st === 'rag') { ragUpdate(u, dt); contact(u, dt); if (T.tick) T.tick(u, dt); return; }
    if (u.st === 'down') {
      u.downT -= dt;
      if (u.surf && !onSomething(u)) { u.st = 'rag'; u.air = true; u.surf = false; u.bounce = 3; }
      else if (u.downT <= 0) { u.st = 'up'; u.upT = 0.4; u.ang0 = u.ang; }
      if (T.tick) T.tick(u, dt);
      return;
    }
    if (u.st === 'up') {
      u.upT -= dt;
      const k = Math.max(0, u.upT / 0.4);
      u.ang = u.ang0 * k; u.hopY = -Math.sin((1 - k) * Math.PI) * (Math.abs(u.ang0) > 2 ? 5 : 2);
      if (u.upT <= 0) { u.st = 'ok'; u.ang = 0; u.hopY = 0; u.flop = false; }
      if (T.tick) T.tick(u, dt);
      return;
    }
    const x0 = u.x;
    u.want = 0; u.navFace = 0;
    const busy = T.busy && T.busy(u);
    if (!busy) {
      if (u.kb) { u.want = u.kb; u.tx = null; } else if (u.tx !== null) navigate(u, dt);
    }
    move(u, dt);
    if (T.tick) T.tick(u, dt);
    if (u.dead || u.st === 'gone') return;
    const moved = Math.abs(u.x - x0);
    u.moving = u.nitro > 0 ? 150 : moved / Math.max(dt, 1e-4);
    u.walkP += moved * (T.stride || 0.4);
    if (!T.noAimFace && u.aimT > 0) u.face = u.aimX >= u.x ? 1 : -1;
    else if (u.want && !u.tongue) u.face = u.want;
    else if (u.navFace) u.face = u.navFace;
    contact(u, dt);
  }

  function unitDraw(ctx, t) {
    const u = this;
    if (u.st === 'gone') return;
    withLocal(ctx, u, () => u.T.draw(ctx, u, t));
    if (u.T.drawWorld) u.T.drawWorld(ctx, u, t);
  }
  function unitDrawE(ctx, t) {
    const u = this;
    if (u.st === 'gone') return;
    if (u.T.drawE) u.T.drawE(ctx, u, t);
    if (u.st === 'down') {
      const top = Math.round(u.y - u.T.h * 0.45 - 4);
      ctx.fillStyle = '#ffe14a';
      for (let k = 0; k < 3; k++) { const a = t * 5 + k * 2.1; ctx.fillRect(Math.round(u.x + Math.cos(a) * 4), Math.round(top + Math.sin(a) * 1.3), 1, 1); }
    }
    if (u === UN.active) drawMarker(ctx, u, t);
  }
  function drawMarker(ctx, u, t) {
    const T = u.T, F = GW.font;
    const x = Math.round(u.x);
    const lying = u.st === 'down' || u.st === 'rag' || u.st === 'up';
    const top = Math.round(u.y) - (lying ? Math.round(T.h * 0.65) : T.h) - 2;
    const ay = top - 3 - Math.round(Math.sin(t * 6) * 1.2 + 1.2);
    ctx.fillStyle = '#1a1206';
    ctx.fillRect(x - 3, ay - 1, 7, 1); ctx.fillRect(x - 3, ay, 1, 1); ctx.fillRect(x + 3, ay, 1, 1);
    ctx.fillRect(x - 2, ay + 1, 1, 1); ctx.fillRect(x + 2, ay + 1, 1, 1); ctx.fillRect(x - 1, ay + 2, 1, 1); ctx.fillRect(x + 1, ay + 2, 1, 1); ctx.fillRect(x, ay + 3, 1, 1);
    ctx.fillStyle = u.selT > 0 && (t * 16 | 0) % 2 ? '#ffffff' : '#ffd23f';
    ctx.fillRect(x - 2, ay, 5, 1); ctx.fillRect(x - 1, ay + 1, 3, 1); ctx.fillRect(x, ay + 2, 1, 1);
    const name = T[lang()];
    const w = F.width(name);
    F.draw(ctx, name, clamp(x - Math.round(w / 2), 1, L.playW - w - 1), ay - 7, '#ffd23f', '#1a1206');
    // move target
    if (u.markT > 0 && u.tx !== null) {
      const mx = Math.round(u.tx), my = Math.round(u.ty);
      ctx.globalAlpha = Math.min(1, u.markT * 2);
      ctx.fillStyle = '#ffd23f';
      for (const [dx, dy] of [[-3, -1], [-2, -2], [3, -1], [2, -2], [-3, 1], [-2, 2], [3, 1], [2, 2]]) ctx.fillRect(mx + dx, my + dy, 1, 1);
      ctx.globalAlpha = 1;
    }
  }
  function frameHuman(u) {
    if (u.air && u.st === 'ok') return 1;
    if (u.st === 'ok' && u.moving > 3) return ((u.walkP | 0) % 2) ? 1 : 2;
    return 0;
  }

  // =====================================================================
  //                               GOAT
  // =====================================================================
  const GOAT_PAL = { W: '#f3f1ea', S: '#c9c3b3', O: '#8f8878', k: '#4a4036', H: '#8a7a5a', e: '#141414', n: '#e08f9c', b: '#d6d0c2', L: '#a8a090', h: '#2b2622' };
  const GOAT_BODY = [
    '.OO.....OWWWWWn',
    'OWWOOOOOOWWWOO.',
    'OWWWWWWWWWWWO..',
    '.OWWWWWWWWWWbb.',
    '.OSWWWWWWWSSOb.',
    '..OSSSSSSSSO...',
  ];
  const GOAT = sheet([
    ['..........kk...', '.........kHk...', '.........OWWO..', '........OWWWeO.'].concat(GOAT_BODY, ['..L..L..L..L...', '..h..h..h..h...']),
    ['..........kk...', '.........kHk...', '.........OWWO..', '........OWWWeO.'].concat(GOAT_BODY, ['..L.L....L.L...', '.h...h..h...h..']),
    ['..........kk...', '.........kHk...', '.........OWWO..', '........OWWWeO.'].concat(GOAT_BODY, ['...LL.....LL...', '...hh.....hh...']),
    ['...............', '...............', '...............', '...........kkk.', '.OO.......OWWHk', 'OWWOOOOOOOWWeWO', 'OWWWWWWWWWWWWWn', '.OWWWWWWWWWWOO.', '.OSWWWWWWWSSOb.', '..OSSSSSSSSO.b.', '..L..L..L..L...', '..h..h..h..h...'],
  ], GOAT_PAL, 7);
  const TMAX = 92;
  function mouth(u) { return { x: u.x + u.face * 7, y: u.y - 7 }; }

  function headbutt(u, x, y) {
    if (u.st !== 'ok' || u.butt || u.dash || u.cdA > 0) return;
    u.cdA = 0.35;
    u.face = x >= u.x ? 1 : -1;
    noise({ type: 'bandpass', f0: 900, f1: 300, q: 1.2, dur: 0.18, gain: 0.07, pan: pan(u.x) });
    const above = y < L.gy - 2 && y < u.y - 16;
    if (!above) {
      // a charge: longer toward a far target, steering to its depth (a car on the road, someone on the lawn)
      const onLane = !u.surf && !u.air;
      const ty = onLane && y >= L.gy ? clampLane(u.T, y) : null;
      u.dash = { t: clamp(Math.abs(x - u.x) / 210 + 0.1, 0.3, 0.75), dir: u.face, ty };
      u.tx = null;
      return;
    }
    // leap head first at a wall or at something in the air
    const hx = u.x + u.face * 7, hy = u.y - 7;
    const dy = Math.max(8, hy - y);
    const vy = Math.min(Math.sqrt(2 * G * dy), u.T.jump * 1.15);
    const tUp = vy / G;
    u.vx = clamp((x - hx) / Math.max(0.15, tUp), -230, 230);
    u.vy = -vy; u.air = true; u.surf = false; u.dropLane = false;
    u.butt = { x, y, t: 0 };
    u.tx = null;
  }
  function dent(u, x, y, dir) {
    own(u, () => {
      Wd().carve(x, y, 3.4, { debris: 18, speed: 60, vx: dir * 50, scorch: 0.4 });
      A().blast(x, y, 9, 160, { soft: true, noPanic: true });
    });
    GW.sfx.thud(x); GW.sfx.crumble(x, 30); FX().addShake(1.6); boing(x);
    for (let i = 0; i < 3; i++) FX().smoke(x, y, 'dust', rnd(1.5, 2.5));
    u.vx = -dir * 70;
    if (!u.air) { u.vy = -60; u.air = true; u.surf = false; } else u.vy = Math.min(u.vy, -40);
  }
  function goatDash(u, dt) {
    const d = u.dash;
    if (u.st !== 'ok') { u.dash = null; return; }
    d.t -= dt;
    u.vx = 210 * d.dir;
    if (d.ty !== null && d.ty !== undefined && !u.surf && !u.air) {
      const dy = d.ty - u.y, st = 160 * dt;
      u.y += Math.abs(dy) < st ? dy : Math.sign(dy) * st; u.ly = u.y;
    }
    const hx = u.x + d.dir * 7, hy = u.y - 6;
    if (u.surf && (sup(hx + d.dir, hy) || sup(hx + d.dir, hy - 2))) { dent(u, hx + d.dir, hy, d.dir); u.dash = null; return; }
    const AA = A();
    let hit = false;
    for (const s of AA.students) {
      if (!bumpable(s) || Math.abs(s.x - hx) > 6) continue;
      if (u.surf || u.air ? Math.abs((s.y - 5) - hy) > 8 : Math.abs(s.y - u.y) > 7) continue;
      AA.launch(s, d.dir * rnd(170, 250), -rnd(170, 240), d.dir * rnd(8, 15));
      hit = true;
    }
    if (!u.surf && !u.air) for (const c of AA.cars) {
      if ((c.state !== 'drive' && c.state !== 'wreck') || !c.spr) continue;
      if (Math.abs(c.x - hx) > c.spr.w / 2 + 2 || Math.abs(c.y - u.y) > 7) continue;
      c.state = 'fly'; c.vx = d.dir * rnd(110, 170); c.vy = -rnd(140, 190); c.va = d.dir * rnd(3, 6); c.t = 0;
      if (GW.sfx.honk) GW.sfx.honk(c.x);
      hit = true;
    }
    for (const o of UN.list) {
      if (o === u || o.dead || o.st !== 'ok') continue;
      if (Math.abs(o.x - hx) > o.T.hw + 3 || Math.abs((o.y - o.T.h / 2) - hy) > o.T.h / 2 + 4) continue;
      ragdoll(o, d.dir * 220 / o.T.mass, -200 / Math.sqrt(o.T.mass));
      hit = true;
    }
    if (hit) { boing(hx); GW.sfx.thud(hx); FX().addShake(0.8); }
    if (d.t <= 0) { u.dash = null; u.vx = d.dir * 50; }
  }
  function goatButt(u, dt) {
    const b = u.butt;
    if (u.st !== 'ok') { u.butt = null; return; }
    b.t += dt;
    const hx = u.x + u.face * 7, hy = u.y - 7;
    const d = Math.hypot(b.x - hx, b.y - hy);
    if (d < 6 || (b.t > 0.08 && u.vy > -15) || b.t > 1.3) {
      u.butt = null;
      if (Wd().anySolidNear(Math.round(hx), Math.round(hy), 2) || Wd().heapAt(hx, hy)) dent(u, hx + u.face, hy, u.face);
      else own(u, () => A().blast(hx, hy, 9, 200, { soft: true, noPanic: true }));
    }
  }
  function startTongue(u, x, y) {
    const m = mouth(u);
    u.face = x >= u.x ? 1 : -1;
    u.tongue = { len: 0, x: m.x, y: m.y, tx: x, ty: y, grab: null, kind: null, anchor: null, vx: 0, vy: 0, retract: false };
    noise({ type: 'bandpass', f0: 1500, f1: 500, q: 2, dur: 0.2, gain: 0.08, pan: pan(u.x) });
  }
  function tryGrab(u, tg, full) {
    const AA = A(), x = tg.x, y = tg.y;
    let best = null, bk = null, bd = 7;
    for (const s of AA.students) {
      if (s.state === 'inhole' || s.state === 'enter' || s.state === 'licked' || s.state === 'carried' || (s.alpha !== undefined && s.alpha < 0.5)) continue;
      const d = Math.hypot(s.x - x, (s.y - 5) - y);
      if (d < bd) { bd = d; best = s; bk = 's'; }
    }
    for (const c of AA.cars) {
      if (c.state === 'gone' || c.state === 'sink' || !c.spr) continue;
      const d = Math.max(0, Math.hypot(c.x - x, (c.y - 4) - y) - c.spr.w * 0.3);
      if (d < bd) { bd = d; best = c; bk = 'c'; }
    }
    for (const ch of Wd().chunks) {
      if (ch.back) continue;
      const d = Math.max(0, Math.hypot(ch.x - x, ch.y - y) - Math.min(ch.w, ch.h) * 0.5);
      if (d < bd) { bd = d; best = ch; bk = 'k'; }
    }
    for (const o of UN.list) {
      if (o === u || o.dead || o.st === 'gone' || o.licked) continue;
      const d = Math.max(0, Math.hypot(o.x - x, (o.y - o.T.h / 2) - y) - o.T.hw * 0.5);
      if (d < bd) { bd = d; best = o; bk = 'u'; }
    }
    if (best) {
      tg.grab = best; tg.kind = bk;
      tone({ type: 'sine', f0: 900, f1: 300, dur: 0.12, gain: 0.07, pan: pan(x) });
      if (bk === 'u' && best.tongue) releaseTongue(best, false);
      if (bk === 's') { best.bubble = 1.2; best.bubbleCh = '!'; }
      return true;
    }
    if (full && (Wd().solidAt(x, y) || Wd().heapAt(x, y))) {
      // sticky tongue on a wall: the goat hauls itself up
      tg.anchor = { x: Math.round(x), y: Math.round(y) };
      noise({ type: 'bandpass', f0: 600, q: 2, dur: 0.12, gain: 0.1, pan: pan(x) });
      return true;
    }
    return false;
  }
  function carry(u, tg) {
    const g = tg.grab, AA = A();
    if (tg.kind === 's') {
      if (!AA.students.includes(g) || g.state === 'fly' || g.state === 'inhole' || g.state === 'enter' || g.state === 'carried') return false;
      g.state = 'licked'; g.x = tg.x; g.y = tg.y + 9; g.vx = 0; g.vy = 0; g.alpha = 1;
      if (!(g.bubble > 0) && Math.random() < 0.02) { g.bubble = 0.8; g.bubbleCh = '!'; }
      return true;
    }
    if (tg.kind === 'c') {
      if (!AA.cars.includes(g) || g.state === 'gone' || g.state === 'sink') return false;
      const ground = g.lane === 0 ? L.carLaneFar : L.carLaneNear;
      g.state = 'fly'; g.x = tg.x; g.y = Math.min(tg.y + 6, ground - 1); g.vx = 0; g.vy = 0; g.va = 0;
      g.ang = clamp(tg.vx * 0.003, -0.6, 0.6) + Math.sin(GW.realT * 7) * 0.08;
      return true;
    }
    if (tg.kind === 'k') {
      const W0 = Wd();
      if (!W0.chunks.includes(g)) return false;
      const ext = Math.max(g.w, g.h) / 2;
      const floor = Math.min(L.gy, W0.heapTop[clamp(Math.round(tg.x), 0, L.W - 1)]);
      g.x = tg.x; g.y = Math.min(tg.y + Math.min(g.w, g.h) * 0.3, floor - ext - 2); g.vx = 0; g.vy = 0; g.va *= 0.9;
      return true;
    }
    if (tg.kind === 'u') {
      if (g.dead || g.st === 'gone') return false;
      g.st = 'rag'; g.licked = true; g.air = true; g.surf = false; g.dropLane = false;
      g.x = tg.x; g.y = tg.y + g.T.h * 0.6; g.vx = 0; g.vy = 0; g.ang = Math.sin(GW.realT * 6) * 0.4;
      return true;
    }
    return false;
  }
  function releaseTongue(u, fling) {
    const tg = u.tongue;
    if (!tg) return;
    const vx = fling ? clamp(tg.vx, -430, 430) : 0, vy = fling ? clamp(tg.vy - 30, -480, 320) : 0;
    const g = tg.grab, AA = A();
    if (g) {
      if (tg.kind === 's' && g.state === 'licked') {
        if (g.y > g.ly) g.ly = clamp(g.y, L.gy + 3, L.H - 3);
        g.state = 'walk';
        AA.launch(g, vx, Math.min(vy, -20), rnd(-12, 12));
      } else if (tg.kind === 'c' && AA.cars.includes(g)) {
        g.state = 'fly'; g.vx = vx * 0.8; g.vy = vy * 0.8; g.va = rnd(-4, 4); g.t = 0;
        if (g.y > (L.carLaneFar + L.carLaneNear) / 2) g.lane = 1; else if (g.y > L.gy + 20) g.lane = 0;
      } else if (tg.kind === 'k') { g.vx = vx; g.vy = vy; g.va = rnd(-2, 2); }
      else if (tg.kind === 'u') { g.licked = false; ragdoll(g, vx, vy); }
    }
    if (tg.anchor && fling) { u.vy = Math.min(u.vy, 0) - 90; u.vx += sgn(Wp.mx - u.x) * 40; }
    tg.grab = null; tg.anchor = null; tg.retract = true;
    u.anchored = false;
  }
  function tongueUpdate(u, dt) {
    const tg = u.tongue;
    if (!tg.retract && u.st !== 'ok') releaseTongue(u, false);
    const m = mouth(u);
    if (tg.retract) {
      tg.len -= 560 * dt;
      if (tg.len <= 0) { u.tongue = null; return; }
      const dx = tg.x - m.x, dy = tg.y - m.y, d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, tg.len / d);
      tg.x = m.x + dx * k; tg.y = m.y + dy * k;
      return;
    }
    if (tg.anchor) {
      const a = tg.anchor;
      if (!Wd().solidAt(a.x, a.y) && !Wd().heapAt(a.x, a.y)) { releaseTongue(u, false); return; }
      tg.x = a.x; tg.y = a.y;
      const dx = a.x - m.x, dy = a.y - m.y, d = Math.hypot(dx, dy) || 1;
      tg.len = d;
      if (d > TMAX * 1.4) { releaseTongue(u, false); return; }
      u.air = true; u.surf = false; u.anchored = true; u.dropLane = false;
      const k = 38, c = 5.5;
      u.vx += (dx / d * k * Math.max(0, d - 3) - u.vx * c) * dt;
      u.vy += (dy / d * k * Math.max(0, d - 3) - u.vy * c) * dt - G * 0.93 * dt;
      u.face = dx >= 0 ? 1 : -1;
      return;
    }
    let dx = tg.tx - m.x, dy = tg.ty - m.y, d = Math.hypot(dx, dy) || 1;
    if (d > TMAX) { dx *= TMAX / d; dy *= TMAX / d; d = TMAX; }
    if (!tg.grab) {
      tg.len = Math.min(d, tg.len + 520 * dt);
      const k = tg.len / d;
      const nx = m.x + dx * k, ny = m.y + dy * k;
      tg.vx = (nx - tg.x) / Math.max(dt, 1e-3); tg.vy = (ny - tg.y) / Math.max(dt, 1e-3);
      tg.x = nx; tg.y = ny;
      tryGrab(u, tg, tg.len >= d - 0.5);
    } else {
      const wx = m.x + dx, wy = m.y + dy, k = Math.min(1, dt * 14);
      const nx = tg.x + (wx - tg.x) * k, ny = tg.y + (wy - tg.y) * k;
      tg.vx = lerp(tg.vx, (nx - tg.x) / Math.max(dt, 1e-3), 0.4); tg.vy = lerp(tg.vy, (ny - tg.y) / Math.max(dt, 1e-3), 0.4);
      tg.x = nx; tg.y = ny;
      tg.len = Math.hypot(tg.x - m.x, tg.y - m.y);
      if (!carry(u, tg)) { tg.grab = null; tg.retract = true; }
    }
    u.face = tg.x >= u.x ? 1 : -1;
  }
  function drawTongue(ctx, u) {
    const tg = u.tongue;
    if (!tg || u.st === 'gone') return;
    const m = mouth(u);
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(tg.x - m.x), Math.abs(tg.y - m.y))));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(lerp(m.x, tg.x, i / n)), y = Math.round(lerp(m.y, tg.y, i / n));
      ctx.fillStyle = '#c84a68'; ctx.fillRect(x, y + 1, 1, 1);
      ctx.fillStyle = i % 3 ? '#e8708e' : '#ff9db5'; ctx.fillRect(x, y, 1, 1);
    }
    rect(ctx, tg.x - 1, tg.y - 1, 3, 3, '#e8708e'); rect(ctx, tg.x - 1, tg.y - 1, 2, 1, '#ffc2d2');
  }

  // =====================================================================
  //                       SOLDIER, GRENADIER, STAND USER
  // =====================================================================
  const SOLDIER = sheet([
    ['..hhh....', '.hHHHh...', '..ssk....', '..sss....', '.uvvvu...', '.uvvvgggG', '.uvvvug..', '..uuu....', '..UUU....', '..U.U....', '..U.U....', '..k.k....'],
    ['..hhh....', '.hHHHh...', '..ssk....', '..sss....', '.uvvvu...', '.uvvvgggG', '.uvvvug..', '..uuu....', '..UUU....', '.UU.U....', '.U...U...', '.k...k...'],
    ['..hhh....', '.hHHHh...', '..ssk....', '..sss....', '.uvvvu...', '.uvvvgggG', '.uvvvug..', '..uuu....', '..UUU....', '..UU.....', '..UU.....', '..kk.....'],
  ], { h: '#4b5a33', H: '#64764a', s: '#d6a57c', k: '#1b1c1e', u: '#5b6b40', U: '#45532f', v: '#3b4529', g: '#26272b', G: '#5a5e66' }, 3);
  const GREN = sheet([
    ['...hhh....', '..hHHHh...', '...ssk....', 'TTTTTTTTTd', 'tTTTTTTTTd', '..uvvvu...', '..uvvvu...', '...uuu....', '...UUU....', '...U.U....', '...U.U....', '...k.k....'],
    ['...hhh....', '..hHHHh...', '...ssk....', 'TTTTTTTTTd', 'tTTTTTTTTd', '..uvvvu...', '..uvvvu...', '...uuu....', '...UUU....', '..UU.U....', '..U...U...', '..k...k...'],
    ['...hhh....', '..hHHHh...', '...ssk....', 'TTTTTTTTTd', 'tTTTTTTTTd', '..uvvvu...', '..uvvvu...', '...uuu....', '...UUU....', '...UU.....', '...UU.....', '...kk.....'],
  ], { h: '#8a7a4a', H: '#a8955e', s: '#c99067', k: '#1b1c1e', u: '#7a6a48', U: '#5e5136', v: '#4a4030', T: '#4f5a3a', t: '#3a4228', d: '#1b1c1e' }, 4);
  const USER = sheet([
    ['..HHHH.', '.HHHHHH', '..Hssk.', '...sss.', '..CccC.', '.CCyCC.', '.CCyCCs', '.CCCCC.', '.CCCCC.', '.CC.CC.', '..P.P..', '..P.P..', '..F.F..'],
    ['..HHHH.', '.HHHHHH', '..Hssk.', '...sss.', '..CccC.', '.CCyCC.', '.CCyCCs', '.CCCCC.', '.CCCCC.', '.CC.CC.', '.P...P.', '.P...P.', '.F...F.'],
    ['..HHHH.', '.HHHHHH', '..Hssk.', '...sss.', '..CccC.', '.CCyCC.', '.CCyCCs', '.CCCCC.', '.CCCCC.', '.CCCC..', '..PP...', '..PP...', '..FF...'],
  ], { H: '#151519', s: '#e0b08a', k: '#151519', C: '#20263f', c: '#33406a', y: '#ffd23f', P: '#1a1d2a', F: '#0e0e10' }, 3);
  const SPIRIT = sheet([
    ['...hhhhh...', '..hPPPPPh..', '..hPpePeh..', '..hPPPPPh..', '...DPPPD...', '.pPPPPPPPp.', 'pPPDpPpDPPp', 'PP.PPDPP.PP', 'gg.PPPPP.gg', 'gg.DPPPD.gg', '....PPP....', '...PP.PP...', '...P...P...', '...D...D...'],
  ], { h: '#2a1a60', P: '#6c4fd0', p: '#9c84f0', D: '#3d2a8a', e: '#ffe14a', g: '#ffd23f' }, 5);

  function rifleShot(u) {
    u.face = u.aimX >= u.x ? 1 : -1;
    const mx = u.x + u.face * 6, my = u.y - 6;
    const d = Math.hypot(u.aimX - mx, u.aimY - my), sp = 1.2 + d * 0.025;
    const tx = u.aimX + rnd(-sp, sp), ty = u.aimY + rnd(-sp, sp);
    GW.sfx.shot(mx);
    tracer(mx, my, tx, ty, '#ffe7a0');
    own(u, () => FX().impact(tx, ty, 1.1));
    FX().light(mx, my, 12, [255, 210, 130], 0.5, 0.05);
    FX().spark(mx - u.face * 3, my, -u.face * rnd(15, 35), -rnd(40, 70), 0.35, '#d9b04a');
    u.flashT = 0.05;
  }
  function fireRocket(u, x, y) {
    u.cdA = 0.95;
    u.face = x >= u.x ? 1 : -1;
    const mx = u.x + u.face * 7, my = u.y - 8, bx = u.x - u.face * 5;
    GW.sfx.rocket(mx);
    for (let i = 0; i < 9; i++) FX().smoke(bx, my, 'smoke', rnd(1.5, 2.5), -u.face * rnd(20, 60), rnd(-10, 5), rnd(0.8, 1.6));
    for (let i = 0; i < 8; i++) FX().fire(bx, my, -u.face * rnd(40, 90), rnd(-15, 15), rnd(0.08, 0.2), 1);
    own(u, () => A().blast(bx - u.face * 4, my, 8, 90, { soft: true, noPanic: true }));
    rocketEnt('unit_grenadier', mx, my, x, y, 11, '#d43a2a');
    u.flashT = 0.08;
  }
  function rocketJump(u, x) {
    if (u.air) return false;
    own(u, () => FX().explode(u.x - u.face * 2, u.y + 1, 5, { fire: false, shake: 3, debris: 30 }));
    u.vy = -300; u.air = true; u.surf = false; u.dropLane = false; u.tx = null;
    u.vx = clamp((x - u.x) * 0.9, -90, 90);
    u.rj = 1.1;
    say(u, 'ЙИИХА!', 'YEEHAW!', 1.4);
    return true;
  }

  // stand user: the spirit floats to the target and punches very fast
  const REACH = 66;
  function reachPoint(u, x, y) {
    const ox = u.x, oy = u.y - 9, dx = x - ox, dy = y - oy, d = Math.hypot(dx, dy);
    if (d <= REACH) return { x, y, far: false };
    return { x: ox + dx * REACH / d, y: oy + dy * REACH / d, far: d > REACH + 10 };
  }
  function standPunch(u, x, y) {
    const px = x + rnd(-5, 5), py = y + rnd(-5, 5), f = u.sface;
    own(u, () => {
      if (Wd().solidAt(px, py) || Wd().heapAt(px, py)) Wd().carve(px, py, rnd(1.3, 2.1), { debris: 3, speed: 70, scorch: 0, vx: f * 50 });
      if (Math.random() < 0.35) A().blast(px, py, 11, 190, { soft: true, noPanic: true });
    });
    if (Math.random() < 0.5) FX().spark(px, py, f * rnd(20, 90), rnd(-60, 20), rnd(0.08, 0.2), '#e8d8ff');
    noise({ type: 'bandpass', f0: rnd(700, 1100), q: 1.5, dur: 0.03, gain: 0.06, pan: pan(px) });
    u.fists.push({ x: px, y: py, t: 0.08 });
    if (u.fists.length > 10) u.fists.shift();
    for (const c of A().cars) {
      if ((c.state !== 'drive' && c.state !== 'wreck') || !c.spr) continue;
      if (Math.abs(c.x - px) > c.spr.w / 2 + 2 || Math.abs(c.y - 4 - py) > 7) continue;
      c.punch = (c.punch || 0) + 1;
      if (c.state === 'drive') c.cur = 0;
      if (c.punch > 10) { c.state = 'fly'; c.vx = f * rnd(150, 220); c.vy = -rnd(120, 180); c.va = f * rnd(4, 8); c.t = 0; c.punch = 0; }
    }
    if (Math.random() < 0.15) FX().addShake(0.6);
  }
  function standFinisher(u, x, y) {
    const f = u.sface;
    own(u, () => {
      Wd().carve(x, y, 8, { debris: 110, speed: 170, vx: f * 130, core: 5.5, scorch: 0.5 });
      A().blast(x, y, 42, 420);
    });
    for (const c of A().cars) if (c.spr && (c.state === 'drive' || c.state === 'wreck') && Math.hypot(c.x - x, c.y - 4 - y) < 34) { c.state = 'fly'; c.vx = f * rnd(180, 260); c.vy = -rnd(150, 220); c.va = f * rnd(5, 9); c.t = 0; }
    FX().ring(x, y, 46, 220, '#d9c8ff'); FX().flash(0.12, '#e8dcff'); FX().addShake(5);
    FX().light(x, y, 60, [200, 170, 255], 0.8, 0.3);
    GW.sfx.boom(x, 6); GW.sfx.thud(x);
    say(u, 'ORA!', 'ORA!', 1.2);
  }
  function standTick(u, dt) {
    u.oraT -= dt;
    for (let i = u.fists.length - 1; i >= 0; i--) { u.fists[i].t -= dt; if (u.fists[i].t <= 0) u.fists.splice(i, 1); }
    let tx, ty;
    if (u.st !== 'ok') { u.bar = 0; u.big = null; }
    if (u.big) {
      const b = u.big; b.t += dt;
      u.sface = b.x >= u.x ? 1 : -1;
      const p = reachPoint(u, b.x, b.y);
      tx = p.x - u.sface * 7; ty = p.y + 4;
      if (b.t >= 0.45) { standFinisher(u, p.x, p.y); u.big = null; }
    } else if (u.bar > 0) {
      u.bar -= dt;
      u.sface = u.barX >= u.x ? 1 : -1;
      const p = reachPoint(u, u.barX, u.barY);
      tx = p.x - u.sface * 7; ty = p.y + 4;
      if (p.far && u.st === 'ok' && !u.air && !u.surf && u.tx === null && !u.kb) moveTo(u, u.barX - u.sface * 40, u.y, false, true);
      if (Math.hypot(u.sx - tx, u.sy - ty) < 10) { u.pT -= dt; let n = 0; while (u.pT <= 0 && n++ < 4) { u.pT += 0.035; standPunch(u, p.x, p.y); } }
    } else {
      tx = u.x - u.face * 6; ty = u.y - 12 + Math.sin(u.t * 2.2) * 1.2; u.sface = u.face;
    }
    const k = Math.min(1, dt * (u.bar > 0 || u.big ? 16 : 7));
    u.sx += (tx - u.sx) * k; u.sy += (ty - u.sy) * k;
  }
  function drawStand(ctx, u, t) {
    const fighting = u.bar > 0 || u.big;
    const a = u.st === 'ok' ? (fighting ? 0.9 : 0.62) : 0.25;
    ctx.save();
    ctx.globalAlpha = a * (0.9 + 0.1 * Math.sin(t * 13));
    const grow = u.big ? Math.min(1, u.big.t / 0.45) : 0;
    ctx.translate(Math.round(u.sx), Math.round(u.sy + Math.sin(t * 3) * 0.8));
    if (grow) ctx.scale(1 + grow * 0.35, 1 + grow * 0.35);
    blit(ctx, SPIRIT, 0, u.sface);
    ctx.restore();
    if (u.fists.length) {
      const sx = u.sx + u.sface * 4, sy = u.sy - 8;
      for (const f of u.fists) {
        ctx.globalAlpha = 0.45; line(ctx, sx, sy, f.x - u.sface * 2, f.y, 1, '#9c84f0');
        ctx.globalAlpha = 1; rect(ctx, f.x - 1, f.y - 1, 3, 3, '#ffd23f'); rect(ctx, f.x - 1, f.y - 1, 3, 1, '#fff2b0');
      }
      ctx.globalAlpha = 1;
    }
    if (u.big && (t * 20 | 0) % 2) rect(ctx, u.big.x - 1, u.big.y - 1, 3, 3, '#ffffff');
  }

  // =====================================================================
  //                                 MECH
  // =====================================================================
  function cracks(x, y, n, l0, l1) {
    const W0 = Wd();
    for (let k = 0; k < n; k++) {
      let px = x, py = y;
      const a = rnd(0, Math.PI * 2), len = rnd(l0, l1);
      const cx = Math.cos(a), cy = Math.sin(a) * 0.35;
      for (let i = 0; i < len; i++) {
        px += cx + rnd(-0.4, 0.4); py += cy + rnd(-0.25, 0.25);
        if (py < L.gy + 1) break;
        W0.decalDot(Math.round(px), Math.round(py), i % 3 ? '#3b342d' : '#5a5046');
      }
    }
    // decalDot marks the world dirty without a hit time; without this the auto rebuild would start at once
    if (!W0.quiet) W0.lastHit = performance.now() / 1000;
  }
  function footstep(u, fx, big) {
    const y = u.y;
    tone({ type: 'sine', f0: 70, f1: 36, dur: 0.16, gain: big ? 0.3 : 0.16, pan: pan(fx) });
    noise({ type: 'lowpass', f0: 260, f1: 90, dur: 0.14, gain: big ? 0.25 : 0.11, pan: pan(fx) });
    FX().addShake(big ? 2 : 0.7);
    dust(fx, y, 3, 3);
    own(u, () => {
      if (u.surf) Wd().carve(fx, y + 1, 2.2, { debris: 6, speed: 30, scorch: 0 });
      else if (big || Math.random() < 0.5) cracks(fx, y, big ? 4 : 1, 5, 12);
      A().blast(fx, y - 2, 12, 120, { soft: true, noPanic: true });
    });
    for (const c of A().cars) if (c.state === 'drive' && c.spr && Math.abs(c.x - fx) < c.spr.w / 2 + 3 && Math.abs(c.y - y) < 6) crush(c);
  }
  function mechSalvo(u, x, y) {
    u.cdA = 0.7;
    u.face = x >= u.x ? 1 : -1;
    noise({ type: 'lowpass', f0: 900, f1: 200, dur: 0.25, gain: 0.15, pan: pan(u.x) });
    for (let k = 0; k < 2; k++) {
      const side = k ? 1 : -1;
      WU.add({
        k: 'umissile', w: 'unit_mech', x: u.x + side * 6, y: u.y - 34, vx: side * 25 + u.face * 15, vy: -150, t: -k * 0.12, sp: 150, side, started: false, owner: u,
        tx: x + rnd(-5, 5), ty: y + rnd(-4, 4),
        update(dt) {
          const e = this;
          e.t += dt;
          if (e.t < 0) { e.x = e.owner.x + e.side * 6; e.y = e.owner.y - 34; return true; }
          if (!e.started) { e.started = true; GW.sfx.rocket(e.x); }
          const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy) || 1;
          if (d < 5 || e.t > 3.2) { FX().explode(e.x, e.y, 8); return false; }
          e.sp = Math.min(330, e.sp + 260 * dt);
          const turn = Math.min(1, dt * (2 + e.t * 7));
          e.vx += (dx / d * e.sp - e.vx) * turn; e.vy += (dy / d * e.sp - e.vy) * turn;
          if (Math.hypot(e.vx, e.vy) * dt >= d) { FX().explode(e.tx, e.ty, 8); return false; }
          e.x += e.vx * dt; e.y += e.vy * dt;
          const v = Math.hypot(e.vx, e.vy) || 1;
          FX().smoke(e.x - e.vx / v * 3, e.y - e.vy / v * 3, 'smoke', 1.3, rnd(-3, 3), rnd(-5, 1), rnd(0.8, 1.5));
          return true;
        },
        draw(ctx) {
          if (this.t < 0) return;
          const v = Math.hypot(this.vx, this.vy) || 1, ux = this.vx / v, uy = this.vy / v;
          ctx.fillStyle = '#c9ced6';
          for (let k = 0; k < 4; k++) ctx.fillRect(Math.round(this.x - ux * k), Math.round(this.y - uy * k), 1, 1);
          rect(ctx, this.x, this.y, 1, 1, '#d43a2a');
        },
        drawE(ctx, t) {
          if (this.t < 0) return;
          const v = Math.hypot(this.vx, this.vy) || 1;
          rect(ctx, this.x - this.vx / v * 4, this.y - this.vy / v * 4, 1, 1, (t * 30 | 0) % 2 ? '#ffc23d' : '#ff7b1c');
        },
      });
    }
  }
  function slamImpact(u) {
    u.slam = false;
    const x = u.x, y = u.y;
    own(u, () => {
      if (u.surf) Wd().carve(x, y + 2, 8, { debris: 70, speed: 100, scorch: 0.6, core: 6 });
      else { Wd().crater(x, y + 1, 8); cracks(x, y, 8, 12, 26); }
      A().blast(x, y - 3, 60, 300);
    });
    for (const c of A().cars) {
      if (!c.spr || (c.state !== 'drive' && c.state !== 'wreck')) continue;
      if (Math.abs(c.x - x) < 46 && Math.abs(c.y - y) < 26) { c.state = 'fly'; c.vx = sgn(c.x - x) * rnd(40, 90); c.vy = -rnd(120, 200); c.va = rnd(-4, 4); c.t = 0; }
    }
    FX().ring(x, y, 60, 170, '#fff2c0'); FX().addShake(7);
    for (let i = 0; i < 24; i++) { const a = rnd(0, Math.PI * 2); FX().smoke(x + Math.cos(a) * 6, y - 1, 'dust', rnd(2.5, 4), Math.cos(a) * rnd(30, 70), -rnd(5, 25), rnd(0.8, 1.6)); }
    GW.sfx.boom(x, 7); GW.sfx.thud(x);
  }
  function drawMech(ctx, u, t) {
    const f = u.face, mv = u.st === 'ok' && !u.air && u.moving > 2, p = u.walkP;
    const bob = mv ? Math.round(Math.abs(Math.sin(p)) * 1.4) : 0;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(f > 0 ? x : -x - w + 1, y, w, h); };
    const by = -29 - bob;
    const legs = [];
    for (let i = 0; i < 2; i++) {
      const ph = p + i * Math.PI;
      const hipX = (i ? 3 : -3) * f, hipY = by + 13;
      let fx = (i ? 4 : -4) * f + (mv ? Math.sin(ph) * 5 * f : 0);
      let lift = mv ? Math.max(0, -Math.cos(ph)) * 3 : 0;
      if (u.air) { fx = (i ? 6 : -3) * f; lift = 2; }
      legs.push({ hipX, hipY, fx, fy: -lift, kx: (hipX + fx) / 2 + f * 3, ky: (hipY - lift) / 2 - 1 });
    }
    const leg = (lg, col, colD) => {
      line(ctx, lg.hipX, lg.hipY, lg.kx, lg.ky, 3, col);
      line(ctx, lg.kx, lg.ky, lg.fx, lg.fy - 2, 3, colD);
      ctx.fillStyle = colD; ctx.fillRect(Math.round(lg.fx) - 3, Math.round(lg.fy) - 2, 7, 2);
      ctx.fillStyle = '#26282d'; ctx.fillRect(Math.round(lg.fx) - 3, Math.round(lg.fy), 7, 1);
      ctx.fillStyle = '#b4bcc8'; ctx.fillRect(Math.round(lg.kx) - 1, Math.round(lg.ky) - 1, 2, 2);
    };
    leg(legs[0], '#4b525c', '#3c414c');
    // missile pods, antenna
    R(-9, by - 5, 7, 5, '#5a6170'); R(2, by - 5, 7, 5, '#5a6170');
    R(-9, by - 5, 7, 1, '#8790a0'); R(2, by - 5, 7, 1, '#8790a0');
    if (u.cdA < 0.25) for (const mx of [-8, -5, 3, 6]) R(mx, by - 6, 1, 1, '#d43a2a');
    R(-7, by - 9, 1, 4, '#3c414c'); R(-7, by - 10, 1, 1, '#d43a2a');
    // torso
    R(-10, by, 21, 11, '#8790a0');
    R(-10, by, 21, 1, '#b4bcc8');
    R(-10, by + 9, 21, 2, '#5a6170');
    for (let i = -10; i <= 10; i += 2) R(i, by + 10, 1, 1, '#e8c21a');
    R(-11, by + 2, 1, 7, '#5a6170'); R(11, by + 2, 1, 7, '#5a6170');
    R(-8, by + 3, 6, 1, '#6b7380'); R(-8, by + 5, 6, 1, '#6b7380'); R(-8, by + 7, 6, 1, '#6b7380');
    R(3, by + 2, 6, 4, '#2c3e4f'); R(4, by + 3, 4, 2, '#7fe8ff'); R(4, by + 3, 1, 1, '#e8fdff');
    // arm cannon
    R(9, by + 4, 3, 4, '#5a6170'); R(12, by + 5, 6, 2, '#3c414c'); R(17, by + 5, 1, 2, '#1c1d22');
    R(-5, by + 11, 11, 3, '#3c414c');
    leg(legs[1], '#8790a0', '#6b7380');
  }

  // =====================================================================
  //                                 TANK
  // =====================================================================
  function tankShell(u, x, y) {
    u.cdA = 1.05;
    const c = Math.cos(u.tur), s = Math.sin(u.tur);
    const px = u.x - u.face, py = u.y - 12;
    const mx = px + c * 16, my = py + s * 16;
    u.recoil = 3; u.flashT = 0.07;
    WU.add({
      k: 'ushell', w: 'unit_tank', x: mx, y: my, tx: x, ty: y, v: 540, t: 0,
      update(dt) {
        const e = this;
        e.t += dt;
        const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy), st = e.v * dt;
        if (d <= st || e.t > 2) { FX().explode(e.tx, e.ty, 12, { shake: 5 }); return false; }
        e.ux = dx / d; e.uy = dy / d;
        e.x += e.ux * st; e.y += e.uy * st;
        return true;
      },
      draw(ctx) { rect(ctx, this.x, this.y, 2, 2, '#2b2d31'); },
      drawE(ctx) { if (this.ux === undefined) return; ctx.globalAlpha = 0.6; line(ctx, this.x - this.ux * 6, this.y - this.uy * 6, this.x, this.y, 1, '#ffd27a'); ctx.globalAlpha = 1; },
    });
    for (let i = 0; i < 22; i++) { const a = u.tur + rnd(-0.35, 0.35), sp = rnd(30, 160); FX().fire(mx, my, Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.08, 0.22), Math.random() < 0.5 ? 2 : 1); }
    for (let i = 0; i < 8; i++) FX().smoke(mx + c * rnd(0, 6), my + s * rnd(0, 6), 'smoke', rnd(2, 3.2), c * rnd(10, 40) + rnd(-8, 8), s * rnd(10, 40) - rnd(4, 14), rnd(1.2, 2.4));
    dust(u.x, u.y, 16, 6);
    FX().light(mx, my, 40, [255, 200, 120], 0.8, 0.12);
    FX().addShake(2.5);
    noise({ type: 'lowpass', f0: 2600, f1: 80, dur: 0.7, gain: 0.6, pan: pan(mx) });
    tone({ type: 'sine', f0: 80, f1: 30, dur: 0.45, gain: 0.45, pan: pan(mx) });
    own(u, () => A().blast(mx + c * 8, my + s * 8, 12, 120, { soft: true, noPanic: true }));
  }
  function tankTick(u, dt) {
    u.recoil = Math.max(0, u.recoil - dt * 8);
    u.tread += u.moving * dt * (u.face);
    let ax = u.aimX, ay = u.aimY;
    const sel = Wp.LIST[Wp.sel];
    if (u === UN.active && sel && sel.cat === 'unit' && (Wp.mx || Wp.my)) { ax = Wp.mx; ay = Wp.my; }
    const px = u.x - u.face, py = u.y - 12;
    let want = Math.atan2(ay - py, ax - px);
    if (want > 0.3 && want < Math.PI - 0.3) want = want < Math.PI / 2 ? 0.3 : Math.PI - 0.3;
    let d = want - u.tur;
    d = (((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    if (u.st === 'ok') u.tur += clamp(d, -2.8 * dt, 2.8 * dt);
    if (u.queue > 0) {
      u.queue -= dt;
      if (u.cdA <= 0 && Math.abs(d) < 0.12 && u.st === 'ok') { tankShell(u, ax, ay); u.queue = 0; }
    }
    if (u.st !== 'ok') return;
    u.snd = (u.snd || 0) - dt;
    if (u.snd <= 0 && (u === UN.active || u.moving > 2)) { u.snd = u.moving > 2 ? 0.13 : 0.26; tone({ type: 'sawtooth', f0: u.moving > 2 ? 50 : 38, f1: 34, dur: 0.1, gain: 0.04, pan: pan(u.x) }); }
    if (Math.random() < dt * (u.moving > 2 ? 10 : 3)) FX().smoke(u.x - u.face * 16, u.y - 8, 'dark', rnd(1.2, 2), -u.face * rnd(4, 12), rnd(-12, -5), rnd(0.8, 1.6));
    if (u.nitro > 0) {
      u.nitro -= dt; u.face = u.nitroDir; u.tx = null;
      const m = 3 + u.T.hw;
      u.x = clamp(u.x + u.nitroDir * 150 * dt, m, L.playW - m);
      for (let i = 0; i < 3; i++) FX().fire(u.x - u.face * 17, u.y - 6 + rnd(-1, 1), -u.face * rnd(60, 120), rnd(-10, 10), rnd(0.08, 0.18), 1);
      if (Math.random() < 0.6) FX().smoke(u.x - u.face * rnd(-12, 14), u.y, 'dust', rnd(1.5, 2.5), -u.face * 30, rnd(-8, -2), rnd(0.6, 1.2));
      FX().shake = Math.max(FX().shake, 0.8);
      if (u.x <= m + 0.5 || u.x >= L.playW - m - 0.5) u.nitro = 0;
    }
  }
  function drawTank(ctx, u, t) {
    const f = u.face;
    const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(f > 0 ? x : -x - w + 1, y, w, h); };
    const vib = u.moving > 2 ? ((t * 20) | 0) % 2 : 0;
    R(-15, -4, 30, 5, '#26272b'); R(-16, -3, 1, 3, '#26272b'); R(15, -3, 1, 3, '#26272b');
    const ph = ((Math.round(u.tread) % 3) + 3) % 3;
    for (let i = ph; i < 30; i += 3) { R(-15 + i, -4, 1, 1, '#4a4e55'); R(14 - i, 0, 1, 1, '#4a4e55'); }
    for (let wx = -12; wx <= 10; wx += 5) { R(wx, -2, 3, 2, '#5b606a'); R(wx + 1, -2, 1, 1, '#8d929a'); }
    const hy = -5 - vib;
    R(-16, hy - 3, 32, 3, '#b09a5e'); R(-16, hy - 3, 32, 1, '#cdb878'); R(-16, hy - 1, 32, 1, '#8a7442');
    R(14, hy - 4, 4, 2, '#b09a5e'); R(16, hy - 2, 2, 1, '#8a7442');
    R(-17, hy - 4, 3, 1, '#8a7442'); R(-13, hy - 4, 26, 1, '#bfa96a');
    R(-12, hy - 2, 3, 1, '#6e5c32'); R(-7, hy - 2, 3, 1, '#6e5c32');
    const ty = hy - 5;
    R(-8, ty - 3, 13, 4, '#b09a5e'); R(-7, ty - 4, 10, 1, '#bfa96a'); R(-8, ty - 3, 13, 1, '#cdb878'); R(-9, ty - 2, 1, 3, '#8a7442');
    R(-5, ty - 7, 3, 2, '#4b5a33'); R(-5, ty - 5, 3, 1, '#d6a57c'); R(-6, ty - 4, 5, 1, '#6e5c32');
    const c = Math.cos(u.tur), s = Math.sin(u.tur), pvx = -f, pvy = ty - 2;
    const bl = 15 - Math.min(3, u.recoil);
    for (let k = 3; k <= bl; k++) { rect(ctx, pvx + c * k, pvy + s * k, 1, 1, '#6e5c32'); rect(ctx, pvx + c * k - s, pvy + s * k + c, 1, 1, '#8a7442'); }
    rect(ctx, pvx + c * bl - 1, pvy + s * bl - 1, 2, 2, '#4a3e22');
  }

  // =====================================================================
  //                             UNIT TYPES
  // =====================================================================
  const TYPES = UN.TYPES = {
    goat: {
      ru: 'КОЗЁЛ', en: 'GOAT', hw: 7, h: 11, foot: 3, speed: 40, run: 86, jump: 228, dbl: true, jump2: 175, air: 105, step: 7, reach: 50, mass: 0.9, fear: 22, stride: 0.45, cdS: 1.0, anyState: true,
      hint: ['КЛИК: БЕГ / БОДАТЬ  ДЕРЖИ: ЯЗЫК', 'CLICK: RUN / HEADBUTT  HOLD: TONGUE'], sp: ['КУВЫРОК', 'FLOP'],
      press(u, x, y) { u.pressX = x; u.pressY = y; },
      hold(u, x, y, dt, ht) { if (!u.tongue && ht > 0.18) startTongue(u, x, y); if (u.tongue && !u.tongue.retract) { u.tongue.tx = x; u.tongue.ty = y; } },
      release(u, x, y, ht) { if (u.tongue && !u.tongue.retract) releaseTongue(u, true); else if (ht < 0.25 && !u.tongue) headbutt(u, u.pressX, u.pressY); },
      special(u) {
        if (u.tongue && !u.tongue.retract) releaseTongue(u, false);
        ragdoll(u, u.face * rnd(50, 100), -rnd(170, 230), u.face * rnd(11, 17), true);
        bleat(u.x, true); say(u, 'БЕЕЕЕ!', 'BAAAA!', 1.4);
      },
      onSpawn(u) { bleat(u.x, false); say(u, 'БЕЕ!', 'BAA!', 1.2); },
      busy(u) { return !!u.dash || !!u.anchored; },
      push(u) { return u.moving > 62 ? 130 : 0; },
      tick(u, dt) {
        if (u.dash) goatDash(u, dt);
        if (u.butt) goatButt(u, dt);
        if (u.tongue) tongueUpdate(u, dt);
        if (u === UN.active && u.st === 'ok' && !u.tongue && Math.random() < dt * 0.035) bleat(u.x, false);
      },
      draw(ctx, u, t) {
        let f = 0;
        if (u.butt || u.dash) f = 3;
        else if (u.st === 'down') f = 1 + ((t * 8 | 0) % 2);
        else if (u.air) f = 1;
        else if (u.st === 'ok' && u.moving > 3) f = ((u.walkP | 0) % 2) ? 1 : 2;
        blit(ctx, GOAT, f, u.face);
      },
      drawWorld(ctx, u) { drawTongue(ctx, u); },
      icon: ['..........bb', '.........bb.', '........wwww', '........wkwa', '.ww.....wwww', '.wwwwwwwww..', '.wwwwwwwwwl.', '.lwwwwwwwll.', '..lllllll...', '..g.g..g.g..', '..k.k..k.k..'],
      iconPal: { a: '#e08f9c' },
    },
    soldier: {
      ru: 'СОЛДАТ', en: 'SOLDIER', hw: 3, h: 12, foot: 1, speed: 28, run: 52, jump: 172, air: 62, step: 3, reach: 34, mass: 1, fear: 42, stride: 0.35, cdS: 1.1,
      hint: ['КЛИК: ИДТИ / ОЧЕРЕДЬ  ДЕРЖИ: ОГОНЬ', 'CLICK: MOVE / BURST  HOLD: FIRE'], sp: ['ГРАНАТА', 'GRENADE'],
      init(u) { u.burst = 0; u.shotCd = 0; u.auto = false; },
      press(u) { u.burst = 3; },
      hold(u, x, y, dt, ht) { if (ht > 0.2) u.auto = true; },
      release(u) { u.auto = false; },
      special(u, x, y) { lobGrenade(u, x, y); say(u, 'ГРАНАТА!', 'FRAG OUT!', 1.2); },
      tick(u, dt) {
        u.shotCd -= dt;
        if (u.st !== 'ok') { u.burst = 0; u.auto = false; return; }
        if ((u.burst > 0 || u.auto) && u.shotCd <= 0) { rifleShot(u); u.shotCd = u.burst > 0 ? 0.08 : 0.1; if (u.burst > 0) u.burst--; }
      },
      draw(ctx, u) { blit(ctx, SOLDIER, frameHuman(u), u.face); },
      drawE(ctx, u) {
        if (u.flashT <= 0 || u.st !== 'ok') return;
        const x = Math.round(u.x + u.face * 6), y = Math.round(u.y - 6);
        rect(ctx, x, y - 1, 1, 3, '#fff2b0'); rect(ctx, x + u.face, y, 1, 1, '#ffb347');
      },
      icon: ['....DDD.....', '...DGGGD....', '....aaa.....', '....aaa.....', '...DDDDkkkkk', '...DDDDkg...', '....DDD.....', '....DDD.....', '....D.D.....', '....D.D.....', '....k.k.....'],
      iconPal: { a: '#d6a57c' },
    },
    grenadier: {
      ru: 'ГРАНАТОМЁТЧИК', en: 'GRENADIER', hw: 3, h: 12, foot: 1, speed: 25, run: 46, jump: 165, air: 72, step: 3, reach: 32, mass: 1.15, fear: 50, stride: 0.35, cdS: 2.2,
      hint: ['КЛИК: ИДТИ / РАКЕТА', 'CLICK: MOVE / ROCKET'], sp: ['РАКЕТНЫЙ ПРЫЖОК', 'ROCKET JUMP'],
      press(u, x, y) { if (u.cdA <= 0) fireRocket(u, x, y); },
      hold(u, x, y) { if (u.cdA <= 0) fireRocket(u, x, y); },
      special(u, x, y) { return rocketJump(u, x, y); },
      tick(u, dt) {
        if (u.rj > 0) {
          u.rj -= dt;
          if (u.air && u.vy < 60) { FX().fire(u.x, u.y, rnd(-15, 15), rnd(30, 70), rnd(0.08, 0.16), 1); FX().smoke(u.x, u.y, 'smoke', 1.5, rnd(-5, 5), rnd(5, 15), rnd(0.6, 1.2)); }
        }
      },
      draw(ctx, u) {
        blit(ctx, GREN, frameHuman(u), u.face);
        const tipX = u.face > 0 ? 5 : -5, ty = -8;
        rect(ctx, tipX, ty, 1, 2, u.cdA <= 0 ? '#c8402a' : '#1b1c1e');
      },
      drawE(ctx, u) { if (u.flashT > 0) withLocal(ctx, u, () => { rect(ctx, u.face * 7, -9, 2, 2, '#fff2b0'); rect(ctx, -u.face * 7, -9, 1, 2, '#ffb347'); }); },
      icon: ['....nnn.....', '...nbbbn....', '....aaa.....', 'DDDDDDDDDDr.', 'DGGGGGGGGDr.', '....bbb.....', '...bbbbb....', '....bbb.....', '....b.b.....', '....b.b.....', '....k.k.....'],
      iconPal: { a: '#c99067' },
    },
    mech: {
      ru: 'МЕХ', en: 'MECH', hw: 11, h: 34, foot: 7, speed: 18, run: 24, jump: 175, air: 45, step: 7, reach: 34, mass: 5, fear: 140, heavy: true, stride: 0.22, cdS: 2.4, depth: 6,
      hint: ['КЛИК: ИДТИ / РАКЕТЫ  ДЕРЖИ: ЗАЛП', 'CLICK: WALK / MISSILES  HOLD: SALVO'], sp: ['ТОПОТ', 'STOMP'],
      init(u) { u.lastPh = 0; u.slam = false; },
      press(u, x, y) { if (u.cdA <= 0) mechSalvo(u, x, y); },
      hold(u, x, y) { if (u.cdA <= 0) mechSalvo(u, x, y); },
      special(u) {
        u.slam = true;
        if (!u.air) { u.vy = -190; u.air = true; u.surf = false; u.dropLane = false; } else u.vy = Math.max(u.vy, 160);
        noise({ type: 'bandpass', f0: 400, f1: 900, q: 1, dur: 0.4, gain: 0.12, pan: pan(u.x) });
      },
      onLand(u, v) { if (u.slam) slamImpact(u); else if (v > 120) footstep(u, u.x, true); },
      onJump(u) { noise({ type: 'bandpass', f0: 500, f1: 1100, q: 1, dur: 0.3, gain: 0.1, pan: pan(u.x) }); },
      push(u) { return u.moving > 4 ? 110 : 0; },
      tick(u, dt) {
        if (u.st !== 'ok') { u.slam = false; return; }
        if (u.slam && u.air && u.vy > 0) u.vy = Math.max(u.vy, 280);
        if (u.air && (u.vy < 0 || u.slam)) for (let i = 0; i < 2; i++) FX().fire(u.x + (i ? 4 : -4) * u.face, u.y - 1, rnd(-10, 10), rnd(40, 90), rnd(0.08, 0.16), 1);
        const ph = Math.floor(u.walkP / Math.PI);
        if (ph !== u.lastPh) { u.lastPh = ph; if (!u.air) footstep(u, u.x + (ph % 2 ? 4 : -4) * u.face, false); }
      },
      draw: drawMech,
      drawE(ctx, u) {
        const d = GW.world.tod ? GW.world.tod.dark : 0;
        if (d < 0.3 || u.st === 'gone') return;
        withLocal(ctx, u, () => {
          const f = u.face, by = -29;
          ctx.fillStyle = '#9ff3ff'; ctx.fillRect(f > 0 ? 4 : -7, by + 3, 4, 2);
          ctx.fillStyle = '#ff4030'; ctx.fillRect(f > 0 ? -7 : 7, by - 10, 1, 1);
        });
      },
      icon: ['.r........r.', '.kk......kk.', '.llllllllll.', '.lcclllllll.', '.lcclllllllg', '.llllllllllg', '.ykykykykyk.', '...gg..gg...', '..gg....gg..', '..gg....gg..', '.kkk....kkk.'],
    },
    tank: {
      ru: 'ТАНК', en: 'TANK', hw: 16, h: 16, foot: 10, speed: 34, run: 44, jump: 125, air: 30, step: 3, reach: 0, mass: 4, fear: 70, heavy: true, noClimb: true, noAimFace: true, yMin: 30, stride: 0.5, cdS: 3, depth: 6,
      hint: ['КЛИК: ЕХАТЬ / ВЫСТРЕЛ  БАШНЯ СЛЕДИТ ЗА МЫШЬЮ', 'CLICK: DRIVE / FIRE  TURRET FOLLOWS THE MOUSE'], sp: ['НИТРО', 'NITRO'],
      init(u) { u.tur = u.face > 0 ? -0.35 : Math.PI + 0.35; u.recoil = 0; u.tread = 0; u.queue = 0; u.nitro = 0; },
      press(u) { u.queue = 0.8; },
      hold(u) { u.queue = Math.max(u.queue, 0.3); },
      special(u, x) {
        u.nitro = 1.3; u.nitroDir = Math.abs(x - u.x) > 6 ? sgn(x - u.x) : u.face;
        noise({ type: 'bandpass', f0: 300, f1: 1200, q: 1, dur: 1.2, gain: 0.12, pan: pan(u.x) });
        say(u, 'НИТРО!', 'NITRO!', 1);
      },
      busy(u) { return u.nitro > 0; },
      push(u) { return u.moving > 8 ? (u.nitro > 0 ? 260 : 170) : 0; },
      tick: tankTick,
      draw: drawTank,
      drawE(ctx, u) {
        if (u.flashT <= 0) return;
        withLocal(ctx, u, () => {
          const c = Math.cos(u.tur), s = Math.sin(u.tur), x = -u.face + c * 17, y = -12 + s * 17;
          rect(ctx, x - 1, y - 1, 3, 3, '#fff2b0'); rect(ctx, x + c * 2, y + s * 2, 1, 1, '#ffb347');
        });
      },
      icon: ['', '', '....k.......', '...aaaa.....', '..aaaaaakkkk', '.aaaaaaaa...', 'AAAAAAAAAAA.', 'kkkkkkkkkkk.', 'kgkgkgkgkgk.', '.kkkkkkkkk..'],
      iconPal: { a: '#b09a5e', A: '#8a7442' },
    },
    stand: {
      ru: 'СТЕНД', en: 'STAND USER', hw: 3, h: 13, foot: 1, speed: 30, run: 56, jump: 178, air: 66, step: 3, reach: 34, mass: 1, fear: 38, stride: 0.35, cdS: 2.6,
      hint: ['КЛИК: ИДТИ / УДАРЫ  ДЕРЖИ: ГРАД УДАРОВ', 'CLICK: MOVE / PUNCH  HOLD: BARRAGE'], sp: ['СУПЕРУДАР', 'FINISHER'],
      init(u) { u.sx = u.x - 6; u.sy = u.y - 14; u.bar = 0; u.big = null; u.sface = 1; u.oraT = 0; u.pT = 0; u.fists = []; },
      press(u, x, y) { u.bar = Math.max(u.bar, 0.75); u.barX = x; u.barY = y; if (u.oraT <= 0) { say(u, 'ORA ORA ORA!', 'ORA ORA ORA!', 1.4); u.oraT = 2.2; } },
      hold(u, x, y) { u.bar = Math.max(u.bar, 0.2); u.barX = x; u.barY = y; },
      special(u, x, y) { u.big = { t: 0, x, y }; u.bar = 0; noise({ type: 'bandpass', f0: 300, f1: 1400, q: 2, dur: 0.45, gain: 0.08, pan: pan(u.x) }); },
      tick: standTick,
      draw(ctx, u) { blit(ctx, USER, frameHuman(u), u.face); },
      drawE: drawStand,
      icon: ['....PPP.....', '...PpppP....', '...pypypP...', '....ppp.....', '..ppppppp...', '.pppPpPppp..', 'yyppppppPyy.', 'yy.ppppp.yy.', '...pp.pp....', '...p...p....', '...P...P....'],
    },
  };
  for (const id of Object.keys(TYPES)) {
    const T = TYPES[id];
    T.id = id;
    Wp.register({
      id: 'unit_' + id, cat: 'unit', ru: T.ru, en: T.en, unitType: id, icon: T.icon, iconPal: T.iconPal,
      fire(x, y) { place(id, x, y); },
      start(x, y) { try { onPress(id, x, y); } catch (e) { console.error('units', e); } },
      tick(x, y, dt) { onHold(x, y, dt); },
      stop() { try { onRelease(); } catch (e) { console.error('units', e); } },
    });
  }

  // =====================================================================
  //             frame hooks: keyboard, fear, scene changes, hint
  // =====================================================================
  const KEYS = {
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], jump: ['ArrowUp', 'KeyW', 'Space'], down: ['ArrowDown', 'KeyS'],
    atk: ['KeyF'], sp: ['KeyG'], door: ['KeyE'], next: ['KeyQ'],
  };
  let prevK = {};
  const kAtk = { on: false, t: 0 };
  let captured = false;
  function aimPoint(u) { return (Wp.mx || Wp.my) ? [Wp.mx, Wp.my] : [u.x + u.face * 60, u.y - 6]; }
  function keyboard(dt) {
    const inp = GW.input;
    if (!inp || !inp.keys) return;
    const keys = inp.keys, now = {};
    for (const k in KEYS) now[k] = KEYS[k].some(c => keys.has(c));
    const edge = k => now[k] && !prevK[k];
    if (edge('next')) cycle();
    const u = UN.active;
    if (u && !u.dead) {
      u.kb = (now.right ? 1 : 0) - (now.left ? 1 : 0);
      if (u.kb) u.tx = null;
      u.kbDown = now.down && !u.air && !u.surf;
      if (u.st === 'down' && (edge('jump') || edge('left') || edge('right') || edge('atk'))) mash(u);
      if (edge('jump')) jumpNow(u);
      if (edge('down') && (u.surf || (u.air && u.y < L.gy))) hopDown(u, u.ly);
      const [ax, ay] = aimPoint(u);
      if (edge('atk')) { kAtk.on = true; kAtk.t = 0; attackPress(u, ax, ay); }
      else if (now.atk && kAtk.on) { kAtk.t += dt; attackHold(u, ax, ay, dt, kAtk.t); }
      else if (!now.atk && kAtk.on) { kAtk.on = false; attackRelease(u, ax, ay, kAtk.t); }
      if (edge('sp')) doSpecial(u, ax, ay);
      if (edge('door')) {
        let ok = false;
        if (typeof GW.enterDoor === 'function') { try { ok = GW.enterDoor(u.x, u.y, u); } catch (e) { console.error('enterDoor', e); } }
        if (!ok) say(u, '?', '?', 0.8);
      }
    } else kAtk.on = false;
    prevK = now;
  }
  function control(dt) {
    if (!GW.world || !GW.world.L) return;
    L = GW.world.L;
    for (let i = UN.list.length - 1; i >= 0; i--) if (UN.list[i].dead) UN.list.splice(i, 1);
    if (UN.active && UN.active.dead) UN.active = UN.list[UN.list.length - 1] || null;
    if (UN.hintT > 0) UN.hintT -= dt;
    keyboard(dt);
    if (GW.input) {
      if (UN.active) { GW.input.capture = true; captured = true; }
      else if (captured) { GW.input.capture = false; captured = false; }
    }
    if (UN.arrive) arrive(dt);
    if (UN.list.length) scare(dt);
  }
  // after a scene change: the unit that took a door walks out of the new scene's door
  // (indoors everyone does, since there is no sky to drop from); the rest drop in
  function arrive(dt) {
    const A0 = UN.arrive;
    A0.t += dt;
    const ds = GW.doors;
    if (!(ds && ds.length) && A0.t < 0.4) return;
    UN.arrive = null;
    const d = ds && ds.length ? ds[0] : null;
    const sc = GW.world.scene, indoor = !!(sc && GW.scenes && GW.scenes[sc.id] && GW.scenes[sc.id].indoor);
    if (A0.trav && GW.doorTraveler === A0.trav) GW.doorTraveler = null;
    if (!d) return;
    let k = 0;
    for (const u of UN.list) {
      if (u.dead || !(u === A0.trav || indoor)) continue;
      const T = u.T, cx = (d.x0 + d.x1) / 2 + (k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14 : 0);
      k++;
      u.st = 'ok'; u.air = false; u.surf = false; u.dropLane = false; u.vx = 0; u.vy = 0; u.ang = 0; u.tx = null;
      u.x = clamp(cx, 8 + T.hw, L.playW - 8 - T.hw);
      u.y = u.ly = clampLane(T, L.laneTop + 3);
      if (u.spawn) { u.spawn = false; u.aimX = u.x + u.face * 60; u.aimY = u.y - 4; }
      u.selT = 0.6;
      dust(u.x, u.y, T.hw, 4);
    }
  }
  const oUpdate = Wp.update;
  Wp.update = function (dt) {
    try { control(dt); } catch (e) { console.error('units', e); }
    return oUpdate.apply(this, arguments);
  };
  // scene change or resize: the entity list is cleared; bring the units along, dropping in
  const oInit = Wp.init;
  Wp.init = function () {
    const r = oInit.apply(this, arguments);
    try {
      L = GW.world.L;
      P.mode = null; P.u = null;
      const trav = GW.doorTraveler;
      UN.arrive = UN.list.length ? { t: 0, trav: UN.list.includes(trav) ? trav : null } : null;
      for (const u of UN.list) {
        if (u.dead) continue;
        u.tongue = null; u.licked = false; u.anchored = false; u.dash = null; u.butt = null; u.bar = 0; u.big = null; u.nitro = 0;
        u.st = 'ok'; u.ang = 0; u.hopY = 0;
        u.x = clamp(u.x, 10 + u.T.hw, L.playW - 10 - u.T.hw);
        respawn(u);
        if (u.T.init) u.T.init(u);
        Wp.ents.push(u);
      }
    } catch (e) { console.error('units', e); }
    return r;
  };
  const oDrawE = Wp.drawE;
  Wp.drawE = function (ctx, t) {
    const r = oDrawE.apply(this, arguments);
    try { drawHint(ctx); } catch (e) { /* hint is cosmetic */ }
    return r;
  };
  function drawHint(ctx) {
    const w = Wp.LIST[Wp.sel];
    if (!w || w.cat !== 'unit' || !L) return;
    const en = lang() === 'en', F = GW.font;
    let lines;
    if (UN.armed === w.unitType || !UN.list.some(u => u.type === w.unitType && !u.dead)) lines = [en ? 'CLICK: PLACE ' + w.en : 'КЛИК: ПОСТАВИТЬ - ' + w.ru];
    else if (UN.hintT > 0 && UN.active) {
      const T = UN.active.T;
      lines = [T.hint[en ? 1 : 0], en ? 'CLICK THE UNIT: ' + T.sp[1] + '   KEYS: WASD F G E Q' : 'КЛИК ПО ЮНИТУ: ' + T.sp[0] + '   КЛАВИШИ: WASD F G E Q'];
    } else return;
    const a = UN.hintT > 0 ? Math.min(1, UN.hintT * 2) : 1;
    ctx.globalAlpha = a;
    lines.forEach((s, i) => {
      const wd = F.width(s), x = Math.round((L.playW - wd) / 2), y = 4 + i * 8;
      ctx.fillStyle = 'rgba(12,20,36,0.78)'; ctx.fillRect(x - 3, y - 2, wd + 6, 9);
      F.draw(ctx, s, x, y, i ? '#d7dbe3' : '#ffd23f');
    });
    ctx.globalAlpha = 1;
  }

  // public helpers (tests, other modules)
  UN.place = (type, x, y) => (TYPES[type] ? place(type, x, y) : null);
  UN.setActive = u => setActive(u, true);
  UN.remove = removeUnit;
  UN.ragdoll = ragdoll;
  UN.next = cycle;
})();
