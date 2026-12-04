'use strict';
// The arsenal: 20 weapons, their projectiles and special effects.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util, rnd = U.rnd, clamp = U.clamp, lerp = U.lerp;
  const Wp = GW.weapons = {};
  const ents = Wp.ents = [];
  let L = null;
  const G = 380;
  Wp.sel = 0; Wp.held = false; Wp.mx = 0; Wp.my = 0; Wp.acc = 0;
  Wp.beam = null;

  Wp.init = function () { L = GW.world.L; ents.length = 0; Wp.beam = null; Wp.held = false; };

  const W = () => GW.world;
  const FX = () => GW.fx;
  function origin() { return { x: L.playW + 8, y: L.H - 6 }; }
  function floorFor(y) { return y >= L.gy ? clamp(y + rnd(-3, 3), L.gy + 1, L.H - 2) : L.gy + 3 + rnd(0, 10); }
  function add(e) { ents.push(e); return e; }
  function count(id) { let n = 0; for (const e of ents) if (e.w === id && !e.dead) n++; return n; }

  // ---------- weapon behaviours ----------
  function flameTick(x, y, dt) {
    const o = origin();
    let dx = x - o.x, dy = y - o.y;
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const n = Math.max(1, Math.round(dt * 60 * 4));
    for (let i = 0; i < n; i++) {
      const sp = rnd(95, 135), side = rnd(-22, 22);
      FX().flame(x - dx * 24 + rnd(-1, 1), y - dy * 24 + rnd(-1, 1), dx * sp - dy * side, dy * sp + dx * side);
    }
    FX().light(x, y, 26, [255, 150, 60], 0.35, 0.05);
  }

  function rifleTick(x, y, dt) {
    Wp.acc += dt;
    while (Wp.acc >= 0.085) {
      Wp.acc -= 0.085;
      GW.sfx.shot(x);
      FX().impact(x + rnd(-3, 3), y + rnd(-3, 3), 1.1);
    }
  }

  function laserTick(x, y) {
    if (!Wp.beam || Wp.beam.dead) Wp.beam = add({ k: 'beam', w: 'laser', x, y, t: 0, update: beamUpdate, drawE: beamDraw });
    Wp.beam.x = x; Wp.beam.y = y;
  }
  function beamUpdate(dt) {
    const e = this;
    if (e.dead) return false;
    e.t += dt;
    W().carve(e.x, e.y, 2.7, { debris: 3, speed: 45, scorch: 1.6, core: 1.3 });
    if (e.y >= L.gy) W().scorchFloor(e.x, e.y, 2);
    for (let i = 0; i < 3; i++) FX().spark(e.x, e.y, rnd(-80, 80), rnd(-120, 10), rnd(0.15, 0.4), Math.random() < 0.5 ? '#bff8ff' : null);
    if (Math.random() < 0.3) FX().smoke(e.x, e.y, 'smoke', 1.5, rnd(-5, 5), rnd(-20, -8));
    if (Math.random() < 0.02) FX().fireAt(e.x, e.y, rnd(2, 4));
    GW.actors.touch(e.x, e.y, 4, 'zap');
    FX().light(e.x, e.y, 30, [150, 240, 255], 0.6, 0.05);
    return true;
  }
  function beamDraw(ctx, t) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y);
    const fl = 0.75 + 0.25 * Math.sin(t * 60);
    ctx.globalAlpha = 0.28 * fl; ctx.fillStyle = '#5fe8ff'; ctx.fillRect(x - 2, 0, 5, y);
    ctx.globalAlpha = 0.7 * fl; ctx.fillStyle = '#9ff3ff'; ctx.fillRect(x - 1, 0, 3, y);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; ctx.fillRect(x, 0, 1, y);
    ctx.fillStyle = '#e8fdff'; ctx.fillRect(x - 2, y - 1, 5, 3); ctx.fillRect(x - 1, y - 2, 3, 5);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 3, 0, 7, 2);
  }

  function throwIt(kind, x, y) {
    const o = origin();
    const dist = Math.hypot(x - o.x, y - o.y);
    const tt = clamp(dist / 270, 0.45, 1.0);
    GW.sfx.throwIt(x);
    add({
      k: kind, w: kind, x: o.x, y: o.y, vx: (x - o.x) / tt, vy: (y - o.y) / tt - 0.5 * G * tt,
      tx: x, ty: y, t: 0, tt, landed: false, fuse: kind === 'grenade' ? 1.7 : 99, falling: false,
      update: thrownUpdate, draw: thrownDraw, drawE: thrownDrawE,
    });
  }
  function placeTnt(x, y) {
    GW.sfx.fuse(x);
    add({ k: 'tnt', w: 'tnt', x, y, landed: true, fuse: 2.3, falling: !W().solidAt(x, y) && y < L.gy, vy: 0, t: 0, update: thrownUpdate, draw: thrownDraw, drawE: thrownDrawE });
  }
  function thrownUpdate(dt) {
    const e = this;
    e.t += dt;
    if (!e.landed) {
      e.vy += G * dt; e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.t >= e.tt) {
        e.x = e.tx; e.y = e.ty; e.landed = true;
        if (e.k === 'molotov') { molotovBurst(e.x, e.y); return false; }
        e.falling = !W().solidAt(e.x, e.y) && e.y < L.gy;
        e.vy = 0;
        GW.sfx.thud(e.x);
      }
    } else if (e.falling) {
      e.vy += G * dt; e.y += e.vy * dt;
      const x = e.x | 0;
      if (W().solidAt(e.x, e.y + 1)) e.falling = false;
      else if (e.y >= Math.min(L.gy + 2, W().heapTop[clamp(x, 0, L.W - 1)] - 1)) { e.y = Math.min(L.gy + 2, W().heapTop[clamp(x, 0, L.W - 1)] - 1); e.falling = false; }
    }
    e.fuse -= dt;
    if (e.k === 'tnt' && Math.random() < 0.6) FX().spark(e.x + 1, e.y - 4, rnd(-30, 30), rnd(-50, -10), rnd(0.1, 0.25));
    if (e.fuse <= 0) {
      if (e.k === 'grenade') FX().explode(e.x, e.y, 11);
      else FX().explode(e.x, e.y, 17, { fireMul: 1.2, shake: 7 });
      return false;
    }
    return true;
  }
  function thrownDraw(ctx) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y);
    if (e.k === 'grenade') {
      ctx.fillStyle = '#2f4a2a'; ctx.fillRect(x - 1, y - 2, 3, 4);
      ctx.fillStyle = '#4c6b3e'; ctx.fillRect(x - 1, y - 2, 1, 2);
      ctx.fillStyle = '#9aa0a6'; ctx.fillRect(x, y - 3, 1, 1);
    } else if (e.k === 'molotov') {
      ctx.fillStyle = '#3f7a3a'; ctx.fillRect(x - 1, y - 2, 2, 4);
      ctx.fillStyle = '#dedad0'; ctx.fillRect(x - 1, y - 4, 1, 2);
    } else {
      ctx.fillStyle = '#b5201d'; ctx.fillRect(x - 2, y - 4, 5, 5);
      ctx.fillStyle = '#7a1210'; ctx.fillRect(x - 1, y - 4, 1, 5); ctx.fillRect(x + 1, y - 4, 1, 5);
      ctx.fillStyle = '#d9d2c0'; ctx.fillRect(x - 2, y - 2, 5, 1);
      ctx.fillStyle = '#3a3330'; ctx.fillRect(x, y - 6, 1, 2);
    }
  }
  function thrownDrawE(ctx, t) {
    const e = this, x = Math.round(e.x), y = Math.round(e.y);
    if (e.k === 'molotov') { ctx.fillStyle = (t * 20 | 0) % 2 ? '#ffc23d' : '#ff7b1c'; ctx.fillRect(x - 1, y - 6, 1, 2); }
    if (e.k === 'grenade' && e.landed && (t * 8 | 0) % 2) { ctx.fillStyle = '#ff3a2a'; ctx.fillRect(x, y - 3, 1, 1); }
    if (e.k === 'tnt') { ctx.fillStyle = (t * 25 | 0) % 2 ? '#ffffff' : '#ffd23f'; ctx.fillRect(x, y - 7, 1, 1); }
  }
  function molotovBurst(x, y) {
    GW.sfx.glass(x); GW.sfx.boom(x, 3);
    for (let i = 0; i < 70; i++) { const a = rnd(0, Math.PI * 2), s = rnd(10, 70); FX().fire(x, y, Math.cos(a) * s, Math.sin(a) * s * 0.6 - 20, rnd(0.3, 0.8), 2); }
    for (let i = 0; i < 14; i++) FX().fireAt(x + rnd(-11, 11), y + rnd(-7, 5), rnd(5, 9), rnd(0.8, 1.4));
    if (y >= L.gy) for (let i = 0; i < 6; i++) FX().fireAt(x + rnd(-14, 14), clamp(y + rnd(-3, 3), L.gy + 1, L.H - 2), rnd(4, 7), rnd(0.7, 1.2));
    GW.actors.touch(x, y, 14, 'burn');
    GW.actors.blast(x, y, 18, 50, { soft: true });
    FX().light(x, y, 50, [255, 160, 60], 0.8, 0.6);
  }

  function rocket(x, y) {
    const oy = clamp(y + 36, 16, L.H - 16);
    GW.sfx.rocket(x);
    add({
      k: 'rocket', w: 'rpg', x: L.playW + 8, y: oy, tx: x, ty: y, v: 340, update(dt) {
        const dx = this.tx - this.x, dy = this.ty - this.y, d = Math.hypot(dx, dy);
        const step = this.v * dt;
        this.dx = dx / (d || 1); this.dy = dy / (d || 1);
        if (d <= step) { FX().explode(this.tx, this.ty, 12); return false; }
        this.x += this.dx * step; this.y += this.dy * step;
        FX().smoke(this.x - this.dx * 4, this.y - this.dy * 4, 'smoke', 1.5, rnd(-3, 3), rnd(-6, 0), rnd(1, 2.2));
        FX().fire(this.x - this.dx * 4, this.y - this.dy * 4, -this.dx * 40, -this.dy * 40, rnd(0.08, 0.18), 1);
        return true;
      },
      draw(ctx) {
        ctx.fillStyle = '#8a9098';
        for (let k = 0; k < 5; k++) ctx.fillRect(Math.round(this.x - (this.dx || -1) * k), Math.round(this.y - (this.dy || 0) * k), 1, 1);
        ctx.fillStyle = '#d43a2a'; ctx.fillRect(Math.round(this.x), Math.round(this.y), 1, 1);
      },
    });
  }

  function shell(x, y, vx, vy, floor, r, w) {
    return add({
      k: 'shell', w, x, y, vx, vy, floor, r, update(dt) {
        this.vy += 300 * dt; this.x += this.vx * dt; this.y += this.vy * dt;
        if (this.y > -2 && (W().solidAt(this.x, this.y) || W().heapAt(this.x, this.y))) { FX().explode(this.x, this.y, this.r); return false; }
        if (this.y >= this.floor) { FX().explode(this.x, this.floor, this.r); return false; }
        return this.x > -40 && this.x < L.W + 40;
      },
      draw(ctx) {
        if (this.y < -4) return;
        const x = Math.round(this.x), y = Math.round(this.y);
        ctx.fillStyle = '#2b2d31'; ctx.fillRect(x - 1, y - 3, 2, 4);
        ctx.fillStyle = '#585c63'; ctx.fillRect(x - 1, y - 5, 2, 1); ctx.fillRect(x - 2, y - 6, 4, 1);
      },
    });
  }
  function mortar(x, y) {
    for (let i = 0; i < 5; i++) {
      const sx = x + rnd(-26, 26);
      shell(sx, -10 - i * 48 - rnd(0, 20), 0, 170, floorFor(y), 8, 'mortar');
      GW.sfx.whistle(sx, 0.7 + i * 0.25);
    }
  }
  function airstrike(x, y) {
    GW.sfx.plane();
    const drops = [];
    for (let k = 3; k >= -3; k--) drops.push(x + k * 15);
    const floor = floorFor(y);
    add({
      k: 'plane', w: 'air', x: L.W + 40, y: 16, v: 230, drops, i: 0, update(dt) {
        this.x -= this.v * dt;
        while (this.i < this.drops.length && this.x <= this.drops[this.i] + 18) {
          shell(this.x, this.y + 3, -this.v * 0.28, 25, floor + rnd(-3, 3), 10, 'air');
          this.i++;
        }
        return this.x > -60;
      },
      draw(ctx) {
        const x = Math.round(this.x), y = Math.round(this.y);
        ctx.fillStyle = '#7d858f'; ctx.fillRect(x, y, 20, 3);
        ctx.fillStyle = '#9aa2ac'; ctx.fillRect(x + 1, y, 18, 1);
        ctx.fillStyle = '#7d858f'; ctx.fillRect(x - 2, y + 1, 2, 1); ctx.fillRect(x - 1, y, 1, 2);
        ctx.fillStyle = '#3b6f9a'; ctx.fillRect(x + 2, y - 1, 4, 1);
        ctx.fillStyle = '#5c636d'; ctx.fillRect(x + 7, y + 3, 7, 1); ctx.fillRect(x + 9, y + 4, 5, 1);
        ctx.fillRect(x + 16, y - 3, 3, 3); ctx.fillRect(x + 17, y - 4, 2, 1);
      },
      drawE(ctx, t) { ctx.fillStyle = (t * 30 | 0) % 2 ? '#ffc23d' : '#ff7b1c'; ctx.fillRect(Math.round(this.x) + 20, Math.round(this.y) + 1, 2, 1); },
    });
  }

  function wreckingBall(x, y) {
    const len = clamp(y + 40, 50, 150);
    add({
      k: 'ball', w: 'ball', px: x, py: y - len, len, th: 1.25, om: 0, t: 0, retract: false, hitT: 0, bx: x, by: y, update(dt) {
        const e = this;
        e.t += dt;
        const ox = e.bx, oy = e.by;
        if (!e.retract) { e.om += -(560 / e.len) * Math.sin(e.th) * dt; e.th += e.om * dt; }
        else e.py -= 170 * dt;
        e.bx = e.px + Math.sin(e.th) * e.len; e.by = e.py + Math.cos(e.th) * e.len;
        const vx = (e.bx - ox) / dt, vy = (e.by - oy) / dt;
        if (W().anySolidNear(e.bx | 0, e.by | 0, 6) || W().heapAt(e.bx, e.by + 5)) {
          const n = W().carve(e.bx, e.by, 7, { debris: 28, speed: 35, vx: vx * 0.55, vy: vy * 0.55, scorch: 0.8, core: 4.5 });
          if (n > 0) {
            e.om *= Math.max(0.55, 1 - n * 0.0011);
            if (e.t - e.hitT > 0.15) { e.hitT = e.t; GW.sfx.thud(e.bx); GW.sfx.crumble(e.bx, n * 4); FX().addShake(1.6); for (let i = 0; i < 4; i++) FX().smoke(e.bx, e.by, 'dust', 2.5); }
          }
        }
        if (e.by > L.gy) GW.actors.blast(e.bx, e.by, 11, 230, { soft: false, noPanic: true });
        if (e.t > 3.4) e.retract = true;
        return !(e.retract && e.by < -20);
      },
      draw(ctx) {
        const e = this;
        const n = Math.ceil(Math.hypot(e.bx - e.px, e.by - e.py) / 2);
        for (let i = 0; i < n; i++) {
          ctx.fillStyle = i % 2 ? '#5b6068' : '#9aa0a8';
          ctx.fillRect(Math.round(lerp(e.px, e.bx, i / n)), Math.round(lerp(e.py, e.by, i / n)), 1, 1);
        }
        W().pxEllipse(ctx, e.bx, e.by, 6.5, 6.5, '#2c2f35');
        W().pxEllipse(ctx, e.bx - 2, e.by - 2, 2.5, 2.5, '#5f646d');
        ctx.fillStyle = '#8a9099'; ctx.fillRect(Math.round(e.bx) - 3, Math.round(e.by) - 3, 1, 1);
      },
    });
  }

  function thermite(x, y) {
    GW.sfx.zap(x);
    add({
      k: 'thermite', w: 'thermite', x, y, t: 0, life: 7, falling: !W().solidAt(x, y) && y < L.gy, vy: 0, update(dt) {
        const e = this;
        e.t += dt;
        if (e.falling) {
          e.vy += G * dt; e.y += e.vy * dt;
          if (W().solidAt(e.x, e.y + 1) || e.y >= L.gy + 2) e.falling = false;
        } else {
          W().carve(e.x, e.y, 2.4, { debris: 2, speed: 25, scorch: 2.8, core: 1.4 });
          if (e.y < L.gy - 1) e.y += 9 * dt;
          e.x += rnd(-0.35, 0.35);
          if (e.y >= L.gy) W().scorchFloor(e.x, e.y, 2);
        }
        for (let i = 0; i < 5; i++) FX().spark(e.x, e.y, rnd(-70, 70), rnd(-90, 15), rnd(0.15, 0.45), Math.random() < 0.5 ? '#ffffff' : '#fff2a0');
        if (Math.random() < 0.3) FX().smoke(e.x, e.y - 1, 'steam', 1.5, rnd(-4, 4), rnd(-22, -10));
        FX().light(e.x, e.y, 20, [255, 230, 170], 0.7, 0.06);
        GW.actors.touch(e.x, e.y, 4, 'burn');
        return e.t < e.life;
      },
      drawE(ctx, t) {
        const x = Math.round(this.x), y = Math.round(this.y);
        ctx.fillStyle = (t * 40 | 0) % 2 ? '#ffffff' : '#fff2a0';
        ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = '#ffb347'; ctx.fillRect(x - 2, y, 1, 1); ctx.fillRect(x + 2, y, 1, 1); ctx.fillRect(x, y + 2, 1, 1);
      },
    });
  }

  function boltPath(x0, y0, x1, y1, n, j) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([lerp(x0, x1, t) + (i > 0 && i < n ? rnd(-j, j) : 0), lerp(y0, y1, t)]);
    }
    return pts;
  }
  function lightning(x, y) {
    const sx = x + rnd(-30, 30);
    const pts = boltPath(sx, -4, x, y, 14, 7);
    const br = [];
    for (let k = 0; k < 2; k++) {
      const p = pts[(rnd(3, 10)) | 0];
      br.push(boltPath(p[0], p[1], p[0] + rnd(-30, 30), p[1] + rnd(15, 35), 5, 4));
    }
    FX().flash(0.35, '#e8f0ff');
    GW.sfx.thunder(x);
    W().carve(x, y, 4, { debris: 30 });
    if (y >= L.gy) W().scorchFloor(x, y, 5);
    FX().fireAt(x, y, rnd(4, 7));
    for (let i = 0; i < 24; i++) FX().spark(x, y, rnd(-120, 120), rnd(-150, 20), rnd(0.2, 0.6), Math.random() < 0.5 ? '#dfe9ff' : null);
    GW.actors.touch(x, y, 26, 'zap');
    GW.actors.blast(x, y, 30, 140, { soft: true });
    FX().light(x, y, 70, [200, 210, 255], 0.9, 0.35);
    add({
      k: 'bolt', w: 'lightning', pts, br, t: 0, update(dt) { this.t += dt; return this.t < 0.38; },
      drawE(ctx) {
        if (((this.t * 30) | 0) % 3 === 2) return;
        const draw = (pts, core) => {
          for (let i = 0; i < pts.length - 1; i++) {
            const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
            const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
            for (let k = 0; k <= n; k++) {
              const px = Math.round(lerp(ax, bx, k / n)), py = Math.round(lerp(ay, by, k / n));
              ctx.fillStyle = '#9db8ff'; ctx.globalAlpha = 0.6; ctx.fillRect(px - 1, py, 3, 1);
              ctx.globalAlpha = 1; ctx.fillStyle = core; ctx.fillRect(px, py, 1, 1);
            }
          }
        };
        draw(this.pts, '#ffffff');
        for (const b of this.br) draw(b, '#dfe9ff');
        ctx.globalAlpha = 1;
      },
    });
  }

  function acidRain(x, y) {
    const w = 56;
    const c = U.mk(w, 14);
    for (let i = 0; i < 9; i++) W().pxEllipse(c.x, rnd(8, w - 8), rnd(5, 9), rnd(5, 9), rnd(4, 6), i % 2 ? '#56624a' : '#4a553f');
    W().pxEllipse(c.x, w / 2, 10, w / 2 - 2, 3.5, '#3e4836');
    add({
      k: 'cloud', w: 'acid', x, y: 12, t: 0, life: 9, img: c.c, acc: 0, cw: w, fy: y, update(dt) {
        const e = this;
        e.t += dt;
        if (e.t < e.life - 1) {
          e.acc += dt * 85;
          while (e.acc >= 1) {
            e.acc -= 1;
            FX().acid(e.x + rnd(-e.cw / 2 + 5, e.cw / 2 - 5), e.y + 10, rnd(-4, 4), rnd(70, 130), floorFor(e.fy));
          }
        }
        if (Math.random() < 0.02) { FX().flash(0.08, '#d8ffb0'); }
        return e.t < e.life;
      },
      draw(ctx) {
        const e = this;
        const a = Math.min(1, e.t * 2, (e.life - e.t) * 1.5);
        ctx.globalAlpha = Math.max(0, a);
        ctx.drawImage(e.img, Math.round(e.x - e.cw / 2), e.y);
        ctx.globalAlpha = 1;
      },
    });
  }

  function meteor(x, y) {
    GW.sfx.rocket(x);
    GW.sfx.whistle(x, 0.6);
    add({
      k: 'meteor', w: 'meteor', x: x + 170, y: -30, tx: x, ty: y, v: 300, update(dt) {
        const dx = this.tx - this.x, dy = this.ty - this.y, d = Math.hypot(dx, dy);
        const step = this.v * dt;
        if (d <= step) {
          FX().explode(this.tx, this.ty, 20, { fireMul: 1.8, shake: 10, debris: 420 });
          FX().flash(0.22, '#ffd8a0');
          return false;
        }
        const ux = dx / d, uy = dy / d;
        this.x += ux * step; this.y += uy * step;
        for (let i = 0; i < 4; i++) FX().fire(this.x - ux * rnd(2, 8) + rnd(-2, 2), this.y - uy * rnd(2, 8) + rnd(-2, 2), -ux * 60 + rnd(-15, 15), -uy * 60 + rnd(-15, 15), rnd(0.15, 0.4), 2);
        FX().smoke(this.x - ux * 8, this.y - uy * 8, 'dark', 2.5, rnd(-4, 4), rnd(-6, 2), rnd(1.5, 3));
        FX().light(this.x, this.y, 40, [255, 160, 80], 0.6, 0.05);
        return true;
      },
      draw(ctx) {
        const x = Math.round(this.x), y = Math.round(this.y);
        W().pxEllipse(ctx, x, y, 3.5, 3.5, '#5a3c2a');
        ctx.fillStyle = '#3a271c'; ctx.fillRect(x - 1, y, 1, 1); ctx.fillRect(x + 1, y - 2, 1, 1);
      },
      drawE(ctx) {
        const x = Math.round(this.x), y = Math.round(this.y);
        ctx.fillStyle = '#ffc23d'; ctx.fillRect(x - 3, y + 2, 2, 1); ctx.fillRect(x - 2, y + 3, 3, 1);
        ctx.fillStyle = '#ff7b1c'; ctx.fillRect(x - 4, y + 1, 1, 1);
      },
    });
  }

  const twW = (k) => 3 + 22 * Math.pow(k, 1.4);
  function tornado(x, y) {
    const base = y >= L.gy ? clamp(y, L.gy + 4, L.gy + 18) : L.gy + 8;
    add({
      k: 'tornado', w: 'tornado', x, base, h: Math.min(160, base - 20), t: 0, life: 12, vx: (L.b.cx > x ? 1 : -1) * rnd(10, 18), ph: 0, update(dt) {
        const e = this;
        e.t += dt; e.ph += dt * 7;
        e.x += e.vx * dt;
        if (Math.random() < dt * 0.4) e.vx = -e.vx * rnd(0.7, 1.2);
        if (e.x < L.b.bx0 - 10) e.vx = Math.abs(e.vx);
        if (e.x > L.b.bx1 + 10) e.vx = -Math.abs(e.vx);
        const fade = Math.min(1, e.t / 1.2, (e.life - e.t) / 1.2);
        if (fade > 0.3) {
          for (let i = 0; i < 34; i++) {
            const k = Math.random();
            const yy = e.base - k * e.h, ww = twW(k);
            const xx = e.x + rnd(-ww, ww) * 0.9;
            if (W().solidAt(xx, yy)) {
              const c = W().removePixel(xx, yy);
              if (c) FX().debris(xx, yy, rnd(-40, 40), rnd(-90, -30), c, null);
            }
          }
          if (Math.random() < 0.3) W().carveHeap(e.x + rnd(-6, 6), L.gy - 2, 3);
          if (Math.random() < 0.5) FX().smoke(e.x + rnd(-8, 8), e.base - rnd(0, 6), 'dust', rnd(2, 3), rnd(-30, 30), rnd(-40, -10), rnd(0.8, 1.6));
          if (Math.random() < dt * 8 && e.base >= L.gy) W().scorchFloor(e.x + rnd(-4, 4), e.base + rnd(-2, 2), 1.5);
        }
        return e.t < e.life;
      },
      draw(ctx) {
        const e = this;
        const fade = Math.max(0, Math.min(1, e.t / 1.2, (e.life - e.t) / 1.2));
        ctx.globalAlpha = 0.75 * fade;
        for (let yy = 0; yy < e.h; yy += 2) {
          const k = yy / e.h, ww = twW(k), y = Math.round(e.base - yy);
          const sway = Math.sin(e.ph * 0.5 + k * 3) * 4 * k;
          for (let j = 0; j < 3; j++) {
            const a = e.ph + k * 9 + j * 2.1;
            const front = Math.sin(a) > 0;
            ctx.fillStyle = front ? '#a9a59c' : '#7b776f';
            ctx.fillRect(Math.round(e.x + sway + Math.cos(a) * ww), y, front ? 2 : 1, 1);
          }
          ctx.fillStyle = '#8f8b83';
          ctx.fillRect(Math.round(e.x + sway - ww), y, 1, 1); ctx.fillRect(Math.round(e.x + sway + ww), y, 1, 1);
        }
        ctx.globalAlpha = 1;
      },
    });
  }

  function quake() {
    for (const s of GW.actors.students) if (s.state !== 'enter' && s.state !== 'inhole' && s.state !== 'fly') GW.actors.launch(s, rnd(-20, 20), rnd(-120, -60), rnd(-6, 6));
    for (const c of GW.actors.cars) if (c.state === 'drive') { c.state = 'fly'; c.vx = rnd(-20, 20); c.vy = rnd(-90, -40); c.va = rnd(-2, 2); }
    add({
      k: 'quake', w: 'quake', t: 0, life: 5.5, acc: 0, big: 0, update(dt) {
        const e = this, b = L.b;
        e.t += dt;
        FX().shake = Math.max(FX().shake, 3.6 * (1 - e.t / e.life) + 0.6);
        e.acc += dt;
        while (e.acc >= 0.05) {
          e.acc -= 0.05;
          // random crack
          let x = rnd(b.bx0, b.bx1), y = L.gy - 1 - Math.pow(Math.random(), 1.6) * 110;
          const len = rnd(5, 16);
          let dx = rnd(-1, 1), dy = -rnd(0.3, 1);
          for (let i = 0; i < len; i++) {
            const c = W().removePixel(x, y);
            if (c && Math.random() < 0.3) FX().debris(x, y, rnd(-15, 15), rnd(-15, 0), c, null);
            W().scorchPixel(x + 1, y, 0.75);
            x += dx + rnd(-0.6, 0.6); y += dy + rnd(-0.4, 0.4);
          }
        }
        e.big += dt;
        if (e.big > 0.7) {
          e.big = 0;
          // shear crack across a storey: may cut a whole block loose
          const x0 = rnd(b.bx0, b.bx1 - 40), y = L.gy - 14 - ((rnd(0, 4)) | 0) * 13 + rnd(-2, 2);
          const len = rnd(18, 46);
          for (let i = 0; i < len; i++) {
            const xx = x0 + i, yy = y + Math.sin(i * 0.6) * 1.2;
            const c = W().removePixel(xx, yy);
            if (c && Math.random() < 0.4) FX().debris(xx, yy, rnd(-10, 10), rnd(-10, 5), c, null);
            W().removePixel(xx, yy + 1);
          }
          FX().smoke(x0 + len / 2, y, 'dust', 3);
          W().carve(rnd(b.bx0, b.bx1), L.gy - rnd(4, 40), rnd(2, 3.5), { debris: 12, speed: 30 });
        }
        if (Math.random() < 0.3) FX().smoke(rnd(b.bx0, b.bx1), L.gy - 1, 'dust', rnd(2, 4), rnd(-10, 10), rnd(-12, -4));
        return e.t < e.life;
      },
    });
  }

  function blackHole(x, y) {
    GW.sfx.hole();
    add({
      k: 'hole', w: 'hole', x, y, t: 0, life: 6.5, range: 115, re: 2, swallowed: [], update(dt) {
        const e = this;
        e.t += dt;
        const grow = Math.min(1, e.t / 2.5), shrink = Math.min(1, (e.life - e.t) / 0.6);
        e.re = 2 + 9 * grow * Math.max(0, shrink);
        e.str = grow * Math.max(0, shrink);
        W().carve(e.x, e.y, e.re * 0.9, { debris: 30, speed: 20, scorch: 0, core: 99 });
        for (let i = 0; i < 46 * e.str; i++) {
          const a = rnd(0, Math.PI * 2), d = rnd(e.re, e.re + 42 * e.str);
          const px = e.x + Math.cos(a) * d, py = e.y + Math.sin(a) * d;
          if (W().solidAt(px, py) && Math.random() < 0.55) {
            const c = W().removePixel(px, py);
            if (c) FX().debris(px, py, -Math.sin(a) * 50, Math.cos(a) * 50, c, null);
          }
        }
        if (Math.random() < 0.4) W().carveHeap(e.x + rnd(-30, 30), L.gy - 2, 3);
        if (e.t >= e.life) {
          GW.sfx.pop(e.x);
          FX().flash(0.4, '#d9b3ff');
          FX().ring(e.x, e.y, 120, 220, '#d9b3ff');
          for (let i = 0; i < 80; i++) { const a = rnd(0, Math.PI * 2), s = rnd(40, 220); FX().glow(e.x + Math.cos(a) * 3, e.y + Math.sin(a) * 3, Math.random() < 0.5 ? '#d9b3ff' : '#ffd27a', rnd(0.5, 1.2)); FX().spark(e.x, e.y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.3, 0.9), '#e8d0ff'); }
          for (const s of e.swallowed) {
            const a = rnd(-Math.PI, 0), sp = rnd(140, 300);
            s.x = e.x; s.y = e.y; s.ly = rnd(L.laneTop, L.laneBot);
            GW.actors.launch(s, Math.cos(a) * sp, Math.sin(a) * sp, rnd(-15, 15));
            s.charred = 3;
          }
          return false;
        }
        return true;
      },
      drawE(ctx, t) {
        const e = this;
        const r = e.re;
        const rx = r * 2.4 + 4, ry = r * 0.6 + 2;
        const n = Math.round(rx * 5);
        for (let i = 0; i < n; i++) {
          const a = i / n * Math.PI * 2 + t * 3.2;
          const front = Math.sin(a) > 0;
          const rr = 1 - (i % 3) * 0.12;
          ctx.fillStyle = i % 4 === 0 ? '#fff0b0' : front ? '#ffb347' : '#ff7b1c';
          ctx.globalAlpha = front ? 1 : 0.65;
          ctx.fillRect(Math.round(e.x + Math.cos(a) * rx * rr), Math.round(e.y + Math.sin(a) * ry * rr), 1, 1);
        }
        ctx.globalAlpha = 1;
        W().pxEllipse(ctx, e.x, e.y, r + 1.5, r + 1.5, '#b98cff');
        W().pxEllipse(ctx, e.x, e.y, r + 0.5, r + 0.5, '#000000');
        ctx.fillStyle = '#ffe2a0';
        for (let i = 0; i < 10; i++) {
          const a = i / 10 * Math.PI * 2 - t * 4.5;
          if (Math.sin(a) > 0) ctx.fillRect(Math.round(e.x + Math.cos(a) * rx * 0.95), Math.round(e.y + Math.sin(a) * ry * 0.95), 1, 1);
        }
      },
    });
  }

  function nuke(x, y) {
    GW.sfx.whistle(x, 1.6);
    add({
      k: 'nuke', w: 'nuke', x, y: -24, ty: y, vy: 60, phase: 0, t: 0, update(dt) {
        const e = this;
        e.t += dt;
        if (e.phase === 0) {
          e.vy = Math.min(220, e.vy + 140 * dt);
          e.y += e.vy * dt;
          if (e.y >= e.ty) { detonate(e); e.phase = 1; e.t = 0; }
          return true;
        }
        // mushroom cloud
        const capY = Math.max(16, e.ty - Math.min(125, 18 + e.t * 48));
        e.capY = capY;
        if (e.t < 9) {
          const k = e.t < 2.5 ? 1 : 0.5;
          for (let i = 0; i < 7 * k; i++) {
            const yy = rnd(capY, e.ty), wid = 5 + (e.ty - yy) * 0.04;
            FX().smoke(e.x + rnd(-wid, wid), yy, 'nuke', rnd(3, 5), rnd(-4, 4), rnd(-26, -12), rnd(2, 4));
            if (e.t < 2.8) FX().fire(e.x + rnd(-wid, wid), yy, rnd(-6, 6), rnd(-40, -15), rnd(0.3, 0.7), 2);
          }
          const rx = Math.min(64, 16 + e.t * 8), ry = rx * 0.45;
          for (let i = 0; i < 10 * k; i++) {
            const a = rnd(0, Math.PI * 2), d = Math.sqrt(Math.random());
            FX().smoke(e.x + Math.cos(a) * rx * d, capY + Math.sin(a) * ry * d, i % 3 ? 'nuke' : 'dark', rnd(3, 6), Math.cos(a) * rnd(6, 16), rnd(-6, 2), rnd(3, 6));
            if (e.t < 3.2) FX().fire(e.x + Math.cos(a) * rx * d * 0.7, capY + Math.sin(a) * ry * d * 0.7, Math.cos(a) * 10, -6, rnd(0.3, 0.8), 2);
          }
          if (e.t < 4) FX().light(e.x, capY, 90, [255, 140, 60], 0.9 * (1 - e.t / 4), 0.05);
        }
        if (e.t > 2.5 && e.t < 13) for (let i = 0; i < 2; i++) FX().ash(rnd(0, L.playW), -4);
        return e.t < 15;
      },
      draw(ctx) {
        const e = this;
        if (e.phase !== 0) return;
        const x = Math.round(e.x), y = Math.round(e.y);
        ctx.fillStyle = '#2d3036'; ctx.fillRect(x - 2, y - 8, 5, 8);
        ctx.fillStyle = '#4a4e56'; ctx.fillRect(x - 2, y - 8, 1, 7);
        ctx.fillStyle = '#ffd23f'; ctx.fillRect(x - 2, y - 5, 5, 1);
        ctx.fillStyle = '#2d3036'; ctx.fillRect(x - 3, y - 11, 7, 1); ctx.fillRect(x - 1, y - 10, 3, 2);
        ctx.fillRect(x - 1, y, 3, 1);
      },
    });
  }
  function detonate(e) {
    const x = e.x, y = e.ty;
    FX().flash(1, '#ffffff');
    FX().afterglow = 1;
    GW.sfx.nuke(x);
    W().carve(x, y, 80, { debris: 1000, speed: 290, core: 66, scorch: 16 });
    W().crater(x, Math.max(y, L.gy + 6), 56);
    for (let i = 0; i < 420; i++) { const a = rnd(0, Math.PI * 2), s = rnd(30, 320); FX().fire(x + Math.cos(a) * rnd(0, 20), y + Math.sin(a) * rnd(0, 20), Math.cos(a) * s, Math.sin(a) * s * 0.6 - 30, rnd(0.4, 1.3), 2); }
    for (let i = 0; i < 120; i++) { const a = rnd(0, Math.PI * 2), d = rnd(0, 60); FX().smoke(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 'dark', rnd(3, 6), Math.cos(a) * rnd(10, 60), rnd(-30, -5), rnd(3, 6)); }
    FX().ring(x, y, 420, 300, '#fff6d0');
    FX().ring(x, y, 260, 150, '#ffd27a');
    FX().addShake(14);
    FX().light(x, y, 320, [255, 220, 170], 1, 2.5);
    GW.actors.blast(x, y, 760, 980);
    GW.actors.scorchProps(x, y, 420);
    for (let i = 0; i < 46; i++) {
      const a = rnd(0, Math.PI * 2), d = rnd(70, 120);
      FX().fireAt(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, rnd(6, 14), rnd(0.9, 1.5));
    }
  }

  // ---------- categories and the list ----------
  Wp.CATS = [
    { id: 'gun', ru: 'СТВОЛЫ', en: 'GUNS' },
    { id: 'melee', ru: 'БЛИЖНИЙ', en: 'MELEE' },
    { id: 'boom', ru: 'ВЗРЫВЫ', en: 'BOOM' },
    { id: 'heavy', ru: 'ТЯЖЁЛОЕ', en: 'HEAVY' },
    { id: 'nature', ru: 'СТИХИИ', en: 'NATURE' },
    { id: 'scifi', ru: 'SCI-FI', en: 'SCI-FI' },
    { id: 'fun', ru: 'ПРИКОЛЫ', en: 'FUN' },
    { id: 'anime', ru: 'АНИМЕ', en: 'ANIME' },
    { id: 'unit', ru: 'ЮНИТЫ', en: 'UNITS' },
    { id: 'event', ru: 'ИВЕНТЫ', en: 'EVENTS' },
  ];
  const LIST = Wp.LIST = [
    { id: 'pistol', cat: 'gun', ru: 'ПИСТОЛЕТ', en: 'PISTOL', cd: 0.13, fire: (x, y) => { GW.sfx.shot(x); FX().impact(x, y, 1.4); } },
    { id: 'rifle', cat: 'gun', ru: 'АВТОМАТ', en: 'ASSAULT RIFLE', tick: rifleTick, start() { Wp.acc = 0.085; } },
    { id: 'shotgun', cat: 'gun', ru: 'ДРОБОВИК', en: 'SHOTGUN', cd: 0.5, fire: (x, y) => { GW.sfx.shot(x, true); for (let i = 0; i < 10; i++) { const a = rnd(0, Math.PI * 2), d = Math.sqrt(Math.random()) * 8; FX().impact(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.3); } GW.actors.blast(x, y, 12, 170, { noPanic: true }); } },
    { id: 'flamer', cat: 'gun', ru: 'ОГНЕМЁТ', en: 'FLAMETHROWER', tick: flameTick, loop: 'flame' },
    { id: 'grenade', cat: 'boom', ru: 'ГРАНАТА', en: 'GRENADE', cd: 0.3, fire: (x, y) => throwIt('grenade', x, y) },
    { id: 'molotov', cat: 'boom', ru: 'КОКТЕЙЛЬ МОЛОТОВА', en: 'MOLOTOV COCKTAIL', cd: 0.3, fire: (x, y) => throwIt('molotov', x, y) },
    { id: 'tnt', cat: 'boom', ru: 'ДИНАМИТ', en: 'DYNAMITE', cd: 0.2, fire: placeTnt },
    { id: 'thermite', cat: 'boom', ru: 'ТЕРМИТ', en: 'THERMITE', cd: 0.35, fire: thermite },
    { id: 'rpg', cat: 'heavy', ru: 'РПГ', en: 'ROCKET LAUNCHER', cd: 0.55, fire: rocket },
    { id: 'mortar', cat: 'heavy', ru: 'МИНОМЁТ', en: 'MORTAR', cd: 1.0, fire: mortar },
    { id: 'air', cat: 'heavy', ru: 'АВИАУДАР', en: 'AIRSTRIKE', cd: 2.2, fire: airstrike },
    { id: 'ball', cat: 'melee', ru: 'ШАР-БАБА', en: 'WRECKING BALL', cd: 1.2, fire: wreckingBall },
    { id: 'nuke', cat: 'heavy', ru: 'ЯДЕРНАЯ БОМБА', en: 'NUKE', cd: 6, max: 1, fire: nuke },
    { id: 'lightning', cat: 'nature', ru: 'МОЛНИЯ', en: 'LIGHTNING', cd: 0.4, fire: lightning },
    { id: 'acid', cat: 'nature', ru: 'КИСЛОТНЫЙ ДОЖДЬ', en: 'ACID RAIN', cd: 1.2, fire: acidRain },
    { id: 'meteor', cat: 'nature', ru: 'МЕТЕОРИТ', en: 'METEOR', cd: 1.0, fire: meteor },
    { id: 'tornado', cat: 'nature', ru: 'ТОРНАДО', en: 'TORNADO', cd: 2, max: 1, fire: tornado },
    { id: 'quake', cat: 'nature', ru: 'ЗЕМЛЕТРЯСЕНИЕ', en: 'EARTHQUAKE', cd: 2, max: 1, fire: quake },
    { id: 'laser', cat: 'scifi', ru: 'ОРБИТАЛЬНЫЙ ЛАЗЕР', en: 'ORBITAL LASER', tick: laserTick, stop() { if (Wp.beam) Wp.beam.dead = true; Wp.beam = null; } },
    { id: 'hole', cat: 'scifi', ru: 'ЧЁРНАЯ ДЫРА', en: 'BLACK HOLE', cd: 2, max: 1, fire: blackHole },
  ];
  for (const w of LIST) w.cdLeft = 0;

  // Weapon packs (js/weapons_*.js) add themselves here. A definition:
  // { id, cat, ru, en, cd?, max?, fire(x,y)? | tick(x,y,dt)? + start()? + stop()?, loop?, icon?: [12 strings], iconPal?: {char: '#hex'} }
  Wp.register = function (def) {
    if (!def || !def.id || LIST.some(w => w.id === def.id)) return;
    def.cdLeft = 0;
    if (!def.cat) def.cat = 'fun';
    if (def.icon) ICONS[def.id] = def.icon;
    if (def.iconPal) ICON_PAL_EXTRA[def.id] = def.iconPal;
    LIST.push(def);
  };
  Wp.inCat = function (cat) { return LIST.filter(w => w.cat === cat); };

  // helpers for weapon packs
  Wp.util = { add, count, origin, floorFor, shell, throwIt, boltPath, twW, molotovBurst, G };

  // ---------- input ----------
  Wp.select = function (i) {
    const prev = LIST[Wp.sel];
    if (Wp.held && prev && prev.stop) prev.stop();
    Wp.sel = clamp(i, 0, LIST.length - 1);
  };
  Wp.selectId = function (id) { const i = LIST.findIndex(w => w.id === id); if (i >= 0) Wp.select(i); };
  Wp.press = function (x, y) {
    GW.sfx.ensure();
    const w = LIST[Wp.sel];
    Wp.held = true; Wp.mx = x; Wp.my = y;
    if (w.tick) { if (w.start) w.start(x, y); return; }
    if (w.cdLeft > 0) return;
    if (w.max && count(w.id) >= w.max) return;
    try { w.fire(x, y); } catch (e) { console.error('weapon ' + w.id, e); }
    w.cdLeft = w.cd || 0;
  };
  Wp.move = function (x, y) { Wp.mx = x; Wp.my = y; };
  Wp.release = function () {
    const w = LIST[Wp.sel];
    if (Wp.held && w.stop) w.stop();
    Wp.held = false;
  };
  // placed charges and stuck nails wait quietly: they do not hold back the rebuild
  Wp.PASSIVE = new Set(['c4', 'mine', 'barrel', 'nails']);
  // e.persistent: scene objects, units and long events never block the rebuild
  Wp.busy = function () { return Wp.held || ents.some(e => !e.passive && !e.persistent && !Wp.PASSIVE.has(e.k)); };
  Wp.onRebuild = function () { for (let i = ents.length - 1; i >= 0; i--) if (ents[i].k === 'nails') ents.splice(i, 1); for (const e of ents) if (e.onRebuild) { try { e.onRebuild(); } catch (err) { console.error(err); } } };

  // ---------- force fields (black hole, tornado, or any entity with field()) ----------
  // An entity's field(o, dt, mass) pushes o.vx/o.vy and returns 0 (outside), 1 (pulled) or 2 (swallowed).
  // An entity's grab(s) returns true if a standing actor near it should be launched into the field.
  let fieldEnts = [];
  Wp.hasField = function () { return fieldEnts.length > 0; };
  function applyField(o, dt, mass, e) {
    if (e.field) return e.field(o, dt, mass) || 0;
    if (e.k === 'hole') {
      const dx = e.x - o.x, dy = e.y - o.y;
      const d2 = dx * dx + dy * dy, d = Math.sqrt(d2) + 0.001;
      if (d > e.range) return 0;
      const a = Math.min(1100, 26000 / (d2 + 60)) * mass * (e.str || 0);
      o.vx += (dx / d * a - dy / d * a * 0.55) * dt;
      o.vy += (dy / d * a + dx / d * a * 0.55) * dt - 260 * dt * mass * (e.str || 0) * (1 - d / e.range);
      o.vx *= 1 - dt * 0.8 * (e.str || 0); o.vy *= 1 - dt * 0.8 * (e.str || 0);
      if (d < Math.max(3, e.re * 0.7)) return 2;
      return 1;
    }
    if (e.k === 'tornado') {
      const fade = Math.max(0, Math.min(1, e.t / 1.2, (e.life - e.t) / 1.2));
      const k = clamp((e.base - o.y) / e.h, 0, 1);
      const ww = twW(k) + 8, dx = o.x - e.x;
      if (Math.abs(dx) < ww && o.y > e.base - e.h - 10 && o.y < e.base + 8) {
        o.vx += (-dx * 5 + Math.cos(e.ph * 1.3 + o.y * 0.2) * 160) * dt * mass * fade;
        o.vy += (-560 - o.vy * 1.4) * dt * mass * fade;
        if (o.y < e.base - e.h + 10) o.vx += (dx >= 0 ? 1 : -1) * 600 * dt * fade;
        return 1;
      }
    }
    return 0;
  }
  Wp.attract = function (o, dt, mass) {
    let r = 0;
    for (const e of fieldEnts) { const k = applyField(o, dt, mass === undefined ? 1 : mass, e); if (k === 2) return 'eaten'; r |= k; }
    return r ? 'pulled' : undefined;
  };
  Wp.attractActor = function (s, dt, mass) {
    mass = mass === undefined ? 0.6 : mass;
    const isCar = !!s.spr;
    for (const e of fieldEnts) {
      let near;
      if (e.grab) near = e.grab(s);
      else if (e.k === 'hole') near = Math.hypot(e.x - s.x, e.y - (s.y - 5)) < e.range * 0.7 * (e.str || 0);
      else if (e.k === 'tornado') near = Math.abs(s.x - e.x) < twW(0) + 8 && Math.abs(s.y - e.base) < 14 && e.t > 0.8 && e.t < e.life - 1;
      if (near && s.state !== 'fly') {
        if (isCar) { s.state = 'fly'; s.vx = 0; s.vy = -30; s.va = rnd(-3, 3); s.t = 0; }
        else GW.actors.launch(s, 0, -40, rnd(-10, 10));
      }
      if (s.state === 'fly') {
        const k = applyField(s, dt, mass, e);
        if (k === 2) { if (!isCar && e.swallowed) e.swallowed.push(s); return 'eaten'; }
      }
    }
    return undefined;
  };

  // ---------- frame ----------
  Wp.update = function (dt) {
    for (const w of LIST) if (w.cdLeft > 0) w.cdLeft -= dt;
    const w = LIST[Wp.sel];
    if (Wp.held && w.tick) { try { w.tick(Wp.mx, Wp.my, dt); } catch (e) { console.error('weapon ' + w.id, e); Wp.held = false; } }
    fieldEnts = ents.filter(e => e.k === 'hole' || e.k === 'tornado' || e.field);
    for (let i = ents.length - 1; i >= 0; i--) {
      const e = ents[i];
      let alive;
      try { alive = e.update(dt); } catch (err) { console.error('entity ' + (e.w || e.k), err); alive = false; }
      if (alive === false) ents.splice(i, 1);
    }
    const loops = { flame: false, laser: false, fizz: false, rain: false, rumble: false, wind: false };
    for (const e of ents) {
      if (e.k === 'thermite') loops.fizz = true;
      else if (e.k === 'cloud') loops.rain = true;
      else if (e.k === 'quake') loops.rumble = true;
      else if (e.k === 'tornado') { loops.wind = true; loops.rumble = true; }
      else if (e.k === 'beam') loops.laser = true;
      if (e.loop && loops[e.loop] !== undefined) loops[e.loop] = true;
    }
    if (Wp.held && w.loop && loops[w.loop] !== undefined) loops[w.loop] = true;
    for (const k in loops) GW.sfx.loop(k, loops[k], k);
  };

  Wp.draw = function (ctx, t) { for (const e of ents) if (e.draw) { try { e.draw(ctx, t); } catch (err) { e.draw = null; console.error(err); } } };
  Wp.drawE = function (ctx, t) { for (const e of ents) if (e.drawE) { try { e.drawE(ctx, t); } catch (err) { e.drawE = null; console.error(err); } } };

  // ---------- 12x12 icons ----------
  const ICON_PAL = {
    k: '#15161a', g: '#5b606a', l: '#a9b0bb', w: '#f2f2f2', y: '#ffd23f', o: '#ff8a1c', r: '#e0302a', R: '#8e1b17',
    b: '#9a6a35', n: '#5a3a1c', G: '#4caf50', D: '#2e6b2f', c: '#7fe8ff', C: '#2f86c8', p: '#b07aff', P: '#4b1a7a',
    s: '#d8dde3', e: '#8d929a', m: '#7a5a44', v: '#3e2a1e', B: '#3a5a7a',
  };
  const ICON_PAL_EXTRA = {};
  const ICONS = {
    pistol: ['', '', '...kkkkkkkk.', '..kllllllllk', '..kgggggggk.', '..kgkkkkkk..', '..kgk.k.....', '..kgkkk.....', '.kggk.......', '.kggk.......', '.kkkk.......'],
    rifle: ['', '', '......k.....', 'nbkkkkkkkkkk', 'nbbkkkkbbbb.', 'nbb.kk.kbb..', 'nb..kkk.....', '....kkk.....', '.....kk.....', '......k.....'],
    shotgun: ['', '', '', '..kkkkkkkkkk', 'nbkgggbbbbk.', 'nbbkkkbbbb..', 'nbb.k.......', 'nb..........'],
    flamer: ['........oy..', '.......oyyo.', '.......yoyy.', 'kkkkkkkkoyy.', 'kgggggggk.o.', 'kkrrkkkk....', '.krrk.......', '.krrk.......', '.krrk.......', '.kkkk.......'],
    grenade: ['....kk......', '...kllk.....', '...kgk.k....', '..kDDDk.k...', '.kDGDGDk....', '.kGDGDGk....', '.kDGDGDk....', '.kGDGDGk....', '..kDDDk.....', '...kkk......'],
    molotov: ['.....oy.....', '....oyo.....', '.....w......', '....kwk.....', '....kGk.....', '...kGGGk....', '..kGGGGGk...', '..kGoooGk...', '..kGoooGk...', '..kGGGGGk...', '...kkkkk....'],
    tnt: ['..........y.', '.........o..', '........k...', '..kkkkkkk...', '..krkrkrk...', '..krkrkrk...', '..kRkRkRk...', '..klllllk...', '..krkrkrk...', '..kRkRkRk...', '..kkkkkkk...'],
    rpg: ['', '........kk..', '.......kGGk.', 'kkkkkkkGGGGk', 'kgggggkGGGGk', 'kkkkkkkGGGGk', '..kk...kGGk.', '..kk....kk..'],
    mortar: ['.........kk.', '........kgk.', '.......kgk..', '......kgk...', '.....kgk....', '....kgk.k...', '...kgk...k..', '..kkk.....k.', '.kkkkk......'],
    air: ['', '....kk......', '....kgk.....', 'kk..kggk....', 'kgkkkgggkkk.', 'kggggggggggk', 'kkkkkgggkkk.', '....kggk....', '....kgk.....', '....kk......'],
    ball: ['.....k......', '.....l......', '.....k......', '.....l......', '....kkk.....', '...kgggk....', '..kgllggk...', '..kglgggk...', '..kgggggk...', '...kgggk....', '....kkk.....'],
    thermite: ['..y.....y...', '....kkk.....', '...kooyk..y.', '..koyywok...', '..koywyok...', '..kooyook...', '...kooook...', '....kkkk....', '.y.....y....'],
    lightning: ['......yyy...', '.....yyy....', '....yyy.....', '...yyyyyy...', '.....yyy....', '....yyy.....', '...yyy......', '..yy........', '.y..........'],
    laser: ['..CC.kk.CC..', '..CCkllkCC..', '.....kk.....', '.....cc.....', '.....wc.....', '.....cw.....', '.....cc.....', '....cwwc....', '...c.ww.c...'],
    acid: ['....eee.....', '..eelllee...', '.elllllllee.', 'ellllllllle.', '.eeeeeeeee..', '..G...G...G.', '.G...G...G..', '...G...G....', '..G...G...G.', '.G...G......'],
    meteor: ['y...........', '.yo.........', '..oo........', '...ooo......', '....onnn....', '.....nmmn...', '....nmnmmn..', '....nmmnmn..', '.....nmmn...', '......nn....'],
    tornado: ['eeeeeeeeeee.', '.lllllllll..', '..eeeeeee...', '...lllll....', '....eeee....', '.....ll.....', '....ee......', '.....l......', '....e.......'],
    quake: ['', '...k........', '..k.k..k....', '.k...kk.k...', '', 'mmmmmkmmmmmm', 'vmmmkmmmvmmm', 'vvvmmkmvvvvv', 'vvvvkkvvvvvv', 'vvvvvkvvvvvv'],
    hole: ['....pppp....', '..pPPPPPPp..', '.pPoooooPPp.', '.pPokkkooPp.', 'pPokkkkkoPPp', 'pPokkkkkoPp.', '.pPokkkoPPp.', '.pPPooooPp..', '..ppPPPPp...', '....pppp....'],
    nuke: ['...mmmmmm...', '.mmoooooomm.', 'mmoyyyyyyomm', '.mmoooooomm.', '...mmoomm...', '.....oo.....', '.....yo.....', '.....oy.....', '....ooyo....', '..mmoooomm..', 'kkkkkkkkkkkk'],
  };
  Wp.icon = function (id) {
    if (!Wp._icons) Wp._icons = {};
    if (Wp._icons[id]) return Wp._icons[id];
    const rows = ICONS[id] || [];
    const c = U.mk(12, 12);
    const top = Math.floor((12 - rows.length) / 2);
    rows.forEach((row, j) => {
      for (let i = 0; i < Math.min(12, row.length); i++) {
        const col = (ICON_PAL_EXTRA[id] && ICON_PAL_EXTRA[id][row[i]]) || ICON_PAL[row[i]];
        if (!col) continue;
        c.x.fillStyle = col;
        c.x.fillRect(i, top + j, 1, 1);
      }
    });
    Wp._icons[id] = c.c;
    return c.c;
  };
})();
