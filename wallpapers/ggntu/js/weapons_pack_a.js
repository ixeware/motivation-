'use strict';
// Weapon pack A: 25 weapons (guns, melee, explosives, heavy). Registers with GW.weapons.register(...); see weapons.js for the API.
// Everything is cartoon: blasts knock people over, nobody gets hurt.
var GW = window.GW || (window.GW = {});
(function () {
  const Wp = GW.weapons, U = Wp.util, GU = GW.util;
  const rnd = GU.rnd, clamp = GU.clamp, lerp = GU.lerp;
  const PI2 = Math.PI * 2;
  const W = () => GW.world, FX = () => GW.fx, A = () => GW.actors;
  const lay = () => GW.world.L;
  const add = U.add;
  const pan = x => GW.sfx.panOf(x);
  const nz = o => GW.sfx.noise(o), tn = o => GW.sfx.tone(o);

  const BRASS = GU.hex32('#d9a93b'), NAIL = GU.hex32('#b9bfc7'), STEEL = GU.hex32('#6d737c');
  const DIRT = [GU.hex32('#6b5a45'), GU.hex32('#544636'), GU.hex32('#7d6a52'), GU.hex32('#8a7860')];
  const RUBBLE = [GU.hex32('#bfac89'), GU.hex32('#a39272'), GU.hex32('#8e7f66'), GU.hex32('#cdbb98'), GU.hex32('#7a6d58')];
  const BARREL_RED = GU.hex32('#b3241f');
  const pick = a => a[(Math.random() * a.length) | 0];

  // ---------- small helpers ----------
  function alive(e) { return !!e && Wp.ents.indexOf(e) >= 0; }
  function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); }
  function pline(ctx, x0, y0, x1, y1, c) {
    if (c) ctx.fillStyle = c;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), 1, 1);
  }
  function beep(x, f, d, g) { tn({ type: 'square', f0: f, dur: d || 0.05, gain: g || 0.04, pan: pan(x) }); }
  // Falling things only collide with the main (front) building: the city behind is far away.
  const FS = (x, y) => (W().frontSolidAt ? W().frontSolidAt(x, y) : W().solidAt(x, y));
  function supported(x, y) { return FS(x, y + 1) || W().heapAt(x, y + 1); }
  // things above the ground line drop until something is under them; returns true while falling.
  // At rest, anything solid (any layer) under or at the spot holds them.
  function settle(e, dt) {
    if (e.y >= lay().gy || supported(e.x, e.y) || (!e.vy && (W().solidAt(e.x, e.y) || W().solidAt(e.x, e.y + 1)))) { e.vy = 0; return false; }
    e.vy = Math.min((e.vy || 0) + U.G * dt, 420);
    let dy = e.vy * dt;
    while (dy > 0) {
      const s = Math.min(1, dy); dy -= s; e.y += s;
      if (supported(e.x, e.y)) { e.y = Math.floor(e.y); e.vy = 0; return false; }
    }
    return true;
  }
  function roofY(x) {
    const l = lay();
    for (let y = 0; y < l.gy; y++) if (FS(x, y) || W().heapAt(x, y)) return y;
    return l.gy;
  }
  function hard(x, y) { return y > -2 && (FS(x, y) || W().heapAt(x, y)); }
  // a falling bomb (like U.shell, but it falls past the city behind and can land out on the plaza)
  function bomb(x, y, vx, vy, floor, r, w, o) {
    return add({
      k: 'bomb', w, x, y, vx, vy, floor, r, o: o || {}, update(dt) {
        const e = this, gy = lay().gy;
        e.vy += 300 * dt;
        const nx = e.x + e.vx * dt, ny = e.y + e.vy * dt;
        const n = Math.max(1, Math.ceil(Math.abs(ny - e.y)));
        for (let i = 1; i <= n; i++) {
          const px = lerp(e.x, nx, i / n), py = lerp(e.y, ny, i / n);
          if (py >= e.floor) { FX().explode(px, e.floor, e.r, e.o); return false; }
          if (py > -2 && (FS(px, py) || (py < gy && W().heapAt(px, py)))) { FX().explode(px, py, e.r, e.o); return false; }
        }
        e.x = nx; e.y = ny;
        return e.x > -40 && e.x < lay().W + 40;
      },
      draw(ctx) {
        if (this.y < -6) return;
        const x = Math.round(this.x), y = Math.round(this.y);
        ctx.fillStyle = '#2b2d31'; ctx.fillRect(x - 1, y - 3, 2, 4);
        ctx.fillStyle = '#585c63'; ctx.fillRect(x - 1, y - 5, 2, 1); ctx.fillRect(x - 2, y - 6, 4, 1);
      },
    });
  }
  function boomSound(x, size) { GW.sfx.boom(x, size); }

  // explosions anywhere notify barrels and mines (chain reactions)
  const hooks = [];
  if (GW.fx && !GW.fx.__packA) {
    const orig = GW.fx.explode;
    GW.fx.explode = function (x, y, r, o) {
      const res = orig.call(GW.fx, x, y, r, o);
      for (let i = 0; i < hooks.length; i++) { try { hooks[i](x, y, r); } catch (err) { console.error(err); } }
      return res;
    };
    GW.fx.__packA = true;
  }

  // ---------- sprites (cached canvases, rotated copies cached per angle step) ----------
  function mkSprite(w, h, paint) {
    const c = GU.mk(w, h); paint(c.x);
    const f = GU.mk(w, h); f.x.translate(w, 0); f.x.scale(-1, 1); f.x.drawImage(c.c, 0, 0);
    const px = new Uint32Array(c.x.getImageData(0, 0, w, h).data.buffer.slice(0));
    return { w, h, c: c.c, f: f.c, px, rot: {} };
  }
  function rowsSprite(rows, pal) {
    const w = Math.max(...rows.map(r => r.length)), h = rows.length;
    return mkSprite(w, h, x => {
      rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const col = pal[row[i]]; if (col) { x.fillStyle = col; x.fillRect(i, j, 1, 1); } } });
    });
  }
  function rotSprite(s, ang, flip) {
    const N = 48;
    let k = Math.round(ang / PI2 * N) % N; if (k < 0) k += N;
    const key = (flip ? 'f' : 'n') + k;
    let r = s.rot[key];
    if (r) return r;
    const a = k / N * PI2, ca = Math.cos(a), sa = Math.sin(a);
    const R = Math.ceil(Math.hypot(s.w, s.h) / 2) + 1, D = R * 2;
    const c = GU.mk(D, D);
    const img = c.x.createImageData(D, D), out = new Uint32Array(img.data.buffer);
    const cx = s.w / 2, cy = s.h / 2;
    for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) {
      const dx = i + 0.5 - R, dy = j + 0.5 - R;
      let sx = Math.floor(dx * ca + dy * sa + cx), sy = Math.floor(-dx * sa + dy * ca + cy);
      if (sx < 0 || sy < 0 || sx >= s.w || sy >= s.h) continue;
      if (flip) sx = s.w - 1 - sx;
      const v = s.px[sy * s.w + sx];
      if (v >>> 24) out[j * D + i] = v;
    }
    c.x.putImageData(img, 0, 0);
    r = s.rot[key] = { c: c.c, R };
    return r;
  }
  function drawRot(ctx, s, x, y, ang, flip) { const r = rotSprite(s, ang, flip); ctx.drawImage(r.c, Math.round(x) - r.R, Math.round(y) - r.R); }
  const SPR = {};
  function spr(name) { return SPR[name] || (SPR[name] = SPRITES[name]()); }

  // ---------- shared fx entities ----------
  // bright moving streaks (ricochets)
  function streak(x, y, vx, vy, life, col, chip) {
    add({
      k: 'streak', w: 'fxA', x, y, vx, vy, t: 0, life, col, chip, update(dt) {
        this.t += dt;
        this.x += this.vx * dt; this.y += this.vy * dt; this.vy += 140 * dt;
        if (this.chip && this.t > 0.03 && W().solidAt(this.x, this.y)) {
          W().carve(this.x, this.y, 0.9, { debris: 2, speed: 50, scorch: 0.5, core: 0.6 });
          for (let i = 0; i < 4; i++) FX().spark(this.x, this.y, rnd(-60, 60), rnd(-70, 20), rnd(0.08, 0.2));
          GW.sfx.ricochet(this.x);
          return false;
        }
        return this.t < this.life;
      },
      drawE(ctx) { ctx.globalAlpha = 1 - this.t / this.life * 0.6; pline(ctx, this.x - this.vx * 0.02, this.y - this.vy * 0.02, this.x, this.y, this.col); ctx.globalAlpha = 1; },
    });
  }
  // tracer lines: full beam (sniper) or a short streak travelling to the target (guns)
  const TR = { list: [], ent: null };
  function tracer(x0, y0, x1, y1, life, col, seg, glow) {
    if (!alive(TR.ent)) { TR.list.length = 0; TR.ent = null; }
    TR.list.push({ x0, y0, x1, y1, t: 0, life, col, seg: seg || 0, glow });
    if (TR.list.length > 60) TR.list.shift();
    if (TR.ent) return;
    TR.ent = add({
      k: 'tracers', w: 'fxA', update(dt) {
        for (let i = TR.list.length - 1; i >= 0; i--) { const q = TR.list[i]; q.t += dt; if (q.t >= q.life) TR.list.splice(i, 1); }
        return TR.list.length > 0;
      },
      drawE(ctx) {
        for (const q of TR.list) {
          const k = q.t / q.life;
          if (q.seg) {
            const a = clamp(k * (1 + q.seg) - q.seg, 0, 1), b = clamp(k * (1 + q.seg), 0, 1);
            pline(ctx, lerp(q.x0, q.x1, a), lerp(q.y0, q.y1, a), lerp(q.x0, q.x1, b), lerp(q.y0, q.y1, b), q.col);
          } else {
            if (q.glow) { ctx.globalAlpha = 0.35 * (1 - k); pline(ctx, q.x0, q.y0 + 1, q.x1, q.y1 + 1, q.glow); pline(ctx, q.x0, q.y0 - 1, q.x1, q.y1 - 1); }
            ctx.globalAlpha = 1 - k * 0.8;
            pline(ctx, q.x0, q.y0, q.x1, q.y1, q.col);
          }
        }
        ctx.globalAlpha = 1;
      },
    });
  }
  // a column of smoke that keeps rising from a ruin
  function smokeColumn(x, y, life, rate) {
    add({
      k: 'smokecol', w: 'fxA', x, y, t: 0, life, rate, acc: 0, update(dt) {
        this.t += dt;
        const k = 1 - this.t / this.life;
        this.acc += dt * this.rate * k;
        while (this.acc >= 1) {
          this.acc -= 1;
          FX().smoke(this.x + rnd(-6, 6), this.y - rnd(0, 6), Math.random() < 0.7 ? 'dark' : 'smoke', rnd(2.5, 4.5), rnd(-3, 5), rnd(-22, -10), rnd(3, 5.5));
        }
        return this.t < this.life;
      },
    });
  }
  // straight-flying projectile (heli rockets, tank shells)
  function projectile(o) {
    return add({
      k: 'proj', w: o.w, x: o.x, y: o.y, tx: o.tx, ty: o.ty, v: o.v, kind: o.kind, onHit: o.onHit, dx: o.tx > o.x ? 1 : -1, dy: 0, update(dt) {
        const dx = this.tx - this.x, dy = this.ty - this.y, d = Math.hypot(dx, dy), step = this.v * dt;
        this.dx = dx / (d || 1); this.dy = dy / (d || 1);
        if (d <= step) { this.onHit(this.tx, this.ty); return false; }
        this.x += this.dx * step; this.y += this.dy * step;
        if (this.kind === 'rocket') {
          FX().smoke(this.x - this.dx * 4, this.y - this.dy * 4, 'smoke', 1.5, rnd(-3, 3), rnd(-6, 0), rnd(0.9, 1.8));
          FX().fire(this.x - this.dx * 4, this.y - this.dy * 4, -this.dx * 40, -this.dy * 40, rnd(0.06, 0.14), 1);
        }
        return true;
      },
      draw(ctx) {
        if (this.kind !== 'rocket') return;
        ctx.fillStyle = '#6b7046';
        for (let k = 1; k < 5; k++) ctx.fillRect(Math.round(this.x - this.dx * k), Math.round(this.y - this.dy * k), 1, 1);
      },
      drawE(ctx) {
        const x = Math.round(this.x), y = Math.round(this.y);
        if (this.kind === 'rocket') { rect(ctx, x, y, 1, 1, '#ffffff'); rect(ctx, this.x - this.dx * 5, this.y - this.dy * 5, 1, 1, '#ffc23d'); return; }
        ctx.fillStyle = '#fff6c8'; ctx.fillRect(x, y, 1, 1);
        ctx.fillStyle = '#ffc23d';
        for (let k = 1; k < 4; k++) ctx.fillRect(Math.round(this.x - this.dx * k), Math.round(this.y - this.dy * k), 1, 1);
      },
    });
  }

  // =====================================================================
  //                               GUNS
  // =====================================================================
  function revolverFire(x, y) {
    const l = lay();
    GW.sfx.shot(x, true);
    tn({ type: 'sine', f0: 170, f1: 40, dur: 0.3, gain: 0.3, pan: pan(x) });
    nz({ type: 'lowpass', f0: 1400, f1: 160, dur: 0.6, gain: 0.14, delay: 0.05, pan: pan(x) });
    FX().addShake(1.4);
    FX().light(x, y, 18, [255, 214, 150], 0.55, 0.08);
    if (W().anySolidNear(x | 0, y | 0, 1)) {
      W().carve(x, y, 2.6, { debris: 14, speed: 95, scorch: 1.3, core: 1.5 });
      const a0 = rnd(0, PI2);
      for (let i = 0; i < 12; i++) { const a = a0 + rnd(-0.6, 0.6), s = rnd(90, 220); FX().spark(x, y, Math.cos(a) * s, Math.sin(a) * s - 20, rnd(0.12, 0.35)); }
      for (let i = 0; i < 5; i++) FX().spark(x, y, rnd(-60, 60), rnd(-80, 0), rnd(0.08, 0.2), '#ffffff');
      FX().smoke(x, y, 'dust', 2.2, rnd(-6, 6), rnd(-12, -4), rnd(0.9, 1.5));
      FX().smoke(x, y, 'dust', 1.6, rnd(-10, 10), rnd(-8, -2), rnd(0.6, 1.1));
      GW.sfx.ricochet(x);
      if (Math.random() < 0.6) { const a = a0 + rnd(-0.3, 0.3); streak(x, y, Math.cos(a) * 420, Math.sin(a) * 420, 0.22, '#ffe7a0', true); }
    } else {
      FX().impact(x, y, 1.8);
      if (y >= l.gy) {
        W().decalDot(x + 1, y, '#2c2620'); W().decalDot(x, y + 1, '#2c2620');
        for (let i = 0; i < 6; i++) FX().spark(x, y, rnd(-90, 90), rnd(-150, -40), rnd(0.15, 0.35));
        if (Math.random() < 0.5) streak(x, y, rnd(-1, 1) * 300, -rnd(250, 400), 0.2, '#ffe7a0', true);
      }
    }
    A().blast(x, y, 7, 170, { soft: true, noPanic: true });
  }

  function sniperFire(x, y) {
    const l = lay();
    const ox = l.playW + 6, oy = clamp(y - rnd(12, 30), 2, l.H - 4);
    let dx = x - ox, dy = y - oy;
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    let ex = x, ey = y, budget = 80, last = -99, holes = 0;
    for (let s = -24; s <= 120 && budget > 0; s += 1) {
      const px = x + dx * s, py = y + dy * s;
      if (px < 0 || px >= l.W || py < 0 || py >= l.H) break;
      ex = px; ey = py;
      if (W().solidAt(px, py)) {
        budget--;
        const k = s < 0 ? 0.55 : clamp(1 - s / 120, 0, 1);
        if (s - last >= (Math.abs(s) < 4 ? 1 : 3)) {
          const r = 0.5 + 0.6 * k;
          W().carve(px, py, r, { debris: Math.random() < 0.5 ? 1 : 0, speed: 80, scorch: 0.6, core: r, vx: dx * 70, vy: dy * 70 });
          last = s; holes++;
          if (Math.random() < 0.15) FX().spark(px, py, dx * rnd(60, 160), dy * rnd(60, 160) - 20, rnd(0.1, 0.25));
        }
      } else if (py >= l.gy && s >= 0) {
        W().decalDot(px, py, '#2a241e'); W().decalDot(px + 1, py, '#3b342d');
        FX().smoke(px, py, 'dust', 2, rnd(-5, 5), rnd(-14, -4), rnd(0.8, 1.3));
        for (let i = 0; i < 6; i++) FX().spark(px, py, rnd(-70, 70), rnd(-130, -30), rnd(0.12, 0.3));
        break;
      }
    }
    if (W().solidAt(x, y)) W().carve(x, y, 1.5, { debris: 8, speed: 120, scorch: 1, core: 1.2, vx: dx * 80, vy: dy * 80 });
    for (let i = 0; i < 8; i++) { const a = Math.atan2(-dy, -dx) + rnd(-0.7, 0.7), s = rnd(60, 160); FX().spark(x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.1, 0.3), i % 2 ? '#ffffff' : null); }
    if (holes > 3) { for (let i = 0; i < 6; i++) FX().spark(ex, ey, dx * rnd(80, 200) + rnd(-30, 30), dy * rnd(80, 200) + rnd(-30, 30), rnd(0.1, 0.3)); FX().smoke(ex, ey, 'dust', 1.8, dx * 12, -8, rnd(0.8, 1.4)); }
    FX().smoke(x, y, 'dust', 1.8, rnd(-5, 5), rnd(-10, -3), rnd(0.8, 1.3));
    tracer(ox, oy, ex, ey, 0.18, '#ffffff', 0, '#ffe08a');
    FX().light(x, y, 22, [255, 240, 200], 0.6, 0.1);
    FX().addShake(1.2);
    A().blast(x, y, 6, 160, { soft: true, noPanic: true });
    nz({ type: 'highpass', f0: 2600, dur: 0.05, gain: 0.6, pan: pan(x) });
    tn({ type: 'square', f0: 1500, f1: 180, dur: 0.06, gain: 0.07, pan: pan(x) });
    nz({ type: 'lowpass', f0: 1600, f1: 90, dur: 1.2, gain: 0.22, delay: 0.06, pan: pan(x) * 0.5 });
    if (holes) GW.sfx.ricochet(x);
  }

  // minigun: spin up, then a hose of lead with tracers and falling brass
  const MG = { spin: 0, acc: 0, motor: 0, firing: false, ent: null, n: 0 };
  function mgEnt() {
    if (alive(MG.ent)) return;
    MG.ent = add({
      k: 'minigun', w: 'fxA', update() { return Wp.held && Wp.LIST[Wp.sel].id === 'minigun'; },
      drawE(ctx, t) {
        if (!MG.firing) return;
        const o = U.origin(), x = Math.round(o.x - 5), y = Math.round(o.y - 4);
        const f = (t * 40 | 0) % 3;
        ctx.fillStyle = f ? '#fff6c8' : '#ffc23d';
        ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3);
        if (f === 1) { ctx.fillStyle = '#ff8a1c'; ctx.fillRect(x - 3, y, 2, 1); ctx.fillRect(x, y - 3, 1, 2); ctx.fillRect(x - 2, y - 2, 1, 1); }
      },
    });
  }
  function mgShot(x, y) {
    const l = lay(), o = U.origin();
    const r = 8 * Math.sqrt(Math.random()), a = rnd(0, PI2);
    const tx = x + Math.cos(a) * r, ty = y + Math.sin(a) * r * 0.8;
    FX().impact(tx, ty, 1.35);
    if (Math.random() < 0.5) { const c = W().removePixel(tx, ty); if (c && Math.random() < 0.5) FX().debris(tx, ty, rnd(-40, 40), rnd(-60, -10), c, null); }
    MG.n++;
    if (MG.n % 2 === 0) tracer(o.x - 5, o.y - 4, tx, ty, 0.08, '#ffd27a', 0.35);
    FX().debris(l.playW + rnd(-4, 2), l.H - rnd(7, 10), rnd(-80, -25), rnd(-130, -60), BRASS, l.H - rnd(1, 5));
    nz({ type: 'bandpass', f0: 950, q: 0.7, dur: 0.05, gain: 0.22, pan: pan(x) });
    tn({ type: 'square', f0: 100, f1: 45, dur: 0.045, gain: 0.07, pan: pan(x) });
    if (MG.n % 3 === 0) FX().light(o.x - 5, o.y - 4, 26, [255, 200, 120], 0.5, 0.05);
  }

  // crossbow: an explosive bolt that sticks and pops a second later
  function crossbowFire(x, y) {
    const o = U.origin();
    const dist = Math.hypot(x - o.x, y - o.y);
    const tt = clamp(dist / 470, 0.16, 0.7), g = 150;
    tn({ type: 'triangle', f0: 260, f1: 90, dur: 0.14, gain: 0.14, pan: pan(o.x) });
    nz({ type: 'bandpass', f0: 1900, f1: 700, q: 1.5, dur: 0.12, gain: 0.12, pan: pan(x) });
    add({
      k: 'xbolt', w: 'crossbow', x: o.x, y: o.y, vx: (x - o.x) / tt, vy: (y - o.y) / tt - 0.5 * g * tt, g, tx: x, ty: y, t: 0, tt,
      st: 0, fuse: 1.0, ang: Math.atan2(y - o.y, x - o.x), update(dt) {
        const e = this;
        if (e.st === 0 || e.st === 2) {
          if (e.st === 0) e.t += dt;
          e.vy += (e.st === 0 ? e.g : U.G) * dt;
          const nx = e.x + e.vx * dt, ny = e.y + e.vy * dt;
          e.ang = Math.atan2(e.vy, e.vx);
          if (e.st === 0 && e.t >= e.tt) { e.x = e.tx; e.y = e.ty; land(e); }
          else if (e.st === 2) {
            const n = Math.ceil(Math.hypot(nx - e.x, ny - e.y));
            for (let i = 1; i <= n; i++) { const px = lerp(e.x, nx, i / n), py = lerp(e.y, ny, i / n); if (hard(px, py)) { e.x = px; e.y = py; land(e, true); break; } }
            if (e.st === 2) { e.x = nx; e.y = ny; }
            if (e.x < -20 || e.x > lay().W + 20 || e.y > lay().H + 10) return false;
          } else { e.x = nx; e.y = ny; }
          return true;
        }
        // stuck: fizz and blow
        e.fuse -= dt;
        if (Math.random() < 0.5) FX().spark(e.x - Math.cos(e.ang) * 2, e.y - Math.sin(e.ang) * 2, rnd(-25, 25), rnd(-40, -5), rnd(0.08, 0.2), '#ff6a4a');
        if (e.y < lay().gy - 1 && !W().solidAt(e.x, e.y) && !W().solidAt(e.x + Math.cos(e.ang), e.y + Math.sin(e.ang)) && !supported(e.x, e.y)) { e.st = 2; e.vx = 0; e.vy = 0; }
        if (e.fuse <= 0) { FX().explode(e.x, e.y, 6.5, { shake: 2.4 }); return false; }
        return true;
      },
      draw(ctx) {
        const e = this, c = Math.cos(e.ang), s = Math.sin(e.ang);
        const s0 = e.st === 1 ? 1 : -1;
        ctx.fillStyle = '#8a6a40';
        for (let k = s0; k <= 6; k++) ctx.fillRect(Math.round(e.x - c * k), Math.round(e.y - s * k), 1, 1);
        rect(ctx, e.x - c * 6 - s, e.y - s * 6 + c, 1, 1, '#e8e2d0');
        rect(ctx, e.x - c * 7 + s, e.y - s * 7 - c, 1, 1, '#c8322a');
        rect(ctx, e.x - c * 7, e.y - s * 7, 1, 1, '#e8e2d0');
        if (e.st !== 1) { rect(ctx, e.x, e.y, 1, 1, '#c9ced6'); rect(ctx, e.x + c, e.y + s, 1, 1, '#9aa0a8'); }
      },
      drawE(ctx, t) {
        const e = this;
        if (e.st !== 1) return;
        const on = e.fuse < 0.35 ? (t * 24 | 0) % 2 : (t * 8 | 0) % 2;
        if (on) rect(ctx, e.x - Math.cos(e.ang) * 2, e.y - Math.sin(e.ang) * 2, 1, 1, '#ff3a2a');
      },
    });
    function land(e, free) {
      const l = lay();
      if (free || W().anySolidNear(e.x | 0, e.y | 0, 1) || e.y >= l.gy - 1) {
        e.st = 1;
        nz({ type: 'bandpass', f0: 420, f1: 180, q: 1.2, dur: 0.1, gain: 0.3, pan: pan(e.x) });
        tn({ type: 'triangle', f0: 180, f1: 120, dur: 0.08, gain: 0.08, pan: pan(e.x) });
        FX().smoke(e.x, e.y, 'dust', 1.5, rnd(-5, 5), rnd(-8, -2), rnd(0.5, 0.9));
        for (let i = 0; i < 3; i++) FX().spark(e.x, e.y, rnd(-40, 40), rnd(-50, 0), rnd(0.05, 0.15), '#ffffff');
        if (e.y >= l.gy) e.y = Math.max(e.y, l.gy + 1);
      } else { e.st = 2; e.vx *= 0.6; }
    }
  }

  // nail gun: nails fly in and stay in the facade as grey dots
  const NG = { acc: 0, list: [], ent: null };
  function ngEnt() {
    if (alive(NG.ent)) return;
    NG.ent = add({
      k: 'nails', w: 'fxA', update(dt) {
        for (let i = NG.list.length - 1; i >= 0; i--) {
          const n = NG.list[i];
          n.t += dt;
          if (n.t >= n.life) { nailHit(n.tx, n.ty); NG.list.splice(i, 1); }
        }
        return NG.list.length > 0 || (Wp.held && Wp.LIST[Wp.sel].id === 'nailgun');
      },
      draw(ctx) {
        ctx.fillStyle = '#c4c9d0';
        for (const n of NG.list) {
          const k = n.t / n.life, x = lerp(n.x0, n.tx, k), y = lerp(n.y0, n.ty, k);
          ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
          ctx.fillRect(Math.round(x + n.dx * 2), Math.round(y + n.dy * 2), 1, 1);
        }
      },
    });
  }
  function nailShot(x, y) {
    const o = U.origin();
    const tx = x + rnd(-2.5, 2.5), ty = y + rnd(-2.5, 2.5);
    const d = Math.hypot(tx - o.x, ty - o.y) || 1;
    NG.list.push({ x0: o.x - 3, y0: o.y - 3, tx, ty, t: 0, life: d / 1100, dx: (o.x - tx) / d, dy: (o.y - ty) / d });
    ngEnt();
    nz({ type: 'highpass', f0: 1800, dur: 0.035, gain: 0.14, pan: pan(o.x) });
    nz({ type: 'lowpass', f0: 520, dur: 0.05, gain: 0.12, pan: pan(o.x) });
  }
  function nailHit(x, y) {
    const l = lay();
    if (W().solidAt(x, y)) {
      W().tintPixel(x, y, '#aeb5be', 1);
      W().tintPixel(x + 1, y + 1, '#24262a', 0.55);
      if (Math.random() < 0.4) {
        const cx = x + (Math.random() < 0.5 ? -1 : 1), cy = y + Math.round(rnd(-1, 1));
        const c = W().removePixel(cx, cy);
        if (c) FX().debris(cx, cy, rnd(-45, 45), rnd(-70, -15), c, null);
      }
      FX().spark(x, y, rnd(-50, 50), rnd(-60, 0), rnd(0.05, 0.14), '#ffffff');
      if (Math.random() < 0.3) FX().smoke(x, y, 'dust', 1, rnd(-4, 4), rnd(-6, -2), rnd(0.4, 0.8));
      nz({ type: 'bandpass', f0: 2800, q: 3, dur: 0.03, gain: 0.06, pan: pan(x) });
    } else if (y >= l.gy) {
      W().decalDot(x, y, '#9aa0a8');
      FX().spark(x, y, rnd(-40, 40), rnd(-60, -10), rnd(0.05, 0.12), '#ffffff');
    } else FX().debris(x, y, rnd(-20, 20), rnd(-10, 10), NAIL, U.floorFor(y));
    A().blast(x, y, 6, 30, { soft: true, noPanic: true });
  }

  // flare gun: a red star that arcs over and burns on whatever it hits
  function flareFire(x, y) {
    const o = U.origin();
    const dist = Math.hypot(x - o.x, y - o.y);
    const tt = clamp(dist / 300, 0.5, 1.1), g = U.G * 0.7;
    nz({ type: 'bandpass', f0: 700, f1: 2200, q: 1.1, dur: 0.35, gain: 0.25, pan: pan(o.x) });
    tn({ type: 'sine', f0: 180, f1: 60, dur: 0.15, gain: 0.2, pan: pan(o.x) });
    add({
      k: 'flare', w: 'flare', x: o.x, y: o.y, vx: (x - o.x) / tt, vy: (y - o.y) / tt - 0.5 * g * tt, g, tx: x, ty: y, t: 0, tt, st: 0, burn: 0, life: 6.5, fires: 0,
      update(dt) {
        const e = this, l = lay();
        if (e.st === 0 || e.st === 2) {
          e.t += dt;
          e.vy += (e.st === 0 ? e.g : U.G) * dt;
          const nx = e.x + e.vx * dt, ny = e.y + e.vy * dt;
          FX().spark(e.x, e.y, rnd(-15, 15) - e.vx * 0.1, rnd(-10, 20), rnd(0.15, 0.45), Math.random() < 0.5 ? '#ff4a3a' : '#ffb0a0');
          if (Math.random() < 0.4) FX().smoke(e.x, e.y, 'smoke', 1.2, rnd(-3, 3), rnd(-6, 0), rnd(0.8, 1.6));
          FX().light(e.x, e.y, 34, [255, 60, 40], 0.7, 0.05);
          if (e.st === 0 && e.t >= e.tt) {
            e.x = e.tx; e.y = e.ty;
            if (W().anySolidNear(e.x | 0, e.y | 0, 1) || e.y >= l.gy - 1) stick(e); else { e.st = 2; e.vx *= 0.4; }
          } else if (e.st === 2) {
            const n = Math.ceil(Math.hypot(nx - e.x, ny - e.y));
            let hit = false;
            for (let i = 1; i <= n && !hit; i++) { const px = lerp(e.x, nx, i / n), py = lerp(e.y, ny, i / n); if (hard(px, py)) { e.x = px; e.y = py - 1; hit = true; } }
            if (hit) stick(e); else { e.x = nx; e.y = ny; }
            if (e.x < -20 || e.x > l.W + 20 || e.y > l.H + 10) return false;
          } else { e.x = nx; e.y = ny; }
          return true;
        }
        // burning
        e.burn += dt;
        if (e.y < l.gy && !W().anySolidNear(e.x | 0, e.y | 0, 1) && !supported(e.x, e.y)) { e.st = 2; e.vx = 0; e.vy = 0; return true; }
        const k = Math.min(1, (e.life - e.burn) / 1.2);
        const fl = 0.75 + 0.25 * Math.sin(e.burn * 37) * Math.sin(e.burn * 13);
        FX().light(e.x, e.y, 70 * fl * (0.6 + 0.4 * k), [255, 45, 35], 0.9 * k, 0.06);
        for (let i = 0; i < 3 * k; i++) FX().spark(e.x, e.y - 1, rnd(-45, 45), rnd(-90, -10), rnd(0.15, 0.5), Math.random() < 0.4 ? '#ff5040' : Math.random() < 0.5 ? '#ffc8c0' : '#ffffff');
        if (Math.random() < 0.35 * k) FX().smoke(e.x + rnd(-1, 1), e.y - 2, Math.random() < 0.7 ? 'smoke' : 'steam', rnd(1.5, 2.5), rnd(-4, 4), rnd(-20, -8), rnd(1.5, 3));
        if (Math.random() < 0.15) W().scorchPixel(e.x + rnd(-3, 3), e.y + rnd(-4, 1), 0.8);
        if (e.y >= l.gy && Math.random() < 0.05) W().scorchFloor(e.x, e.y, 2);
        if (e.fires < 4 && e.burn > 0.4 + e.fires * 1.2) { e.fires++; FX().fireAt(e.x + rnd(-7, 7), e.y + rnd(-6, 2), rnd(3, 6), rnd(0.6, 0.9)); }
        if (Math.random() < 0.2) A().touch(e.x, e.y, 4, 'burn');
        return e.burn < e.life;
      },
      drawE(ctx, t) {
        const e = this, x = Math.round(e.x), y = Math.round(e.y);
        const k = e.st === 1 ? Math.min(1, (e.life - e.burn) / 1.2) : 1;
        const fl = (t * 30 | 0) % 2;
        if (e.st === 1) {
          ctx.globalAlpha = 0.16 * k; W().pxEllipse(ctx, x, y - 1, 7 + fl, 6 + fl, '#ff3020');
          ctx.globalAlpha = 0.3 * k; W().pxEllipse(ctx, x, y - 1, 3.5, 3.5, '#ff5a40');
          ctx.globalAlpha = 1;
        }
        rect(ctx, x - 1, y - 1, 2, 2, fl ? '#ffffff' : '#ffd0c8');
        rect(ctx, x - 2 + fl, y - 2, 1, 1, '#ff4a3a'); rect(ctx, x + 1, y - 1 + fl, 1, 1, '#ff4a3a');
      },
    });
    function stick(e) {
      e.st = 1; e.loop = 'fizz';
      GW.sfx.thud(e.x);
      nz({ type: 'highpass', f0: 3000, dur: 0.4, gain: 0.12, pan: pan(e.x) });
      for (let i = 0; i < 16; i++) FX().spark(e.x, e.y, rnd(-90, 90), rnd(-120, 0), rnd(0.2, 0.6), Math.random() < 0.5 ? '#ff4a3a' : '#ffd0c8');
    }
  }

  // =====================================================================
  //                              MELEE
  // =====================================================================
  // katana: drag to slice; fast drags cut through, slow ones score the facade
  const KT = { px: 0, py: 0, has: false, whoosh: 0, shing: 0, pts: [], ent: null };
  function ktEnt() {
    if (alive(KT.ent)) return;
    KT.ent = add({
      k: 'slash', w: 'fxA', update(dt) {
        for (let i = KT.pts.length - 1; i >= 0; i--) { KT.pts[i].a += dt; if (KT.pts[i].a > 0.24) KT.pts.splice(i, 1); }
        KT.whoosh -= dt; KT.shing -= dt;
        return KT.has || KT.pts.length > 0;
      },
      drawE(ctx) {
        const P = KT.pts;
        for (let i = 1; i < P.length; i++) {
          const a = P[i - 1], b = P[i];
          if (b.brk) continue;
          const k = 1 - b.a / 0.24;
          ctx.globalAlpha = 0.45 * k;
          pline(ctx, a.x, a.y + 1, b.x, b.y + 1, '#8fd8ff');
          if (b.w > 1.3) pline(ctx, a.x, a.y - 1, b.x, b.y - 1, '#cfefff');
          ctx.globalAlpha = Math.min(1, 1.3 * k);
          pline(ctx, a.x, a.y, b.x, b.y, '#ffffff');
        }
        ctx.globalAlpha = 1;
        if (KT.has) { const x = Math.round(KT.px), y = Math.round(KT.py); rect(ctx, x, y, 1, 1, '#ffffff'); }
      },
    });
  }
  function ktTick(x, y, dt) {
    ktEnt();
    const dx = x - KT.px, dy = y - KT.py, d = Math.hypot(dx, dy);
    if (d < 0.7) return;
    const sp = d / Math.max(dt, 0.004);
    const r = clamp(0.85 + sp / 1100, 0.85, 1.9);
    const core = sp > 260 ? r : 0.45;
    const hits = W().carveLine(KT.px, KT.py, x, y, r, { debris: sp > 260 ? 2 : 1, speed: 40 + Math.min(120, sp * 0.1), scorch: 0.25, core, vx: dx / dt * 0.04, vy: dy / dt * 0.04 });
    KT.pts.push({ x, y, a: 0, w: r });
    if (KT.pts.length > 80) KT.pts.shift();
    if (hits) {
      for (let i = 0; i < 2; i++) FX().spark(x, y, rnd(-60, 60) + dx * 4, rnd(-70, 10) + dy * 4, rnd(0.06, 0.18), Math.random() < 0.5 ? '#ffffff' : null);
      if (KT.shing <= 0) { KT.shing = 0.16; tn({ type: 'triangle', f0: 2900 + rnd(0, 600), f1: 2300, dur: 0.12, gain: 0.025, pan: pan(x) }); }
    }
    if (sp > 200 && KT.whoosh <= 0) {
      KT.whoosh = 0.13;
      nz({ type: 'bandpass', f0: clamp(sp * 3.5, 900, 3200), f1: 500, q: 1.3, dur: 0.17, gain: clamp(sp / 2200, 0.05, 0.32), pan: pan(x) });
    }
    if (sp > 120) A().blast(x, y, 6, 90, { soft: true, noPanic: true });
    KT.px = x; KT.py = y;
  }

  // chainsaw: a 2-px kerf where the cursor is
  const CS = { px: 0, py: 0, on: false, snd: 0, cutting: 0, scare: 0, ent: null };
  function csEnt() {
    if (alive(CS.ent)) return;
    CS.ent = add({
      k: 'chainsaw', w: 'fxA', t: 0, update(dt) { this.t += dt; return CS.on; },
      draw(ctx, t) {
        const j = CS.cutting > 0 ? Math.round(rnd(-1, 1)) : (t * 30 | 0) % 2;
        const x = Math.round(CS.px), y = Math.round(CS.py) + j;
        // bar + chain
        rect(ctx, x, y - 1, 11, 3, '#2a2c30');
        rect(ctx, x + 1, y, 9, 1, '#b8bec6');
        ctx.fillStyle = '#5b606a';
        const ph = (t * 40 | 0) % 2;
        for (let i = ph; i < 11; i += 2) { ctx.fillRect(x + i, y - 2, 1, 1); ctx.fillRect(x + 10 - i, y + 2, 1, 1); }
        rect(ctx, x - 1, y, 1, 1, '#2a2c30');
        // engine body
        rect(ctx, x + 10, y - 3, 8, 6, '#e8731c');
        rect(ctx, x + 10, y - 3, 8, 1, '#ff9a3c');
        rect(ctx, x + 10, y + 2, 8, 1, '#a84d12');
        rect(ctx, x + 12, y - 1, 3, 2, '#2a2c30');
        rect(ctx, x + 16, y - 1, 1, 2, '#ffd23f');
        // handles
        rect(ctx, x + 11, y - 6, 1, 3, '#1c1d20'); rect(ctx, x + 11, y - 6, 6, 1, '#1c1d20'); rect(ctx, x + 16, y - 6, 1, 3, '#1c1d20');
        rect(ctx, x + 18, y - 1, 3, 2, '#1c1d20'); rect(ctx, x + 20, y - 2, 1, 4, '#1c1d20');
      },
    });
  }
  function csTick(x, y, dt) {
    csEnt();
    const l = lay();
    const jx = rnd(-0.5, 0.5), jy = rnd(-0.5, 0.5);
    const hits = W().carveLine(CS.px, CS.py, x + jx, y + jy, 1.05, { debris: 2, speed: 55, scorch: 0.5, core: 1.05, vx: 50, vy: -20 });
    CS.cutting = hits > 0 ? 0.12 : CS.cutting - dt;
    if (hits > 0) {
      for (let i = 0; i < 2; i++) FX().smoke(x + rnd(-1, 1), y + rnd(-1, 1), 'dust', rnd(1, 1.8), rnd(15, 50), rnd(-25, 10), rnd(0.4, 0.9));
      for (let i = 0; i < 2; i++) FX().spark(x, y + 1, rnd(20, 110), rnd(-40, 50), rnd(0.08, 0.25), Math.random() < 0.3 ? '#fff6c8' : null);
      if (Math.random() < 0.4) FX().debris(x, y, rnd(20, 60), rnd(-50, -10), pick(RUBBLE), null);
      if (Math.random() < 0.3) W().scorchPixel(x + rnd(-1.5, 1.5), y + rnd(-1.5, 1.5), 0.8);
    } else if (y >= l.gy) {
      if (Math.random() < 0.3) { W().scorchFloor(x, y, 1); FX().smoke(x, y, 'dust', 1.2, rnd(10, 30), rnd(-15, -5), rnd(0.4, 0.8)); }
    }
    if (Math.random() < 0.06) FX().smoke(x + 16, y - 4, 'smoke', 1.2, rnd(5, 12), rnd(-12, -4), rnd(0.6, 1.2));
    FX().shake = Math.max(FX().shake, CS.cutting > 0 ? 0.7 : 0.3);
    CS.snd -= dt;
    if (CS.snd <= 0) {
      CS.snd = 0.055;
      const cut = CS.cutting > 0;
      tn({ type: 'sawtooth', f0: cut ? 125 + rnd(0, 15) : 72, f1: cut ? 110 : 64, dur: 0.07, gain: cut ? 0.07 : 0.05, pan: pan(x) });
      if (cut) nz({ type: 'bandpass', f0: 2200 + rnd(0, 800), q: 1, dur: 0.06, gain: 0.08, pan: pan(x) });
    }
    CS.scare -= dt;
    if (CS.scare <= 0) { CS.scare = 0.2; A().blast(x, y, 9, 30, { soft: true }); }
    CS.px = x; CS.py = y;
  }

  // sledgehammer: swing, smash, radial cracks
  function sledgeFire(x, y) {
    nz({ type: 'bandpass', f0: 600, f1: 1400, q: 1, dur: 0.12, gain: 0.12, pan: pan(x) });
    add({
      k: 'sledge', w: 'sledge', x, y, t: 0, hit: false, update(dt) {
        this.t += dt;
        if (!this.hit && this.t >= 0.11) { this.hit = true; smash(this.x, this.y); }
        return this.t < 0.42;
      },
      draw(ctx) {
        const e = this;
        const k = Math.min(1, e.t / 0.11);
        const px = e.x + 15, py = e.y + 3;
        const a1 = Math.atan2(e.y - py, e.x - px), a0 = a1 + 1.9;
        const a = lerp(a0, a1, k * k);
        const hx = px + Math.cos(a) * 15.5, hy = py + Math.sin(a) * 15.5;
        if (e.t > 0.3) ctx.globalAlpha = Math.max(0, 1 - (e.t - 0.3) / 0.12);
        ctx.fillStyle = '#7a5a34';
        pline(ctx, px, py, hx, hy);
        rect(ctx, px, py, 1, 1, '#4a3420');
        const nx = -Math.sin(a), ny = Math.cos(a), dxh = Math.cos(a), dyh = Math.sin(a);
        for (let s = -3; s <= 3; s++) {
          rect(ctx, hx + nx * s, hy + ny * s, 1, 1, '#33363b');
          rect(ctx, hx + nx * s + dxh, hy + ny * s + dyh, 1, 1, '#4a4e55');
          rect(ctx, hx + nx * s - dxh, hy + ny * s - dyh, 1, 1, '#6d737c');
        }
        ctx.globalAlpha = 1;
      },
    });
    function smash(x, y) {
      const l = lay();
      const n = W().carve(x, y, 4.2, { debris: 26, speed: 75, scorch: 1.3, core: 2.4 });
      if (n > 0) {
        const cn = 6 + ((Math.random() * 3) | 0);
        for (let c = 0; c < cn; c++) {
          let a = c / cn * PI2 + rnd(-0.3, 0.3);
          let cx = x + Math.cos(a) * 3.5, cy = y + Math.sin(a) * 3.5, miss = 0;
          const len = rnd(6, 16);
          for (let i = 0; i < len; i++) {
            a += rnd(-0.35, 0.35);
            cx += Math.cos(a); cy += Math.sin(a);
            if (!W().solidAt(cx, cy)) { if (++miss > 2) break; continue; }
            miss = 0;
            const col = W().removePixel(cx, cy);
            if (col && Math.random() < 0.25) FX().debris(cx, cy, rnd(-25, 25), rnd(-30, 0), col, null);
            W().scorchPixel(cx - Math.sin(a), cy + Math.cos(a), 0.72);
            if (i > len * 0.6) i += 0.5;
          }
        }
      }
      if (y >= l.gy - 2) {
        W().crater(x, Math.max(y, l.gy + 1), 3);
        for (let c = 0; c < 6; c++) { const a = rnd(0, PI2); for (let i = 3; i < 9; i++) W().decalDot(x + Math.cos(a) * i * 1.4, Math.max(l.gy, y) + Math.sin(a) * i * 0.45, '#3a332c'); }
      }
      for (let i = 0; i < 9; i++) { const a = rnd(0, PI2); FX().smoke(x + Math.cos(a) * 3, y + Math.sin(a) * 2, 'dust', rnd(2, 3.5), Math.cos(a) * rnd(8, 26), rnd(-18, -4), rnd(1, 2)); }
      for (let i = 0; i < 6; i++) FX().spark(x, y, rnd(-90, 90), rnd(-110, 0), rnd(0.08, 0.25));
      GW.sfx.thud(x);
      tn({ type: 'sine', f0: 95, f1: 38, dur: 0.28, gain: 0.45, pan: pan(x) });
      nz({ type: 'lowpass', f0: 900, f1: 120, dur: 0.25, gain: 0.35, pan: pan(x) });
      if (n > 0) GW.sfx.crumble(x, 300 + n * 8);
      FX().addShake(3.2);
      A().blast(x, y, 16, 170);
    }
  }

  // jackhammer: hold, rattles and digs a shaft downward
  const JH = { ax: 0, ay: 0, depth: 0, acc: 0, on: false, ent: null, scare: 0, bit: false };
  function jhEnt() {
    if (alive(JH.ent)) return;
    JH.ent = add({
      k: 'jackhammer', w: 'fxA', update() { return JH.on; },
      draw(ctx, t) {
        const j = (t * 50 | 0) % 2;
        const x = Math.round(JH.ax), y = Math.round(JH.ay + JH.depth) - j;
        rect(ctx, x, y - 4, 1, 4, '#9aa0a8'); rect(ctx, x, y, 1, 1, '#c9ced6');
        rect(ctx, x - 1, y - 6, 3, 2, '#3a3d42');
        rect(ctx, x - 2, y - 13, 5, 7, '#e2b11c');
        rect(ctx, x - 2, y - 13, 1, 7, '#f5cf4a'); rect(ctx, x + 2, y - 13, 1, 7, '#a87f10');
        rect(ctx, x - 1, y - 10, 3, 1, '#2a2c30');
        rect(ctx, x - 1, y - 15, 3, 2, '#3a3d42');
        rect(ctx, x - 5, y - 16, 11, 1, '#1c1d20');
        rect(ctx, x - 5, y - 17, 2, 1, '#1c1d20'); rect(ctx, x + 4, y - 17, 2, 1, '#1c1d20');
        rect(ctx, x + 3, y - 12, 2, 1, '#1c1d20'); rect(ctx, x + 5, y - 12, 1, 5, '#1c1d20');
      },
    });
  }
  function jhTick(x, y, dt) {
    jhEnt();
    const l = lay();
    if (Math.abs(x - JH.ax) > 4 || Math.abs(y - JH.ay) > 5) { JH.ax = x; JH.ay = y; JH.depth = 0; JH.bit = false; }
    JH.acc += dt;
    while (JH.acc >= 0.045) {
      JH.acc -= 0.045;
      const bx = JH.ax + rnd(-0.8, 0.8), by = JH.ay + JH.depth;
      if (by >= l.H - 3) break;
      if (W().solidAt(bx, by + 1) || W().solidAt(bx, by + 2)) {
        W().carve(bx, by + 1.5, 1.7, { debris: 3, speed: 55, scorch: 0.5, core: 1.5, vy: -40 });
        JH.depth = Math.min(JH.depth + 0.45, 90); JH.bit = true;
        if (Math.random() < 0.7) FX().smoke(bx + rnd(-2, 2), by, 'dust', rnd(1.4, 2.4), rnd(-24, 24), rnd(-26, -6), rnd(0.5, 1.1));
        if (Math.random() < 0.3) FX().spark(bx, by + 1, rnd(-60, 60), rnd(-80, -10), rnd(0.06, 0.18));
        if (Math.random() < 0.35) W().scorchPixel(bx + rnd(-3, 3), by + rnd(0, 3), 0.82);
      } else if (by >= l.gy) {
        if (Math.random() < 0.18) W().crater(bx, by, 1.6);
        if (Math.random() < 0.5) FX().smoke(bx + rnd(-2, 2), by, 'dust', rnd(1.5, 2.5), rnd(-24, 24), rnd(-22, -6), rnd(0.5, 1));
        if (Math.random() < 0.4) FX().debris(bx, by, rnd(-40, 40), rnd(-70, -20), pick(DIRT), by + rnd(-1, 2));
        JH.depth = Math.min(JH.depth + 0.12, 12);
      } else if (W().heapAt(bx, by + 1)) {
        W().carveHeap(bx, by + 1, 2);
        FX().smoke(bx, by, 'dust', 2, rnd(-20, 20), rnd(-20, -6), rnd(0.5, 1));
        JH.depth += 0.6; JH.bit = true;
      } else if (JH.bit || JH.depth < 3) JH.depth += JH.bit ? 1.6 : 0.3;
      else if (Math.random() < 0.2) FX().spark(bx, by, rnd(-30, 30), rnd(-40, 0), rnd(0.05, 0.12));
      nz({ type: 'lowpass', f0: 1500, f1: 300, dur: 0.035, gain: 0.2, pan: pan(x) });
      tn({ type: 'square', f0: 75, dur: 0.025, gain: 0.05, pan: pan(x) });
    }
    FX().shake = Math.max(FX().shake, 0.65);
    JH.scare -= dt;
    if (JH.scare <= 0) { JH.scare = 0.25; A().blast(JH.ax, JH.ay + JH.depth, 10, 30, { soft: true }); }
  }

  // bulldozer: drives in along the plaza, scrapes the building base and shoves the rubble
  function bulldozerFire(x) {
    const l = lay();
    const tx = clamp(x, 40, l.playW - 6);
    GW.sfx.honk(0);
    add({
      k: 'dozer', w: 'bulldozer', x: -34, fy: l.gy + 5, tx, ph: 'in', t: 0, tread: 0, snd: 0, beepT: 0, smk: 0, knock: 0, blade: 0, loop: 'rumble',
      update(dt) {
        const e = this, L2 = lay();
        e.t += dt;
        let v = 0;
        if (e.ph === 'in') { v = 36; if (e.x >= e.tx) { e.ph = 'hold'; e.t = 0; GW.sfx.thud(e.x); } }
        else if (e.ph === 'hold') { e.blade = Math.min(3, e.t * 6); if (e.t > 0.7) { e.ph = 'back'; e.t = 0; } }
        else { v = -30; e.blade = 3; }
        e.x += v * dt;
        e.tread += v * dt;
        // engine
        e.snd -= dt;
        if (e.snd <= 0) { e.snd = e.ph === 'hold' ? 0.17 : 0.12; tn({ type: 'sawtooth', f0: v ? 52 : 44, f1: 40, dur: 0.09, gain: 0.07, pan: pan(e.x) }); }
        if (e.ph === 'back') { e.beepT -= dt; if (e.beepT <= 0) { e.beepT = 0.55; beep(e.x, 1050, 0.18, 0.035); } }
        e.smk -= dt;
        if (e.smk <= 0) { e.smk = v ? 0.12 : 0.25; FX().smoke(e.x - 11, e.fy - 18, 'dark', rnd(1.5, 2.5), rnd(-4, 4), rnd(-22, -12), rnd(1.2, 2.2)); }
        if (v && Math.random() < 0.6) FX().smoke(e.x - rnd(4, 24), e.fy, 'dust', rnd(1.5, 2.5), -v * 0.3 + rnd(-6, 6), rnd(-10, -3), rnd(0.6, 1.2));
        if (e.ph === 'in') {
          const bx = e.x + 2;
          // scrape the building base
          const n = W().carve(bx, L2.gy - 7, 3.4, { debris: 5, speed: 35, scorch: 0.6, core: 3.4, vx: 70, vy: -25, heap: false });
          if (n > 0) {
            if (Math.random() < 0.5) FX().smoke(bx + 2, L2.gy - 6, 'dust', rnd(2, 3), rnd(10, 30), rnd(-14, -4), rnd(0.8, 1.6));
            if (Math.random() < 0.08) GW.sfx.crumble(bx, 300);
            FX().shake = Math.max(FX().shake, 0.8);
          }
          // shove the rubble pile forward
          const ht = W().heapTop, hx0 = Math.max(0, Math.floor(bx - 14)), hx1 = Math.min(L2.W - 1, Math.floor(bx + 14));
          let maxH = 0, moved = 0;
          for (let cx = Math.max(0, Math.floor(bx - 3)); cx <= Math.min(L2.W - 1, Math.floor(bx + 1)); cx++) maxH = Math.max(maxH, L2.gy - ht[cx]);
          if (maxH > 0) {
            let before = 0, after = 0;
            for (let cx = hx0; cx <= hx1; cx++) before += L2.gy - ht[cx];
            W().carveHeap(bx - 1, L2.gy - maxH / 2, Math.min(12, Math.max(2.5, maxH / 2 + 1)));
            for (let cx = hx0; cx <= hx1; cx++) after += L2.gy - ht[cx];
            moved = Math.min(90, before - after);
            for (let i = 0; i < moved; i++) W().heapAdd(bx + 4 + rnd(0, 3), pick(RUBBLE));
          }
          if (moved && Math.random() < 0.3) FX().smoke(bx + 4, L2.gy - 3, 'dust', rnd(2, 3), rnd(10, 30), rnd(-10, -3), rnd(0.8, 1.4));
          e.knock -= dt;
          if (e.knock <= 0) { e.knock = 0.1; A().blast(bx + 4, e.fy + 6, 12, 230, { soft: true, noPanic: true }); A().blast(bx + 30, e.fy + 6, 30, 8, { soft: true, noPanic: true }); }
        }
        return !(e.ph === 'back' && e.x < -40);
      },
      draw(ctx, t) {
        const e = this, x = Math.round(e.x), fy = Math.round(e.fy), bl = Math.round(e.blade);
        const vib = (t * 24 | 0) % 2;
        const X = x - 27;
        // tracks
        rect(ctx, X + 1, fy - 4, 20, 5, '#26282c');
        rect(ctx, X, fy - 3, 1, 3, '#26282c'); rect(ctx, X + 21, fy - 3, 1, 3, '#26282c');
        ctx.fillStyle = '#4a4e55';
        const ph = ((e.tread | 0) % 3 + 3) % 3;
        for (let i = ph; i < 20; i += 3) { ctx.fillRect(X + 1 + i, fy - 4, 1, 1); ctx.fillRect(X + 20 - i, fy, 1, 1); }
        for (const wx of [3, 8, 13, 18]) { rect(ctx, X + wx, fy - 2, 2, 2, '#6d737c'); rect(ctx, X + wx, fy - 2, 1, 1, '#9aa0a8'); }
        // body
        const by = fy - 4 - vib;
        rect(ctx, X + 1, by - 5, 20, 5, '#e2a91c');
        rect(ctx, X + 1, by - 5, 20, 1, '#f5c842');
        rect(ctx, X + 1, by - 1, 20, 1, '#a87a10');
        rect(ctx, X + 12, by - 8, 9, 3, '#e2a91c'); rect(ctx, X + 12, by - 8, 9, 1, '#f5c842');
        for (let i = 13; i < 20; i += 2) rect(ctx, X + i, by - 4, 1, 2, '#7a5a10');
        // cab
        rect(ctx, X + 2, by - 15, 9, 10, '#e2a91c');
        rect(ctx, X + 2, by - 16, 10, 1, '#2a2c30');
        rect(ctx, X + 3, by - 14, 7, 5, '#24353d'); rect(ctx, X + 4, by - 13, 2, 2, '#8fc0d4');
        rect(ctx, X + 2, by - 15, 1, 10, '#a87a10');
        // exhaust
        rect(ctx, X + 15, by - 13, 2, 5, '#2a2c30');
        // arms + blade
        rect(ctx, X + 21, by - 4, 4, 2, '#3a3d42');
        const bt = fy - 11 - bl, bb = fy + 1 - bl;
        rect(ctx, X + 25, bt, 3, bb - bt + 1, '#c9971a');
        rect(ctx, X + 25, bt, 1, bb - bt + 1, '#8a6a12');
        rect(ctx, X + 27, bt + 1, 1, bb - bt - 1, '#e8b423');
        rect(ctx, X + 26, bb, 3, 1, '#9aa0a8');
      },
      drawE(ctx, t) {
        const e = this;
        if ((t * 4 | 0) % 2) { const X = Math.round(e.x) - 27; rect(ctx, X + 6, e.fy - 21, 2, 1, '#ff9a1c'); }
      },
    });
  }

  // =====================================================================
  //                            EXPLOSIVES
  // =====================================================================
  // C4: click to stick charges, click on one of them to blow them all in sequence
  const C4 = [];
  function c4Fire(x, y) {
    for (let i = C4.length - 1; i >= 0; i--) if (!alive(C4[i]) || C4[i].gone) C4.splice(i, 1);
    const live = C4.filter(c => c.det === undefined);
    for (const c of live) if (Math.hypot(c.x - x, c.y - 1 - y) <= 6) { detonateC4(); return; }
    if (live.length >= 8) { beep(x, 240, 0.14, 0.05); return; }
    beep(x, 1900, 0.05, 0.04); beep(x, 2500, 0.04, 0.03);
    GW.sfx.thud(x);
    const l = lay();
    const c = add({
      k: 'c4', w: 'c4', x: Math.round(x), y: Math.round(y >= l.gy ? clamp(y, l.gy + 2, l.H - 3) : y), vy: 0, t: 0, ph: rnd(0, 1), det: undefined,
      update(dt) {
        const e = this;
        e.t += dt;
        if (e.det !== undefined) {
          e.det -= dt;
          if (e.det <= 0) { e.gone = true; FX().explode(e.x, e.y - 1, 9.5, { shake: 4 }); return false; }
          return true;
        }
        if (!W().solidAt(e.x, e.y) && !W().solidAt(e.x, e.y - 1)) settle(e, dt);
        if (e.t > 45) detonateC4();
        return true;
      },
      draw(ctx) {
        const x = this.x, y = this.y;
        rect(ctx, x - 3, y - 3, 7, 5, '#24262a');
        rect(ctx, x - 2, y - 2, 5, 3, '#d8cfa6');
        rect(ctx, x - 2, y - 2, 5, 1, '#ebe4c4');
        rect(ctx, x - 2, y, 5, 1, '#a89e78');
        rect(ctx, x, y - 2, 1, 3, '#2c2e33');
        rect(ctx, x + 1, y - 4, 1, 1, '#c8322a'); rect(ctx, x + 2, y - 5, 1, 1, '#c8322a'); rect(ctx, x - 1, y - 4, 1, 1, '#2f86c8'); rect(ctx, x - 2, y - 5, 1, 1, '#2f86c8');
      },
      drawE(ctx, t) {
        const e = this;
        const fast = e.det !== undefined || e.t > 42;
        const on = fast ? (t * 16 | 0) % 2 : ((t + e.ph) % 1) < 0.18;
        if (on) { rect(ctx, e.x + 2, e.y - 2, 1, 1, '#ff2a1a'); ctx.globalAlpha = 0.35; rect(ctx, e.x + 1, e.y - 3, 3, 3, '#ff5a3a'); ctx.globalAlpha = 1; }
        else rect(ctx, e.x + 2, e.y - 2, 1, 1, '#5a1410');
      },
    });
    C4.push(c);
  }
  function detonateC4() {
    const live = C4.filter(c => alive(c) && c.det === undefined);
    if (!live.length) return;
    beep(live[0].x, 2600, 0.04, 0.05);
    tn({ type: 'square', f0: 1800, dur: 0.06, gain: 0.04, delay: 0.06 });
    live.forEach((c, i) => { c.det = 0.08 + i * 0.12; });
  }

  // landmine: snaps to the plaza or road, half buried, waits for a foot or a wheel
  function mineFire(x, y) {
    const l = lay();
    if (U.count('landmine') >= 10) { beep(x, 240, 0.14, 0.05); return; }
    let my = y < l.gy + 3 ? rnd(l.laneTop + 1, l.laneBot - 1) : y;
    if (Math.abs(my - l.carLaneFar) < 5) my = l.carLaneFar;
    else if (Math.abs(my - l.carLaneNear) < 5) my = l.carLaneNear;
    my = Math.round(clamp(my, l.gy + 3, l.H - 3));
    const mx = Math.round(clamp(x, 3, l.playW - 3));
    W().scorchFloor(mx, my, 2.2);
    for (let i = 0; i < 6; i++) W().decalDot(mx + rnd(-4, 4), my + rnd(-1, 1.5), pick(['#5a4a38', '#4a3d2e', '#6b5a45']));
    nz({ type: 'lowpass', f0: 700, f1: 200, dur: 0.15, gain: 0.25, pan: pan(mx) });
    beep(mx, 1400, 0.03, 0.03);
    add({
      k: 'mine', w: 'landmine', x: mx, y: my, t: 0, life: 25, det: undefined,
      update(dt) {
        const e = this;
        e.t += dt;
        if (e.det !== undefined) { e.det -= dt; if (e.det <= 0) { mineBoom(e); return false; } return true; }
        if (e.t > 0.8) {
          for (const s of A().students) {
            if (s.state === 'fly' || s.state === 'inhole' || s.state === 'enter' || s.state === 'exit') continue;
            if (Math.abs(s.x - e.x) < 3.2 && Math.abs(s.y - e.y) < 3.5) { mineBoom(e); return false; }
          }
          for (const c of A().cars) {
            if (c.state !== 'drive') continue;
            const hw = (c.spr ? c.spr.w : 16) / 2;
            if (Math.abs(c.x - e.x) < hw && Math.abs(c.y - e.y) < 4) { mineBoom(e); return false; }
          }
          if (Math.abs(e.t - 0.8) < dt) beep(e.x, 2200, 0.03, 0.025);
        }
        if (e.t > e.life) { mineBoom(e); return false; }
        return true;
      },
      draw(ctx) {
        const x = this.x, y = this.y;
        rect(ctx, x - 3, y, 7, 1, '#3e3a2c');
        rect(ctx, x - 2, y - 1, 5, 1, '#4f5a33');
        rect(ctx, x - 1, y - 2, 3, 1, '#6a7646');
        rect(ctx, x, y - 2, 1, 1, '#8d929a');
        rect(ctx, x - 3, y + 1, 7, 1, '#5a4a38');
      },
      drawE(ctx, t) { if (this.t > 0.8 && (t * 2.5 % 1) < 0.15) rect(ctx, this.x + 2, this.y - 1, 1, 1, '#ff3a2a'); },
    });
  }
  function mineBoom(e) {
    if (e.done) return;
    e.done = true;
    FX().explode(e.x, e.y, 6, { shake: 3.5, crater: 1.3 });
    for (const s of A().students) {
      if (s.state === 'inhole' || s.state === 'enter') continue;
      const d = Math.hypot(s.x - e.x, (s.y - e.y) * 1.5);
      if (d < 16) A().launch(s, (s.x - e.x) * 4 + rnd(-25, 25), -rnd(220, 300) * (1 - d / 32), rnd(-16, 16));
    }
    for (const c of A().cars) {
      if (c.state === 'gone') continue;
      if (Math.abs(c.x - e.x) < 16 && Math.abs(c.y - e.y) < 8) { c.state = 'fly'; c.vx = rnd(-30, 30); c.vy = -rnd(170, 220); c.va = rnd(-5, 5); c.t = 0; }
    }
    for (let i = 0; i < 34; i++) FX().debris(e.x + rnd(-2, 2), e.y - 1, rnd(-45, 45), -rnd(90, 260), pick(DIRT), e.y + rnd(-3, 4));
    for (let i = 0; i < 8; i++) FX().smoke(e.x + rnd(-3, 3), e.y - rnd(0, 6), 'dust', rnd(2.5, 4), rnd(-8, 8), -rnd(30, 70), rnd(1.2, 2.4));
    nz({ type: 'lowpass', f0: 500, f1: 60, dur: 0.6, gain: 0.4, pan: pan(e.x) });
  }

  // sticky bomb: thrown, sticks, beeps faster and faster, 3 s
  function stickyFire(x, y) {
    const o = U.origin();
    const dist = Math.hypot(x - o.x, y - o.y);
    const tt = clamp(dist / 270, 0.45, 1.0), g = U.G;
    GW.sfx.throwIt(x);
    add({
      k: 'sticky', w: 'sticky', x: o.x, y: o.y, vx: (x - o.x) / tt, vy: (y - o.y) / tt - 0.5 * g * tt, tx: x, ty: y, t: 0, tt, st: 0, fuse: 3, nextBeep: 0, led: 0, spin: 0,
      update(dt) {
        const e = this, l = lay();
        if (e.st !== 1) {
          e.t += dt; e.spin += dt * 12;
          e.vy += U.G * dt;
          const nx = e.x + e.vx * dt, ny = e.y + e.vy * dt;
          if (e.st === 0 && e.t >= e.tt) {
            e.x = e.tx; e.y = e.ty;
            if (W().anySolidNear(e.x | 0, e.y | 0, 1) || e.y >= l.gy - 1) stickIt(e); else { e.st = 2; e.vx *= 0.3; }
          } else if (e.st === 2) {
            const n = Math.ceil(Math.hypot(nx - e.x, ny - e.y));
            let hit = false;
            for (let i = 1; i <= n && !hit; i++) { const px = lerp(e.x, nx, i / n), py = lerp(e.y, ny, i / n); if (hard(px, py)) { e.x = px; e.y = py - 1; hit = true; } }
            if (hit) stickIt(e); else { e.x = nx; e.y = ny; }
            if (e.x < -20 || e.x > l.W + 20 || e.y > l.H + 10) return false;
          } else { e.x = nx; e.y = ny; }
          return true;
        }
        e.fuse -= dt; e.led -= dt;
        if (e.y < l.gy && !W().anySolidNear(e.x | 0, e.y | 0, 1) && !supported(e.x, e.y)) { e.st = 2; e.vx = 0; e.vy = 0; }
        e.nextBeep -= dt;
        if (e.nextBeep <= 0) {
          const k = 1 - e.fuse / 3;
          e.nextBeep = lerp(0.5, 0.05, Math.pow(k, 1.3));
          e.led = 0.05;
          beep(e.x, 1900 + k * 900, 0.045, 0.045);
        }
        if (e.fuse <= 0) { FX().explode(e.x, e.y, 10.5, { shake: 5 }); return false; }
        return true;
      },
      draw(ctx) {
        const e = this, x = Math.round(e.x), y = Math.round(e.y);
        if (e.st === 1) { rect(ctx, x - 3, y + 1, 7, 1, '#8ed43a'); rect(ctx, x - 2, y + 2, 1, 1, '#8ed43a'); rect(ctx, x + 2, y + 2, 1, 2, '#8ed43a'); }
        rect(ctx, x - 1, y - 2, 3, 4, '#3b4048'); rect(ctx, x - 2, y - 1, 5, 2, '#3b4048');
        rect(ctx, x - 1, y - 2, 1, 1, '#6d737c');
        rect(ctx, x - 2 + ((e.spin | 0) % 3), y + 1, 2, 1, '#a6ec4a');
      },
      drawE(ctx) {
        const e = this;
        if (e.st === 1 && e.led > 0) { rect(ctx, e.x, e.y - 1, 1, 1, '#ff2a1a'); ctx.globalAlpha = 0.4; rect(ctx, e.x - 1, e.y - 2, 3, 3, '#ff5a3a'); ctx.globalAlpha = 1; }
      },
    });
    function stickIt(e) {
      e.st = 1;
      nz({ type: 'lowpass', f0: 600, f1: 150, dur: 0.12, gain: 0.25, pan: pan(e.x) });
      tn({ type: 'sine', f0: 300, f1: 120, dur: 0.1, gain: 0.08, pan: pan(e.x) });
      if (e.y >= lay().gy) e.y = Math.max(e.y, lay().gy + 1);
    }
  }

  // cluster bomb: a canister opens above the target and scatters bomblets
  function clusterFire(x, y) {
    const l = lay();
    const sx = x + rnd(-4, 4);
    const openY = clamp(Math.min(y, roofY(sx)) - 36, 8, l.gy - 12);
    GW.sfx.whistle(x, 0.7);
    add({
      k: 'cluster', w: 'cluster', x: sx, y: -14, vy: 110, openY, ty: y, ph: 0, bl: [], t: 0,
      update(dt) {
        const e = this, L2 = lay();
        e.t += dt;
        if (e.ph === 0) {
          e.vy += 220 * dt; e.y += e.vy * dt;
          if (Math.random() < 0.5) FX().smoke(e.x, e.y - 6, 'smoke', 1.2, rnd(-2, 2), rnd(-6, 0), rnd(0.6, 1.2));
          if (e.y >= e.openY) {
            e.ph = 1;
            nz({ type: 'bandpass', f0: 1800, f1: 600, q: 1, dur: 0.1, gain: 0.3, pan: pan(e.x) });
            tn({ type: 'square', f0: 420, f1: 140, dur: 0.1, gain: 0.07, pan: pan(e.x) });
            FX().light(e.x, e.y, 22, [255, 220, 160], 0.5, 0.1);
            for (let i = 0; i < 10; i++) FX().spark(e.x, e.y, rnd(-80, 80), rnd(-60, 30), rnd(0.1, 0.3));
            FX().debris(e.x - 1, e.y, -rnd(40, 70), -rnd(20, 60), STEEL, U.floorFor(e.ty));
            FX().debris(e.x + 1, e.y, rnd(40, 70), -rnd(20, 60), STEEL, U.floorFor(e.ty));
            for (let i = 0; i < 14; i++) {
              const a = i / 14 * PI2 + rnd(-0.2, 0.2);
              e.bl.push({ x: e.x, y: e.y, vx: Math.cos(a) * rnd(35, 80), vy: Math.sin(a) * rnd(20, 50) + e.vy * 0.25, floor: e.ty >= L2.gy ? clamp(e.ty + rnd(-8, 8), L2.gy + 2, L2.H - 3) : U.floorFor(e.ty), live: true, i });
            }
          }
          return true;
        }
        let any = false;
        for (const b of e.bl) {
          if (!b.live) continue;
          any = true;
          b.vy += U.G * 0.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= 1 - dt * 0.6;
          if (hard(b.x, b.y) && b.y < L2.gy || b.y >= b.floor) {
            b.live = false;
            const by = b.y >= b.floor ? b.floor : b.y;
            FX().explode(b.x, by, 4.4, { shake: 0.6, sound: b.i % 4 === 0, debris: 16 });
            if (b.i % 4) { nz({ type: 'lowpass', f0: 1600, f1: 120, dur: 0.25, gain: 0.3, pan: pan(b.x) }); tn({ type: 'sine', f0: 140, f1: 50, dur: 0.18, gain: 0.25, pan: pan(b.x) }); }
          }
        }
        return any;
      },
      draw(ctx, t) {
        const e = this;
        if (e.ph === 0) {
          const x = Math.round(e.x), y = Math.round(e.y);
          rect(ctx, x - 1, y - 6, 3, 7, '#5d6440'); rect(ctx, x - 1, y - 6, 1, 7, '#77805a');
          rect(ctx, x, y + 1, 1, 1, '#3c4128');
          rect(ctx, x - 2, y - 8, 5, 2, '#3c4128'); rect(ctx, x, y - 7, 1, 1, '#5d6440');
          rect(ctx, x - 1, y - 3, 3, 1, '#ffd23f');
          return;
        }
        for (const b of e.bl) {
          if (!b.live) continue;
          const x = Math.round(b.x), y = Math.round(b.y);
          rect(ctx, x, y, 2, 2, '#c9b23a'); rect(ctx, x, y, 1, 1, '#e8d35a');
          const f = ((t * 20 + b.i) | 0) % 2;
          rect(ctx, x + (f ? -1 : 2), y - 1, 1, 1, '#5b606a');
        }
      },
    });
  }

  // napalm: a 120 px wall of fire along the clicked height or roof line
  function napalmFire(x, y) {
    const l = lay();
    const pts = [];
    for (let i = -60; i <= 60; i += 3) {
      const px = x + i + rnd(-1, 1);
      if (px < 0 || px >= l.playW) continue;
      let py;
      if (y >= l.gy) py = clamp(y + rnd(-2, 2), l.gy + 1, l.H - 2);
      else if (W().solidAt(px, y)) py = y + rnd(-1.5, 1.5);
      else {
        py = l.gy - 1;
        for (let yy = Math.max(0, Math.floor(y)); yy < l.gy; yy++) if (FS(px, yy) || W().heapAt(px, yy)) { py = yy; break; }
      }
      pts.push({ x: px, y: py, d: Math.abs(i), lit: false, dropY: -rnd(8, 40) });
    }
    GW.sfx.whistle(x, 0.45);
    nz({ type: 'bandpass', f0: 500, f1: 1500, q: 0.8, dur: 0.45, gain: 0.2, pan: pan(x) });
    add({
      k: 'napalm', w: 'napalm', x, y, pts, t: 0, life: 6.5, lightT: 0, boomed: false,
      update(dt) {
        const e = this, L2 = lay();
        e.t += dt;
        for (const p of e.pts) {
          const tIgn = 0.42 + p.d / 60 * 0.35;
          if (!p.lit && e.t >= tIgn) {
            p.lit = true;
            FX().fireAt(p.x, p.y, rnd(5, 9), rnd(1.0, 1.4));
            for (let i = 0; i < 7; i++) FX().fire(p.x + rnd(-2, 2), p.y + rnd(-2, 1), rnd(-25, 25), rnd(-90, -20), rnd(0.3, 0.8), 2);
            for (let i = 0; i < 12; i++) W().scorchPixel(p.x + rnd(-2.5, 2.5), p.y + rnd(-7, 2.5), rnd(0.55, 0.75));
            if (Math.random() < 0.35) W().carve(p.x, p.y, 1.6, { debris: 2, speed: 40, scorch: 2.6, core: 0.6 });
            if (p.y >= L2.gy) W().scorchFloor(p.x, p.y, 3);
            A().touch(p.x, p.y, 6, 'burn');
            A().scorchProps(p.x, p.y, 8);
            FX().smoke(p.x, p.y - 3, 'dark', rnd(2.5, 4), rnd(-4, 4), rnd(-25, -12), rnd(2, 4));
          }
        }
        if (!e.boomed && e.t >= 0.42) {
          e.boomed = true; e.loop = 'flame';
          nz({ type: 'lowpass', f0: 900, f1: 110, dur: 1.5, gain: 0.6, pan: pan(e.x) });
          nz({ type: 'bandpass', f0: 380, q: 0.6, dur: 1.0, gain: 0.35, pan: pan(e.x) });
          FX().addShake(4);
          FX().light(e.x, e.y, 110, [255, 150, 60], 0.9, 0.8);
          A().blast(e.x, e.y, 66, 22, { soft: true });
        }
        if (e.t > 0.42 && e.t < e.life) {
          const k = Math.min(1, (e.life - e.t) / 1.5);
          const n = Math.round(7 * k);
          for (let i = 0; i < n; i++) {
            const p = e.pts[(Math.random() * e.pts.length) | 0];
            if (!p.lit) continue;
            FX().fire(p.x + rnd(-2, 2), p.y - rnd(0, 2), rnd(-8, 8), rnd(-60, -15), rnd(0.3, 0.85), Math.random() < 0.5 ? 2 : 1);
          }
          if (Math.random() < 0.6 * k) { const p = pick(e.pts); FX().smoke(p.x, p.y - 4, 'dark', rnd(2.5, 4.5), rnd(-4, 6), rnd(-26, -12), rnd(2.5, 4.5)); }
          if (Math.random() < 0.25) { const p = pick(e.pts); W().scorchPixel(p.x + rnd(-3, 3), p.y + rnd(-8, 2), 0.7); if (p.lit) A().touch(p.x, p.y, 5, 'burn'); }
          e.lightT -= dt;
          if (e.lightT <= 0) {
            e.lightT = 0.1;
            for (let i = 0; i < 4; i++) { const p = e.pts[((i + 0.5) / 4 * e.pts.length) | 0]; if (p && p.lit) FX().light(p.x, p.y - 4, 40, [255, 140, 50], 0.55 * k, 0.16); }
          }
        }
        return e.t < e.life;
      },
      drawE(ctx, t) {
        const e = this;
        if (e.t >= 0.45) return;
        for (const p of e.pts) {
          const k = Math.min(1, e.t / (0.42 + p.d / 60 * 0.35));
          const yy = lerp(p.dropY, p.y, k * k);
          if (k >= 1) continue;
          rect(ctx, p.x, yy, 1, 2, (t * 30 | 0) % 2 ? '#ffc23d' : '#ff7b1c');
          rect(ctx, p.x, yy - 3, 1, 3, '#c2381b');
        }
      },
    });
  }

  // red barrel: sits there until something explodes near it
  const BARRELS = [];
  function barrelFire(x, y) {
    for (let i = BARRELS.length - 1; i >= 0; i--) if (!alive(BARRELS[i])) BARRELS.splice(i, 1);
    for (const b of BARRELS) if (b.det === undefined && Math.abs(b.x - x) <= 5 && y >= b.y - 10 && y <= b.y + 3) { b.det = 0.02; return; }
    if (BARRELS.length >= 8) { beep(x, 240, 0.14, 0.05); return; }
    const l = lay();
    const b = add({
      k: 'barrel', w: 'barrel', x: Math.round(x), y: y >= l.gy ? Math.round(clamp(y, l.gy + 2, l.H - 3)) : y, vy: 0, t: 0, life: 15, falling: true, det: undefined,
      update(dt) {
        const e = this;
        if (e.det !== undefined) { e.det -= dt; if (e.det <= 0) { barrelBoom(e); return false; } return true; }
        e.t += dt;
        const was = e.falling;
        e.falling = settle(e, dt);
        if (was && !e.falling) { tn({ type: 'triangle', f0: 320, f1: 180, dur: 0.12, gain: 0.08, pan: pan(e.x) }); nz({ type: 'lowpass', f0: 700, dur: 0.1, gain: 0.2, pan: pan(e.x) }); }
        if (e.t > e.life - 2 && Math.random() < 0.5) FX().spark(e.x + rnd(-1, 1), e.y - 8, rnd(-20, 20), rnd(-50, -10), rnd(0.1, 0.3));
        if (e.t > e.life - 2 && Math.random() < 0.1) FX().smoke(e.x, e.y - 8, 'steam', 1.2, rnd(-3, 3), rnd(-14, -6), rnd(0.5, 1));
        if (e.t > e.life) e.det = 0;
        return true;
      },
      draw(ctx, t) {
        const e = this, x = Math.round(e.x) - 2, y = Math.round(e.y) - 7;
        const sh = e.det !== undefined || e.t > e.life - 2 ? (t * 40 | 0) % 2 : 0;
        const X = x + sh;
        rect(ctx, X, y, 5, 8, '#c22a22');
        rect(ctx, X + 1, y, 1, 8, '#e0473a');
        rect(ctx, X + 4, y, 1, 8, '#8e1b17');
        rect(ctx, X, y, 5, 1, '#8e1b17');
        rect(ctx, X, y + 2, 5, 1, '#8e1b17'); rect(ctx, X, y + 6, 5, 1, '#8e1b17');
        rect(ctx, X + 2, y + 3, 1, 1, '#ffd23f'); rect(ctx, X + 1, y + 4, 3, 1, '#ffd23f');
        rect(ctx, X + 3, y - 1, 1, 1, '#5b606a');
      },
    });
    BARRELS.push(b);
  }
  function barrelBoom(e) {
    e.det = -1; e.dead = true;
    const x = e.x, y = e.y - 4;
    FX().explode(x, y, 13, { fireMul: 2.4, shake: 6.5, debris: 200 });
    for (let i = 0; i < 70; i++) { const a = rnd(0, PI2), s = rnd(10, 60); FX().fire(x + Math.cos(a) * 4, y + Math.sin(a) * 3, Math.cos(a) * s, Math.sin(a) * s * 0.5 - rnd(40, 110), rnd(0.5, 1.2), 2); }
    for (let i = 0; i < 10; i++) FX().smoke(x + rnd(-6, 6), y - rnd(4, 14), 'dark', rnd(3, 5), rnd(-8, 8), rnd(-40, -20), rnd(3, 5));
    FX().debris(x, y - 4, rnd(-40, 40), -rnd(220, 300), BARREL_RED, null);
    for (let i = 0; i < 6; i++) FX().debris(x, y, rnd(-120, 120), -rnd(60, 200), BARREL_RED, U.floorFor(Math.max(y, lay().gy)));
    FX().light(x, y, 90, [255, 150, 60], 0.9, 0.7);
    FX().flash(0.1, '#ffd8a0');
    boomSound(x, 20);
  }
  hooks.push((x, y, r) => {
    for (const b of BARRELS) {
      if (!alive(b) || b.det !== undefined) continue;
      if (Math.hypot(b.x - x, b.y - 4 - y) < 25 + r * 0.3) b.det = rnd(0.08, 0.16);
    }
    for (const m of Wp.ents) {
      if (m.k !== 'mine' || m.det !== undefined || m.done) continue;
      if (Math.hypot(m.x - x, m.y - y) < 10 + r * 0.6) m.det = rnd(0.1, 0.2);
    }
  });

  // fireworks: a salvo of rockets bursting in colour; one occasionally goes astray
  const FW_COLS = [['#ff4d6d', '#ffd1dc', [255, 80, 110]], ['#4dd2ff', '#e0f7ff', [80, 200, 255]], ['#7dff6a', '#eaffd9', [120, 255, 100]],
    ['#ffd23f', '#fff6c8', [255, 210, 70]], ['#c77dff', '#f0e0ff', [200, 130, 255]], ['#ff8a1c', '#ffe0b0', [255, 150, 40]]];
  function fireworksFire(x) {
    const l = lay(), b = l.b;
    const n = 6;
    const stray = Math.random() < 0.35 ? (Math.random() * n) | 0 : -1;
    const top = Math.max(22, Math.min((b && b.top) || 60, 70) - 4);
    for (let i = 0; i < n; i++) {
      const lx = clamp(x + rnd(-55, 55), 6, l.playW - 6);
      const ly = rnd(l.laneTop, l.laneBot);
      let bx = lx + rnd(-28, 28), by = rnd(12, top);
      let hitWall = false;
      if (i === stray && b) {
        bx = clamp(lx + rnd(-60, 60), b.bx0 + 8, b.bx1 - 8); by = rnd(l.gy - 90, l.gy - 25);
        hitWall = true;
      }
      add({
        k: 'fwr', w: 'fireworks', x0: lx, y0: ly, x: lx, y: ly, bx, by, t: -i * rnd(0.12, 0.24), ft: hitWall ? 0.8 : rnd(0.9, 1.25), col: pick(FW_COLS), hitWall, started: false,
        update(dt) {
          const e = this;
          e.t += dt;
          if (e.t < 0) return true;
          if (!e.started) {
            e.started = true;
            tn({ type: 'sine', f0: 500, f1: 2600, dur: e.ft, gain: 0.025, pan: pan(e.x) });
            nz({ type: 'highpass', f0: 2500, dur: 0.25, gain: 0.1, pan: pan(e.x) });
            for (let k = 0; k < 6; k++) FX().spark(e.x, e.y, rnd(-30, 30), rnd(-40, 0), rnd(0.1, 0.3));
          }
          const p = Math.min(1, e.t / e.ft), q = e.hitWall ? p : 1 - (1 - p) * (1 - p);
          e.x = lerp(e.x0, e.bx, q) + Math.sin(e.t * 31) * 0.6;
          e.y = lerp(e.y0, e.by, q);
          FX().spark(e.x, e.y + 1, rnd(-10, 10), rnd(15, 45), rnd(0.15, 0.4), Math.random() < 0.5 ? '#ffd8a0' : e.col[1]);
          if (p >= 1) { (e.hitWall ? fwWall : fwBurst)(e.x, e.y, e.col); return false; }
          return true;
        },
        drawE(ctx) {
          if (this.t < 0) return;
          const x = Math.round(this.x), y = Math.round(this.y);
          rect(ctx, x, y - 1, 1, 2, this.col[0]); rect(ctx, x, y + 1, 1, 1, '#fff6c8');
        },
      });
    }
  }
  function fwBurst(x, y, col) {
    const two = Math.random() < 0.5 ? pick(FW_COLS) : col;
    const stars = [], n = 60, sp = rnd(56, 70);
    for (let i = 0; i < n; i++) { const a = i / n * PI2 + rnd(-0.05, 0.05), s = sp * rnd(0.93, 1.05); stars.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c: i % 2 ? col : two }); }
    for (let i = 0; i < 20; i++) { const a = rnd(0, PI2), s = rnd(12, 36); stars.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c: two }); }
    add({
      k: 'fwburst', w: 'fxA', stars, t: 0, life: rnd(1.5, 1.9), glit: Math.random() < 0.5, update(dt) {
        this.t += dt;
        const drag = Math.exp(-dt * 2.3);
        for (const s of this.stars) { s.vx *= drag; s.vy = s.vy * drag + 30 * dt; s.x += s.vx * dt; s.y += s.vy * dt; }
        return this.t < this.life;
      },
      drawE(ctx) {
        const k = this.t / this.life;
        for (const s of this.stars) {
          if (this.glit && k > 0.5 && Math.random() < 0.45) continue;
          const a = 1 - k * k;
          ctx.globalAlpha = a * 0.55; ctx.fillStyle = s.c[0];
          if (k < 0.7) { ctx.fillRect(Math.round(s.x - s.vx * 0.05), Math.round(s.y - s.vy * 0.05), 1, 1); ctx.fillRect(Math.round(s.x - s.vx * 0.1), Math.round(s.y - s.vy * 0.1), 1, 1); }
          ctx.globalAlpha = a; ctx.fillStyle = k < 0.12 ? '#ffffff' : s.c[k < 0.55 ? 1 : 0];
          ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1);
        }
        ctx.globalAlpha = 1;
      },
    });
    for (let i = 0; i < 10; i++) { const a = rnd(0, PI2), d = rnd(4, 12); FX().glow(x + Math.cos(a) * d, y + Math.sin(a) * d, i % 2 ? col[1] : '#ffffff', rnd(0.4, 0.8)); }
    FX().light(x, y, 85, col[2], 0.8, 0.8);
    nz({ type: 'lowpass', f0: 1500, f1: 90, dur: 0.55, gain: 0.28, pan: pan(x) });
    tn({ type: 'sine', f0: 90, f1: 40, dur: 0.3, gain: 0.2, pan: pan(x) });
    for (let i = 0; i < 8; i++) nz({ type: 'highpass', f0: 3500 + rnd(0, 2000), dur: 0.02, gain: 0.05, delay: rnd(0.25, 0.9), pan: pan(x) });
  }
  function fwWall(x, y, col) {
    if (W().anySolidNear(x | 0, y | 0, 2)) FX().explode(x, y, 4.2, { shake: 1.5, debris: 20 });
    else boomSound(x, 4);
    for (let i = 0; i < 30; i++) { const a = rnd(0, PI2), s = rnd(30, 90); FX().spark(x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.4, 0.9), i % 2 ? col[0] : col[1]); }
    FX().light(x, y, 50, col[2], 0.7, 0.4);
  }

  // =====================================================================
  //                               HEAVY
  // =====================================================================
  // tank: drives in on the road, turns the turret, three shells, drives on
  function tankFire(x, y) {
    const l = lay();
    const stopX = clamp(x - 70, 26, l.playW - 60);
    nz({ type: 'lowpass', f0: 200, f1: 120, dur: 1.2, gain: 0.3, a: 0.3 });
    add({
      k: 'tank', w: 'tank', x: -26, fy: l.carLaneNear, ph: 'in', stopX, tx: x, ty: y, ang: 0, shots: 0, t: 0, v: 0, tread: 0, recoil: 0, snd: 0, smk: 0, loop: 'rumble', push: 0,
      update(dt) {
        const e = this, L2 = lay();
        e.recoil = Math.max(0, e.recoil - dt * 8);
        const pvx = e.x - 1, pvy = e.fy - 12;
        if (e.ph === 'in') {
          e.v = Math.min(82, e.v + 120 * dt);
          if (e.x > e.stopX - 26) e.v = Math.max(10, Math.min(e.v, (e.stopX - e.x) * 3.2));
          if (e.x >= e.stopX - 0.5) { e.x = e.stopX; e.v = 0; e.ph = 'aim'; e.t = 0; nz({ type: 'bandpass', f0: 2600, q: 4, dur: 0.25, gain: 0.04, pan: pan(e.x) }); }
        } else if (e.ph === 'aim') {
          const a1 = clamp(Math.atan2(e.ty - pvy, e.tx - pvx), -Math.PI + 0.05, 0.35);
          const d = a1 - e.ang;
          e.ang += clamp(d, -2.4 * dt, 2.4 * dt);
          if (Math.random() < 0.3) tn({ type: 'square', f0: 70, dur: 0.03, gain: 0.02, pan: pan(e.x) });
          if (Math.abs(d) < 0.02) { e.ph = 'fire'; e.t = 0.25; }
        } else if (e.ph === 'fire') {
          e.t -= dt;
          if (e.t <= 0) {
            tankShot(e);
            e.shots++; e.t = 0.65;
            if (e.shots >= 3) { e.ph = 'wait'; e.t = 0.7; }
          }
        } else if (e.ph === 'wait') {
          e.t -= dt;
          if (e.t <= 0) e.ph = 'out';
        } else {
          e.v = Math.min(70, e.v + 60 * dt);
          e.ang += clamp(-e.ang, -1.6 * dt, 1.6 * dt);
        }
        e.x += e.v * dt; e.tread += e.v * dt;
        // engine, exhaust, dust
        e.snd -= dt;
        if (e.snd <= 0) { e.snd = e.v > 1 ? 0.12 : 0.2; tn({ type: 'sawtooth', f0: e.v > 1 ? 46 : 38, f1: 34, dur: 0.1, gain: 0.075, pan: pan(e.x) }); }
        e.smk -= dt;
        if (e.smk <= 0) { e.smk = e.v > 1 ? 0.1 : 0.22; FX().smoke(e.x - 17, e.fy - 7, 'dark', rnd(1.5, 2.5), rnd(-12, -4), rnd(-14, -6), rnd(1, 2)); }
        if (e.v > 5 && Math.random() < 0.5) FX().smoke(e.x - rnd(-12, 14), e.fy, 'dust', rnd(1.5, 2.5), -e.v * 0.3, rnd(-8, -2), rnd(0.6, 1.2));
        if (e.v > 5) FX().shake = Math.max(FX().shake, 0.35);
        // traffic: cars behind brake, cars in front get shoved
        const front = e.x + 17, rear = e.x - 17;
        for (const c of A().cars) {
          if (c.state !== 'drive') continue;
          if (Math.abs(c.y - e.fy) > 6) continue;
          const hw = (c.spr ? c.spr.w : 16) / 2;
          if (c.x < e.x) {
            if (c.x + hw > rear - 3) { c.x = Math.min(c.x, rear - 3 - hw); c.cur = 0; }
          } else if (c.x - hw < front + 1) {
            if (e.v > 1) {
              c.x = front + 1 + hw; c.cur = 0;
              e.push += dt;
              if (Math.random() < dt * 3) GW.sfx.honk(c.x);
              if (e.push > 0.6) { c.state = 'fly'; c.vx = rnd(80, 120); c.vy = -rnd(60, 90); c.va = rnd(2, 5); c.t = 0; e.push = 0; GW.sfx.thud(c.x); }
            } else { c.cur = 0; c.x = Math.max(c.x, front + 1 + hw); }
          }
        }
        for (const c of A().cars) {
          if (c.state === 'drive' && Math.abs(c.y - e.fy) <= 6 && c.x > e.x && c.x - e.x < 60 && e.v > 1) c.cur = Math.min(c.cur, Math.max(0, (c.x - e.x - 30) * 2));
        }
        return !(e.ph === 'out' && e.x > L2.W + 40);
      },
      draw(ctx, t) {
        const e = this, x = Math.round(e.x - e.recoil), fy = Math.round(e.fy);
        const vib = e.v > 1 ? (t * 20 | 0) % 2 : 0;
        // tracks
        rect(ctx, x - 15, fy - 4, 30, 5, '#24262a');
        rect(ctx, x - 16, fy - 3, 1, 3, '#24262a'); rect(ctx, x + 15, fy - 3, 1, 3, '#24262a');
        ctx.fillStyle = '#4a4e55';
        const ph = ((e.tread | 0) % 3 + 3) % 3;
        for (let i = ph; i < 30; i += 3) { ctx.fillRect(x - 15 + i, fy - 4, 1, 1); ctx.fillRect(x + 14 - i, fy, 1, 1); }
        for (let wx = -12; wx <= 10; wx += 5) { rect(ctx, x + wx, fy - 2, 3, 2, '#5b606a'); rect(ctx, x + wx + 1, fy - 2, 1, 1, '#8d929a'); }
        // hull
        const hy = fy - 5 - vib;
        rect(ctx, x - 16, hy - 3, 33, 3, '#5d6b3a');
        rect(ctx, x - 16, hy - 3, 33, 1, '#76854c');
        rect(ctx, x - 16, hy - 1, 33, 1, '#45512a');
        rect(ctx, x + 14, hy - 4, 4, 1, '#5d6b3a'); rect(ctx, x - 17, hy - 4, 3, 1, '#45512a');
        rect(ctx, x - 13, hy - 4, 26, 1, '#6b7a44');
        // turret
        const ty = hy - 5;
        rect(ctx, x - 8, ty - 3, 13, 4, '#5d6b3a');
        rect(ctx, x - 7, ty - 4, 10, 1, '#6b7a44');
        rect(ctx, x - 8, ty - 3, 13, 1, '#76854c');
        rect(ctx, x - 4, ty - 5, 3, 1, '#45512a');
        rect(ctx, x - 9, ty - 2, 1, 3, '#45512a');
        // antenna
        ctx.fillStyle = '#2a2c30';
        for (let i = 0; i < 7; i++) ctx.fillRect(x - 7 - (i > 4 ? 1 : 0), ty - 5 - i, 1, 1);
        // barrel
        const c = Math.cos(e.ang), s = Math.sin(e.ang), px = x - 1, py = hy - 7;
        const bl = 15 - Math.min(3, e.recoil * 1.5);
        for (let k = 3; k <= bl; k++) {
          rect(ctx, px + c * k, py + s * k, 1, 1, '#3e4826');
          rect(ctx, px + c * k - s, py + s * k + c, 1, 1, '#566333');
        }
        rect(ctx, px + c * bl - 1, py + s * bl - 1, 2, 2, '#2f3620');
      },
    });
  }
  function tankShot(e) {
    const c = Math.cos(e.ang), s = Math.sin(e.ang);
    const mx = e.x - 1 + c * 17, my = e.fy - 12 + s * 17;
    e.recoil = 2.5;
    const tx = e.tx + rnd(-5, 5), ty = e.ty + rnd(-4, 4);
    projectile({ w: 'tank', x: mx, y: my, tx, ty, v: 620, kind: 'shell', onHit: (hx, hy) => FX().explode(hx, hy, 13, { shake: 6 }) });
    for (let i = 0; i < 26; i++) { const a = e.ang + rnd(-0.35, 0.35), sp = rnd(30, 170); FX().fire(mx, my, Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.08, 0.25), Math.random() < 0.5 ? 2 : 1); }
    for (let i = 0; i < 9; i++) FX().smoke(mx + c * rnd(0, 6), my + s * rnd(0, 6), 'smoke', rnd(2, 3.5), c * rnd(10, 40) + rnd(-8, 8), s * rnd(10, 40) - rnd(4, 14), rnd(1.4, 2.6));
    for (let i = 0; i < 8; i++) FX().smoke(e.x + rnd(-16, 16), e.fy, 'dust', rnd(2, 3), rnd(-40, 40), rnd(-12, -2), rnd(0.8, 1.5));
    FX().light(mx, my, 44, [255, 200, 120], 0.85, 0.12);
    FX().addShake(3);
    nz({ type: 'lowpass', f0: 2600, f1: 80, dur: 0.75, gain: 0.8, pan: pan(mx) });
    tn({ type: 'sine', f0: 80, f1: 30, dur: 0.5, gain: 0.6, pan: pan(mx) });
    nz({ type: 'highpass', f0: 1500, dur: 0.06, gain: 0.4, pan: pan(mx) });
    A().blast(mx + c * 8, my + s * 8, 12, 120, { soft: true, noPanic: true });
  }

  // Grad: 16 rockets arc in from the right edge over two seconds
  function gradFire(x, y) {
    const l = lay();
    for (let i = 0; i < 16; i++) {
      const sx = l.W + 10, sy = rnd(l.gy - 70, l.gy - 10);
      let tx = clamp(x + rnd(-40, 40), 2, l.playW - 2), ty = y >= l.gy ? clamp(y + rnd(-8, 8), l.gy + 1, l.H - 3) : y + rnd(-22, 22);
      const T = rnd(0.95, 1.2), g = 210;
      add({
        k: 'grad', w: 'grad', x: sx, y: sy, vx: (tx - sx) / T, vy: (ty - sy) / T - 0.5 * g * T, g, T, tx, ty, t: -i * 0.11 - rnd(0, 0.04), st: 0, ang: Math.PI,
        update(dt) {
          const e = this;
          e.t += dt;
          if (e.t < 0) return true;
          if (e.st === 0) { e.st = 1; GW.sfx.rocket(lay().playW); }
          e.vy += (e.st === 2 ? U.G : e.g) * dt;
          const nx = e.x + e.vx * dt, ny = e.y + e.vy * dt;
          e.ang = Math.atan2(e.vy, e.vx);
          const c = Math.cos(e.ang), s = Math.sin(e.ang);
          FX().smoke(e.x - c * 4, e.y - s * 4, 'smoke', rnd(1.2, 2), rnd(-3, 3), rnd(-5, 1), rnd(1.2, 2.6));
          FX().fire(e.x - c * 4, e.y - s * 4, -c * 40 + rnd(-10, 10), -s * 40 + rnd(-10, 10), rnd(0.05, 0.13), 1);
          if (e.st === 1 && e.t >= e.T) {
            if (W().anySolidNear(e.tx | 0, e.ty | 0, 1) || e.ty >= lay().gy - 1 || W().heapAt(e.tx, e.ty)) { gradHit(e.tx, e.ty); return false; }
            e.st = 2; e.x = e.tx; e.y = e.ty;
            return true;
          }
          if (e.st === 2) {
            const n = Math.ceil(Math.hypot(nx - e.x, ny - e.y));
            for (let i = 1; i <= n; i++) { const px = lerp(e.x, nx, i / n), py = lerp(e.y, ny, i / n); if (hard(px, py)) { gradHit(px, py); return false; } }
            if (ny > lay().H + 10 || nx < -20) return false;
          }
          e.x = nx; e.y = ny;
          return true;
        },
        draw(ctx) {
          const e = this;
          if (e.t < 0) return;
          const c = Math.cos(e.ang), s = Math.sin(e.ang);
          for (let k = 0; k < 6; k++) rect(ctx, e.x - c * k, e.y - s * k, 1, 1, k === 0 ? '#9aa0a8' : k > 3 ? '#3c4128' : '#59603e');
          rect(ctx, e.x - c * 5 - s, e.y - s * 5 + c, 1, 1, '#3c4128');
        },
        drawE(ctx, t) {
          const e = this;
          if (e.t < 0) return;
          const c = Math.cos(e.ang), s = Math.sin(e.ang);
          rect(ctx, e.x - c * 6, e.y - s * 6, 1, 1, (t * 30 | 0) % 2 ? '#fff3b0' : '#ffc23d');
          rect(ctx, e.x - c * 7, e.y - s * 7, 1, 1, '#ff7b1c');
        },
      });
    }
    function gradHit(hx, hy) { FX().explode(hx, hy, 7.5, { shake: 2.2, debris: 60 }); }
  }

  // cruise missile: low from the left horizon, pops up, banks, dives
  function cruiseFire(x, y) {
    const l = lay();
    const ya = clamp(Math.min(y, l.gy) - 50, 34, l.gy - 30);
    GW.sfx.rocket(0);
    add({
      k: 'cruise', w: 'cruise', x: -20, y: ya + 6, ya, tx: x, ty: y, ph: 0, t: 0, s: 0, ang: 0, v: 250, bank: 0, snd: 0, P: null,
      update(dt) {
        const e = this;
        e.t += dt;
        e.snd -= dt;
        if (e.snd <= 0) { e.snd = 0.3; nz({ type: 'bandpass', f0: 1500 + e.ph * 600, q: 2, dur: 0.34, gain: 0.07, pan: pan(e.x) }); }
        const px = e.x, py = e.y;
        if (e.ph === 0) {
          e.x += e.v * dt;
          e.y = e.ya + Math.sin(e.t * 2.6) * 1.2;
          if (e.x >= e.tx - 85 || e.x >= lay().playW) {
            e.ph = 1;
            const cx = (e.x + e.tx) / 2 + 10, cy = Math.min(e.y, e.ty) - 30;
            e.P = [e.x, e.y, cx, cy, e.tx, e.ty];
            e.len = Math.hypot(cx - e.x, cy - e.y) + Math.hypot(e.tx - cx, e.ty - cy);
            GW.sfx.whistle(e.tx, 0.8);
          }
        } else {
          e.v = Math.min(470, e.v + 260 * dt);
          e.s = Math.min(1, e.s + e.v * dt / e.len);
          const s = e.s, q = 1 - s, P = e.P;
          e.x = q * q * P[0] + 2 * q * s * P[2] + s * s * P[4];
          e.y = q * q * P[1] + 2 * q * s * P[3] + s * s * P[5];
          e.bank = Math.sin(Math.min(1, s * 2.2) * Math.PI);
          if (s >= 1) { cruiseBoom(e.tx, e.ty); return false; }
        }
        const dx = e.x - px, dy = e.y - py;
        if (dx || dy) e.ang = Math.atan2(dy, dx);
        const c = Math.cos(e.ang), sn = Math.sin(e.ang);
        FX().smoke(e.x - c * 7, e.y - sn * 7, Math.random() < 0.6 ? 'steam' : 'smoke', rnd(1, 1.8), rnd(-2, 2), rnd(-3, 1), rnd(1.5, 3));
        FX().fire(e.x - c * 7, e.y - sn * 7, -c * 50, -sn * 50, rnd(0.05, 0.12), 1);
        return true;
      },
      draw(ctx) {
        const e = this;
        drawRot(ctx, spr(e.bank > 0.4 ? 'cruiseB' : 'cruise'), e.x - Math.cos(e.ang) * 2, e.y - Math.sin(e.ang) * 2, e.ang, false);
      },
      drawE(ctx, t) {
        const e = this, c = Math.cos(e.ang), s = Math.sin(e.ang);
        rect(ctx, e.x - c * 8, e.y - s * 8, 1, 1, (t * 30 | 0) % 2 ? '#fff3b0' : '#ffc23d');
        rect(ctx, e.x - c * 9, e.y - s * 9, 1, 1, '#ff7b1c');
      },
    });
  }
  function cruiseBoom(x, y) {
    FX().explode(x, y, 26, { shake: 12, fireMul: 1.6, debris: 380 });
    FX().flash(0.35, '#fff0d0');
    FX().afterglow = Math.max(FX().afterglow || 0, 0.22);
    FX().ring(x, y, 140, 190, '#ffe9b0');
    for (let i = 0; i < 90; i++) { const a = rnd(0, PI2), s = rnd(10, 70); FX().fire(x + Math.cos(a) * 6, y + Math.sin(a) * 4, Math.cos(a) * s, Math.sin(a) * s * 0.5 - rnd(40, 120), rnd(0.6, 1.4), 2); }
    nz({ type: 'lowpass', f0: 260, f1: 40, dur: 3.2, gain: 0.55, delay: 0.1, pan: pan(x) });
    smokeColumn(x, Math.min(y, lay().gy), 12, 16);
  }

  // gunship: hovers near the top, rockets and gun bursts for ~6 s
  function heliFire(x, y) {
    const l = lay();
    const side = x < l.playW / 2 ? 1 : -1;
    const hx = clamp(x + side * 72, 26, l.playW - 26);
    const hy = clamp(Math.min(y, l.gy) - 85, 20, 58);
    add({
      k: 'heli', w: 'heli', x: side > 0 ? l.W + 40 : -40, y: hy - 14, hx, hy, tx: x, ty: y, side, face: -side, ph: 'in', t: 0, rot: 0, tilt: 0,
      gun: 0.8, burst: 0, bt: 0, rk: 0.5, rkN: 0, chop: 0, whine: 0, vx: 0, vy: 0,
      update(dt) {
        const e = this, L2 = lay();
        e.rot += dt * 32;
        e.chop -= dt;
        if (e.chop <= 0) { e.chop = 0.075; nz({ type: 'lowpass', f0: 320, f1: 120, dur: 0.06, gain: 0.22, pan: pan(e.x) }); }
        e.whine -= dt;
        if (e.whine <= 0) { e.whine = 0.5; tn({ type: 'sawtooth', f0: 1150, dur: 0.55, gain: 0.008, a: 0.1, pan: pan(e.x) }); }
        if (e.ph === 'in') {
          const dx = e.hx - e.x, dy = e.hy - e.y, d = Math.hypot(dx, dy);
          const v = Math.min(120, d * 1.6 + 10);
          e.vx = dx / (d || 1) * v; e.vy = dy / (d || 1) * v;
          e.tilt = clamp(e.vx / 120, -1, 1) * 0.2;
          if (d < 1.5) { e.ph = 'atk'; e.t = 0; }
        } else if (e.ph === 'atk') {
          e.t += dt;
          e.vx = 0; e.vy = (e.hy + Math.sin(e.t * 2.2) * 1.5 - e.y) * 4;
          const want = -e.face * 0.12;
          e.tilt += (want - e.tilt) * Math.min(1, dt * 3);
          // gun bursts
          e.gun -= dt;
          if (e.gun <= 0 && e.burst === 0) { e.burst = 10; e.bt = 0; e.gun = 1.4; }
          if (e.burst > 0) {
            e.bt -= dt;
            if (e.bt <= 0) {
              e.bt = 0.06; e.burst--;
              const gx = e.x + e.face * 9, gy2 = e.y + 5;
              const tx = e.tx + rnd(-16, 16), ty = e.ty + rnd(-10, 10);
              tracer(gx, gy2, tx, ty, 0.09, '#ffe08a', 0.3);
              FX().impact(tx, ty, 1.3);
              GW.sfx.shot(tx);
              FX().light(gx, gy2, 16, [255, 210, 140], 0.5, 0.05);
            }
          }
          // rockets
          e.rk -= dt;
          if (e.rk <= 0 && e.rkN < 6) {
            e.rk = 0.9; e.rkN++;
            const rx = e.x + e.face * 4, ry = e.y + 3;
            GW.sfx.rocket(rx);
            projectile({ w: 'heli', x: rx, y: ry, tx: e.tx + rnd(-16, 16), ty: e.ty + rnd(-10, 10), v: 300, kind: 'rocket', onHit: (hx, hy) => FX().explode(hx, hy, 7.5, { shake: 2.5 }) });
            for (let i = 0; i < 5; i++) FX().smoke(rx, ry, 'smoke', 2, -e.face * rnd(10, 30), rnd(-6, 6), rnd(0.8, 1.4));
          }
          if (e.t > 6.2) { e.ph = 'out'; e.face = e.side; e.t = 0; }
        } else {
          e.t += dt;
          e.vx += e.side * 150 * dt; e.vy = -18;
          e.tilt = clamp(e.vx / 120, -1, 1) * 0.2;
          if (e.x < -60 || e.x > L2.W + 60) return false;
        }
        e.x += e.vx * dt; e.y += e.vy * dt;
        if (e.y < L2.gy - 30 && Math.random() < 0.05) FX().smoke(e.x - e.face * 6, e.y - 3, 'smoke', 1.2, -e.face * 6, -4, rnd(0.6, 1.2));
        return true;
      },
      draw(ctx) {
        const e = this;
        const flip = e.face < 0;
        drawRot(ctx, spr('heli'), e.x, e.y, e.tilt, flip);
        // rotors
        const mx = Math.round(e.x + Math.sin(e.tilt) * 7), my = Math.round(e.y - 7);
        const span = Math.abs(Math.cos(e.rot)) * 15 + 2;
        ctx.globalAlpha = 0.35; rect(ctx, mx - 16, my, 33, 1, '#9aa0a8'); ctx.globalAlpha = 1;
        rect(ctx, mx - span, my, Math.round(span * 2) + 1, 1, '#2a2c30');
        rect(ctx, mx, my, 1, 2, '#2a2c30');
        const tx = Math.round(e.x - e.face * 15 * Math.cos(e.tilt)), ty = Math.round(e.y - 3 - e.face * 15 * Math.sin(e.tilt));
        if ((e.rot * 1.7 | 0) % 2) { rect(ctx, tx - 2, ty, 5, 1, '#2a2c30'); rect(ctx, tx, ty - 1, 1, 3, '#6d737c'); }
        else { rect(ctx, tx, ty - 2, 1, 5, '#2a2c30'); rect(ctx, tx - 1, ty, 3, 1, '#6d737c'); }
      },
      drawE(ctx, t) { const e = this; if ((t * 3 | 0) % 2) rect(ctx, e.x - e.face * 14, e.y - 5, 1, 1, '#ff3a2a'); },
    });
  }

  // kamikaze drones: eight of them, buzzing in from the right one by one
  function dronesFire(x, y) {
    const l = lay();
    for (let i = 0; i < 8; i++) {
      const lx = clamp(x + rnd(-45, 45), 10, l.playW - 10), ly = clamp(Math.min(y, l.gy) - rnd(38, 62), 12, l.gy - 30);
      add({
        k: 'drone', w: 'drones', x: l.W + 12, y: rnd(16, 70), t: -i * 0.35, ph: 'in', i, tx: clamp(x + rnd(-26, 26), 2, l.playW - 2), ty: y >= l.gy ? clamp(y + rnd(-6, 6), l.gy + 1, l.H - 3) : y + rnd(-16, 16),
        lx, ly, vx: -90, vy: 0, ang: Math.PI, ct: rnd(0.4, 1.0), oa: 0, buzz: rnd(0, 0.1), v: 90, started: false,
        update(dt) {
          const e = this;
          e.t += dt;
          if (e.t < 0) return true;
          if (!e.started) { e.started = true; tn({ type: 'sawtooth', f0: 210 + e.i * 9, f1: 190 + e.i * 9, dur: 0.6, gain: 0.02, a: 0.2, pan: pan(e.x) }); }
          e.buzz -= dt;
          if (e.buzz <= 0) { e.buzz = 0.14; tn({ type: 'sawtooth', f0: (e.ph === 'dive' ? 320 : 205) + e.i * 9, dur: 0.15, gain: 0.014, pan: pan(e.x) }); }
          if (e.ph === 'in') {
            const dx = e.lx - e.x, dy = e.ly - e.y, d = Math.hypot(dx, dy);
            e.vx += (dx / (d || 1) * 95 - e.vx) * Math.min(1, dt * 2.5);
            e.vy += (dy / (d || 1) * 95 - e.vy) * Math.min(1, dt * 2.5) + Math.sin(e.t * 5 + e.i) * 6 * dt;
            if (d < 9) { e.ph = 'loiter'; e.oa = Math.atan2(e.y - e.ly, e.x - e.lx); }
          } else if (e.ph === 'loiter') {
            e.ct -= dt; e.oa += dt * 3.2;
            const ox = e.lx + Math.cos(e.oa) * 9, oy = e.ly + Math.sin(e.oa) * 4;
            e.vx = (ox - e.x) * 6; e.vy = (oy - e.y) * 6;
            if (e.ct <= 0) { e.ph = 'dive'; e.v = 80; beep(e.x, 1500, 0.08, 0.025); tn({ type: 'sawtooth', f0: 260, f1: 520, dur: 0.6, gain: 0.02, pan: pan(e.x) }); }
          } else {
            e.v = Math.min(270, e.v + 380 * dt);
            const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
            e.vx = dx / (d || 1) * e.v; e.vy = dy / (d || 1) * e.v;
            if (d < e.v * dt + 1 || (d < 40 && W().solidAt(e.x, e.y) && Math.random() < 0.3)) {
              const hx = d < e.v * dt + 1 ? e.tx : e.x, hy = d < e.v * dt + 1 ? e.ty : e.y;
              FX().explode(hx, hy, 5.5, { shake: 1.8, debris: 30 });
              return false;
            }
          }
          e.x += e.vx * dt; e.y += e.vy * dt;
          if (Math.hypot(e.vx, e.vy) > 5) e.ang = Math.atan2(e.vy, e.vx);
          return true;
        },
        draw(ctx, t) {
          const e = this;
          if (e.t < 0) return;
          const tilt = e.ph === 'dive' ? clamp(e.vx / 160, -1.1, 1.1) : clamp(e.vx / 220, -0.45, 0.45);
          e.tilt = tilt;
          drawRot(ctx, spr('drone'), e.x, e.y, tilt, false);
          // spinning props over the arm tips
          const c = Math.cos(tilt), s = Math.sin(tilt), f = (t * 50 + e.i) | 0;
          ctx.globalAlpha = 0.75;
          for (const sx of [-3.5, 3.5]) {
            const px = e.x + c * sx + s * 3, py = e.y + s * sx - c * 3;
            ctx.fillStyle = f % 2 ? '#e2e5ea' : '#8d929a';
            ctx.fillRect(Math.round(px) - (f % 2 ? 2 : 1), Math.round(py), f % 2 ? 4 : 2, 1);
          }
          ctx.globalAlpha = 1;
        },
        drawE(ctx, t) {
          const e = this;
          if (e.t < 0) return;
          const s = Math.sin(e.tilt || 0), c = Math.cos(e.tilt || 0);
          if ((t * (e.ph === 'dive' ? 12 : 4) + e.i * 0.3) % 1 < 0.35) rect(ctx, e.x - s * 1, e.y + c * 1, 1, 1, '#ff3a2a');
        },
      });
    }
  }

  // carpet bombing: a heavy bomber crosses the screen and lays a line of bombs over the building
  function carpetFire() {
    const l = lay(), b = l.b;
    const x0 = (b ? b.bx0 : 10) - 4, x1 = (b ? b.bx1 : l.playW - 10) + 4;
    nz({ type: 'lowpass', f0: 260, f1: 520, dur: 5.2, gain: 0.45, a: 1.2 });
    tn({ type: 'sawtooth', f0: 58, f1: 52, dur: 5.2, gain: 0.04, a: 1.2 });
    add({
      k: 'bomber', w: 'carpet', x: -70, y: 14, v: 118, next: x0, x1, spacing: 12, n: 0,
      update(dt) {
        const e = this, L2 = lay();
        e.x += e.v * dt;
        const drift = e.v * 0.45 * 0.75;
        while (e.next <= e.x1 && e.x + 2 >= e.next - drift) {
          bomb(e.x + 2, e.y + 7, e.v * 0.45, 30, U.floorFor(L2.gy - 1), 6.5, 'carpet', { debris: 60 });
          if (e.n % 4 === 0) GW.sfx.whistle(e.next, 0.7);
          e.next += e.spacing; e.n++;
        }
        if (Math.random() < 0.3) FX().smoke(e.x - 24, e.y + 3, 'steam', 1.2, -10, 0, rnd(0.8, 1.6));
        return e.x < L2.W + 80;
      },
      draw(ctx) {
        const e = this;
        const s = spr('bomber');
        ctx.drawImage(s.c, Math.round(e.x - 26), Math.round(e.y - 6));
        if (e.x + 2 >= e.next - 60 && e.next <= e.x1 + 12) rect(ctx, e.x, e.y + 5, 6, 1, '#1c1d20');
      },
      drawE(ctx, t) { const e = this; if ((t * 2 | 0) % 2) rect(ctx, e.x - 26, e.y - 5, 1, 1, '#ff3a2a'); rect(ctx, e.x + 18, e.y + 3, 1, 1, (t * 2 | 0) % 2 ? '#7dff6a' : '#2e6b2f'); },
    });
  }

  // artillery barrage: six seconds of shells around the click
  function barrageFire(x, y) {
    const l = lay();
    add({
      k: 'barrage', w: 'barrage', x, y, t: 0, next: 0.1, life: 6,
      update(dt) {
        const e = this, L2 = lay();
        e.t += dt;
        if (e.t < e.life) {
          e.next -= dt;
          if (e.next <= 0) {
            e.next = rnd(0.22, 0.42);
            const sx = clamp(e.x + rnd(-80, 80), 2, L2.playW - 2);
            const floor = e.y >= L2.gy ? clamp(e.y + rnd(-25, 25), L2.gy + 2, L2.H - 3) : U.floorFor(e.y);
            tn({ type: 'sine', f0: 60, f1: 40, dur: 0.25, gain: 0.08 });
            GW.sfx.whistle(sx, 0.7);
            bomb(sx + 28, -70, -40, 240, floor, 9, 'barrage', { shake: 3.2 });
          }
          if (Math.random() < dt * 0.6) nz({ type: 'lowpass', f0: 180, f1: 60, dur: 0.8, gain: 0.12, pan: rnd(-0.8, 0.8) });
        }
        return e.t < e.life;
      },
    });
  }

  // ---------- sprite sheets ----------
  const SPRITES = {
    cruise: () => rowsSprite([
      'kk..........',
      'kgkkkkkkkk..',
      'klllllllllsk',
      'kgeeeekeeek.',
      '.k..kkk.....',
    ], { k: '#1f2125', g: '#4a4e55', l: '#b4bbc4', e: '#7d848d', s: '#e6eaee' }),
    cruiseB: () => rowsSprite([
      'kk..........',
      'kgkkkkkkkk..',
      'klllllllllsk',
      'kgeekkkkeek.',
      '...kkgggk...',
      '..kkk.......',
    ], { k: '#1f2125', g: '#4a4e55', l: '#b4bbc4', e: '#7d848d', s: '#e6eaee' }),
    drone: () => rowsSprite([
      'kk.....kk',
      '.kkkkkkk.',
      '...kgk...',
      '...krk...',
    ], { k: '#2b2d31', g: '#5b606a', r: '#c8322a' }),
    heli: () => rowsSprite([
      '.............gg.............',
      '...........kkkkkk...........',
      'k.........kahhhhak..........',
      'kk.......kaaaaaaaakkk.......',
      'kak.....kaaaaaaaaaCCk.......',
      'kaakkkkkaaaaaaaaaaaakkkk....',
      '.kaaaaaaaaaaaaaaaaaaaCCCck..',
      '..kkkkkkkkAAAAAAAAAAAAAAAk..',
      '..........kAkgggggkAAAkkk...',
      '............kgggggk..kgk....',
      '...........k.......k........',
      '..........kkkkkkkkkkk.......',
    ], { k: '#1c1e1f', a: '#55603a', A: '#3c4528', h: '#6f7b4a', C: '#7fb2c2', c: '#2a4450', g: '#3a3d42' }),
    bomber: () => mkSprite(56, 13, x => {
      const P = (c, a, b, w, h) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
      // tail fin
      for (let i = 0; i < 6; i++) P('#5a626c', 2 + i, i, 2, 6 - i + 1);
      P('#3c4249', 1, 0, 1, 7);
      // fuselage
      P('#7a838e', 2, 5, 48, 4);
      P('#98a1ab', 3, 5, 46, 1);
      P('#5a626c', 2, 8, 48, 1);
      P('#7a838e', 50, 6, 3, 3); P('#5a626c', 53, 7, 2, 2); P('#98a1ab', 50, 6, 2, 1);
      P('#1f2a33', 46, 5, 4, 1);
      P('#3c4249', 0, 6, 9, 1);
      // wing and engines
      P('#4e555e', 18, 8, 18, 1);
      P('#3c4249', 20, 9, 6, 2); P('#3c4249', 30, 9, 6, 2);
      P('#9aa0a8', 25, 9, 1, 2); P('#9aa0a8', 35, 9, 1, 2);
      P('#2a2e33', 21, 11, 4, 1); P('#2a2e33', 31, 11, 4, 1);
      P('#5a626c', 10, 9, 6, 1);
    }),
  };

  // =====================================================================
  //                             REGISTER
  // =====================================================================
  const R = (def) => Wp.register(def);

  R({
    id: 'revolver', cat: 'gun', ru: 'РЕВОЛЬВЕР', en: 'REVOLVER', cd: 0.55, fire: revolverFire,
    icon: ['............', '............', '..k.........', '.kgkkkkkkkkk', '.kglllllllsk', 'kgsesekkkkk.', 'kgseseg.....', 'kkkkkkkk....', '.kbbk.k.....', '.kbnkk......', 'kbnnk.......', 'kkkk........'],
  });
  R({
    id: 'sniper', cat: 'gun', ru: 'СНАЙПЕРКА', en: 'SNIPER RIFLE', cd: 1.1, fire: sniperFire,
    icon: ['............', '...kkkkkk...', '..kclllgck..', '...kkkkkk...', '....k..k....', 'nbbkkkkkkkkk', 'nbbbbkkgggk.', 'nn.kkk.k....', 'n...k...k...', '.........k..'],
  });
  R({
    id: 'minigun', cat: 'gun', ru: 'МИНИГАН', en: 'MINIGUN',
    start() { MG.spin = 0; MG.acc = 0; MG.motor = 0; tn({ type: 'sawtooth', f0: 140, f1: 820, dur: 0.42, gain: 0.04 }); mgEnt(); },
    tick(x, y, dt) {
      MG.spin += dt; mgEnt();
      MG.motor -= dt;
      if (MG.motor <= 0) { MG.motor = 0.09; tn({ type: 'sawtooth', f0: MG.spin < 0.4 ? 200 + MG.spin * 1500 : 820, dur: 0.1, gain: 0.016, pan: pan(x) }); }
      MG.firing = MG.spin >= 0.4;
      if (!MG.firing) return;
      FX().shake = Math.max(FX().shake, 1.1);
      MG.acc += dt;
      while (MG.acc >= 0.04) { MG.acc -= 0.04; mgShot(x, y); }
    },
    stop() { if (MG.spin > 0.2) tn({ type: 'sawtooth', f0: 800, f1: 110, dur: 0.7, gain: 0.03 }); MG.spin = 0; MG.firing = false; },
    icon: ['............', '..kkkk......', '..k..k......', 'kkkkkkkkkkkk', 'kyykllllllll', 'kyykkkkkkkkk', 'kyykllllllll', 'kyykkkkkkkkk', 'kyykllllllll', 'kkkkkkkkkkkk', '..kk........'],
  });
  R({
    id: 'crossbow', cat: 'gun', ru: 'АРБАЛЕТ', en: 'CROSSBOW', cd: 0.55, fire: crossbowFire,
    icon: ['.........k..', '........kb..', '.......kb.l.', '......kb.l..', '.....kb.l...', 'wrkkkkkkkkls', 'nnnnnbbb.l..', 'nnkk..kb.l..', 'nk.....kb.l.', '........kb..', '.........k..'],
  });
  R({
    id: 'nailgun', cat: 'gun', ru: 'ГВОЗДОМЁТ', en: 'NAIL GUN',
    start() { NG.acc = 0.08; },
    tick(x, y, dt) { NG.acc += dt; while (NG.acc >= 0.08) { NG.acc -= 0.08; nailShot(x, y); } },
    icon: ['.kkkkkkk....', 'kyyyyyyykkk.', 'kyyyyyyyyggk', 'kykkkyyyykk.', 'kyk.kkkkk...', 'kyk.........', 'kkk..e......', '.....elllll.', '.....e......', '..e.........', '..elllll....', '..e.........'],
  });
  R({
    id: 'flare', cat: 'gun', ru: 'РАКЕТНИЦА', en: 'FLARE GUN', cd: 0.9, max: 4, fire: flareFire,
    icon: ['........r.r.', '.........r..', '........rwr.', '.kkkkkkk.r..', 'kooooooooc..', 'kokkkkkkkk..', 'kok.k.......', 'kookk.......', 'kook........', 'kkkk........'],
    iconPal: { c: '#ffb0a0' },
  });
  R({
    id: 'katana', cat: 'melee', ru: 'КАТАНА', en: 'KATANA',
    start(x, y) { KT.px = x; KT.py = y; KT.has = true; KT.pts.length = 0; KT.pts.push({ x, y, a: 0, w: 1, brk: true }); ktEnt(); nz({ type: 'bandpass', f0: 3200, f1: 1800, q: 2, dur: 0.1, gain: 0.05, pan: pan(x) }); },
    tick: ktTick,
    stop() { KT.has = false; },
    icon: ['..........ww', '.........wsw', '........wsw.', '.......wsw..', '......wsw...', '.....wsw....', '..y.wsw.....', '...ysw......', '...ky.......', '..kPk.y.....', '.kPk........', 'kkk.........'],
  });
  R({
    id: 'chainsaw', cat: 'melee', ru: 'БЕНЗОПИЛА', en: 'CHAINSAW',
    start(x, y) { CS.px = x; CS.py = y; CS.on = true; CS.snd = 0; csEnt(); nz({ type: 'bandpass', f0: 500, f1: 1400, q: 1, dur: 0.3, gain: 0.15, pan: pan(x) }); tn({ type: 'sawtooth', f0: 50, f1: 110, dur: 0.3, gain: 0.06, pan: pan(x) }); },
    tick: csTick,
    stop() { CS.on = false; tn({ type: 'sawtooth', f0: 100, f1: 40, dur: 0.4, gain: 0.05 }); },
    icon: ['............', '.......kkkk.', '.......k..k.', 'kkkkkkkooook', 'klklklkoyook', 'kllllllooook', 'klklklkoooko', 'kkkkkkkooook', '.......kkkk.'],
  });
  R({
    id: 'sledge', cat: 'melee', ru: 'КУВАЛДА', en: 'SLEDGEHAMMER', cd: 0.5, fire: sledgeFire,
    icon: ['..kkkkkkkk..', '..kllllllgk.', '..kgggggggk.', '..kgggggggk.', '..kkkkkkkk..', '.....kbk....', '.....kbk....', '....kbk.....', '....kbk.....', '...kbk......', '...knk......', '...kk.......'],
  });
  R({
    id: 'jackhammer', cat: 'melee', ru: 'ОТБОЙНЫЙ МОЛОТОК', en: 'JACKHAMMER',
    start(x, y) { JH.ax = x; JH.ay = y; JH.depth = 0; JH.acc = 0; JH.on = true; JH.bit = false; jhEnt(); },
    tick: jhTick,
    stop() { JH.on = false; },
    icon: ['kkkkkkkkkkk.', 'kk..kyk..kk.', '...kyyyk....', '...kyoyk....', '...kyyyk....', '...kyyyk....', '....kgk.....', '.....l......', '.....l......', '.....l......', '..m..e..m...', '.m.m.m.m.m..'],
  });
  R({
    id: 'bulldozer', cat: 'melee', ru: 'БУЛЬДОЗЕР', en: 'BULLDOZER', cd: 2, max: 1, fire: bulldozerFire,
    icon: ['............', '.kkkkk......', '.kccyk......', '.kccyk.k....', 'kyyyykkkk.kk', 'kyyyyyyyykyk', 'kyyyyyyyykyk', 'kkkkkkkkkkyk', 'kglglglgk.kk', '.kkkkkkk....'],
  });
  R({
    id: 'c4', cat: 'boom', ru: 'C4', en: 'C4 CHARGES', cd: 0.12, fire: c4Fire,
    icon: ['.......r....', '......r.....', '..r..kkk....', '...rkrRk....', 'kkkkkkkkkkk.', 'kttttkttttk.', 'kTTTTkTTTTk.', 'kttttkttttk.', 'kTTTTkTTTTk.', 'kkkkkkkkkkk.'],
    iconPal: { t: '#e3d9b2', T: '#b9ae86' },
  });
  R({
    id: 'landmine', cat: 'boom', ru: 'МИНА', en: 'LANDMINE', cd: 0.25, fire: mineFire,
    icon: ['............', '............', '.....kk.....', '....klek....', '...kkkkkk...', '..kaaaaaak..', '.kaaArAaaak.', 'kkkkkkkkkkkk', 'nnmnnmnnnmnn', 'nmnnnnmnnnnm'],
    iconPal: { a: '#5d6b3a', A: '#76854c' },
  });
  R({
    id: 'sticky', cat: 'boom', ru: 'ЛИПКАЯ БОМБА', en: 'STICKY BOMB', cd: 0.35, fire: stickyFire,
    icon: ['............', '....kkkk....', '...kgggek...', '..kggggggk..', '..kggrggek..', '..kgggggek..', '..kGggggGk..', '.GGkGGGGkGG.', 'G.GGGGGGGG.G', '..G..G...G..', '.....G......'],
  });
  R({
    id: 'cluster', cat: 'boom', ru: 'КАССЕТНАЯ БОМБА', en: 'CLUSTER BOMB', cd: 1.4, fire: clusterFire,
    icon: ['.....kk.....', '....kaak....', '....kaak....', '...kk..kk...', '..k.k..k.k..', '............', '.yk..yk..yk.', '............', 'yk..yk..yk..', '............', '..yk...yk..y'],
    iconPal: { a: '#77805a' },
  });
  R({
    id: 'napalm', cat: 'boom', ru: 'НАПАЛМ', en: 'NAPALM', cd: 2.5, fire: napalmFire,
    icon: ['.y....y...y.', '.oy..yo..yo.', 'yoo.yoo.yooy', 'ooo.ooy.ooo.', 'oroyoroyoroo', 'rrrorrrorrro', 'RrrrrRrrrrRr', 'RRRrRRRRrRRR', 'kkkkkkkkkkkk'],
  });
  R({
    id: 'barrel', cat: 'boom', ru: 'КРАСНАЯ БОЧКА', en: 'RED BARREL', cd: 0.2, fire: barrelFire,
    icon: ['...kkkkkk...', '..kRRRRRRk..', '..krwrrrRk..', '..kRRRRRRk..', '..krrryrRk..', '..krryyyRk..', '..krwrrrRk..', '..kRRRRRRk..', '..krwrrrRk..', '..kRRRRRRk..', '...kkkkkk...'],
  });
  R({
    id: 'fireworks', cat: 'boom', ru: 'САЛЮТ', en: 'FIREWORKS', cd: 1.0, fire: fireworksFire,
    icon: ['..p..c..y...', '...p.c.y....', 'r...pcy...G.', '.rr..w..GG..', '....w.w.....', 'yyw.....wcc.', '....w.w.....', '.GG..w..rr..', 'G...r.o...r.', '...r..o.....', '..r...o.....', '......o.....'],
  });
  R({
    id: 'tank', cat: 'heavy', ru: 'ТАНК', en: 'TANK', cd: 3, max: 1, fire: tankFire,
    icon: ['............', '....kkkk....', '...kaaaakkkk', '...kaAaakggg', '.kkkkkkkkkk.', 'kaaaaaaaaaak', 'kAAAAAAAAAAk', '.kkkkkkkkkk.', 'kglglglglglk', '.kkkkkkkkkk.'],
    iconPal: { a: '#6b7a44', A: '#4a5530' },
  });
  R({
    id: 'grad', cat: 'heavy', ru: 'ГРАД', en: 'ROCKET ARTILLERY', cd: 2.6, fire: gradFire,
    icon: ['.........oy.', '.......ky...', '.....kkk....', '...kkgkgk...', '..kgkgkgk...', '.kgkgkgk....', 'kaaaaaaakaak', 'kaaaaaaakaak', 'kkkkkkkkkkkk', '.kgk..kgkgk.', '..k....k.k..'],
    iconPal: { a: '#5d6b3a' },
  });
  R({
    id: 'cruise', cat: 'heavy', ru: 'КРЫЛАТАЯ РАКЕТА', en: 'CRUISE MISSILE', cd: 3, max: 1, fire: cruiseFire,
    icon: ['............', '.kk.........', '.kgk...kk...', 'yokkkkkkkkk.', 'oylllllllllk', 'yokeeeeeeek.', '.kgk..kkk...', '.kk..kgk....', '.....kk.....'],
  });
  R({
    id: 'heli', cat: 'heavy', ru: 'ВЕРТОЛЁТ', en: 'GUNSHIP', cd: 4, max: 1, fire: heliFire,
    icon: ['kkkkkkkkkkkk', '......k.....', '....kkkkk...', 'k..kaaaacck.', 'kkkaaaaaacck', '.kkkkaaaaaak', '.....kgkgkk.', '...k......k.', '...kkkkkkkk.'],
    iconPal: { a: '#5d6b3a' },
  });
  R({
    id: 'drones', cat: 'heavy', ru: 'ДРОНЫ-КАМИКАДЗЕ', en: 'KAMIKAZE DRONES', cd: 3, fire: dronesFire,
    icon: ['.ll......ll.', 'lkkl....lkkl', 'lkkl....lkkl', '.llk....kll.', '....k..k....', '.....rr.....', '.....rr.....', '....k..k....', '.llk....kll.', 'lkkl....lkkl', 'lkkl....lkkl', '.ll......ll.'],
  });
  R({
    id: 'carpet', cat: 'heavy', ru: 'КОВРОВАЯ БОМБЁЖКА', en: 'CARPET BOMBING', cd: 6, max: 1, fire: carpetFire,
    icon: ['k...........', 'kk..........', 'kkkkkkkkkkk.', 'kllllllllllk', '.kkkkkkkkkk.', '............', '..k...k...k.', '..g...g...g.', '............', '.k...k...k..', '.g...g...g..', '............'],
  });
  R({
    id: 'barrage', cat: 'heavy', ru: 'АРТОБСТРЕЛ', en: 'ARTILLERY BARRAGE', cd: 6, max: 1, fire: barrageFire,
    icon: ['.l....l.....', '..l....l..l.', '..kk...kk..l', '..kgk..kgk.k', '...kk...kk.k', '............', '...y.....y..', '..yoy...yoy.', '.yoroy.yoroy', 'kkkkkkkkkkkk'],
  });
})();
