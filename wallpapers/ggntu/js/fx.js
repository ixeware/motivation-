'use strict';
// Particles, explosions, fires, lights, shockwave rings, screen shake and flashes.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util;
  const rnd = U.rnd;
  const fx = GW.fx = {};
  const parts = fx.parts = [];
  const fires = fx.fires = [];
  const lights = fx.lights = [];
  const rings = fx.rings = [];
  const MAX = 5200;
  fx.shake = 0; fx.flashA = 0; fx.flashCol = '#ffffff'; fx.afterglow = 0;

  const DEBRIS = 0, SPARK = 1, FIRE = 2, SMOKE = 3, ACID = 4, ASH = 5, GLOW = 6, FLAME = 7, LEAF = 8, DROP = 9;
  const EMISSIVE = [false, true, true, false, false, false, true, true, false, false];

  function add(p) { if (parts.length < MAX) parts.push(p); return p; }

  fx.debris = function (x, y, vx, vy, c, floorY) {
    if (parts.length >= MAX) return;
    parts.push({ t: DEBRIS, x, y, vx, vy, c, cs: U.css32(c), f: floorY, life: 8, b: 0 });
  };
  fx.spark = function (x, y, vx, vy, life, col) {
    add({ t: SPARK, x, y, vx, vy, life: life || rnd(0.2, 0.6), max: 0.6, col: col || null });
  };
  fx.fire = function (x, y, vx, vy, life, size) {
    life = life || rnd(0.3, 0.8);
    add({ t: FIRE, x, y, vx, vy, life, max: life, s: size || 1 });
  };
  const SMOKE_COL = { smoke: ['#5d5d62', '#6e6e73', '#7f7f84'], dark: ['#2e2c2b', '#3a3736', '#45413f'], dust: ['#b9ac94', '#a99c86', '#c7bba4'], steam: ['#d9e4e8', '#c6d3d8'], acid: ['#8fbf3a', '#7aa82f'], nuke: ['#6b5246', '#7d6152', '#5a463d'] };
  fx.smoke = function (x, y, kind, size, vx, vy, life) {
    const cols = SMOKE_COL[kind] || SMOKE_COL.smoke;
    life = life || rnd(1.6, 4);
    add({ t: SMOKE, x, y, vx: vx === undefined ? rnd(-4, 4) : vx, vy: vy === undefined ? rnd(-14, -6) : vy, life, max: life, s0: size || 2, s1: (size || 2) * rnd(1.8, 3), col: cols[(Math.random() * cols.length) | 0], a: kind === 'dust' ? 0.75 : kind === 'steam' ? 0.55 : 0.8 });
  };
  fx.glow = function (x, y, col, life) { add({ t: GLOW, x, y, vx: rnd(-6, 6), vy: rnd(-12, -2), life: life || rnd(0.4, 0.9), max: 0.9, col }); };
  fx.flame = function (x, y, vx, vy) { const life = rnd(0.35, 0.6); add({ t: FLAME, x, y, vx, vy, life, max: life }); };
  fx.acid = function (x, y, vx, vy, floorY) { add({ t: ACID, x, y, vx, vy, life: 4, f: floorY }); };
  fx.ash = function (x, y) { add({ t: ASH, x, y, vx: rnd(-6, 6), vy: rnd(6, 14), life: rnd(5, 9), p: rnd(0, 6), f: rnd(GW.world.L.gy + 1, GW.world.L.H - 2), col: Math.random() < 0.5 ? '#8a8580' : '#a39d96' }); };
  fx.leaf = function (x, y, burned) { add({ t: LEAF, x, y, vx: rnd(-30, 30), vy: rnd(-60, -10), life: rnd(2, 4), p: rnd(0, 6), col: burned === 'autumn' ? ['#d9822b', '#e0b03a', '#b5452a', '#c96a2a'][(Math.random() * 4) | 0] : burned ? '#3a2a1e' : (Math.random() < 0.5 ? '#4f8a3b' : '#6aa64a') }); };
  fx.drop = function (x, y, vx, vy, col) { add({ t: DROP, x, y, vx, vy, life: 0.6, col }); };

  fx.light = function (x, y, r, rgb, a, life) { lights.push({ x, y, r, rgb, a, life: life || 0.25, max: life || 0.25 }); };
  fx.ring = function (x, y, max, speed, col) { rings.push({ x, y, r: 1, max, speed, col: col || '#ffffff' }); };
  fx.addShake = function (s) { fx.shake = Math.min(14, fx.shake + s); };
  fx.flash = function (a, col) { fx.flashA = Math.max(fx.flashA, a); fx.flashCol = col || '#ffffff'; };
  fx.clearFires = function () { fires.length = 0; };

  // A fire emitter. Building fires slowly eat and scorch the wall around them.
  fx.fireAt = function (x, y, ttl, size, gen) {
    const W = GW.world;
    if (W.inWater && W.inWater(y)) return;
    if (fires.length > 90) return;
    let on = W.anySolidNear(x | 0, y | 0, 1);
    if (!on && y < W.L.gy) {
      for (let k = 0; k < 8 && !on; k++) {
        const nx = x + rnd(-3, 3), ny = y + rnd(-3, 3);
        if (W.solidAt(nx, ny)) { x = nx; y = ny; on = true; }
      }
      if (!on) return;
    }
    fires.push({ x, y, life: ttl || rnd(4, 9), on: y < W.L.gy, s: size || rnd(0.7, 1.3), e: 0, tick: rnd(0, 0.4), sm: 0, gen: gen || 0 });
  };

  fx.explode = function (x, y, r, o) {
    o = o || {};
    const W = GW.world, L = W.L;
    W.carve(x, y, r, { debris: o.debris, speed: o.speed });
    if (W.inWater && W.inWater(y)) {
      // a water column instead of a crater
      for (let i = 0; i < Math.min(120, 20 + r * 6); i++) fx.drop(x + rnd(-r, r) * 0.6, y, rnd(-40, 40) * (1 + r / 20), -rnd(60, 160 + r * 8), Math.random() < 0.5 ? '#bfe6ee' : '#7fc3cf');
      for (let i = 0; i < r; i++) fx.smoke(x + rnd(-r, r) * 0.5, y - rnd(0, 6), 'steam', rnd(2, 4), rnd(-8, 8), rnd(-20, -6), rnd(1, 2.5));
      fx.ring(x, y, r * 2, 60, '#d8f4f8');
    } else if (y >= L.gy - 4) W.crater(x, Math.max(y, L.gy + 2), r * (o.crater || 0.9));
    const n = Math.min(170, 14 + r * 7);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = rnd(0, r * 0.6), sp = rnd(15, 40 + r * 6);
      fx.fire(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * sp, Math.sin(a) * sp - 15, rnd(0.25, 0.5 + r * 0.02), r > 9 && Math.random() < 0.6 ? 2 : 1);
    }
    for (let i = 0; i < n * 0.45; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(60, 140 + r * 8);
      fx.spark(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 40, rnd(0.25, 0.8));
    }
    const ns = Math.min(46, 4 + r * 1.7);
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * Math.PI * 2, d = rnd(0, r * 0.8);
      fx.smoke(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, i % 3 === 0 ? 'smoke' : 'dark', rnd(2, 3 + r / 5), Math.cos(a) * rnd(5, 20), rnd(-26, -6), rnd(2, 4.5 + r * 0.06));
    }
    fx.light(x, y, r * 5 + 10, [255, 180, 90], Math.min(0.9, 0.4 + r * 0.02), 0.35 + r * 0.01);
    fx.ring(x, y, r * 2.4, 90 + r * 10);
    fx.addShake(o.shake === undefined ? Math.min(9, r * 0.32) : o.shake);
    if (o.sound !== false) GW.sfx.boom(x, r);
    if (GW.services) GW.services.alarm(x, r);
    if (GW.actors) {
      GW.actors.blast(x, y, r * 3.3 + 6, 110 + r * 15);
      GW.actors.scorchProps(x, y, r * 1.6);
    }
    if (o.fire !== false) {
      const k = Math.round((r / 4.5) * (o.fireMul || 1));
      for (let i = 0; i < k; i++) {
        const a = Math.random() * Math.PI * 2, d = r + rnd(0, 3);
        fx.fireAt(x + Math.cos(a) * d, y + Math.sin(a) * d, rnd(3, 8));
      }
    }
  };

  // Small bullet impact
  fx.impact = function (x, y, r) {
    const W = GW.world, L = W.L;
    if (W.anySolidNear(x | 0, y | 0, 1)) {
      W.carve(x, y, r, { debris: 5, speed: 70, scorch: 0.8, core: 0 });
      for (let i = 0; i < 4; i++) fx.spark(x, y, rnd(-90, 90), rnd(-110, 20), rnd(0.1, 0.3));
      fx.smoke(x, y, 'dust', 1.5, rnd(-6, 6), rnd(-10, -2), rnd(0.6, 1.2));
      if (Math.random() < 0.25) GW.sfx.ricochet(x);
    } else if (y >= L.gy) {
      W.decalDot(x, y, '#3b342d');
      fx.smoke(x, y, 'dust', 1.5, rnd(-6, 6), rnd(-10, -2), rnd(0.5, 1));
      for (let i = 0; i < 2; i++) fx.spark(x, y, rnd(-60, 60), rnd(-90, -20), rnd(0.1, 0.25));
    } else {
      for (let i = 0; i < 2; i++) fx.spark(x, y, rnd(-40, 40), rnd(-40, 40), rnd(0.05, 0.15));
    }
    if (GW.actors) GW.actors.blast(x, y, 5, 120, { soft: true, noPanic: true });
    if (GW.actors && GW.actors.gunfire) GW.actors.gunfire(x, y);
  };

  const FIRE_COLS = ['#7a2316', '#c2381b', '#ff7b1c', '#ffc23d', '#fff3b0'];
  function fireCol(k) { return FIRE_COLS[Math.min(4, (k * 5) | 0)]; }

  fx.update = function (dt) {
    const W = GW.world, L = W.L, gy = L.gy;
    const field = GW.weapons && GW.weapons.hasField();
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      let kill = p.life <= 0;
      if (!kill && field && p.t !== GLOW && GW.weapons.attract(p, dt, p.t === SMOKE ? 0.25 : 1) === 'eaten') kill = true;
      if (!kill) switch (p.t) {
        case DEBRIS: {
          p.vy += 380 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.x < -6 || p.x > L.W + 6 || p.y > L.H + 4) { kill = true; break; }
          if (p.vy > 0) {
            if (p.f == null) {
              const x = p.x | 0;
              if (p.y >= W.heapTop[x] - 1) { W.heapAdd(x, p.c); kill = true; }
            } else if (p.y >= p.f) {
              if (p.vy > 90 && !p.b) { p.vy *= -0.3; p.vx *= 0.5; p.b = 1; p.y = p.f - 0.2; }
              else { W.decalDot(p.x, p.f, p.c); kill = true; }
            }
          }
          break;
        }
        case SPARK:
          p.vy += 260 * dt; p.vx *= (1 - 1.5 * dt);
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.y > L.H) kill = true;
          break;
        case FIRE:
          p.vy -= 40 * dt; p.vx *= (1 - 2.2 * dt); p.vy *= (1 - 1.2 * dt);
          p.x += p.vx * dt; p.y += p.vy * dt;
          break;
        case FLAME: {
          p.vx *= (1 - 2.0 * dt); p.vy = p.vy * (1 - 2.0 * dt) - 30 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (W.solidAt(p.x, p.y)) {
            const r = Math.random();
            if (r < 0.35) W.scorchPixel(p.x, p.y, 0.86);
            else if (r < 0.39) { const c = W.removePixel(p.x, p.y); if (c) fx.debris(p.x, p.y, rnd(-20, 20), rnd(-40, 0), c, null); }
            if (Math.random() < 0.004) fx.fireAt(p.x, p.y, rnd(3, 6));
            p.vx *= 0.8; p.vy *= 0.8;
          } else if (p.y >= gy + 1 && Math.random() < 0.02) W.scorchFloor(p.x, p.y, 1.2);
          if (GW.actors && Math.random() < 0.3) GW.actors.touch(p.x, p.y, 3, 'burn');
          if (Math.random() < 0.03) fx.smoke(p.x, p.y, 'dark', 1.5, p.vx * 0.2, -12, rnd(1, 2));
          break;
        }
        case SMOKE:
          p.vx *= (1 - 0.5 * dt); p.vy *= (1 - 0.25 * dt);
          p.x += p.vx * dt; p.y += p.vy * dt;
          break;
        case ACID: {
          p.vy += 420 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (W.solidAt(p.x, p.y)) {
            const c = W.removePixel(p.x, p.y);
            if (Math.random() < 0.5) W.removePixel(p.x + (Math.random() < 0.5 ? -1 : 1), p.y);
            if (Math.random() < 0.3) W.removePixel(p.x, p.y + 1);
            for (let k = 0; k < 3; k++) W.tintPixel(p.x + rnd(-2, 2), p.y + rnd(-1, 3), '#5f8a1e', 0.3);
            if (c && Math.random() < 0.15) fx.debris(p.x, p.y, rnd(-10, 10), 0, c, null);
            if (Math.random() < 0.25) fx.smoke(p.x, p.y, 'acid', 1, rnd(-3, 3), rnd(-12, -4), rnd(0.4, 0.9));
            kill = true;
          } else if (p.y >= p.f) {
            fx.drop(p.x, p.f, rnd(-20, 20), rnd(-40, -15), '#9fd84a');
            if (Math.random() < 0.3) W.decalDot(p.x, p.f, '#6c8f2b');
            kill = true;
          }
          if (GW.actors && Math.random() < 0.1) GW.actors.touch(p.x, p.y, 5, 'acid');
          break;
        }
        case ASH:
        case LEAF:
          p.p += dt * 3;
          if (p.t === LEAF) p.vy += 60 * dt;
          p.vx = p.vx * (1 - dt) + Math.sin(p.p) * 10 * dt;
          p.x += p.vx * dt; p.y += Math.min(p.vy, 28) * dt;
          if (p.t === ASH && p.y >= p.f) { if (Math.random() < 0.4) W.decalDot(p.x, p.f, '#7b7671'); kill = true; }
          if (p.t === LEAF && p.y >= gy + 22) kill = true;
          break;
        case GLOW:
          p.x += p.vx * dt; p.y += p.vy * dt;
          break;
        case DROP:
          p.vy += 300 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
          break;
      }
      if (kill) { parts[i] = parts[parts.length - 1]; parts.pop(); }
    }

    // fires
    W.quiet = true;
    for (let i = fires.length - 1; i >= 0; i--) {
      const f = fires[i];
      f.life -= dt;
      if (f.on && !W.anySolidNear(f.x | 0, f.y | 0, 2)) f.life -= dt * 5;
      if (f.life <= 0) { fires.splice(i, 1); continue; }
      const fade = Math.min(1, f.life / 1.5);
      f.e += dt * 26 * f.s * fade;
      while (f.e >= 1) {
        f.e -= 1;
        fx.fire(f.x + rnd(-1.5, 1.5) * f.s, f.y + rnd(-1, 1), rnd(-6, 6), rnd(-28, -10), rnd(0.25, 0.6), Math.random() < 0.25 * f.s ? 2 : 1);
      }
      f.sm -= dt;
      if (f.sm <= 0) { f.sm = rnd(0.12, 0.3); fx.smoke(f.x + rnd(-1, 1), f.y - 3, 'dark', rnd(1.5, 2.5), rnd(-3, 3), rnd(-16, -8), rnd(2, 4)); }
      f.tick -= dt;
      if (f.tick <= 0 && f.on) {
        f.tick = rnd(0.3, 0.5);
        for (let k = 0; k < 3; k++) W.scorchPixel(f.x + rnd(-2.5, 2.5), f.y + rnd(-3, 1.5), 0.9);
        if (Math.random() < 0.18) {
          const x = f.x + rnd(-1.5, 1.5), y = f.y + rnd(-1.5, 1.5);
          const c = W.removePixel(x, y);
          if (c) fx.debris(x, y, rnd(-10, 10), rnd(-10, 0), c, null);
        }
        if (f.gen < 2 && fires.length < 70 && Math.random() < 0.06) {
          const nx = f.x + rnd(-6, 6), ny = f.y + rnd(-6, 3);
          if (W.solidAt(nx, ny)) fx.fireAt(nx, ny, rnd(3, 6), 0, f.gen + 1);
        }
      }
    }

    W.quiet = false;
    for (let i = lights.length - 1; i >= 0; i--) { lights[i].life -= dt; if (lights[i].life <= 0) lights.splice(i, 1); }
    for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.r += r.speed * dt; if (r.r >= r.max) rings.splice(i, 1); }
    fx.shake *= Math.exp(-dt * 7);
    if (fx.shake < 0.05) fx.shake = 0;
    fx.flashA = Math.max(0, fx.flashA - dt * 1.4);
    fx.afterglow = Math.max(0, fx.afterglow - dt / 18);
  };

  fx.draw = function (ctx, emissive) {
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (EMISSIVE[p.t] !== emissive) continue;
      const x = p.x | 0, y = p.y | 0;
      switch (p.t) {
        case DEBRIS: ctx.fillStyle = p.cs; ctx.fillRect(x, y, 1, 1); break;
        case SPARK: ctx.fillStyle = p.col || (p.life > 0.35 ? '#fff6c8' : p.life > 0.15 ? '#ffc23d' : '#ff7b1c'); ctx.fillRect(x, y, 1, 1); break;
        case FIRE: {
          const k = p.life / p.max;
          ctx.fillStyle = fireCol(k);
          const s = p.s > 1 && k > 0.3 ? 2 : 1;
          ctx.fillRect(x, y, s, s);
          break;
        }
        case FLAME: {
          const k = p.life / p.max;
          ctx.fillStyle = fireCol(Math.min(1, k * 1.2));
          ctx.fillRect(x, y, k > 0.5 ? 2 : 1, k > 0.5 ? 2 : 1);
          break;
        }
        case SMOKE: {
          const k = p.life / p.max;
          const s = Math.max(1, Math.round(p.s0 + (p.s1 - p.s0) * (1 - k)));
          ctx.globalAlpha = Math.min(1, k * 1.6) * p.a;
          ctx.fillStyle = p.col;
          const h = s >> 1;
          if (s >= 3) { ctx.fillRect(x - h + 1, y - h, s - 2, s); ctx.fillRect(x - h, y - h + 1, s, s - 2); }
          else ctx.fillRect(x - h, y - h, s, s);
          ctx.globalAlpha = 1;
          break;
        }
        case ACID: ctx.fillStyle = '#b6f05a'; ctx.fillRect(x, y, 1, 2); break;
        case DROP: ctx.fillStyle = p.col; ctx.fillRect(x, y, 1, 1); break;
        case ASH: case LEAF: ctx.fillStyle = p.col; ctx.fillRect(x, y, 1, 1); break;
        case GLOW: {
          ctx.globalAlpha = Math.min(1, p.life / p.max * 2);
          ctx.fillStyle = p.col; ctx.fillRect(x, y, 1, 1);
          if (p.life > p.max * 0.6) { ctx.globalAlpha *= 0.5; ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); }
          ctx.globalAlpha = 1;
          break;
        }
      }
    }
    if (emissive) {
      for (const r of rings) {
        const a = 1 - r.r / r.max;
        ctx.globalAlpha = a * 0.7;
        ctx.fillStyle = r.col;
        const n = Math.max(16, Math.round(r.r * 6.3));
        for (let k = 0; k < n; k++) {
          const ang = k / n * Math.PI * 2;
          ctx.fillRect(Math.round(r.x + Math.cos(ang) * r.r), Math.round(r.y + Math.sin(ang) * r.r * 0.55), 1, 1);
        }
      }
      ctx.globalAlpha = 1;
    }
  };

  fx.drawLights = function (ctx, dark, t) {
    ctx.globalCompositeOperation = 'lighter';
    const k = 0.35 + dark * 0.8;
    for (const l of lights) {
      const a = l.a * (l.life / l.max) * k;
      const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      g.addColorStop(0, 'rgba(' + l.rgb[0] + ',' + l.rgb[1] + ',' + l.rgb[2] + ',' + a.toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + l.rgb[0] + ',' + l.rgb[1] + ',' + l.rgb[2] + ',0)');
      ctx.fillStyle = g;
      ctx.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }
    const fk = 0.12 + dark * 0.4;
    for (let i = 0; i < fires.length; i += (fires.length > 40 ? 2 : 1)) {
      const f = fires[i];
      const r = 12 * f.s;
      const a = fk * (0.8 + 0.2 * Math.sin(t * 17 + i)) * Math.min(1, f.life / 1.5);
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      g.addColorStop(0, 'rgba(255,150,60,' + a.toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,150,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(f.x - r, f.y - r, r * 2, r * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  };
})();
