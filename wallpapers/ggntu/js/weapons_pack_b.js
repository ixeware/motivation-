'use strict';
// Weapon pack B: 25 weapons (nature, sci-fi, fun, anime tributes). Registers with GW.weapons.register(...);
// see weapons.js for the entity API. Nobody gets hurt: people are only knocked around, frozen, painted or abducted
// (and always brought back).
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
  const add = U.add;
  const ts = () => { const t = GW.timeScale; return t === undefined ? 1 : Math.max(0, t); };
  const pan = x => (SFX().panOf ? SFX().panOf(x) : 0);
  const noise = o => { if (SFX().noise) SFX().noise(o); };
  const tone = o => { if (SFX().tone) SFX().tone(o); };
  const lastSnd = {};
  function ok(key, ms) { const n = performance.now(); if (n - (lastSnd[key] || 0) < ms) return false; lastSnd[key] = n; return true; }
  const alive = e => Wp.ents.indexOf(e) >= 0;
  const pick = a => a[(Math.random() * a.length) | 0];
  const ease = k => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
  const post = () => GW.post || (GW.post = { gray: 0, invert: 0, tint: null, tintA: 0 });
  const busyFree = s => s.state !== 'inhole' && s.state !== 'enter' && s.state !== 'ufo';

  function pixelAt(x, y) {
    const L = LL(); x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= L.W || y >= L.H) return 0;
    const w = W();
    if (w.pixel) return w.pixel(x, y) >>> 0;
    return w.solidAt(x, y) ? 1 : 0;
  }
  function eachSolid(cx, cy, r, fn) {
    const L = LL(), w = W();
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(L.W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(L.H - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d2 = dx * dx + dy * dy;
      if (d2 <= r2 && w.solidAt(x, y)) fn(x, y, Math.sqrt(d2));
    }
  }
  // pixel line with the current fillStyle
  function pline(ctx, x0, y0, x1, y1, s) {
    s = s || 1; const o = (s - 1) >> 1;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n) - o, Math.round(y0 + (y1 - y0) * i / n) - o, s, s);
  }
  function ell(ctx, x, y, rx, ry, col) { if (rx >= 0.6 && ry >= 0.6) W().pxEllipse(ctx, x, y, rx, ry, col); }
  function dotRing(ctx, x, y, r, ry, n, rot, every) {
    for (let i = 0; i < n; i++) {
      if (every && i % every) continue;
      const a = i / n * TAU + rot;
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
  // A short helper entity that keeps an extra sound loop running while its owner lives.
  function loopBuddy(owner, kind) { add({ k: 'pbLoop', w: 'pb_loop', loop: kind, update() { return alive(owner); } }); }

  // Entities that change global state (time scale, post grading, borrowed actors) register a cleanup.
  // If such an entity disappears early (error, resize, scene change) the guard still restores everything.
  const guarded = new Set();
  function guard(e) { guarded.add(e); return e; }
  function finish(e) {
    if (e.cleanup && !e.cleaned) { e.cleaned = true; try { e.cleanup(); } catch (err) { console.error(err); } }
    guarded.delete(e);
  }
  setInterval(() => { for (const e of guarded) if (!alive(e)) finish(e); }, 200);

  // ---------- shared flying pieces (piano keys, wood, ice, knives...) ----------
  let pcs = null;
  function piece(x, y, vx, vy, w, h, col, o) {
    if (!pcs || !alive(pcs)) pcs = add({ k: 'pbPieces', w: 'pb_fx', list: [], update: piecesUpdate, draw: piecesDraw, drawE: piecesDrawE });
    if (pcs.list.length >= 360) return null;
    o = o || {};
    const p = {
      x, y, vx, vy, w, h, col, col2: o.col2 || null, ang: o.ang !== undefined ? o.ang : rnd(0, TAU), va: o.va !== undefined ? o.va : rnd(-14, 14),
      life: o.life || rnd(2.2, 3.6), f: o.f || U.floorFor(y), b: 0, g: o.g === undefined ? 1 : o.g, glow: !!o.glow, rest: false,
    };
    pcs.list.push(p);
    return p;
  }
  function piecesUpdate(dt) {
    const wdt = dt * ts(), list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= wdt;
      if (p.life <= 0) { list[i] = list[list.length - 1]; list.pop(); continue; }
      if (p.rest) continue;
      p.vy += G * p.g * wdt; p.x += p.vx * wdt; p.y += p.vy * wdt; p.ang += p.va * wdt;
      if (p.y >= p.f && p.vy > 0) {
        p.y = p.f;
        if (p.vy > 70 && p.b < 2) { p.vy *= -0.35; p.vx *= 0.55; p.va *= 0.5; p.b++; }
        else { p.rest = true; p.ang = Math.round(p.ang / (Math.PI / 2)) * (Math.PI / 2); p.life = Math.min(p.life, 1.6); }
      }
    }
    return list.length > 0;
  }
  function drawPiece(ctx, p) {
    ctx.globalAlpha = p.life < 0.5 ? Math.max(0, p.life / 0.5) : 1;
    const c = Math.cos(p.ang), s = Math.sin(p.ang);
    for (let i = 0; i < p.w; i++) {
      ctx.fillStyle = p.col2 && i >= p.w - 2 ? p.col2 : p.col;
      for (let j = 0; j < p.h; j++) {
        const lx = i - (p.w - 1) / 2, ly = j - (p.h - 1) / 2;
        ctx.fillRect(Math.round(p.x + lx * c - ly * s), Math.round(p.y + lx * s + ly * c), 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }
  function piecesDraw(ctx) { for (const p of this.list) if (!p.glow) drawPiece(ctx, p); }
  function piecesDrawE(ctx) { for (const p of this.list) if (p.glow) drawPiece(ctx, p); }

  // =====================================================================
  // СТИХИИ
  // =====================================================================

  // ---------- 1. meteor shower ----------
  function meteorShower(x, y) {
    SFX().whistle(x, 1.4);
    add({
      k: 'meteors', w: 'meteors', x, y, t: 0, n: 0, update(dt) {
        this.t += dt * ts();
        while (this.n < 15 && this.t >= this.n * 0.2) { this.n++; miniMeteor(this.x + rnd(-48, 48), this.y + rnd(-24, 24)); }
        return this.n < 15;
      },
    });
  }
  const MTR_COLS = ['#fff6d0', '#ffd23f', '#ff9a2a', '#ff6a1c', '#d8401c', '#9a2a18'];
  function miniMeteor(tx, ty) {
    const L = LL();
    if (ty >= L.gy) ty = clamp(ty, L.gy + 1, L.H - 3);
    ty = Math.max(ty, 8);
    const ang = rnd(0.9, 1.15);
    const ux = -Math.cos(ang), uy = Math.sin(ang);
    const back = (ty + 24) / uy;
    if (ok('mwhistle', 140)) SFX().whistle(tx, 0.45);
    add({
      k: 'mmeteor', w: 'meteors_m', x: tx - ux * back, y: ty - uy * back, ux, uy, sp: rnd(250, 320), tx, ty, floor: ty >= L.gy ? ty : U.floorFor(ty),
      r: rnd(3.8, 5.6), past: false, hist: [], update(dt) {
        const e = this, wdt = dt * ts();
        if (wdt <= 0) return true;
        const step = e.sp * wdt, n = Math.max(1, Math.ceil(step));
        for (let i = 0; i < n; i++) {
          e.x += e.ux * step / n; e.y += e.uy * step / n;
          if (!e.past && e.y >= e.ty) {
            e.past = true;
            if (W().solidAt(e.x, e.y) || e.ty >= LL().gy) return meteorHit(e);
          }
          if (e.past && (W().solidAt(e.x, e.y) || W().heapAt(e.x, e.y) || e.y >= e.floor)) return meteorHit(e);
        }
        e.hist.unshift([e.x, e.y]);
        if (e.hist.length > 6) e.hist.pop();
        for (let i = 0; i < 2; i++) FX().fire(e.x - e.ux * rnd(1, 5) + rnd(-1, 1), e.y - e.uy * rnd(1, 5), -e.ux * 40 + rnd(-12, 12), -e.uy * 40 + rnd(-12, 12), rnd(0.12, 0.3), 1);
        if (Math.random() < 0.4) FX().smoke(e.x - e.ux * 6, e.y - e.uy * 6, 'dark', 1.8, rnd(-3, 3), rnd(-6, 2), rnd(0.8, 1.6));
        FX().light(e.x, e.y, 22, [255, 170, 90], 0.45, 0.04);
        return e.y < LL().H + 10;
      },
      drawE(ctx) {
        const e = this, h = e.hist;
        for (let i = h.length - 1; i > 0; i--) {
          ctx.globalAlpha = 1 - i / (h.length + 1);
          ctx.fillStyle = MTR_COLS[Math.min(MTR_COLS.length - 1, i)];
          pline(ctx, h[i][0], h[i][1], h[i - 1][0], h[i - 1][1], i < 3 ? 2 : 1);
        }
        ctx.globalAlpha = 1;
        const x = Math.round(e.x), y = Math.round(e.y);
        ctx.fillStyle = '#6a4a34'; ctx.fillRect(x - 1, y - 1, 3, 3);
        ctx.fillStyle = '#ffe9a0'; ctx.fillRect(x - 1, y - 1, 2, 1); ctx.fillRect(x + 1, y - 1, 1, 2);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y - 1, 1, 1);
      },
    });
  }
  function meteorHit(e) {
    FX().explode(e.x, e.y, e.r, { fireMul: 0.5, shake: 1.5, debris: Math.round(30 + e.r * 12), crater: 0.8 });
    return false;
  }

  // ---------- 2. volcano ----------
  function volcano(x, y) {
    const L = LL();
    x = clamp(Math.round(x), 26, L.playW - 26);
    const by = y >= L.gy ? clamp(Math.round(y), L.gy + 3, L.gy + 16) : L.gy + 4;
    noise({ type: 'lowpass', f0: 220, f1: 50, dur: 2.2, gain: 0.45, a: 0.4, pan: pan(x) });
    SFX().crumble(x, 1200);
    AC().blast(x, by, 34, 90, { soft: true });
    const cracks = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + rnd(-0.25, 0.25);
      const pts = []; let cx = x, cy = by; const len = rnd(16, 34);
      for (let k = 0; k < len; k += 2) {
        pts.push([Math.round(cx), Math.round(Math.max(L.gy, cy))]);
        cx += Math.cos(a) * 2 + rnd(-0.8, 0.8); cy += Math.sin(a) * 0.5 + rnd(-0.3, 0.3);
      }
      cracks.push(pts);
    }
    add({ k: 'volcano', w: 'volcano', x, by, t: 0, h: 0, H: 26, cracks, blobs: [], spots: [], pools: [], loop: 'rumble', boomT: 0.3, acc: 0, update: volcanoUpdate, draw: volcanoDraw, drawE: volcanoDrawE });
  }
  function coneHW(e, j, h) { const k = j / h; return 2 + k * h * 1.25 + (k > 0.8 ? (k - 0.8) * 22 : 0); }
  function volcanoUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const t = e.t;
    if (t > 0.7 && t < 9.6) e.h = Math.min(e.H, e.h + wdt * e.H / 1.2);
    else if (t >= 9.6) e.h = Math.max(0, e.h - wdt * e.H / 1.8);
    const topY = e.by - e.h;
    if (t < 10.5) FX().shake = Math.max(FX().shake, t < 1.9 ? 1.6 : 0.9);
    if (t < 1.9 && Math.random() < 0.6) FX().smoke(e.x + rnd(-22, 22), e.by + rnd(-2, 2), 'dust', rnd(2, 3), rnd(-10, 10), rnd(-14, -4));
    const erupting = t > 1.9 && t < 9.0;
    if (erupting) {
      e.acc += wdt * 32;
      while (e.acc >= 1) {
        e.acc -= 1;
        if (e.blobs.length < 140) e.blobs.push({ x: e.x + rnd(-2, 2), y: topY - 1, vx: rnd(-105, 105), vy: rnd(-290, -150), s: Math.random() < 0.4 ? 2 : 1, wall: Math.random() < 0.55, f: clamp(e.by + rnd(-6, 14), L.gy + 1, L.H - 4) });
      }
      for (let i = 0; i < 2; i++) FX().smoke(e.x + rnd(-3, 3), topY - 3, 'dark', rnd(3, 5), rnd(-10, 10), rnd(-45, -22), rnd(3, 5.5));
      if (Math.random() < 0.7) FX().fire(e.x + rnd(-2, 2), topY, rnd(-25, 25), rnd(-110, -40), rnd(0.3, 0.6), 2);
      if (Math.random() < wdt * 16) FX().ash(e.x + rnd(-90, 90), topY - rnd(20, 80));
      FX().light(e.x, topY, 70, [255, 120, 40], 0.75, 0.06);
      e.boomT -= wdt;
      if (e.boomT <= 0) {
        e.boomT = rnd(0.5, 1.1);
        SFX().boom(e.x, 9); FX().addShake(1.4);
        for (let i = 0; i < 16; i++) FX().fire(e.x + rnd(-3, 3), topY, rnd(-60, 60), rnd(-160, -60), rnd(0.3, 0.7), 2);
      }
    }
    // lava blobs
    for (let i = e.blobs.length - 1; i >= 0; i--) {
      const b = e.blobs[i];
      b.vy += G * wdt;
      const nx = b.x + b.vx * wdt, ny = b.y + b.vy * wdt;
      let gone = false;
      if (b.wall && b.vy > 0 && ny < L.gy) {
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(nx - b.x), Math.abs(ny - b.y))));
        for (let k = 1; k <= n && !gone; k++) {
          const qx = b.x + (nx - b.x) * k / n, qy = b.y + (ny - b.y) * k / n;
          if (W().solidAt(qx, qy)) { stickLava(e, qx, qy); gone = true; }
        }
      }
      b.x = nx; b.y = ny;
      if (!gone && b.y >= b.f && b.vy > 0) { lavaPool(e, b.x, b.f); gone = true; }
      if (!gone && (b.x < -10 || b.x > L.W + 10)) gone = true;
      if (gone) { e.blobs[i] = e.blobs[e.blobs.length - 1]; e.blobs.pop(); }
    }
    // stuck lava: glows, burns, slowly melts and creeps down
    for (let i = e.spots.length - 1; i >= 0; i--) {
      const s = e.spots[i];
      s.t += wdt; s.mt -= wdt;
      if (s.mt <= 0) {
        s.mt = rnd(0.12, 0.3);
        const mx = s.x + rnd(-1.2, 1.2), my = s.y + rnd(0, 1.8);
        if (W().solidAt(mx, my) && Math.random() < 0.6) W().removePixel(mx, my);
        W().scorchPixel(s.x + rnd(-2, 2), s.y + rnd(-1, 3), 0.84);
        s.y += rnd(0.2, 0.7);
        if (!W().anySolidNear(s.x | 0, (s.y | 0) + 1, 1) && s.y < L.gy - 1) {
          // lost its grip: drips down again
          e.blobs.push({ x: s.x, y: s.y, vx: 0, vy: 10, s: 1, wall: true, f: clamp(L.gy + rnd(1, 10), L.gy + 1, L.H - 4) });
          e.spots[i] = e.spots[e.spots.length - 1]; e.spots.pop();
          continue;
        }
        if (Math.random() < 0.05) FX().fireAt(s.x, s.y, rnd(2, 4), 0.7);
      }
      if (Math.random() < wdt * 3) FX().fire(s.x, s.y - 1, rnd(-6, 6), rnd(-30, -10), rnd(0.2, 0.4), 1);
      if (Math.random() < wdt * 1.5) FX().smoke(s.x, s.y - 2, 'smoke', 1.5, rnd(-3, 3), rnd(-14, -6), rnd(1, 2));
      if (s.t >= s.life) {
        for (let k = 0; k < 4; k++) W().scorchPixel(s.x + rnd(-1.5, 1.5), s.y + rnd(-1.5, 1.5), 0.6);
        e.spots[i] = e.spots[e.spots.length - 1]; e.spots.pop();
      }
    }
    // pools on the floor
    for (let i = e.pools.length - 1; i >= 0; i--) {
      const p = e.pools[i];
      p.life -= wdt;
      p.bt -= wdt;
      if (p.bt <= 0) { p.bt = 0.3; AC().touch(p.x, p.y, p.r + 2, 'burn'); }
      if (Math.random() < wdt * p.r * 0.6) FX().fire(p.x + rnd(-p.r, p.r), p.y, rnd(-4, 4), rnd(-25, -8), rnd(0.2, 0.4), 1);
      if (Math.random() < wdt * 1.2) FX().smoke(p.x + rnd(-p.r, p.r), p.y - 1, 'dark', 2, rnd(-3, 3), rnd(-14, -6), rnd(1.2, 2.4));
      if (p.life <= 0) {
        const rx = p.r * 1.1, ry = Math.max(1, p.r * 0.35);
        for (let yy = -Math.ceil(ry); yy <= Math.ceil(ry); yy++) for (let xx = -Math.ceil(rx); xx <= Math.ceil(rx); xx++) {
          if ((xx * xx) / (rx * rx) + (yy * yy) / (ry * ry) <= 1) W().decalDot(p.x + xx, p.y + yy, GU.hash2(p.x + xx, p.y + yy) < 0.2 ? '#4a2a1a' : '#2a1d17');
        }
        e.pools[i] = e.pools[e.pools.length - 1]; e.pools.pop();
      }
    }
    return t < 11.5 || e.spots.length > 0 || e.pools.length > 0 || e.blobs.length > 0;
  }
  function stickLava(e, x, y) {
    if (e.spots.length >= 70) { W().scorchPixel(x, y, 0.7); return; }
    e.spots.push({ x, y, t: 0, life: rnd(3, 5.5), mt: rnd(0.05, 0.2) });
    W().scorchPixel(x, y, 0.7);
    if (ok('lavahiss', 90)) noise({ type: 'highpass', f0: 3200, dur: 0.12, gain: 0.07, pan: pan(x) });
    if (Math.random() < 0.08) FX().fireAt(x, y, rnd(2, 4), 0.8);
  }
  function lavaPool(e, x, y) {
    AC().touch(x, y, 3, 'burn');
    for (const p of e.pools) if (Math.abs(p.x - x) < p.r + 3 && Math.abs(p.y - y) < 3) { p.r = Math.min(10, p.r + 0.35); p.life = Math.max(p.life, rnd(4, 7)); return; }
    if (e.pools.length < 16) e.pools.push({ x, y, r: rnd(1.8, 3.2), life: rnd(5, 8), max: 8, bt: 0 });
    if (ok('lavaplop', 70)) noise({ type: 'lowpass', f0: 500, f1: 150, dur: 0.1, gain: 0.12, pan: pan(x) });
  }
  function volcanoDraw(ctx) {
    const e = this;
    // floor cracks
    const ca = e.t > 10 ? Math.max(0, 1 - (e.t - 10) / 1.5) : Math.min(1, e.t * 3);
    if (ca > 0) {
      ctx.globalAlpha = ca; ctx.fillStyle = '#251c16';
      for (const pts of e.cracks) {
        const n = Math.min(pts.length, Math.ceil(e.t * 30));
        for (let i = 0; i < n; i++) ctx.fillRect(pts[i][0], pts[i][1], 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    // cone
    const h = Math.round(e.h);
    if (h >= 1) {
      for (let j = 0; j <= h; j++) {
        const y = e.by - h + j, hw = Math.round(coneHW(e, j, h));
        ctx.fillStyle = '#4a3a31'; ctx.fillRect(e.x - hw, y, hw * 2 + 1, 1);
        const lw = Math.max(1, Math.round(hw * 0.55));
        ctx.fillStyle = '#625040'; ctx.fillRect(e.x - hw, y, lw, 1);
        const sw = Math.max(1, Math.round(hw * 0.45));
        ctx.fillStyle = '#33281f'; ctx.fillRect(e.x + hw - sw + 1, y, sw, 1);
        for (let i = -hw; i <= hw; i += 2) {
          const q = GU.hash2(e.x + i, j);
          if (q < 0.12) { ctx.fillStyle = '#2a211b'; ctx.fillRect(e.x + i, y, 1, 1); } else if (q > 0.93) { ctx.fillStyle = '#7a6656'; ctx.fillRect(e.x + i, y, 1, 1); }
        }
      }
      ctx.fillStyle = '#2a201a'; ctx.fillRect(e.x - 2, e.by - h, 5, 1);
    }
    // cooled crust of lava
    for (const s of e.spots) if (s.t > s.life * 0.6) { ctx.fillStyle = '#2a1d17'; ctx.fillRect(Math.round(s.x) - 1, Math.round(s.y), 2, 1); }
    for (const p of e.pools) if (p.life < 2) ell(ctx, p.x, p.y, p.r * 1.1, Math.max(1, p.r * 0.35), '#3a2a22');
  }
  function volcanoDrawE(ctx, t) {
    const e = this, h = Math.round(e.h);
    const hot = e.t > 0.25 && e.t < 10.2;
    if (hot) {
      ctx.fillStyle = (t * 9 | 0) % 2 ? '#ff7b1c' : '#ffb347';
      for (const pts of e.cracks) {
        const n = Math.min(pts.length, Math.ceil(e.t * 30));
        for (let i = 1; i < n; i += 3) ctx.fillRect(pts[i][0], pts[i][1], 1, 1);
      }
    }
    if (h >= 2 && e.t > 1.6 && e.t < 10.2) {
      // lava streaks down the cone and the glowing crater
      for (let s = 0; s < 4; s++) {
        const u = [-0.55, -0.15, 0.25, 0.6][s], len = Math.min(h, Math.round(h * (0.45 + 0.13 * s) * Math.min(1, (e.t - 1.6) * 0.7)));
        for (let j = 0; j < len; j++) {
          const hw = coneHW(e, j, h);
          ctx.fillStyle = j < 3 || (j + (t * 12 | 0)) % 5 === 0 ? '#ffd23f' : '#ff7b1c';
          ctx.fillRect(Math.round(e.x + u * hw + Math.sin(j * 0.8 + s) * 0.6), e.by - h + j, 1, 1);
        }
      }
      ctx.fillStyle = '#ffd23f'; ctx.fillRect(e.x - 2, e.by - h, 5, 1);
      ctx.fillStyle = '#fff3b0'; ctx.fillRect(e.x - 1, e.by - h, 3, 1);
    }
    for (const b of e.blobs) {
      ctx.fillStyle = b.vy < 0 ? '#ffd23f' : '#ff8a1c';
      ctx.fillRect(Math.round(b.x), Math.round(b.y), b.s, b.s);
      if (b.s > 1) { ctx.fillStyle = '#fff3b0'; ctx.fillRect(Math.round(b.x), Math.round(b.y), 1, 1); }
    }
    for (const s of e.spots) {
      const k = 1 - s.t / s.life;
      ctx.fillStyle = k > 0.6 ? '#ffc23d' : k > 0.35 ? '#ff7b1c' : '#c2381b';
      ctx.fillRect(Math.round(s.x) - 1, Math.round(s.y), 2, 1);
      if (k > 0.5) ctx.fillRect(Math.round(s.x), Math.round(s.y) + 1, 1, 1);
    }
    for (const p of e.pools) {
      const k = Math.min(1, p.life / 2.5);
      if (k <= 0.05) continue;
      ctx.globalAlpha = k;
      ell(ctx, p.x, p.y, p.r * 1.1, Math.max(1, p.r * 0.35), '#e0501c');
      ell(ctx, p.x, p.y, p.r * 0.7, Math.max(0.7, p.r * 0.22), (t * 6 + p.x) % 2 < 1 ? '#ffb347' : '#ffc23d');
      ctx.globalAlpha = 1;
    }
  }

  // ---------- 3. flood ----------
  const FL_RUSH = 3.4, FL_HOLD = 1.3, FL_RECEDE = 2.6;
  function flood() {
    const L = LL();
    noise({ type: 'lowpass', f0: 900, f1: 250, dur: 4.4, gain: 0.6, a: 0.5 });
    noise({ type: 'highpass', f0: 2500, dur: 3.6, gain: 0.12, a: 0.6 });
    const e = add({
      k: 'flood', w: 'flood', t: 0, front: -24, crest: 52, base: 23, loop: 'rain', hi: new Float32Array(L.W).fill(1e9),
      floated: new Set(), wet: null, puddles: [], update: floodUpdate, draw: floodDraw,
    });
    e.cleanup = () => floodRestore(e);
    guard(e);
  }
  function floodLevel(e, x) {
    if (x > e.front) return -99;
    const d = e.front - x;
    let h = e.base + (e.crest - e.base) * Math.exp(-d / 55);
    if (d < 7) h -= (7 - d) * (7 - d) * 0.25;
    return h;
  }
  function floodSurf(e, x) { return LL().gy + 16 - floodLevel(e, x) + Math.sin(x * 0.35 + e.t * 7) * 0.8; }
  function floodRestore(e) {
    const L = LL();
    for (const c of e.floated) {
      if (c.state === 'drive') c.y = c.lane === 0 ? L.carLaneFar : L.carLaneNear;
      c.pbFloat = false;
    }
    e.floated.clear();
  }
  function floodUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const t = e.t, spd = (L.playW + 90) / FL_RUSH;
    const recStart = FL_RUSH + FL_HOLD, recEnd = recStart + FL_RECEDE;
    if (t < FL_RUSH) { e.front = -24 + spd * t; e.crest = 52 - t * 2.5; }
    else { e.front = L.W + 70; e.crest = lerp(e.crest, e.base, 1 - Math.exp(-wdt * 2)); }
    if (t >= recStart) { const rk = Math.min(1, (t - recStart) / FL_RECEDE); e.base = lerp(23, -16, rk); e.crest = Math.min(e.crest, e.base); }
    const wet = t < recEnd;
    if (wet) {
      for (let x = 0; x < L.W && x <= e.front; x++) { if (floodLevel(e, x) > 0) { const s = floodSurf(e, x); if (s < e.hi[x]) e.hi[x] = s; } }
    }
    // the wave front: erodes the base, sprays foam
    if (t < FL_RUSH) {
      const fx = e.front;
      if (fx > L.b.bx0 - 10 && fx < L.b.bx1 + 10) {
        // the wall of water knocks chunks out of the lower floors (not a pixel sandblast)
        if (Math.random() < 0.4) {
          const xx = fx - rnd(0, 10), sy = floodSurf(e, xx);
          const yy = L.gy - Math.pow(Math.random(), 1.6) * Math.max(2, L.gy - sy);
          W().carve(xx, yy, rnd(1.3, 2.6), { debris: 5, speed: 40, vx: 110, vy: -20, scorch: 0, core: 3 });
        }
        if (Math.random() < wdt * 5) W().carve(fx - rnd(0, 6), L.gy - rnd(2, 14), rnd(2.6, 3.6), { debris: 12, speed: 40, vx: 110, scorch: 0 });
        W().carveHeap(fx - 2, L.gy - 2, 5);
      }
      const fs = floodSurf(e, fx - 4);
      for (let i = 0; i < 3; i++) FX().drop(fx + rnd(-4, 2), fs - rnd(0, 3), rnd(40, 140), rnd(-140, -40), Math.random() < 0.5 ? '#e8f6ff' : '#9fd0ff');
      if (Math.random() < 0.5) FX().smoke(fx - 3, fs - 2, 'steam', rnd(2, 3), rnd(30, 70), rnd(-30, -10), rnd(0.5, 1));
      FX().shake = Math.max(FX().shake, 1.3);
      if (ok('fsplash', 260)) noise({ type: 'bandpass', f0: rnd(500, 900), f1: 200, q: 0.7, dur: 0.4, gain: 0.25, pan: pan(fx) });
    } else if (wet && Math.random() < wdt * 3) {
      const xx = rnd(L.b.bx0, L.b.bx1), yy = rnd(floodSurf(e, xx), L.gy);
      if (W().solidAt(xx, yy)) W().removePixel(xx, yy);
    }
    if (wet) {
      // water puts out fires
      const fires = FX().fires || [];
      for (const f of fires) if (f.x <= e.front && f.y > floodSurf(e, f.x) && f.life > 0.3) { f.life = 0.3; FX().smoke(f.x, f.y - 2, 'steam', 2, rnd(-3, 3), rnd(-16, -6), rnd(0.8, 1.4)); }
      // people float and tumble (cartoon), cars bob on the surface
      for (const s of AC().students) {
        if (!busyFree(s) || s.x > e.front + 1) continue;
        const sy = floodSurf(e, s.x);
        if (sy >= s.ly - 1) continue;
        if (s.state !== 'fly') { AC().launch(s, e.front - s.x < 12 ? rnd(70, 120) : rnd(10, 40), -rnd(50, 110), rnd(-5, 5)); continue; }
        const depth = s.y - (sy + 1);
        if (depth > -3) { s.vy -= (420 + clamp(depth, -3, 12) * 60) * wdt; s.vy *= 1 - Math.min(1, 3.5 * wdt); }
        const cur = (e.front - s.x < 14 && t < FL_RUSH) ? spd * 0.6 : 16;
        s.vx += (cur - s.vx) * Math.min(1, 2.5 * wdt);
        s.va = lerp(s.va, s.va >= 0 ? 2.5 : -2.5, Math.min(1, wdt));
      }
      for (const c of AC().cars) {
        const laneY = c.lane === 0 ? L.carLaneFar : L.carLaneNear;
        if (c.pbFloat) {
          const sy = floodSurf(e, c.x);
          if (sy >= laneY - 1 || c.state !== 'drive') { if (c.state === 'drive') c.y = laneY; c.pbFloat = false; e.floated.delete(c); continue; }
          c.cur = 0;
          c.y = lerp(c.y, sy + 2 + Math.sin(e.t * 3 + c.x) * 0.8, Math.min(1, wdt * 4));
          c.x += 14 * wdt;
        } else if (c.state === 'drive' && c.x <= e.front && floodSurf(e, c.x) < laneY - 2) { c.pbFloat = true; e.floated.add(c); }
      }
    }
    if (t >= recStart && !e.wet) {
      // wet stain on the facade and puddles that dry out
      const wc = GU.mk(L.W, L.H), img = wc.x.createImageData(L.W, L.H), buf = new Uint32Array(img.data.buffer);
      const col = GU.rgba32(16, 28, 46, 110);
      for (let x = Math.max(0, L.b.bx0 - 4); x <= Math.min(L.W - 1, L.b.bx1 + 4); x++) {
        const hy = Math.max(0, Math.floor(e.hi[x]));
        for (let y = hy; y < L.gy; y++) if (W().solidAt(x, y)) buf[y * L.W + x] = col;
      }
      wc.x.putImageData(img, 0, 0);
      e.wet = wc;
      for (let i = 0; i < 11; i++) {
        const road = Math.random() < 0.35;
        e.puddles.push({ x: rnd(10, L.playW - 10), y: road ? rnd(L.gy + 29, L.gy + 44) : rnd(L.gy + 2, L.gy + 18), rx: rnd(4, 12), ry: rnd(1, 2.2) });
      }
    }
    if (t >= recEnd && e.floated.size) floodRestore(e);
    if (t > recEnd + 9) { finish(e); return false; }
    return true;
  }
  function floodDraw(ctx) {
    const e = this, L = LL();
    const recStart = FL_RUSH + FL_HOLD, recEnd = recStart + FL_RECEDE;
    if (e.wet) {
      const a = Math.max(0, 1 - (e.t - recStart) / (FL_RECEDE + 8));
      if (a > 0) { ctx.globalAlpha = a; ctx.drawImage(e.wet.c, 0, 0); }
      for (const p of e.puddles) {
        const surf = floodSurf(e, p.x);
        const pa = e.t < recEnd ? (surf > p.y ? 1 : 0) : Math.max(0, 1 - (e.t - recEnd) / 9);
        if (pa <= 0) continue;
        ctx.globalAlpha = 0.55 * pa; ell(ctx, p.x, p.y, p.rx, p.ry, '#4f7fa8');
        ctx.globalAlpha = 0.7 * pa; ctx.fillStyle = '#bfe2ff'; ctx.fillRect(Math.round(p.x - p.rx * 0.4), Math.round(p.y - p.ry * 0.3), Math.max(1, Math.round(p.rx * 0.4)), 1);
      }
      ctx.globalAlpha = 1;
    }
    if (e.t >= recEnd) return;
    const fade = e.t > recStart ? 1 - 0.6 * Math.min(1, (e.t - recStart) / FL_RECEDE) : 1;
    const xe = Math.min(L.W - 1, Math.floor(e.front));
    const tk = (e.t * 20) | 0;
    for (let x = 0; x <= xe; x++) {
      if (floodLevel(e, x) <= 0) continue;
      const sy = Math.round(floodSurf(e, x));
      if (sy >= L.H) continue;
      ctx.globalAlpha = 0.5 * fade; ctx.fillStyle = '#2a6aa8'; ctx.fillRect(x, sy, 1, L.H - sy);
      ctx.globalAlpha = 0.3 * fade; ctx.fillStyle = '#163f6e'; ctx.fillRect(x, sy + 7, 1, Math.max(0, L.H - sy - 7));
      ctx.globalAlpha = 0.5 * fade; ctx.fillStyle = '#7fc0f0'; ctx.fillRect(x, sy + 3 + ((x * 7 + tk) % 13), 1, 1);
      ctx.globalAlpha = 0.9 * fade; ctx.fillStyle = (x + tk) % 9 === 0 ? '#ffffff' : '#9fd8ff'; ctx.fillRect(x, sy, 1, 1);
      const d = e.front - x;
      if (d < 18 && e.t < FL_RUSH) {
        ctx.globalAlpha = 0.95; ctx.fillStyle = '#f4fbff';
        ctx.fillRect(x, sy, 1, Math.round((18 - d) / 4) + 1);
        if (GU.hash2(x, tk) < 0.35) ctx.fillRect(x, sy - 1 - ((GU.hash2(tk, x) * 3) | 0), 1, 1);
        if (d < 2) { ctx.fillStyle = '#dff2ff'; ctx.fillRect(x, sy, 1, Math.min(L.H - sy, 26)); }
      }
    }
    if (e.t < FL_RUSH) {
      // curl of the breaking crest
      const fx = Math.round(e.front), sy = Math.round(floodSurf(e, fx - 6));
      ctx.globalAlpha = 0.95; ctx.fillStyle = '#ffffff';
      ctx.fillRect(fx - 6, sy - 2, 6, 2); ctx.fillRect(fx - 1, sy - 1, 3, 2); ctx.fillRect(fx + 1, sy + 1, 2, 3);
      ctx.fillStyle = '#cfeaff'; ctx.fillRect(fx - 3, sy - 3, 4, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- 4. blizzard ----------
  function blizzard(x, y) {
    noise({ type: 'bandpass', f0: 500, f1: 1400, q: 0.8, dur: 1.3, gain: 0.3, a: 0.4, pan: pan(x) });
    noise({ type: 'highpass', f0: 5000, dur: 1.5, gain: 0.08, a: 0.3, pan: pan(x) });
    add({ k: 'blizzard', w: 'blizzard', x, y, R: 78, t: 0, life: 6, flakes: [], icicles: [], acc: 0, frT: 0, icT: 0, loop: 'wind', update: blizzardUpdate, draw: blizzardDraw, drawE: blizzardDrawE });
  }
  function isGlassish(c) { const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255; return b > r + 25 && g > r; }
  function blizzardUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const on = e.t < e.life, k = on ? Math.min(1, e.t / 0.8, (e.life - e.t) / 0.6) : 0;
    const top = e.y - e.R * 0.75, bot = e.y + e.R * 0.75;
    if (on) {
      e.acc += wdt * 620 * k;
      while (e.acc >= 1 && e.flakes.length < 900) {
        e.acc -= 1;
        const r = Math.random();
        e.flakes.push({ x: e.x + rnd(-e.R - 10, e.R + 50), y: top + rnd(-10, e.R * 1.4), vx: -rnd(80, 170) * (r < 0.08 ? 1.8 : 1), vy: rnd(25, 70), ph: rnd(0, TAU), kind: r < 0.08 ? 2 : r < 0.25 ? 1 : 0, life: rnd(0.8, 1.6) });
      }
      if (e.acc >= 1) e.acc = 0;
    }
    for (let i = e.flakes.length - 1; i >= 0; i--) {
      const f = e.flakes[i];
      f.life -= wdt; f.ph += wdt * 5;
      f.x += (f.vx + Math.sin(f.ph) * 25) * wdt; f.y += f.vy * wdt;
      if (f.life <= 0) { e.flakes[i] = e.flakes[e.flakes.length - 1]; e.flakes.pop(); }
    }
    if (on) {
      // icy tint
      for (let i = 0; i < 70 * k; i++) {
        const a = rnd(0, TAU), d = Math.sqrt(Math.random());
        const px = e.x + Math.cos(a) * e.R * d, py = e.y + Math.sin(a) * e.R * 0.75 * d;
        if (W().solidAt(px, py)) W().tintPixel(px, py, '#cdeeff', 0.14);
      }
      // snow settles on top edges
      for (let i = 0; i < 18 * k; i++) {
        const sx = Math.round(e.x + rnd(-e.R, e.R) * Math.sqrt(Math.random()));
        let yy = Math.round(top + rnd(0, e.R));
        const yb = Math.min(L.gy - 1, bot);
        while (yy < yb && !(W().solidAt(sx, yy) && !W().solidAt(sx, yy - 1))) yy++;
        if (yy < yb) { W().tintPixel(sx, yy, '#f6fbff', 0.6); W().tintPixel(sx, yy + 1, '#e8f6ff', 0.25); }
      }
      // icicles grow under ledges, roof lines and lintels
      e.icT -= wdt;
      if (e.icT <= 0 && e.icicles.length < 28) {
        e.icT = rnd(0.08, 0.22);
        const sx = Math.round(e.x + rnd(-e.R, e.R));
        let yy = Math.round(top + rnd(0, e.R * 0.9));
        const yb = Math.min(L.gy - 6, bot);
        for (; yy < yb; yy++) {
          if (!W().solidAt(sx, yy)) continue;
          if (!W().solidAt(sx, yy + 1) && !W().solidAt(sx, yy + 2)) break; // underside of a hole or an overhang
          if (!W().solidAt(sx, yy - 1)) { yy -= 1; break; } // roof line: hang over the facade
          const c = pixelAt(sx, yy), cb = pixelAt(sx, yy + 1);
          if (c > 1 && cb > 1 && !isGlassish(c) && isGlassish(cb) && Math.random() < 0.6) break; // window lintel
        }
        if (yy < yb && !e.icicles.some(ic => Math.abs(ic.x - sx) < 2 && Math.abs(ic.y0 - yy) < 3)) {
          e.icicles.push({ x: sx, y: yy + 1, y0: yy + 1, len: 0, max: rnd(3, 8), grow: rnd(2.5, 5), fall: e.t + rnd(1.2, 4.8), vy: 0, falling: false, f: U.floorFor(yy) });
        }
      }
      e.frT -= wdt;
      if (e.frT <= 0) {
        e.frT = 0.35;
        for (const s of AC().students) if (busyFree(s) && Math.abs(s.x - e.x) < e.R && s.y > top && s.y - 11 < bot + 50) AC().touch(s.x, s.y - 4, 1, 'freeze');
        for (const c of AC().cars) if (Math.abs(c.x - e.x) < e.R && c.y > top && c.y - 8 < bot + 50) AC().touch(c.x, c.y - 4, 1, 'freeze');
        const fires = FX().fires || [];
        for (const f of fires) if (Math.abs(f.x - e.x) < e.R && f.y > top && f.y < bot + 40 && f.life > 0.5) { f.life = 0.5; FX().smoke(f.x, f.y - 2, 'steam', 2); }
      }
    }
    for (let i = e.icicles.length - 1; i >= 0; i--) {
      const ic = e.icicles[i];
      if (!ic.falling) {
        ic.len = Math.min(ic.max, ic.len + ic.grow * wdt);
        const attached = W().anySolidNear(ic.x, ic.y0 - 1, 1) || W().anySolidNear(ic.x, ic.y0 + 1, 1);
        if (e.t > ic.fall || !attached || (!on && Math.random() < wdt * 2)) ic.falling = true;
        continue;
      }
      ic.vy += G * wdt; ic.y += ic.vy * wdt;
      if (ic.y + ic.len >= ic.f) {
        const fy = ic.f;
        for (let k2 = 0; k2 < 5; k2++) piece(ic.x, fy - 1, rnd(-50, 50), rnd(-90, -30), 1, Math.random() < 0.5 ? 2 : 1, Math.random() < 0.5 ? '#e8fbff' : '#9fdcff', { f: fy, life: rnd(0.6, 1.2) });
        if (ok('icicle', 70)) { tone({ type: 'triangle', f0: rnd(2600, 4200), dur: 0.08, gain: 0.04, pan: pan(ic.x) }); noise({ type: 'highpass', f0: 4000, dur: 0.07, gain: 0.08, pan: pan(ic.x) }); }
        AC().touch(ic.x, fy - 2, 3, 'stun');
        e.icicles[i] = e.icicles[e.icicles.length - 1]; e.icicles.pop();
      }
    }
    return on || e.flakes.length > 0 || e.icicles.length > 0;
  }
  function blizzardDraw(ctx) {
    const e = this;
    for (const ic of e.icicles) {
      const x = ic.x, y = Math.round(ic.y), n = Math.round(ic.len);
      for (let j = 0; j < n; j++) {
        ctx.fillStyle = j === 0 ? '#ffffff' : j < n - 2 ? '#d8f4ff' : '#6fb8e8';
        ctx.fillRect(x, y + j, 1, 1);
        if (j < n * 0.45 && n > 3) { ctx.fillStyle = '#8fc8ee'; ctx.fillRect(x + 1, y + j, 1, 1); }
      }
    }
    for (const f of e.flakes) {
      ctx.globalAlpha = Math.min(1, f.life * 3);
      if (f.kind === 2) { ctx.globalAlpha *= 0.7; ctx.fillStyle = '#f4fbff'; ctx.fillRect(Math.round(f.x), Math.round(f.y), 7, 1); }
      else if (f.kind === 1) { ctx.fillStyle = '#bfeaff'; ctx.fillRect(Math.round(f.x), Math.round(f.y), 2, 1); }
      else { ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(f.x), Math.round(f.y), 1, 1); }
    }
    ctx.globalAlpha = 1;
  }
  function blizzardDrawE(ctx) {
    const e = this;
    const k = e.t < e.life ? Math.min(1, e.t / 0.8, (e.life - e.t) / 0.6) : 0;
    if (k <= 0) return;
    ctx.globalAlpha = 0.12 * k; ell(ctx, e.x, e.y, e.R + 8, e.R * 0.8 + 6, '#e6f4ff');
    ctx.globalAlpha = 0.12 * k; ell(ctx, e.x, e.y, e.R * 0.72, e.R * 0.56, '#f4fbff');
    ctx.globalAlpha = 0.1 * k; ell(ctx, e.x, e.y, e.R * 0.4, e.R * 0.3, '#ffffff');
    ctx.globalAlpha = 1;
  }

  // ---------- 5. hail ----------
  function hail(x, y) {
    const c = GU.mk(96, 22);
    for (let i = 0; i < 15; i++) W().pxEllipse(c.x, rnd(10, 86), rnd(7, 13), rnd(6, 12), rnd(5, 7), i % 2 ? '#4a505c' : '#3c414b');
    W().pxEllipse(c.x, 48, 15, 43, 4, '#2c3038');
    for (let i = 0; i < 6; i++) W().pxEllipse(c.x, rnd(16, 80), rnd(6, 9), rnd(4, 7), rnd(2, 3), '#5d6470');
    tone({ type: 'sine', f0: 90, f1: 60, dur: 1.2, gain: 0.15, a: 0.3 });
    add({ k: 'hail', w: 'hail', x, fy: y, t: 0, life: 5, img: c.c, cw: 96, stones: [], rest: [], acc: 0, loop: 'rain', update: hailUpdate, draw: hailDraw });
  }
  function hailUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const on = e.t > 0.4 && e.t < e.life - 0.7;
    if (on) {
      e.acc += wdt * 75;
      while (e.acc >= 1) {
        e.acc -= 1;
        if (e.stones.length < 300) e.stones.push({ x: e.x + rnd(-42, 42), y: 24, vx: rnd(-35, -10), vy: rnd(200, 260), b: 0, f: U.floorFor(e.fy) });
      }
    }
    if (!on) this.loop = null;
    const studs = AC().students;
    for (let i = e.stones.length - 1; i >= 0; i--) {
      const s = e.stones[i];
      s.vy += G * 0.8 * wdt;
      const nx = s.x + s.vx * wdt, ny = s.y + s.vy * wdt;
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(nx - s.x), Math.abs(ny - s.y))));
      let kill = false, hit = false;
      for (let k = 1; k <= n; k++) {
        const qx = s.x + (nx - s.x) * k / n, qy = s.y + (ny - s.y) * k / n;
        if (s.vy > 0 && W().solidAt(qx, qy)) {
          if (Math.random() < 0.7) W().carve(qx, qy, 1.25, { debris: 3, speed: 40, scorch: 0, core: 1.0, heap: false });
          s.x = qx; s.y = qy - 1.5;
          s.vy = -Math.abs(s.vy) * rnd(0.22, 0.38); s.vx = rnd(-45, 45); s.b++;
          FX().spark(qx, qy, rnd(-30, 30), rnd(-50, -10), 0.12, '#ffffff');
          if (ok('hailtick', 35)) noise({ type: 'highpass', f0: rnd(3500, 6000), dur: 0.03, gain: 0.08, pan: pan(qx) });
          if (s.b >= 3) { for (let j = 0; j < 3; j++) FX().spark(qx, qy, rnd(-40, 40), rnd(-60, -10), 0.15, '#e8f6ff'); kill = true; }
          hit = true;
          break;
        }
      }
      if (!hit) { s.x = nx; s.y = ny; }
      if (!kill && s.y >= s.f && s.vy > 0) {
        if (s.vy > 90 && s.b < 2) { s.y = s.f; s.vy *= -0.3; s.vx *= 0.6; s.b++; if (ok('hailtick2', 45)) noise({ type: 'highpass', f0: rnd(2500, 4000), dur: 0.025, gain: 0.05, pan: pan(s.x) }); }
        else { if (e.rest.length < 160) e.rest.push({ x: Math.round(s.x), y: Math.round(s.f), life: rnd(1, 2.2) }); kill = true; }
      }
      if (!kill && s.y > L.gy - 14 && s.vy > 0) {
        for (const st of studs) {
          if (Math.abs(st.x - s.x) < 3 && s.y > st.y - 11 && s.y < st.y && busyFree(st)) {
            AC().blast(s.x, s.y, 3, 30, { soft: true, noPanic: true });
            st.bubble = 0.8; st.bubbleCh = '!';
            s.vy = -Math.abs(s.vy) * 0.3; s.vx = rnd(-40, 40); s.b++;
            break;
          }
        }
      }
      if (kill || s.x < -10 || s.y > L.H + 4) { e.stones[i] = e.stones[e.stones.length - 1]; e.stones.pop(); }
    }
    for (let i = e.rest.length - 1; i >= 0; i--) { e.rest[i].life -= wdt; if (e.rest[i].life <= 0) { e.rest[i] = e.rest[e.rest.length - 1]; e.rest.pop(); } }
    return e.t < e.life || e.stones.length > 0 || e.rest.length > 0;
  }
  function hailDraw(ctx) {
    const e = this;
    const a = Math.max(0, Math.min(1, e.t * 2.5, (e.life - e.t) * 1.5));
    if (a > 0) { ctx.globalAlpha = a; ctx.drawImage(e.img, Math.round(e.x - e.cw / 2), 4); }
    ctx.globalAlpha = 1;
    for (const s of e.stones) {
      const x = Math.round(s.x), y = Math.round(s.y);
      if (s.vy > 120) { ctx.globalAlpha = 0.45; ctx.fillStyle = '#cfe6f6'; ctx.fillRect(x, y - 4, 1, 4); ctx.globalAlpha = 1; }
      ctx.fillStyle = '#6f8aa0'; ctx.fillRect(x, y + 2, 2, 1); ctx.fillRect(x + 2, y, 1, 2);
      ctx.fillStyle = '#f4faff'; ctx.fillRect(x, y, 2, 2);
      ctx.fillStyle = '#a9cde6'; ctx.fillRect(x + 1, y + 1, 1, 1);
    }
    for (const r of e.rest) { ctx.globalAlpha = Math.min(1, r.life * 2); ctx.fillStyle = '#eef6ff'; ctx.fillRect(r.x, r.y - 1, 2, 1); }
    ctx.globalAlpha = 1;
  }

  // ---------- 6. fire tornado ----------
  const FIRE_TW = [['#fff3b0', '#ffd23f', '#ffb347'], ['#ffd23f', '#ff8a1c', '#ff6a1c'], ['#ff8a1c', '#e0401c', '#a02a18']];
  function firenado(x, y) {
    const L = LL();
    const base = y >= L.gy ? clamp(y, L.gy + 4, L.gy + 18) : L.gy + 8;
    SFX().boom(x, 6);
    noise({ type: 'bandpass', f0: 300, f1: 900, q: 0.6, dur: 1.5, gain: 0.3, a: 0.5, pan: pan(x) });
    const e = add({
      k: 'firenado', w: 'firenado', x, base, h: Math.min(165, base - 22), t: 0, life: 10, vx: (L.b.cx > x ? 1 : -1) * rnd(12, 20), ph: 0,
      loop: 'flame', update: firenadoUpdate, drawE: firenadoDrawE, field: firenadoField, grab: firenadoGrab,
    });
    loopBuddy(e, 'wind');
  }
  function fnFade(e) { return clamp(Math.min(e.t / 1.2, (e.life - e.t) / 1.2), 0, 1); }
  function firenadoUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt; e.ph += wdt * 8;
    e.x += e.vx * wdt;
    if (Math.random() < wdt * 0.4) e.vx = -e.vx * rnd(0.7, 1.2);
    if (e.x < Math.max(12, L.b.bx0 - 10)) e.vx = Math.abs(e.vx);
    if (e.x > Math.min(L.playW - 12, L.b.bx1 + 10)) e.vx = -Math.abs(e.vx);
    const fade = fnFade(e);
    if (fade > 0.3) {
      for (let i = 0; i < 26; i++) {
        const k = Math.random(), yy = e.base - k * e.h, ww = U.twW(k);
        const xx = e.x + rnd(-ww, ww) * 0.9;
        if (W().solidAt(xx, yy)) {
          const r = Math.random();
          if (r < 0.5) W().scorchPixel(xx, yy, 0.78);
          else if (r < 0.78) { const c = W().removePixel(xx, yy); if (c) FX().debris(xx, yy, rnd(-40, 40), rnd(-90, -30), c, null); }
          if (Math.random() < 0.01) FX().fireAt(xx, yy, rnd(3, 6));
        }
      }
      for (let i = 0; i < 6; i++) {
        const k = Math.random() * 0.9, yy = e.base - k * e.h, ww = U.twW(k), a = rnd(0, TAU);
        FX().fire(e.x + Math.cos(a) * ww, yy, -Math.sin(a) * 40 + e.vx, rnd(-90, -40), rnd(0.25, 0.6), Math.random() < 0.4 ? 2 : 1);
      }
      if (Math.random() < 0.4) FX().smoke(e.x + rnd(-10, 10), e.base - e.h + rnd(0, 10), 'dark', rnd(3, 4), rnd(-15, 15), rnd(-30, -10), rnd(2, 3.5));
      if (Math.random() < wdt * 6 && e.base >= L.gy) W().scorchFloor(e.x + rnd(-5, 5), e.base + rnd(-2, 2), 2);
      if (Math.random() < wdt * 2.5) FX().fireAt(e.x + rnd(-6, 6), e.base + rnd(-2, 2), rnd(2, 4), 0.8);
      if (Math.random() < 0.3) W().carveHeap(e.x + rnd(-6, 6), L.gy - 2, 3);
      AC().touch(e.x, e.base - 6, 10, 'burn');
      AC().scorchProps(e.x, e.base, 12);
      for (let j = 0; j < 3; j++) FX().light(e.x, e.base - e.h * (0.15 + j * 0.3), 42, [255, 130, 50], 0.5 * fade, 0.06);
    }
    return e.t < e.life;
  }
  function firenadoField(o, dt, mass) {
    const e = this, fade = fnFade(e);
    if (fade <= 0) return 0;
    const k = clamp((e.base - o.y) / e.h, 0, 1);
    const ww = U.twW(k) + 8, dx = o.x - e.x;
    if (Math.abs(dx) < ww && o.y > e.base - e.h - 10 && o.y < e.base + 8) {
      o.vx += (-dx * 5 + Math.cos(e.ph * 1.3 + o.y * 0.2) * 170) * dt * mass * fade;
      o.vy += (-600 - o.vy * 1.4) * dt * mass * fade;
      if (o.y < e.base - e.h + 10) o.vx += (dx >= 0 ? 1 : -1) * 620 * dt * fade;
      return 1;
    }
    return 0;
  }
  function firenadoGrab(s) {
    const e = this;
    const near = Math.abs(s.x - e.x) < U.twW(0) + 8 && Math.abs(s.y - e.base) < 14 && e.t > 0.8 && e.t < e.life - 1;
    if (near && s.sheet) s.charred = 4;
    return near;
  }
  function firenadoDrawE(ctx) {
    const e = this, fade = fnFade(e);
    if (fade <= 0) return;
    for (let yy = 0; yy < e.h; yy += 2) {
      const k = yy / e.h, ww = U.twW(k), y = Math.round(e.base - yy);
      const sway = Math.sin(e.ph * 0.5 + k * 3) * 4 * k;
      const pal = FIRE_TW[k < 0.3 ? 0 : k < 0.65 ? 1 : 2];
      ctx.globalAlpha = 0.22 * fade; ctx.fillStyle = pal[2];
      ctx.fillRect(Math.round(e.x + sway - ww * 0.55), y, Math.max(1, Math.round(ww * 1.1)), 2);
      for (let j = 0; j < 4; j++) {
        const a = e.ph * 1.2 + k * 10 + j * 1.57;
        const front = Math.sin(a) > 0;
        ctx.globalAlpha = (front ? 0.95 : 0.5) * fade;
        ctx.fillStyle = pal[(j + (yy >> 3)) % 3];
        ctx.fillRect(Math.round(e.x + sway + Math.cos(a) * ww), y, front ? 2 : 1, 2);
      }
      ctx.globalAlpha = 0.8 * fade; ctx.fillStyle = '#c2381b';
      ctx.fillRect(Math.round(e.x + sway - ww), y, 1, 1); ctx.fillRect(Math.round(e.x + sway + ww), y, 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- 7. sinkhole ----------
  function sinkhole(x) {
    const L = LL();
    x = clamp(Math.round(x), 24, L.playW - 24);
    const hw = 19;
    SFX().crumble(x, 1500);
    noise({ type: 'lowpass', f0: 160, f1: 50, dur: 3.5, gain: 0.5, a: 0.3, pan: pan(x) });
    const cracks = [];
    for (let i = 0; i < 8; i++) {
      const a = rnd(0, TAU), pts = [];
      let cx = x + Math.cos(a) * hw * 0.6, cy = L.gy + 6 + Math.sin(a) * 3;
      for (let k = 0; k < rnd(5, 11); k++) { pts.push([Math.round(cx), Math.round(clamp(cy, L.gy, L.gy + 19))]); cx += Math.cos(a) * 2 + rnd(-0.7, 0.7); cy += Math.sin(a) * 0.6 + rnd(-0.3, 0.3); }
      cracks.push(pts);
    }
    add({ k: 'sinkhole', w: 'sinkhole', x, hw, hy: L.gy + 6, t: 0, eat: new Float32Array(hw * 2 + 1), cuts: null, cracks, open: 0, loop: 'rumble', update: sinkUpdate, draw: sinkDraw });
  }
  function sinkUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const t = e.t, gy = L.gy;
    if (t < 7) FX().shake = Math.max(FX().shake, t < 3.8 ? 1.4 : 0.6);
    e.open = t < 0.7 ? 0 : t < 1.6 ? (t - 0.7) / 0.9 : t < 7 ? 1 : Math.max(0, 1 - (t - 7) / 0.8);
    if (t >= 0.7 && !e.blasted) { e.blasted = true; AC().blast(e.x, e.hy, e.hw + 14, 120, { soft: true }); SFX().crumble(e.x, 2500); }
    // eat the base from below
    if (t > 0.7 && t < 4.2) {
      const k = Math.min(1, (t - 0.7) / 3), maxEat = 30;
      let removed = 0;
      for (let i = 0; i < e.eat.length; i++) {
        const dx = i - e.hw, prof = 1 - Math.pow(Math.abs(dx) / (e.hw + 0.5), 4);
        const tgt = maxEat * k * prof * (0.85 + 0.15 * GU.hash2(e.x + dx, 7));
        const xx = e.x + dx;
        while (e.eat[i] < tgt) {
          const yy = gy - 1 - Math.floor(e.eat[i]);
          const c = W().removePixel(xx, yy);
          if (c) { removed++; if (Math.random() < 0.3) FX().debris(xx + 0.5, yy + 0.5, rnd(-15, 15), rnd(10, 40), c, e.hy + rnd(-1, 2)); }
          e.eat[i] += 1;
        }
      }
      if (removed && Math.random() < 0.4) FX().smoke(e.x + rnd(-e.hw, e.hw), gy - rnd(0, 10), 'dust', rnd(2, 3.5), rnd(-8, 8), rnd(-10, -2));
      if (removed && ok('sinkcr', 300)) SFX().crumble(e.x, 300 + removed * 30);
    }
    // fracture lines up the facade on both sides of the hole: the block above loses its support
    if (t > 2.0 && !e.cuts) e.cuts = [{ x: e.x - e.hw, lo: e.x - e.hw, hi: e.x - e.hw + 2, y: gy - 1, done: false }, { x: e.x + e.hw - 2, lo: e.x + e.hw - 3, hi: e.x + e.hw - 1, y: gy - 1, done: false }];
    if (e.cuts) {
      for (const c of e.cuts) {
        if (c.done) continue;
        let steps = Math.max(1, Math.round(150 * wdt)), empty = 0;
        while (steps-- > 0) {
          const a = W().removePixel(c.x, c.y), b = W().removePixel(c.x + 1, c.y);
          if (a && Math.random() < 0.25) FX().debris(c.x, c.y, rnd(-20, 20), rnd(-10, 10), a, null);
          if (!a && !b && !W().solidAt(c.x, c.y - 1) && !W().solidAt(c.x + 1, c.y - 1)) empty++; else empty = 0;
          c.y--;
          c.x = clamp(c.x + (Math.random() < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : 0), c.lo, c.hi);
          if (c.y < L.b.top - 2 || c.y < 1 || empty > 14) { c.done = true; break; }
        }
        if (Math.random() < 0.5) FX().smoke(c.x, c.y, 'dust', 2, rnd(-4, 4), rnd(-6, 2), rnd(0.6, 1.2));
      }
    }
    // the hole swallows what falls into it
    if (t > 3 && t < 7) {
      W().carveHeap(e.x, gy - 1, e.hw);
      if (Math.random() < 0.3) FX().smoke(e.x + rnd(-e.hw, e.hw), gy + rnd(0, 4), 'dust', rnd(2, 4), rnd(-6, 6), rnd(-14, -4));
    }
    if (e.open > 0.3) {
      const rx = (e.hw + 3) * e.open;
      for (const s of AC().students) {
        if ((s.state === 'walk' || s.state === 'flee' || s.state === 'idle' || s.state === 'phone') && Math.abs(s.x - e.x) < rx && Math.abs(s.y - e.hy) < 7) {
          AC().launch(s, (s.x < e.x ? -1 : 1) * rnd(60, 100), -rnd(130, 180), rnd(-8, 8));
        }
      }
    }
    if (t >= 7.8 && !e.closed) { e.closed = true; W().crater(e.x, e.hy, e.hw * 0.75); }
    return t < 8;
  }
  function sinkDraw(ctx) {
    const e = this;
    const ca = Math.min(1, e.t * 2) * (e.t > 7 ? Math.max(0, 1 - (e.t - 7) / 0.8) : 1);
    if (ca > 0) {
      ctx.globalAlpha = ca; ctx.fillStyle = '#1e1813';
      for (const pts of e.cracks) { const n = Math.min(pts.length, Math.ceil(e.t * 14)); for (let i = 0; i < n; i++) ctx.fillRect(pts[i][0], pts[i][1], 1, 1); }
      ctx.globalAlpha = 1;
    }
    if (e.open <= 0) return;
    const rx = (e.hw + 3) * e.open, ry = 6 * e.open;
    ell(ctx, e.x, e.hy, rx + 2, ry + 1.5, '#5a4a3c');
    ell(ctx, e.x, e.hy, rx, ry, '#0d0b0a');
    ell(ctx, e.x, e.hy - ry * 0.45, rx * 0.92, Math.max(0.7, ry * 0.4), '#2a221c');
    ell(ctx, e.x, e.hy + ry * 0.15, rx * 0.8, Math.max(0.7, ry * 0.6), '#050404');
  }

  // =====================================================================
  // SCI-FI
  // =====================================================================

  // ---------- 8. railgun ----------
  function railgun(x, y) {
    const L = LL();
    const sx = L.playW + 2;
    x = Math.min(x, sx - 12);
    const sy = clamp(y + clamp((sx - x) * 0.1, 0, 26), 4, L.H - 4);
    let dx = x - sx, dy = y - sy;
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    let tEnd = 3000;
    if (dx < 0) tEnd = Math.min(tEnd, (sx + 8) / -dx);
    if (dy > 0) tEnd = Math.min(tEnd, (L.H + 4 - sy) / dy);
    if (dy < 0) tEnd = Math.min(tEnd, (sy + 4) / -dy);
    tone({ type: 'sine', f0: 200, f1: 2600, dur: 0.5, gain: 0.08, pan: pan(sx) });
    tone({ type: 'sawtooth', f0: 60, f1: 240, dur: 0.5, gain: 0.04, pan: pan(sx) });
    add({ k: 'rail', w: 'railgun', sx, sy, ex: sx + dx * tEnd, ey: sy + dy * tEnd, dx, dy, len: tEnd, t: 0, fired: false, update: railUpdate, drawE: railDrawE });
  }
  function railUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    if (!e.fired) {
      for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), r = rnd(8, 20); FX().spark(e.sx + Math.cos(a) * r, e.sy + Math.sin(a) * r, -Math.cos(a) * r / 0.14, -Math.sin(a) * r / 0.14, 0.14, Math.random() < 0.5 ? '#9fdcff' : '#ffffff'); }
      FX().light(e.sx, e.sy, 16 + e.t * 50, [120, 190, 255], 0.3 + e.t, 0.05);
      if (e.t < 0.5) return true;
      e.fired = true; e.t = 0;
      W().carveLine(e.sx, e.sy, e.ex, e.ey, 1, { debris: 1, speed: 90, scorch: 0.7, core: 1.05 });
      for (let s = 0; s < e.len; s += 5) {
        const qx = e.sx + e.dx * s, qy = e.sy + e.dy * s;
        if (Math.random() < 0.55) FX().spark(qx, qy, rnd(-50, 50) + e.dx * 90, rnd(-80, 20), rnd(0.15, 0.5), Math.random() < 0.5 ? '#bfe8ff' : '#ffffff');
        if (s % 45 < 5) FX().light(qx, qy, 34, [140, 200, 255], 0.8, 0.5);
        if (qy >= L.gy && qy < L.H) W().scorchFloor(qx, qy, 1.2);
        if (s % 10 < 5) AC().blast(qx, qy, 7, 150, { soft: true, noPanic: true });
        if (qy > L.gy && s % 10 < 5) AC().touch(qx, qy, 2, 'zap');
      }
      FX().flash(0.25, '#dff2ff'); FX().addShake(5);
      noise({ type: 'highpass', f0: 2200, dur: 0.3, gain: 0.55, pan: pan(e.sx) });
      tone({ type: 'square', f0: 1600, f1: 60, dur: 0.4, gain: 0.12 });
      noise({ type: 'lowpass', f0: 1200, f1: 60, dur: 0.9, gain: 0.5 });
      return true;
    }
    if (Math.random() < 0.8) { const s = rnd(0, e.len); FX().spark(e.sx + e.dx * s, e.sy + e.dy * s, rnd(-20, 20), rnd(-30, 5), rnd(0.1, 0.3), '#9fdcff'); }
    return e.t < 1.4;
  }
  function railDrawE(ctx, t) {
    const e = this;
    if (!e.fired) {
      const k = e.t / 0.5;
      if ((t * 20 | 0) % 2) {
        ctx.globalAlpha = 0.45; ctx.fillStyle = '#ff3a3a';
        for (let s = 6; s < e.len; s += 4) ctx.fillRect(Math.round(e.sx + e.dx * s), Math.round(e.sy + e.dy * s), 1, 1);
      }
      ctx.globalAlpha = 0.6; ell(ctx, e.sx, e.sy, 2 + k * 4, 2 + k * 4, '#5fb8ff');
      ctx.globalAlpha = 1; ell(ctx, e.sx, e.sy, 1 + k * 2, 1 + k * 2, '#e8f8ff');
      return;
    }
    const k = e.t / 1.4;
    if (e.t < 0.09) {
      ctx.fillStyle = '#5fb8ff'; ctx.globalAlpha = 0.7; pline(ctx, e.sx, e.sy, e.ex, e.ey, 5);
      ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; pline(ctx, e.sx, e.sy, e.ex, e.ey, 3);
    } else {
      ctx.globalAlpha = 0.55 * (1 - k) * (1 - k); ctx.fillStyle = '#3f9cff'; pline(ctx, e.sx, e.sy, e.ex, e.ey, 3);
      ctx.globalAlpha = Math.max(0, 1 - k * 1.3); ctx.fillStyle = '#d8f2ff'; pline(ctx, e.sx, e.sy, e.ex, e.ey, 1);
      ctx.globalAlpha = 1 - k; ctx.fillStyle = '#9fdcff';
      for (let i = 0; i < 30; i++) { const s = GU.hash2(i, (t * 15) | 0) * e.len; ctx.fillRect(Math.round(e.sx + e.dx * s), Math.round(e.sy + e.dy * s) - 1, 1, 3); }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- 9. plasma gun ----------
  let plasmaAcc = 0, rimEnt = null;
  function plasmaTick(x, y, dt) {
    plasmaAcc += dt;
    while (plasmaAcc >= 0.1) { plasmaAcc -= 0.1; plasmaBolt(x + rnd(-2, 2), y + rnd(-2, 2)); }
  }
  function plasmaBolt(tx, ty) {
    const o = U.origin();
    const dx = tx - o.x, dy = ty - o.y, d = Math.hypot(dx, dy) || 1;
    if (ok('pew', 60)) { tone({ type: 'square', f0: 1500, f1: 220, dur: 0.09, gain: 0.05, pan: pan(tx) }); noise({ type: 'bandpass', f0: 2400, f1: 600, q: 2, dur: 0.08, gain: 0.08 }); }
    add({ k: 'pbolt', w: 'plasma', x: o.x, y: o.y, ux: dx / d, uy: dy / d, left: d, tx, ty, sp: 560, over: false, life: 1, update: boltUpdate, drawE: boltDrawE });
  }
  function boltUpdate(dt) {
    const e = this, wdt = dt * ts();
    if (wdt <= 0) return true;
    const step = e.sp * wdt;
    if (!e.over && step >= e.left) {
      e.x = e.tx; e.y = e.ty;
      if (W().anySolidNear(e.tx | 0, e.ty | 0, 1)) { plasmaHit(e.tx, e.ty); return false; }
      if (e.ty >= LL().gy) { plasmaFloor(e.tx, e.ty); return false; }
      e.over = true;
    }
    e.x += e.ux * step; e.y += e.uy * step; e.left -= step;
    if (e.over) e.life -= wdt * 2;
    FX().light(e.x, e.y, 14, [110, 255, 120], 0.45, 0.04);
    return e.life > 0 && e.x > -10 && e.y > -10;
  }
  function plasmaHit(x, y) {
    W().carve(x, y, 2.8, { debris: 6, speed: 45, scorch: 1.6, core: 2.8 });
    if (!rimEnt || !alive(rimEnt)) rimEnt = add({ k: 'pbRims', w: 'plasma_fx', list: [], update: rimsUpdate, drawE: rimsDraw });
    if (rimEnt.list.length < 50) rimEnt.list.push({ x, y, t: 0 });
    for (let i = 0; i < 8; i++) FX().spark(x, y, rnd(-90, 90), rnd(-110, 30), rnd(0.15, 0.4), Math.random() < 0.5 ? '#b6ff8a' : '#e8ffd0');
    for (let i = 0; i < 2; i++) FX().glow(x + rnd(-2, 2), y + rnd(-2, 2), '#9dff6a', rnd(0.3, 0.6));
    if (Math.random() < 0.4) FX().smoke(x, y, 'acid', 1.5, rnd(-4, 4), rnd(-14, -6), rnd(0.6, 1.2));
    FX().light(x, y, 26, [120, 255, 120], 0.8, 0.25);
    if (ok('plasmahit', 70)) noise({ type: 'highpass', f0: 2800, f1: 1200, dur: 0.12, gain: 0.12, pan: pan(x) });
    AC().blast(x, y, 6, 90, { soft: true, noPanic: true });
  }
  function plasmaFloor(x, y) {
    W().scorchFloor(x, y, 2.2);
    for (let i = 0; i < 6; i++) FX().spark(x, y, rnd(-70, 70), rnd(-90, -20), rnd(0.15, 0.35), '#b6ff8a');
    FX().light(x, y, 22, [120, 255, 120], 0.6, 0.2);
    AC().blast(x, y, 6, 90, { soft: true, noPanic: true });
  }
  function rimsUpdate(dt) {
    const wdt = dt * ts(), l = this.list;
    for (let i = l.length - 1; i >= 0; i--) { l[i].t += wdt; if (l[i].t > 1) { l[i] = l[l.length - 1]; l.pop(); } }
    return l.length > 0;
  }
  function rimsDraw(ctx) {
    for (const r of this.list) {
      const k = 1 - r.t;
      ctx.globalAlpha = k;
      ctx.fillStyle = k > 0.55 ? '#e8ffb0' : '#7dff4a';
      for (let i = 0; i < 18; i++) {
        const a = i / 18 * TAU, px = r.x + Math.cos(a) * 3.3, py = r.y + Math.sin(a) * 3.3;
        if (W().solidAt(px, py)) ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }
  function boltDrawE(ctx) {
    const e = this, x = e.x, y = e.y;
    ctx.globalAlpha = e.over ? Math.max(0, e.life) : 1;
    ctx.fillStyle = '#2f9a2a'; pline(ctx, x - e.ux * 7, y - e.uy * 7, x - e.ux * 3, y - e.uy * 3, 1);
    ctx.fillStyle = '#7dff4a'; pline(ctx, x - e.ux * 4, y - e.uy * 4, x, y, 2);
    ctx.fillStyle = '#f0ffe0'; ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
    ctx.globalAlpha = 1;
  }

  // ---------- 10. ion cannon ----------
  function ion(x, y) {
    tone({ type: 'sine', f0: 120, f1: 900, dur: 1.5, gain: 0.12, a: 0.2, pan: pan(x) });
    noise({ type: 'bandpass', f0: 400, f1: 3000, q: 1.5, dur: 1.5, gain: 0.18, a: 0.6, pan: pan(x) });
    add({ k: 'ion', w: 'ion', x, ty: y, t: 0, fired: false, sweep: -6, pts: [], R: 18, landed: false, update: ionUpdate, drawE: ionDrawE });
  }
  function ionUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    for (let i = e.pts.length - 1; i >= 0; i--) {
      const p = e.pts[i];
      p.v += 160 * wdt; p.r -= p.v * wdt; p.a += 3 * wdt;
      if (p.r < 2) { e.pts[i] = e.pts[e.pts.length - 1]; e.pts.pop(); }
    }
    if (!e.fired) {
      const k = e.t / 1.5;
      for (let i = 0; i < 4; i++) e.pts.push({ a: rnd(0, TAU), r: rnd(30, 62), v: rnd(30, 70) });
      FX().light(e.x, e.ty, 20 + 40 * k, [150, 200, 255], 0.3 + 0.5 * k, 0.05);
      if (e.t < 1.5) return true;
      e.fired = true; e.t = 0; e.pts.length = 0;
      FX().flash(0.7, '#eef8ff'); FX().addShake(9);
      SFX().boom(e.x, 30);
      noise({ type: 'highpass', f0: 1800, dur: 1.4, gain: 0.3, pan: pan(e.x) });
      tone({ type: 'sine', f0: 90, f1: 30, dur: 1.8, gain: 0.5 });
      return true;
    }
    const bottom = L.gy + 8;
    if (e.sweep < bottom) {
      const prev = e.sweep;
      e.sweep = Math.min(bottom, e.sweep + 1000 * wdt);
      for (let yy = prev; yy < e.sweep; yy += 7) {
        W().carve(e.x + rnd(-1, 1), yy, e.R, { debris: 6, speed: 50, core: e.R - 3, scorch: 3 });
        FX().smoke(e.x + (Math.random() < 0.5 ? -1 : 1) * e.R, yy, 'steam', rnd(2, 3), rnd(-10, 10), rnd(-20, -5), rnd(0.8, 1.6));
      }
      if (e.sweep >= bottom && !e.landed) {
        e.landed = true;
        W().crater(e.x, L.gy + 6, 20); W().scorchFloor(e.x, L.gy + 6, 16);
        AC().blast(e.x, L.gy + 8, 70, 280);
        AC().touch(e.x, L.gy + 10, e.R, 'zap');
        AC().scorchProps(e.x, L.gy, e.R * 1.5);
        FX().ring(e.x, L.gy + 6, 90, 220, '#cfe8ff');
        for (let i = 0; i < 70; i++) { const a = rnd(Math.PI, TAU), s = rnd(60, 220); FX().spark(e.x, L.gy + 4, Math.cos(a) * s, Math.sin(a) * s, rnd(0.3, 0.8), Math.random() < 0.5 ? '#dff4ff' : '#9fd0ff'); }
      }
    }
    if (e.t < 1.1) {
      W().carve(e.x, rnd(0, Math.min(e.sweep, L.gy)), e.R * 0.8, { debris: 2, core: e.R * 0.8, scorch: 2 });
      for (let j = 0; j < 3; j++) FX().light(e.x, L.gy * (0.2 + j * 0.35), 70, [170, 210, 255], 0.7, 0.06);
      if (e.landed) FX().smoke(e.x + rnd(-e.R, e.R), L.gy + 2, 'steam', rnd(2, 4), rnd(-30, 30), rnd(-40, -10), rnd(1, 2));
      FX().shake = Math.max(FX().shake, 2.5);
    }
    return e.t < 1.45;
  }
  function ionDrawE(ctx, t) {
    const e = this, L = LL();
    if (!e.fired) {
      const k = e.t / 1.5;
      ctx.globalAlpha = (0.15 + 0.3 * k) * (0.7 + 0.3 * Math.sin(t * 40)); ctx.fillStyle = '#bfe6ff';
      ctx.fillRect(Math.round(e.x), 0, 1, Math.round(e.ty));
      ctx.globalAlpha = 1;
      const n = 30;
      for (let i = 0; i < n; i++) {
        if (((i + t * 18) | 0) % 4 >= 2) continue;
        const a = i / n * TAU + t * 1.5;
        ctx.fillStyle = (t * 6 | 0) % 2 ? '#ff4a4a' : '#ffd0d0';
        ctx.fillRect(Math.round(e.x + Math.cos(a) * e.R), Math.round(e.ty + Math.sin(a) * e.R * 0.35), 1, 1);
      }
      ctx.fillStyle = '#ff4a4a';
      ctx.fillRect(Math.round(e.x) - 3, Math.round(e.ty), 2, 1); ctx.fillRect(Math.round(e.x) + 2, Math.round(e.ty), 2, 1);
      ctx.fillRect(Math.round(e.x), Math.round(e.ty) - 2, 1, 1); ctx.fillRect(Math.round(e.x), Math.round(e.ty) + 2, 1, 1);
      for (const p of e.pts) {
        ctx.fillStyle = p.r < 14 ? '#ffffff' : '#9fd0ff';
        const px = e.x + Math.cos(p.a) * p.r, py = e.ty + Math.sin(p.a) * p.r * 0.5;
        ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
      }
      return;
    }
    const bottom = Math.min(e.sweep, L.gy + 8);
    const w = e.R * (e.t < 1.0 ? 1 : Math.max(0, 1 - (e.t - 1.0) / 0.45));
    if (w <= 0.3) return;
    const x = e.x, fl = 0.85 + 0.15 * Math.sin(t * 50);
    ctx.globalAlpha = 0.25 * fl; ctx.fillStyle = '#5fb0ff'; ctx.fillRect(Math.round(x - w - 5), 0, Math.round(2 * w + 10), Math.round(bottom));
    ctx.globalAlpha = 0.6 * fl; ctx.fillStyle = '#a8dcff'; ctx.fillRect(Math.round(x - w), 0, Math.round(2 * w), Math.round(bottom));
    ctx.globalAlpha = 1; ctx.fillStyle = '#eaf8ff'; ctx.fillRect(Math.round(x - w * 0.55), 0, Math.max(1, Math.round(w * 1.1)), Math.round(bottom));
    ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x - w * 0.25), 0, Math.max(1, Math.round(w * 0.5)), Math.round(bottom));
    ctx.globalAlpha = 0.7; ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 6; i++) { const sx = x + (GU.hash2(i, 3) - 0.5) * w * 1.6, sy = ((t * 400 + i * 47) % (bottom + 30)) - 30; ctx.fillRect(Math.round(sx), Math.round(sy), 1, 14); }
    if (e.landed) { ctx.globalAlpha = 0.8 * Math.min(1, w / e.R); ell(ctx, x, L.gy + 6, w * 1.8, 4, '#dff4ff'); }
    ctx.globalAlpha = 1;
  }

  // ---------- 11. freeze ray: frozen pixels are brittle and shatter when anything hits them ----------
  const ICE = { map: null, ent: null, img: null, data: null, buf: null, dirty: false, recent: [] };
  const ICE_A = GU.rgba32(232, 250, 255, 150), ICE_B = GU.rgba32(255, 255, 255, 200), ICE_C = GU.rgba32(186, 232, 255, 140);
  const ICE_DEB = GU.rgba32(214, 242, 255, 255);
  function iceMgr() {
    if (ICE.ent && alive(ICE.ent)) return ICE.ent;
    const L = LL();
    if (!ICE.img || ICE.img.c.width !== L.W || ICE.img.c.height !== L.H) {
      ICE.img = GU.mk(L.W, L.H); ICE.data = ICE.img.x.createImageData(L.W, L.H); ICE.buf = new Uint32Array(ICE.data.data.buffer);
    } else ICE.buf.fill(0);
    ICE.map = new Map(); ICE.recent = []; ICE.dirty = true;
    ICE.ent = add({ k: 'icemgr', w: 'freezeray_ice', t: 0, beam: false, update: iceUpdate, draw: iceDraw });
    return ICE.ent;
  }
  function freezePixel(x, y) {
    const L = LL(), i = y * L.W + x;
    if (ICE.map.has(i) || ICE.map.size > 5200) return;
    W().tintPixel(x, y, '#c4ecff', 0.45);
    ICE.map.set(i, { x, y, v: pixelAt(x, y), m: 0 });
    ICE.buf[i] = GU.hash2(x, y) < 0.14 ? ICE_B : (GU.hash2(x + 7, y) < 0.5 ? ICE_A : ICE_C);
    ICE.dirty = true;
    if (ICE.recent.length < 400) ICE.recent.push(i); else ICE.recent[(Math.random() * 400) | 0] = i;
  }
  function iceUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    e.t += wdt;
    if (W().rb && W().rb.active) { ICE.map.clear(); ICE.buf.fill(0); ICE.dirty = true; return false; }
    const shat = [];
    for (const [i, p] of ICE.map) {
      if (pixelAt(p.x, p.y) !== p.v) { shat.push(p); continue; }
      if (!e.beam && !p.m) p.m = e.t + rnd(2.5, 7);
      if (p.m && e.t >= p.m) {
        ICE.map.delete(i); ICE.buf[i] = 0; ICE.dirty = true;
        if (Math.random() < 0.06) FX().drop(p.x, p.y, rnd(-5, 5), rnd(5, 20), '#bfe8ff');
      }
    }
    let n = 0;
    for (const p of shat) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        if (dx * dx + dy * dy > 18) continue;
        const xx = p.x + dx, yy = p.y + dy;
        if (xx < 0 || yy < 0 || xx >= L.W || yy >= L.H) continue;
        const j = yy * L.W + xx;
        if (!ICE.map.has(j)) continue;
        ICE.map.delete(j); ICE.buf[j] = 0; ICE.dirty = true;
        const c = W().removePixel(xx, yy);
        n++;
        if (Math.random() < 0.45) FX().debris(xx + 0.5, yy + 0.5, rnd(-70, 70), rnd(-110, -10), c || ICE_DEB, Math.random() < 0.5 ? null : U.floorFor(yy));
        if (Math.random() < 0.15) FX().spark(xx, yy, rnd(-60, 60), rnd(-80, 0), rnd(0.15, 0.35), '#e8fbff');
      }
    }
    if (n > 0 && ok('iceshatter', 90)) { SFX().glass(shat[0].x); tone({ type: 'triangle', f0: rnd(3000, 4500), dur: 0.1, gain: 0.04 }); }
    if (n > 20) FX().addShake(Math.min(3, n / 60));
    return ICE.map.size > 0 || e.beam;
  }
  function iceDraw(ctx, t) {
    if (ICE.dirty) { ICE.img.x.putImageData(ICE.data, 0, 0); ICE.dirty = false; }
    if (!ICE.map.size) return;
    ctx.globalAlpha = 0.9; ctx.drawImage(ICE.img.c, 0, 0);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff';
    const L = LL(), r = ICE.recent;
    for (let k = 0; k < 6 && r.length; k++) {
      const i = r[(GU.hash2(k, (t * 8) | 0) * r.length) | 0];
      if (ICE.map.has(i)) { const x = i % L.W, y = (i / L.W) | 0; ctx.fillRect(x, y, 1, 1); ctx.globalAlpha = 0.5; ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); ctx.globalAlpha = 1; }
    }
  }
  let frz = null;
  function freezeStart(x, y) {
    iceMgr().beam = true;
    if (frz && alive(frz)) frz.on = false;
    frz = add({ k: 'frzbeam', w: 'freezeray', x, y, t: 0, on: true, update: frzBeamUpdate, drawE: frzBeamDraw });
    tone({ type: 'sine', f0: 2200, f1: 3400, dur: 0.15, gain: 0.04 });
  }
  function freezeTick(x, y) {
    if (!frz || !alive(frz) || !frz.on) freezeStart(x, y);
    frz.x = x; frz.y = y;
    iceMgr().beam = true;
  }
  function freezeStop() { if (frz) frz.on = false; frz = null; if (ICE.ent) ICE.ent.beam = false; }
  function frzBeamUpdate(dt) {
    const e = this;
    if (!e.on) return false;
    e.t += dt;
    const L = LL();
    eachSolid(e.x, e.y, 4.3, (px, py) => freezePixel(px, py));
    for (let i = 0; i < 2; i++) FX().spark(e.x + rnd(-3, 3), e.y + rnd(-3, 3), rnd(-40, 40), rnd(-50, 10), rnd(0.15, 0.35), Math.random() < 0.5 ? '#e8fbff' : '#9fdcff');
    if (Math.random() < 0.25) FX().smoke(e.x, e.y, 'steam', 1.5, rnd(-6, 6), rnd(-10, -2), rnd(0.6, 1.2));
    if (e.y >= L.gy && Math.random() < 0.3) W().decalDot(e.x + rnd(-3, 3), e.y + rnd(-1, 1), '#d8f2ff');
    AC().touch(e.x, e.y, 6, 'freeze');
    const fires = FX().fires || [];
    for (const f of fires) if (Math.abs(f.x - e.x) < 7 && Math.abs(f.y - e.y) < 7) f.life = Math.min(f.life, 0.2);
    FX().light(e.x, e.y, 24, [170, 230, 255], 0.5, 0.05);
    return true;
  }
  function frzBeamDraw(ctx, t) {
    const e = this, o = U.origin();
    const dx = e.x - o.x, dy = e.y - o.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
    const n = Math.ceil(d);
    for (let i = 0; i <= n; i += 1) {
      const u = i / n, bx = o.x + dx * u, by = o.y + dy * u;
      ctx.fillStyle = '#7fe8ff'; ctx.globalAlpha = 0.5; ctx.fillRect(Math.round(bx), Math.round(by), 1, 1);
      if (i % 2 === 0) {
        const off = Math.sin(i * 0.45 - t * 22) * 2.2;
        ctx.globalAlpha = 0.95; ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(bx + nx * off), Math.round(by + ny * off), 1, 1);
        ctx.fillStyle = '#5fc8ff'; ctx.fillRect(Math.round(bx - nx * off), Math.round(by - ny * off), 1, 1);
      }
    }
    ctx.globalAlpha = 1;
    const x = Math.round(e.x), y = Math.round(e.y), s = 2 + ((t * 10) | 0) % 2;
    ctx.fillStyle = '#e8fbff'; ctx.fillRect(x - s, y, s * 2 + 1, 1); ctx.fillRect(x, y - s, 1, s * 2 + 1);
    ctx.fillStyle = '#9fdcff'; ctx.fillRect(x - 2, y - 2, 1, 1); ctx.fillRect(x + 2, y - 2, 1, 1); ctx.fillRect(x - 2, y + 2, 1, 1); ctx.fillRect(x + 2, y + 2, 1, 1);
  }

  // ---------- 12. gravity gun ----------
  let grav = null;
  const cssCache = new Map();
  const cssOf = c => { let s = cssCache.get(c); if (!s) { s = GU.css32(c); if (cssCache.size < 3000) cssCache.set(c, s); } return s; };
  function gravStart(x, y) {
    if (grav && alive(grav) && grav.mode === 'hold') gravRelease(grav);
    grav = add({ k: 'grav', w: 'gravgun', x, y, vx: 0, vy: 0, t: 0, mode: 'hold', blob: [], rot: 0, update: gravUpdate, draw: gravDraw, drawE: gravDrawE, field: gravField, grab: () => false });
    tone({ type: 'sawtooth', f0: 90, f1: 160, dur: 0.25, gain: 0.06 });
  }
  function gravTick(x, y, dt) {
    if (!grav || !alive(grav) || grav.mode !== 'hold') gravStart(x, y);
    const g = grav;
    if (dt > 0) { g.vx = lerp(g.vx, (x - g.x) / dt, 0.25); g.vy = lerp(g.vy, (y - g.y) / dt, 0.25); }
    g.x = x; g.y = y;
    if (g.blob.length < 300) {
      const r = Math.min(9, 2 + g.t * 7);
      let n = 0;
      eachSolid(x, y, r, (px, py) => {
        if (n >= 18) return;
        const c = W().removePixel(px, py);
        if (c) { n++; FX().debris(px + 0.5, py + 0.5, rnd(-25, 25), rnd(-40, 0), c, null); }
      });
      if (n > 0 && ok('gravrip', 140)) SFX().crumble(x, 200);
      if (n > 0 && Math.random() < 0.3) FX().smoke(x + rnd(-4, 4), y + rnd(-4, 4), 'dust', 2, rnd(-6, 6), rnd(-8, 0), rnd(0.5, 1));
    }
  }
  function gravStop() { if (grav) gravRelease(grav); grav = null; }
  function gravAdd(g, c) {
    const n = g.blob.length;
    g.blob.push({ c, a: n * 2.39996, r: Math.sqrt(n + 1) * 0.62, cs: cssOf(c) });
  }
  function gravRelease(g) {
    if (!g || g.mode !== 'hold') return;
    if (g.blob.length < 3) { g.mode = 'done'; return; }
    let vx = g.vx, vy = g.vy;
    const sp = Math.hypot(vx, vy);
    if (sp < 90) {
      const o = U.origin();
      const dx = g.x - o.x, dy = g.y - o.y, d = Math.hypot(dx, dy) || 1;
      vx = dx / d * 380; vy = dy / d * 380 - 60;
    } else { const k = clamp(sp, 300, 620) / sp; vx *= k; vy *= k; }
    g.vx = vx; g.vy = vy; g.mode = 'fly'; g.t = 0;
    noise({ type: 'bandpass', f0: 300, f1: 1200, q: 1, dur: 0.25, gain: 0.3, pan: pan(g.x) });
    tone({ type: 'square', f0: 220, f1: 80, dur: 0.15, gain: 0.08 });
  }
  function gravField(o, dt) {
    const g = this;
    if (g.mode !== 'hold') return 0;
    const isDeb = typeof o.c === 'number' && o.cs !== undefined;
    const isChunk = !!o.cols;
    if (!isDeb && !isChunk) return 0;
    const dx = g.x - o.x, dy = g.y - o.y, d = Math.hypot(dx, dy);
    if (d > 48) return 0;
    if (isDeb) {
      o.life = Math.max(o.life, 2);
      o.vx += (dx * 70 - o.vx * 7) * dt; o.vy += (dy * 70 - o.vy * 7) * dt - G * dt;
      if (d < 2.5 + Math.sqrt(g.blob.length) * 0.3 && g.blob.length < 320) { gravAdd(g, o.c); return 2; }
      return 1;
    }
    o.vx += (dx * 30 - o.vx * 4) * dt; o.vy += (dy * 30 - o.vy * 4) * dt - 320 * dt;
    if (d < 8 && g.blob.length < 320) {
      const step = Math.max(1, Math.floor(o.n / 160));
      for (let k = 0; k < o.n && g.blob.length < 320; k += step) gravAdd(g, o.cols[k]);
      return 2;
    }
    return 1;
  }
  function gravUpdate(dt) {
    const g = this, L = LL();
    if (g.mode === 'done') return false;
    g.rot += dt * (g.mode === 'fly' ? 6 : 1.6);
    if (g.mode === 'hold') {
      g.t += dt;
      const cur = Wp.LIST[Wp.sel];
      if (!Wp.held || !cur || cur.id !== 'gravgun') { gravRelease(g); return g.mode !== 'done'; }
      FX().light(g.x, g.y, 24 + Math.sqrt(g.blob.length) * 2, [255, 170, 60], 0.4, 0.05);
      if (Math.random() < 0.3) FX().spark(g.x + rnd(-8, 8), g.y + rnd(-8, 8), rnd(-20, 20), rnd(-20, 20), 0.2, '#ffb347');
      return true;
    }
    const wdt = dt * ts();
    if (wdt <= 0) return true;
    g.t += wdt;
    g.vy += G * 0.55 * wdt;
    const nx = g.x + g.vx * wdt, ny = g.y + g.vy * wdt;
    const rb = 1 + Math.sqrt(g.blob.length) * 0.62;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(nx - g.x), Math.abs(ny - g.y))));
    for (let k = 1; k <= n; k++) {
      const qx = g.x + (nx - g.x) * k / n, qy = g.y + (ny - g.y) * k / n;
      if (g.t > 0.04 && (W().solidAt(qx, qy) || W().anySolidNear(qx | 0, qy | 0, Math.max(1, Math.round(rb * 0.5))))) { gravImpact(g, qx, qy, false); return false; }
      if (qy >= L.gy + 8 || W().heapAt(qx, qy + rb * 0.5)) { gravImpact(g, qx, Math.min(qy, L.H - 2), true); return false; }
    }
    g.x = nx; g.y = ny;
    if (Math.random() < 0.5) FX().smoke(g.x, g.y, 'dust', 2, 0, 0, rnd(0.4, 0.8));
    return g.x > -40 && g.x < L.W + 40 && g.y > -200;
  }
  function gravImpact(g, x, y, floor) {
    const n = g.blob.length, r = 3 + Math.sqrt(n) * 0.5;
    if (!floor) W().carve(x, y, r, { debris: Math.min(160, 30 + n / 2), speed: 70, vx: g.vx * 0.25, vy: g.vy * 0.25, scorch: 0.6 });
    else W().crater(x, y, r * 0.8);
    for (const b of g.blob) if (Math.random() < 0.7) FX().debris(x + rnd(-r, r) * 0.5, y + rnd(-r, r) * 0.5, g.vx * 0.2 + rnd(-110, 110), g.vy * 0.1 + rnd(-160, -20), b.c, Math.random() < 0.6 ? null : U.floorFor(y));
    for (let i = 0; i < 10; i++) FX().smoke(x + rnd(-r, r), y + rnd(-r, r), 'dust', rnd(2, 4));
    SFX().thud(x); SFX().crumble(x, n * 6); SFX().boom(x, r * 0.6);
    FX().addShake(Math.min(7, 1 + n / 50));
    AC().blast(x, y, r * 2.8, 220);
    g.mode = 'done';
  }
  function gravDraw(ctx) {
    const g = this;
    if (g.mode === 'done' || !g.blob.length) return;
    // dark rim first so the floating clump reads on any background
    ctx.fillStyle = '#16181c';
    for (let i = 0; i < g.blob.length; i++) {
      const b = g.blob[i], a = b.a + g.rot * (1.4 - b.r * 0.06);
      ctx.fillRect(Math.round(g.x + Math.cos(a) * b.r) - 1, Math.round(g.y + Math.sin(a) * b.r * 0.9) - 1, 3, 3);
    }
    for (let i = 0; i < g.blob.length; i++) {
      const b = g.blob[i], a = b.a + g.rot * (1.4 - b.r * 0.06);
      ctx.fillStyle = b.cs;
      ctx.fillRect(Math.round(g.x + Math.cos(a) * b.r), Math.round(g.y + Math.sin(a) * b.r * 0.9), 1, 1);
    }
  }
  function gravDrawE(ctx, t) {
    const g = this;
    if (g.mode !== 'hold') return;
    const o = U.origin(), rb = 1 + Math.sqrt(g.blob.length) * 0.62 + 3;
    const dx = g.x - o.x, dy = g.y - o.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
    for (let s = 0; s < 3; s++) {
      ctx.fillStyle = s === 1 ? '#ffe0a0' : '#ff9a2a';
      ctx.globalAlpha = s === 1 ? 0.8 : 0.55;
      for (let i = 0; i < d - rb; i += 2) {
        const u = i / d, off = Math.sin(i * 0.22 - t * 14 + s * 2.1) * (2 + s);
        ctx.fillRect(Math.round(o.x + dx * u + nx * off), Math.round(o.y + dy * u + ny * off), 1, 1);
      }
    }
    ctx.globalAlpha = 0.9; ctx.fillStyle = '#ffb347';
    dotRing(ctx, g.x, g.y, rb, rb * 0.9, 24, t * 3, 2);
    ctx.fillStyle = '#ffe0a0'; dotRing(ctx, g.x, g.y, rb + 2, (rb + 2) * 0.9, 24, -t * 2, 3);
    ctx.globalAlpha = 1;
  }

  // ---------- 13. nanobots (grey goo) ----------
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function goo(x, y) {
    let sx = -1, sy = -1;
    for (let r = 0; r <= 8 && sx < 0; r++) for (let k = 0; k < 16 && sx < 0; k++) {
      const a = k / 16 * TAU, qx = Math.round(x + Math.cos(a) * r), qy = Math.round(y + Math.sin(a) * r);
      if (W().solidAt(qx, qy)) { sx = qx; sy = qy; }
    }
    tone({ type: 'square', f0: 180, f1: 1400, dur: 0.25, gain: 0.04, pan: pan(x) });
    tone({ type: 'square', f0: 2400, dur: 0.03, gain: 0.03, delay: 0.3, pan: pan(x) });
    for (let i = 0; i < 16; i++) FX().spark(x, y, rnd(-60, 60), rnd(-80, 10), rnd(0.2, 0.5), Math.random() < 0.5 ? '#e6eaee' : '#9aa3ad');
    if (sx < 0) { FX().smoke(x, y, 'smoke', 2); return; }
    const e = add({ k: 'goo', w: 'goo', t: 0, conv: new Map(), list: [], front: [], total: 0, acc: 0, loop: 'fizz', update: gooUpdate, drawE: gooDrawE });
    gooConvert(e, sx, sy);
  }
  function gooConvert(e, x, y) {
    const i = y * LL().W + x;
    W().tintPixel(x, y, '#383c42', 0.88);
    e.conv.set(i, e.t + rnd(1.3, 3.2));
    if (e.list.length < 6000) e.list.push(i);
    e.front.push(i); e.total++;
  }
  function gooUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    if (W().rb && W().rb.active) return false;
    e.t += wdt;
    if (e.t < 10 && e.total < 4500) {
      e.acc += (90 + e.t * 50) * wdt;
      let tries = 0;
      while (e.acc >= 1 && e.front.length && tries++ < 500) {
        const fi = (Math.random() * e.front.length) | 0, idx = e.front[fi];
        const x = idx % L.W, y = (idx / L.W) | 0;
        let done = false;
        for (let k = 0; k < 3 && !done; k++) {
          const d = N4[(Math.random() * 4) | 0], nx = x + d[0], ny = y + d[1];
          if (nx < 0 || ny < 0 || nx >= L.W || ny >= L.H) continue;
          if (!e.conv.has(ny * L.W + nx) && W().solidAt(nx, ny)) { gooConvert(e, nx, ny); e.acc -= 1; done = true; }
        }
        if (!done) {
          let any = false;
          for (const d of N4) { const nx = x + d[0], ny = y + d[1]; if (nx >= 0 && ny >= 0 && nx < L.W && ny < L.H && !e.conv.has(ny * L.W + nx) && W().solidAt(nx, ny)) { any = true; break; } }
          if (!any) { e.front[fi] = e.front[e.front.length - 1]; e.front.pop(); }
        }
      }
      if (e.acc > 5) e.acc = 5;
    }
    let removed = 0;
    for (const [i, at] of e.conv) {
      if (e.t >= at || (e.t > 10 && Math.random() < wdt * 0.8)) {
        e.conv.delete(i);
        const x = i % L.W, y = (i / L.W) | 0;
        const c = W().removePixel(x, y);
        removed++;
        if (c && Math.random() < 0.06) FX().debris(x, y, rnd(-10, 10), rnd(-15, 5), c, null);
        if (Math.random() < 0.05) FX().spark(x, y, rnd(-20, 20), rnd(-30, 0), rnd(0.1, 0.3), '#cfd6de');
      }
    }
    if (removed && ok('goo', 140)) tone({ type: 'square', f0: rnd(2500, 4200), dur: 0.015, gain: 0.02 });
    return e.conv.size > 0 || (e.t < 10 && e.front.length > 0);
  }
  function gooDrawE(ctx, t) {
    const e = this, L = LL();
    if (e.list.length) {
      for (let k = 0; k < 30; k++) {
        const i = e.list[(Math.random() * e.list.length) | 0];
        if (!e.conv.has(i)) continue;
        const x = i % L.W, y = (i / L.W) | 0;
        ctx.fillStyle = k % 3 === 0 ? '#ffffff' : k % 3 === 1 ? '#cfe8ff' : '#9aa3ad';
        ctx.fillRect(x, y, 1, 1);
        if (k % 7 === 0) { ctx.globalAlpha = 0.5; ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); ctx.globalAlpha = 1; }
      }
    }
    if (e.t < 10 && e.front.length) {
      ctx.fillStyle = (t * 12 | 0) % 2 ? '#9fdcff' : '#e6eaee';
      for (let k = 0; k < 14; k++) { const i = e.front[(Math.random() * e.front.length) | 0]; ctx.fillRect(i % L.W, (i / L.W) | 0, 1, 1); }
    }
  }

  // ---------- 14. UFO: abducts people and cars (and brings them back), then a death ray ----------
  let saucerSpr = null;
  function ufo(x) {
    const L = LL();
    x = clamp(x, 24, L.playW - 24);
    const fromLeft = x > L.playW / 2;
    const e = add({ k: 'ufo', w: 'ufo', tx: x, x: fromLeft ? -40 : L.playW + 40, y: -20, hy: 30, t: 0, phase: 'arrive', taken: [], relT: 0, ray: null, vx: 0, vy: 0, update: ufoUpdate, draw: ufoDraw, drawE: ufoDrawE });
    e.sx0 = e.x;
    e.cleanup = () => ufoRestore(e);
    guard(e);
    for (let i = 0; i < 6; i++) tone({ type: 'sine', f0: i % 2 ? 900 : 620, f1: i % 2 ? 620 : 900, dur: 0.18, gain: 0.05, delay: i * 0.18 });
  }
  function laneOf(c) { const L = LL(); return c.lane === 0 ? L.carLaneFar : L.carLaneNear; }
  function ufoLand(a) {
    const o = a.o;
    a.done = true;
    if (a.car) { o.state = 'drive'; o.ang = 0; o.y = laneOf(o); o.cur = 0; o.fade = undefined; o.pbUfo = null; }
    else { o.state = 'flee'; o.ang = 0; o.y = o.ly; o.alpha = 1; o.sp = rnd(50, 70); o.dir = Math.random() < 0.5 ? -1 : 1; o.bubble = 1.6; o.bubbleCh = '?'; o.pbUfo = null; }
  }
  function ufoRestore(e) { for (const a of e.taken) if (!a.done && !a.lost && (a.o.state === 'ufo' || a.o.state === 'inhole')) ufoLand(a); }
  function ufoUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    const bottom = L.gy + 20;
    if (e.phase === 'arrive') {
      const k = Math.min(1, e.t / 1.2), s = ease(k);
      e.x = lerp(e.sx0, e.tx, s); e.y = lerp(-20, e.hy, s) + Math.sin(e.t * 9) * (1 - k) * 4;
      if (k >= 1) { e.phase = 'beam'; e.t = 0; tone({ type: 'sine', f0: 300, f1: 320, dur: 4, gain: 0.05, a: 0.4 }); }
    } else if (e.phase === 'beam' || e.phase === 'ray') {
      e.x = e.tx + Math.sin(e.t * 1.3) * 2; e.y = e.hy + Math.sin(e.t * 2.1) * 1.5;
      if (e.phase === 'beam') {
        for (const s of AC().students) {
          if (!busyFree(s) || s.pbUfo === e || s.y <= e.y) continue;
          const hw = 5 + 19 * (s.y - e.y) / (bottom - e.y);
          if (Math.abs(s.x - e.x) < hw) { s.state = 'ufo'; s.pbUfo = e; s.vx = 0; s.vy = 0; s.ang = 0; s.frozen = 0; s.bubble = 1.2; s.bubbleCh = '!'; e.taken.push({ o: s, car: false, up: true }); }
        }
        for (const c of AC().cars) {
          if (c.pbUfo === e || (c.state !== 'drive' && c.state !== 'wreck')) continue;
          if (Math.abs(c.x - e.x) < 22) { c.state = 'ufo'; c.pbUfo = e; c.ang = 0; c.va = rnd(-1.5, 1.5); c.frozen = 0; c.fade = undefined; c.pbFloat = false; e.taken.push({ o: c, car: true, up: true }); }
        }
        if (e.t > 4) { e.phase = 'ray'; e.t = 0; e.loop = 'laser'; e.ray = null; tone({ type: 'sawtooth', f0: 1200, f1: 300, dur: 0.4, gain: 0.06 }); }
      } else {
        // death ray sweeping over the building
        const k = e.t / 3;
        const rx = clamp(e.tx + Math.sin(e.t * 2.1 - 1.2) * 90, 4, L.playW - 4);
        const ry = L.gy - 14 - 44 * (0.5 + 0.5 * Math.sin(e.t * 3.3));
        if (e.ray) W().carveLine(e.ray[0], e.ray[1], rx, ry, 2.2, { debris: 2, speed: 50, scorch: 1.8, core: 1.6 });
        e.ray = [rx, ry];
        for (let i = 0; i < 3; i++) FX().spark(rx, ry, rnd(-70, 70), rnd(-90, 10), rnd(0.15, 0.4), Math.random() < 0.5 ? '#d8ffb0' : null);
        if (Math.random() < 0.3) FX().smoke(rx, ry, 'dark', 2, rnd(-4, 4), rnd(-16, -6), rnd(1, 2));
        if (Math.random() < 0.03) FX().fireAt(rx, ry, rnd(3, 5));
        if (ry >= L.gy) W().scorchFloor(rx, ry, 2);
        AC().touch(rx, ry, 4, 'zap');
        FX().light(rx, ry, 30, [140, 255, 120], 0.6, 0.05);
        if (k >= 1) { e.phase = 'drop'; e.t = 0; e.loop = null; e.relT = 0; }
      }
    } else if (e.phase === 'drop') {
      e.x = e.tx + Math.sin(e.t * 1.3) * 2;
      e.relT -= wdt;
      if (e.relT <= 0) {
        const a = e.taken.find(q => !q.lost && !q.done && q.up);
        if (a) {
          e.relT = 0.18;
          a.up = false;
          const o = a.o;
          if (o.state === 'inhole') o.state = 'ufo';
          if (a.car) o.fade = undefined;
          o.x = e.x + rnd(-4, 4); o.y = e.y + 8;
          if (ok('ufodrop', 120)) tone({ type: 'sine', f0: 900, f1: 500, dur: 0.15, gain: 0.04 });
        }
      }
      if (e.taken.every(q => q.lost || q.done) && e.t > 0.6) { e.phase = 'leave'; e.t = 0; tone({ type: 'sine', f0: 400, f1: 2400, dur: 0.8, gain: 0.06 }); }
    } else if (e.phase === 'leave') {
      e.vx += (e.sx0 < e.tx ? -1 : 1) * 260 * wdt; e.vy -= 160 * wdt;
      e.x += e.vx * wdt; e.y += e.vy * wdt;
      if (e.y < -40 || e.x < -60 || e.x > L.W + 60) { finish(e); return false; }
    }
    // people and cars inside the beam
    for (const a of e.taken) {
      if (a.done || a.lost) continue;
      const o = a.o;
      if (o.state !== 'ufo' && o.state !== 'inhole') { a.lost = true; o.pbUfo = null; continue; }
      if (a.up) {
        if (o.state === 'inhole' || (a.car && o.fade === 0)) continue;
        o.y -= (a.car ? 38 : 52) * wdt;
        o.x += (e.x - o.x) * Math.min(1, wdt * 1.5);
        if (a.car) o.ang += o.va * wdt;
        if (o.y < e.y + 9) { if (a.car) o.fade = 0; else o.state = 'inhole'; }
      } else {
        const ty = a.car ? laneOf(o) : o.ly;
        o.y += 60 * wdt;
        if (a.car) o.ang *= Math.max(0, 1 - wdt * 3);
        if (o.y >= ty) ufoLand(a);
      }
    }
    return true;
  }
  function ufoDraw(ctx, t) {
    const e = this;
    if (!saucerSpr) {
      saucerSpr = sprite([
        '.........ccccc.........',
        '.......ccwccccc........',
        '......ccwcccGcc........',
        '......cccccGGGc........',
        '....sssssssssssss......',
        '..lllllllllllllllll....',
        'eeeeeeeeeeeeeeeeeeeeeee',
        '..ggggggggggggggggg....',
        '.....kkkkkkkkkkkkk.....',
        '........kkkkkkk........',
      ].map(r => r.padEnd(23, '.')), { c: '#7fd0e4', w: '#e8fbff', G: '#5fbf4a', s: '#e6eaee', l: '#c3c9cf', e: '#8b939b', g: '#5b606a', k: '#2e3138' });
    }
    ctx.drawImage(saucerSpr.c, Math.round(e.x - 11), Math.round(e.y - 6));
  }
  function ufoDrawE(ctx, t) {
    const e = this, L = LL(), x = Math.round(e.x), y = Math.round(e.y);
    for (let i = 0; i < 6; i++) { ctx.fillStyle = ((t * 6 | 0) + i) % 3 === 0 ? '#ffd23f' : ((t * 6 | 0) + i) % 3 === 1 ? '#ff4a4a' : '#7fe8ff'; ctx.fillRect(x - 10 + i * 4, y, 1, 1); }
    const beamOn = (e.phase === 'beam' || e.phase === 'ray') || (e.phase === 'drop' && e.taken.some(q => !q.done && !q.lost));
    if (beamOn) {
      const bottom = L.gy + 20, col = e.phase === 'drop' ? '#b8ffb0' : '#9ff3ff';
      for (let yy = y + 4; yy < bottom; yy++) {
        const hw = Math.round(5 + 19 * (yy - y) / (bottom - y));
        ctx.globalAlpha = ((yy + (t * 40 | 0)) % 8 < 2) ? 0.3 : 0.15;
        ctx.fillStyle = col; ctx.fillRect(x - hw, yy, hw * 2 + 1, 1);
      }
      ctx.globalAlpha = 1; ctx.fillStyle = '#e8fbff'; ctx.fillRect(x - 3, y + 3, 7, 1);
    }
    if (e.phase === 'ray' && e.ray) {
      const [rx, ry] = e.ray;
      ctx.globalAlpha = 0.6; ctx.fillStyle = '#5fdc3a'; pline(ctx, x, y + 4, rx, ry, 3);
      ctx.globalAlpha = 1; ctx.fillStyle = '#eaffd0'; pline(ctx, x, y + 4, rx, ry, 1);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(rx) - 1, Math.round(ry) - 1, 3, 3);
    }
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // ПРИКОЛЫ
  // =====================================================================
  function clang(x) {
    const p = pan(x);
    tone({ type: 'triangle', f0: 1240, dur: 0.9, gain: 0.16, pan: p });
    tone({ type: 'sine', f0: 2470, dur: 0.6, gain: 0.07, pan: p });
    tone({ type: 'square', f0: 610, f1: 560, dur: 0.12, gain: 0.05, pan: p });
    noise({ type: 'highpass', f0: 3000, dur: 0.06, gain: 0.2, pan: p });
    SFX().thud(x);
  }
  function boing(x) { tone({ type: 'sine', f0: 180, f1: 620, dur: 0.25, gain: 0.12, pan: pan(x) }); tone({ type: 'sine', f0: 620, f1: 300, dur: 0.2, gain: 0.06, delay: 0.22, pan: pan(x) }); }

  // A falling heavy object: straight down to the click point (falling in front of the facade). If the click point
  // is empty it keeps falling until it meets the building or the floor.
  function dropper(e, wdt, accel, vmax) {
    e.vy = Math.min(vmax, e.vy + accel * wdt);
    const step = e.vy * wdt, n = Math.max(1, Math.ceil(step));
    for (let i = 0; i < n; i++) {
      e.y += step / n;
      if (!e.past && e.y >= e.ty) {
        e.past = true;
        if (W().solidAt(e.x, e.ty) || e.ty >= LL().gy) { e.y = e.ty; return e.ty >= LL().gy ? 'floor' : 'wall'; }
      }
      if (e.past) {
        if (e.y >= e.f) { e.y = e.f; return 'floor'; }
        let c = 0;
        for (let k = -4; k <= 4; k += 2) if (W().solidAt(e.x + k, e.y)) c++;
        if (c >= 2) return 'wall';
      }
    }
    return null;
  }

  // ---------- 15. anvil ----------
  let anvilSpr = null;
  function anvil(x, y) {
    const L = LL();
    if (!anvilSpr) anvilSpr = sprite([
      '.....kkkkkkkkkkkkkkkkkk',
      'kkkkkkllllllllllllllllk',
      '.khhhhhhgggggggggggggdk',
      '...kkkhhgggggggggggggdk',
      '......kkkhgggggggggdkkk',
      '.........khggggggdk....',
      '.........khggggggdk....',
      '........khgggggggdk....',
      '.......khgggggggggdk...',
      '......khgggggggggggdk..',
      '......kdddddddddddddk..',
      '......kkkkkkkkkkkkkkk..',
    ], { k: '#16181c', l: '#b8bec8', h: '#737883', g: '#4a4e56', d: '#33363c' });
    const dur = Math.sqrt(2 * (Math.max(y, 20) + 14) / 700) + 0.1;
    SFX().whistle(x, dur);
    add({ k: 'anvil', w: 'anvil', x: Math.round(x), y: -14, vy: 40, ty: y, f: y >= L.gy ? y : U.floorFor(y), past: false, phase: 'fall', t: 0, sq: 0, crush: 0, flats: [], update: anvilUpdate, draw: anvilDraw });
  }
  function anvilUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.sq = Math.max(0, e.sq - wdt * 3);
    if (e.star > 0) e.star -= wdt;
    if (e.phase === 'fall') {
      const hit = dropper(e, wdt, 700, 520);
      if (hit === 'wall') {
        e.phase = 'crush'; e.crush = rnd(14, 20); clang(e.x); e.sq = 1; e.star = 0.25;
        FX().addShake(4.5);
        for (let i = 0; i < 12; i++) FX().smoke(e.x + rnd(-12, 12), e.y, 'dust', rnd(2, 3.5), rnd(-24, 24), rnd(-14, -2));
      } else if (hit === 'floor') {
        anvilFloor(e);
      }
    } else if (e.phase === 'crush') {
      const d = Math.min(e.crush, 150 * wdt);
      const y0 = Math.floor(e.y), y1 = Math.floor(e.y + d);
      for (let row = y0; row <= y1; row++) for (let xx = e.x - 10; xx <= e.x + 10; xx++) {
        const c = W().removePixel(xx, row);
        if (c && Math.random() < 0.3) FX().debris(xx, row, (xx - e.x) * rnd(6, 14), rnd(-60, -10), c, null);
      }
      e.y += d; e.crush -= d;
      if (ok('anvcr', 120)) SFX().crumble(e.x, 400);
      let c = 0;
      for (let k = -6; k <= 6; k += 2) if (W().solidAt(e.x + k, e.y + 1)) c++;
      if (e.crush <= 0) { e.phase = 'rest'; e.t = 0; }
      else if (c < 2) { e.phase = 'fall'; e.past = true; e.vy = 60; }
      if (e.y >= e.f) anvilFloor(e);
    } else if (e.phase === 'rest') {
      if (e.t > 1.3) {
        e.phase = 'gone'; e.t = 0;
        for (let i = 0; i < 12; i++) FX().smoke(e.x + rnd(-8, 8), e.y - rnd(0, 9), i % 2 ? 'dust' : 'smoke', rnd(2, 4), rnd(-15, 15), rnd(-20, -5), rnd(0.6, 1.2));
        SFX().pop(e.x);
      }
    } else if (e.phase === 'gone') {
      if (e.t > 0.8) {
        for (const f of e.flats) { const s = f.s; if (s.state === 'inhole') { s.state = 'flee'; s.y = s.ly; s.sp = rnd(55, 75); s.dir = Math.random() < 0.5 ? -1 : 1; s.bubble = 1.4; s.bubbleCh = '!'; } }
        if (e.flats.length) boing(e.x);
        e.flats.length = 0;
        return false;
      }
    }
    return e.y < L.H + 20;
  }
  function anvilFloor(e) {
    const L = LL();
    e.y = e.f; e.phase = 'rest'; e.t = 0; e.sq = 1; e.star = 0.25;
    W().crater(e.x, e.y, 7);
    FX().ring(e.x, e.y, 26, 120, '#d8d0c0');
    for (let i = 0; i < 14; i++) FX().smoke(e.x + rnd(-10, 10), e.y, 'dust', rnd(2, 3.5), rnd(-30, 30), rnd(-16, -2));
    FX().addShake(5);
    clang(e.x);
    for (const s of AC().students) {
      if (Math.abs(s.x - e.x) < 11 && Math.abs(s.y - e.y) < 6 && (s.state === 'walk' || s.state === 'idle' || s.state === 'phone' || s.state === 'flee' || s.state === 'down' || s.state === 'approach' || s.state === 'exit')) {
        s.state = 'inhole'; e.flats.push({ s });
      }
    }
    AC().blast(e.x, e.y, 26, 150, { soft: true });
    if (e.y > L.gy + 26) for (const c of AC().cars) if (Math.abs(c.x - e.x) < 12 && Math.abs(c.y - e.y) < 6) AC().blast(c.x, c.y, 8, 220);
  }
  function anvilDraw(ctx) {
    const e = this;
    for (const f of e.flats) {
      const s = f.s;
      if (s.state !== 'inhole' || !s.sheet) continue;
      ctx.drawImage(s.sheet, 0, 0, 7, 11, Math.round(s.x) - 5, Math.round(s.y) - 1, 11, 2);
      if (e.phase === 'gone') { ctx.fillStyle = '#ffe14a'; const a = e.t * 9; ctx.fillRect(Math.round(s.x + Math.cos(a) * 4), Math.round(s.y - 4 + Math.sin(a)), 1, 1); }
    }
    if (e.phase === 'gone') return;
    const sx = 1 + 0.3 * e.sq, sy = 1 - 0.3 * e.sq;
    const w = Math.round(anvilSpr.w * sx), h = Math.max(3, Math.round(anvilSpr.h * sy));
    ctx.drawImage(anvilSpr.c, Math.round(e.x - w / 2), Math.round(e.y - h), w, h);
    if (e.star > 0) {
      // cartoon impact burst
      const k = 1 - e.star / 0.25, x = Math.round(e.x), y = Math.round(e.y);
      ctx.fillStyle = k < 0.5 ? '#ffffff' : '#ffd23f';
      for (let i = 0; i < 8; i++) {
        const a = Math.PI + (i / 7) * Math.PI, r0 = 8 + k * 10, r1 = r0 + 4;
        pline(ctx, x + Math.cos(a) * r0 * 1.4, y + Math.sin(a) * r0 * 0.6, x + Math.cos(a) * r1 * 1.4, y + Math.sin(a) * r1 * 0.6, 1);
      }
    }
  }

  // ---------- 16. boulder ----------
  function boulder(x, y) {
    const L = LL(), r = 11;
    const onBase = y < L.gy + 4;
    const cy = onBase ? L.gy - r + 3 : clamp(y, L.gy + 6, L.H - 4) - r + 1;
    SFX().crumble(L.playW, 900);
    AC().blast(L.playW, cy, 1, 1, {});
    add({ k: 'boulder', w: 'boulder', x: L.playW + r + 6, cy, r, sp: 165, by: 0, vby: 0, ang: 0, t: 0, loop: 'rumble', update: boulderUpdate, draw: boulderDraw });
  }
  function boulderUpdate(dt) {
    const e = this, wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.sp = Math.min(165, e.sp + 40 * wdt);
    e.x -= e.sp * wdt; e.ang -= e.sp * wdt / e.r;
    if (e.by < 0 || e.vby < 0) {
      e.vby += G * wdt; e.by += e.vby * wdt;
      if (e.by >= 0) { e.by = 0; if (e.vby > 60) { SFX().thud(e.x); FX().addShake(1.5); for (let i = 0; i < 4; i++) FX().smoke(e.x + rnd(-6, 6), e.cy + e.r, 'dust', rnd(2, 3)); } e.vby = 0; }
    } else if (Math.random() < wdt * 1.3) e.vby = -rnd(50, 110);
    const cx = e.x, cy = e.cy + e.by;
    const n = W().carve(cx - 2, cy, e.r + 0.8, { debris: 24, speed: 55, vx: -e.sp * 0.6, vy: -50, core: e.r - 1, scorch: 0 });
    if (n > 0) {
      e.sp = Math.max(80, e.sp - n * 0.15);
      if (n > 5 && ok('bould', 160)) { SFX().crumble(cx, n * 8); SFX().thud(cx); FX().addShake(1.4); for (let i = 0; i < 3; i++) FX().smoke(cx - e.r, cy + rnd(-e.r, e.r), 'dust', rnd(2, 3.5), rnd(-20, 0), rnd(-14, -2)); }
    }
    if (Math.random() < 0.3) FX().smoke(cx + rnd(0, e.r), e.cy + e.r, 'dust', rnd(1.5, 2.5), rnd(5, 20), rnd(-8, -2), rnd(0.5, 1));
    AC().blast(cx, cy + 3, e.r + 5, 260, { noPanic: true });
    return e.x > -e.r - 12;
  }
  function boulderDraw(ctx) {
    const e = this, x = e.x, y = e.cy + e.by, r = e.r;
    ctx.globalAlpha = 0.3; ell(ctx, x, e.cy + r, r * (1 + e.by / 60), 2, '#000000'); ctx.globalAlpha = 1;
    ell(ctx, x, y, r + 1, r + 1, '#201b17');
    ell(ctx, x, y, r, r, '#4e443c');
    ell(ctx, x - 0.8, y - 0.8, r - 1.2, r - 1.2, '#6b5f55');
    ell(ctx, x - 3, y - 3, r * 0.45, r * 0.4, '#857868');
    for (let i = 0; i < 6; i++) {
      const a = e.ang + i * 1.047, d = i % 2 ? r * 0.55 : r * 0.3;
      const px = Math.round(x + Math.cos(a) * d), py = Math.round(y + Math.sin(a) * d);
      ctx.fillStyle = i % 3 === 0 ? '#3e362f' : '#5a4e44';
      ctx.fillRect(px, py, 2, 1);
      if (i % 2) ctx.fillRect(px + (Math.cos(a) > 0 ? 1 : -1), py + 1, 1, 1);
    }
    ctx.fillStyle = '#9a8c7a'; ctx.fillRect(Math.round(x - r * 0.5), Math.round(y - r * 0.6), 2, 1);
  }

  // ---------- 17. bowling ball ----------
  function bowling(x, y) {
    const L = LL();
    const ly = clamp(y, L.laneTop, L.laneBot);
    noise({ type: 'lowpass', f0: 260, f1: 140, dur: 2.0, gain: 0.3, a: 0.1, pan: pan(L.playW) });
    add({ k: 'bowl', w: 'bowling', x: L.playW + 6, y: ly, vx: -240, ang: 0, hits: 0, t: 0, striked: false, update: bowlUpdate, draw: bowlDraw });
  }
  function bowlUpdate(dt) {
    const e = this, wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    e.x += e.vx * wdt; e.ang += e.vx * wdt / 3.5;
    for (const s of AC().students) {
      if (s.pbPin === e || !busyFree(s) || s.state === 'fly') continue;
      if (Math.abs(s.x - e.x) < 5 && Math.abs(s.y - e.y) < 5) {
        s.pbPin = e; e.hits++;
        AC().launch(s, e.vx * rnd(0.15, 0.45) + rnd(-60, 60), -rnd(170, 290), rnd(-25, 25));
        const p = pan(s.x);
        if (e.hits === 1) noise({ type: 'bandpass', f0: 1600, q: 0.8, dur: 0.35, gain: 0.35, pan: p });
        for (let i = 0; i < (e.hits === 1 ? 4 : 2); i++) tone({ type: 'triangle', f0: rnd(500, 900), dur: 0.05, gain: 0.08, delay: i * 0.04, pan: p });
        for (let i = 0; i < 6; i++) FX().spark(s.x, s.y - 5, rnd(-80, 80), rnd(-120, -20), rnd(0.2, 0.4), '#ffffff');
        e.vx *= 0.96;
      }
    }
    if (e.hits >= 3 && !e.striked) {
      e.striked = true;
      [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'square', f0: f, dur: 0.12, gain: 0.05, delay: 0.1 + i * 0.1 }));
      for (let i = 0; i < 24; i++) FX().glow(e.x + rnd(-10, 10), e.y - rnd(4, 20), Math.random() < 0.5 ? '#ffd23f' : '#fff3b0', rnd(0.6, 1.2));
    }
    if (ok('bowlroll', 200) && Math.random() < 0.5) noise({ type: 'lowpass', f0: 200, dur: 0.2, gain: 0.08, pan: pan(e.x) });
    return e.x > -12;
  }
  function bowlDraw(ctx) {
    const e = this, x = e.x, y = e.y - 3.5;
    ctx.globalAlpha = 0.3; ell(ctx, x, e.y, 4, 1, '#000000'); ctx.globalAlpha = 1;
    ell(ctx, x, y, 3.6, 3.6, '#1c1f5e');
    ell(ctx, x - 0.4, y - 0.4, 2.9, 2.9, '#2b2f8f');
    ctx.fillStyle = '#8a92f0'; ctx.fillRect(Math.round(x - 2), Math.round(y - 2), 1, 1);
    ctx.fillStyle = '#0c0d22';
    for (let i = 0; i < 3; i++) {
      const a = e.ang + i * 0.55, px = x + Math.cos(a) * 1.6, py = y + Math.sin(a) * 1.6;
      if (Math.cos(a) > -0.6) ctx.fillRect(Math.round(px), Math.round(py), 1, 1);
    }
  }

  // ---------- 18. paint bombs ----------
  const PAINTS = ['#ff3fa4', '#ffd23f', '#35d0ff', '#7dff4a', '#b07aff', '#ff7b1c', '#ff4040', '#3fffd2'];
  function paint(x, y) {
    const cols = PAINTS.slice().sort(() => Math.random() - 0.5);
    for (let i = 0; i < 3; i++) paintBomb(x + (i ? rnd(-16, 16) : 0), y + (i ? rnd(-10, 10) : 0), cols[i], i * 0.12);
  }
  function paintBomb(tx, ty, col, delay) {
    const o = U.origin();
    const dist = Math.hypot(tx - o.x, ty - o.y);
    add({
      k: 'paintb', w: 'paint', x: o.x, y: o.y, ox: o.x, oy: o.y, tx, ty, tt: clamp(dist / 280, 0.4, 0.95), lift: Math.min(70, dist * 0.25), t: -delay, col, mode: 0, vy: 0, update(dt) {
        const e = this, wdt = dt * ts();
        if (wdt <= 0) return true;
        e.t += wdt;
        if (e.t < 0) return true;
        if (!e.thrown) { e.thrown = true; SFX().throwIt(e.tx); }
        const L = LL();
        if (e.mode === 0) {
          const k = Math.min(1, e.t / e.tt);
          e.x = lerp(e.ox, e.tx, k); e.y = lerp(e.oy, e.ty, k) - Math.sin(k * Math.PI) * e.lift;
          if (k < 1) return true;
          if (W().anySolidNear(e.tx | 0, e.ty | 0, 1) || e.ty >= L.gy) { splat(e.tx, e.ty, e.col); return false; }
          e.mode = 1; e.vy = 60; e.f = U.floorFor(e.ty);
          return true;
        }
        e.vy += G * wdt; e.y += e.vy * wdt;
        if (W().solidAt(e.x, e.y)) { splat(e.x, e.y, e.col); return false; }
        if (e.y >= e.f) { splat(e.x, e.f, e.col); return false; }
        return true;
      },
      draw(ctx) {
        if (this.t < 0) return;
        const x = Math.round(this.x), y = Math.round(this.y);
        ctx.fillStyle = this.col; ctx.fillRect(x - 1, y - 1, 3, 3); ctx.fillRect(x, y - 2, 1, 1);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y - 1, 1, 1);
      },
    });
  }
  function paintSheet(src, col, cw, ch, cols, rows, mirrorOdd) {
    const c = GU.mk(src.width, src.height);
    c.x.drawImage(src, 0, 0);
    c.x.globalCompositeOperation = 'source-atop'; c.x.fillStyle = col;
    const spots = [];
    for (let i = 0; i < 5; i++) spots.push([(Math.random() * cw) | 0, 1 + ((Math.random() * (ch - 1)) | 0), Math.random() < 0.5 ? 2 : 1, Math.random() < 0.5 ? 2 : 1]);
    for (let r = 0; r < rows; r++) for (let f = 0; f < cols; f++) for (const [sx, sy, w, h] of spots) {
      const mx = (mirrorOdd ? r % 2 : f % 2) ? cw - sx - w : sx;
      c.x.fillRect(f * cw + mx, r * ch + sy, w, h);
    }
    c.x.globalCompositeOperation = 'source-over';
    return c.c;
  }
  function splat(x, y, col) {
    const L = LL();
    const r = rnd(5.5, 8.5);
    const onWall = W().anySolidNear(x | 0, y | 0, 2) && y < L.gy;
    const lobes = [];
    for (let i = 0; i < 12; i++) lobes.push(rnd(0.65, 1.15));
    const radAt = a => { const f = (a / TAU) * 12, i = Math.floor(f) % 12, j = (i + 1) % 12, u = f - Math.floor(f); return r * lerp(lobes[i], lobes[j], u); };
    if (onWall) {
      const m = Math.ceil(r * 1.3);
      for (let yy = -m; yy <= m; yy++) for (let xx = -m; xx <= m; xx++) {
        const d = Math.hypot(xx, yy), R = radAt(Math.atan2(yy, xx) + Math.PI);
        if (d <= R && W().solidAt(x + xx, y + yy)) W().tintPixel(x + xx, y + yy, col, d < R * 0.7 ? 0.82 : 0.6);
      }
      for (let i = 0; i < 7; i++) {
        const a = rnd(0, TAU), l = r + rnd(2, 7);
        for (let s = r * 0.8; s < l; s += 1) { const px = x + Math.cos(a) * s, py = y + Math.sin(a) * s; if (W().solidAt(px, py)) W().tintPixel(px, py, col, 0.65); }
        const ex = x + Math.cos(a) * (l + 2), ey = y + Math.sin(a) * (l + 2);
        if (W().solidAt(ex, ey)) W().tintPixel(ex, ey, col, 0.7);
      }
      for (let i = 0; i < 4; i++) {
        const dx = Math.round(rnd(-r * 0.7, r * 0.7)), y0 = Math.round(y + r * 0.5), len = rnd(3, 11);
        for (let k = 0; k < len; k++) { if (!W().solidAt(x + dx, y0 + k)) break; W().tintPixel(x + dx, y0 + k, col, 0.7 - k * 0.03); }
      }
    } else {
      const fy = Math.max(y, L.gy + 1), rx = r * 1.4, ry = Math.max(1.5, r * 0.4);
      for (let yy = -Math.ceil(ry); yy <= Math.ceil(ry); yy++) for (let xx = -Math.ceil(rx); xx <= Math.ceil(rx); xx++) {
        const a = Math.atan2(yy / ry, xx / rx) + Math.PI, R = radAt(a) / r;
        if ((xx * xx) / (rx * rx) + (yy * yy) / (ry * ry) <= R * R) W().decalDot(x + xx, fy + yy, col);
      }
    }
    for (let i = 0; i < 14; i++) FX().drop(x, y, rnd(-90, 90), rnd(-120, -20), col);
    for (const s of AC().students) {
      if (!busyFree(s) || !s.sheet) continue;
      if (Math.hypot(s.x - x, s.y - 5 - y) < r + 5) {
        s.sheet = paintSheet(s.sheet, col, 7, 11, 6, 4, true);
        s.bubble = 1.2; s.bubbleCh = '!';
        if (s.state === 'walk' || s.state === 'idle' || s.state === 'phone') AC().flee(s, x);
      }
    }
    for (const c of AC().cars) {
      if (!c.spr || c.state === 'gone') continue;
      if (Math.abs(c.x - x) < c.spr.w / 2 + r && Math.abs(c.y - 4 - y) < r + 4) c.spr = { c: paintSheet(c.spr.c, col, c.spr.w, c.spr.h, 2, 1, false), w: c.spr.w, h: c.spr.h };
    }
    noise({ type: 'lowpass', f0: 900, f1: 200, dur: 0.15, gain: 0.35, pan: pan(x) });
    tone({ type: 'sine', f0: 300, f1: 80, dur: 0.08, gain: 0.1, pan: pan(x) });
  }

  // ---------- 19. piano ----------
  let pianoSpr = null;
  function piano(x, y) {
    const L = LL();
    if (!pianoSpr) pianoSpr = sprite([
      '.vvvvvvvvvvvvvvvv.',
      'vnnnnnnnnnnnnnnnnv',
      'vnbbbbbbbbbbbbbbnv',
      'vnbnnnnnnnnnnnnbnv',
      'vnbnnnyyyyyynnnbnv',
      'vnbnnnnnnnnnnnnbnv',
      'vnbbbbbbbbbbbbbbnv',
      'vvvvvvvvvvvvvvvvvv',
      'wkwkwwkwkwkwwkwkww',
      'wkwkwwkwkwkwwkwkww',
      'wwwwwwwwwwwwwwwwww',
      'vvvvvvvvvvvvvvvvvv',
      '.vnnnnnnnnnnnnnnv.',
      '.vn............nv.',
      '.vv............vv.',
    ], { v: '#2a1a10', n: '#4a2c18', b: '#6a4426', w: '#f2efe6', k: '#15161a', y: '#d8b04a' });
    const dur = Math.sqrt(2 * (Math.max(y, 20) + 20) / 600) + 0.1;
    SFX().whistle(x, dur);
    add({ k: 'piano', w: 'piano', x: Math.round(x), y: -20, vy: 30, ty: y, f: y >= L.gy ? y : U.floorFor(y), past: false, ang: rnd(-0.2, 0.2), va: rnd(-0.8, 0.8), update: pianoUpdate, draw: pianoDraw });
  }
  function pianoUpdate(dt) {
    const e = this, wdt = dt * ts();
    if (wdt <= 0) return true;
    e.ang += e.va * wdt;
    const hit = dropper(e, wdt, 600, 480);
    if (hit) { pianoBreak(e.x, e.y, hit === 'wall'); return false; }
    return e.y < LL().H + 20;
  }
  function pianoDraw(ctx) {
    const e = this;
    ctx.save(); ctx.translate(Math.round(e.x), Math.round(e.y - pianoSpr.h / 2)); ctx.rotate(e.ang);
    ctx.drawImage(pianoSpr.c, -Math.round(pianoSpr.w / 2), -Math.round(pianoSpr.h / 2));
    ctx.restore();
  }
  function pianoBreak(x, y, onWall) {
    const L = LL();
    if (onWall) W().carve(x, y - 3, 7.5, { debris: 70, speed: 70 });
    else W().crater(x, y, 6);
    const p = pan(x);
    [65.4, 98, 138.6, 155.6, 233.1, 277.2, 370].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 1.6, gain: 0.05 + (i === 0 ? 0.03 : 0), pan: p }));
    tone({ type: 'square', f0: 65.4, dur: 0.8, gain: 0.04, pan: p });
    noise({ type: 'bandpass', f0: 900, f1: 300, dur: 0.35, gain: 0.4, pan: p });
    tone({ type: 'sine', f0: 300, f1: 110, dur: 0.6, gain: 0.08, pan: p });
    for (let i = 0; i < 7; i++) tone({ type: 'triangle', f0: [523, 587, 659, 784, 880, 988, 1175][(Math.random() * 7) | 0], dur: 0.25, gain: 0.04, delay: 0.08 + i * rnd(0.05, 0.1), pan: p });
    const fy = Math.max(y, L.gy + 1);
    const fo = () => ({ f: onWall ? U.floorFor(y) : clamp(fy + rnd(-3, 6), L.gy + 1, L.H - 2) });
    for (let i = 0; i < 16; i++) piece(x + rnd(-8, 8), y - rnd(2, 10), rnd(-120, 120), rnd(-240, -80), 1, 3, '#f2efe6', fo());
    for (let i = 0; i < 9; i++) piece(x + rnd(-8, 8), y - rnd(2, 10), rnd(-110, 110), rnd(-220, -80), 1, 2, '#15161a', fo());
    for (let i = 0; i < 14; i++) piece(x + rnd(-8, 8), y - rnd(2, 12), rnd(-100, 100), rnd(-200, -60), Math.random() < 0.5 ? 3 : 2, 2, pick(['#4a2c18', '#6a4426', '#2a1a10']), fo());
    for (let i = 0; i < 4; i++) piece(x + rnd(-6, 6), y - rnd(2, 10), rnd(-90, 90), rnd(-220, -100), 1, 5, '#d8b04a', Object.assign(fo(), { va: rnd(-20, 20) }));
    for (let i = 0; i < 14; i++) FX().smoke(x + rnd(-9, 9), y - rnd(0, 8), 'dust', rnd(2, 4), rnd(-25, 25), rnd(-18, -4));
    FX().addShake(4.5);
    AC().blast(x, y, 24, 170, { soft: true });
  }

  // =====================================================================
  // АНИМЕ (fan tributes)
  // =====================================================================

  // ---------- 20. Malevolent Shrine ----------
  let shrineSpr = null;
  function buildShrine() {
    const O = 40, w = 116, h = 132 + O, c = GU.mk(w, h), x = c.x, cx = 58;
    const D = '#16060a', E = '#4a0e14', B = '#bfae92', K = '#0a0204';
    const R = (col, x0, y0, ww, hh) => { x.fillStyle = col; x.fillRect(x0, y0 + O, ww, hh); };
    // great curved horns rising above the roofs
    for (let i = 0; i < 44; i++) {
      const k = i / 43, th = k < 0.3 ? 4 : k < 0.6 ? 3 : k < 0.85 ? 2 : 1;
      const hx = 12 + k * 28 + Math.sin(k * 2.4) * 5, hy = 32 - k * (O + 30) + k * k * 8;
      R(D, Math.round(cx - hx - th / 2), Math.round(hy), th, 2); R(D, Math.round(cx + hx - th / 2), Math.round(hy), th, 2);
      if (k > 0.15 && k < 0.92) { R(E, Math.round(cx - hx - th / 2), Math.round(hy), 1, 1); R(E, Math.round(cx + hx + th / 2 - 1), Math.round(hy), 1, 1); }
    }
    // central spike, ridge and the top skull ornament
    for (let y = -14; y < 22; y++) { const tw = y < 0 ? 1 : y < 10 ? 2 : 3; R(D, cx - (tw >> 1), y, tw, 1); }
    R(D, cx - 13, 30, 26, 6); R(E, cx - 13, 30, 26, 1);
    R(B, cx - 4, 22, 9, 7); R(B, cx - 3, 29, 7, 2); R(K, cx - 3, 24, 2, 2); R(K, cx + 2, 24, 2, 2); R(K, cx, 27, 1, 1); R(K, cx - 2, 29, 1, 1); R(K, cx + 1, 29, 1, 1);
    // upper roof with upturned eaves
    for (let y = 36; y < 47; y++) { const hw = Math.round(18 + (y - 36) * 2.1); R(D, cx - hw, y, hw * 2, 1); }
    R(D, cx - 42, 46, 84, 3); R(E, cx - 42, 46, 84, 1);
    R(D, cx - 44, 42, 3, 5); R(D, cx + 41, 42, 3, 5); R(D, cx - 46, 39, 2, 4); R(D, cx + 44, 39, 2, 4);
    // upper hall with a row of skulls
    R(D, cx - 26, 49, 52, 21); R(E, cx - 26, 49, 1, 21); R(E, cx + 25, 49, 1, 21);
    for (let i = 0; i < 6; i++) { const sx = cx - 22 + i * 8; R(B, sx, 57, 4, 3); R(B, sx + 1, 60, 2, 1); R(K, sx, 58, 1, 1); R(K, sx + 3, 58, 1, 1); }
    // lower roof
    for (let y = 70; y < 81; y++) { const hw = Math.round(32 + (y - 70) * 2.3); R(D, cx - hw, y, hw * 2, 1); }
    R(D, cx - 57, 80, 114, 4); R(E, cx - 57, 80, 114, 1);
    R(D, cx - 57, 75, 3, 5); R(D, cx + 54, 75, 3, 5); R(D, cx - 58, 71, 2, 4); R(D, cx + 56, 71, 2, 4);
    // pillars and the gaping mouth with teeth
    for (const px of [-40, -16, 12, 36]) { R(D, cx + px, 84, 5, 34); R(E, cx + px, 84, 1, 34); }
    R(K, cx - 11, 88, 23, 26);
    for (let i = 0; i < 6; i++) { R(B, cx - 10 + i * 4, 88, 2, 3); R(B, cx - 10 + i * 4, 111, 2, 3); }
    // platform steps
    R(D, cx - 48, 118, 96, 5); R(E, cx - 48, 118, 96, 1);
    R(D, cx - 54, 123, 108, 9); R(E, cx - 54, 123, 108, 1);
    for (let i = 0; i < 8; i++) { const sx = cx - 50 + i * 13; R(B, sx, 126, 3, 2); R(K, sx, 126, 1, 1); R(K, sx + 2, 126, 1, 1); }
    // glowing eyes and lanterns: separate emissive layer
    const g = GU.mk(w, h), gx = g.x;
    const GR = (col, x0, y0, ww, hh) => { gx.fillStyle = col; gx.fillRect(x0, y0 + O, ww, hh); };
    GR('#ff2a2a', cx - 3, 24, 2, 2); GR('#ff2a2a', cx + 2, 24, 2, 2);
    for (const px of [-40, -16, 12, 36]) { GR('#ff4a2a', cx + px + 1, 96, 3, 4); GR('#ffb347', cx + px + 2, 97, 1, 2); }
    for (let i = 0; i < 6; i++) { GR('#ff2a2a', cx - 22 + i * 8, 58, 1, 1); GR('#ff2a2a', cx - 19 + i * 8, 58, 1, 1); }
    return { c: c.c, g: g.c, w, h };
  }
  function shrine(x, y) {
    const L = LL();
    if (!shrineSpr) shrineSpr = buildShrine();
    const e = add({
      k: 'shrine', w: 'shrine', x: clamp(x, 10, L.playW - 10), cy: clamp(y, 20, L.gy + 10), R: 110, t: 0, rise: 0, alpha: 1, acc: 0, slashes: [], kT: 0,
      loop: 'rumble', update: shrineUpdate, draw: shrineDraw, drawE: shrineDrawE, tmp: null,
    });
    e.cleanup = () => { const p = post(); if (p.tint === SHRINE_TINT) { p.tint = null; p.tintA = 0; } };
    guard(e);
    tone({ type: 'sine', f0: 55, f1: 41, dur: 6, gain: 0.35, a: 0.8 });
    tone({ type: 'sawtooth', f0: 55, dur: 5.5, gain: 0.05, a: 1 });
    tone({ type: 'triangle', f0: 880, f1: 440, dur: 1.2, gain: 0.05 });
    noise({ type: 'lowpass', f0: 300, f1: 60, dur: 2, gain: 0.4, a: 0.5 });
  }
  const SHRINE_TINT = '#9a1018';
  function shrineUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    e.t += wdt;
    const t = e.t, p = post();
    let ta;
    if (t < 1.1) { e.rise = ease(t / 1.1); ta = 0.75 * Math.min(1, t / 0.9); }
    else if (t < 5.1) { e.rise = 1; ta = 0.75; }
    else { e.alpha = Math.max(0, 1 - (t - 5.1) / 1.3); ta = 0.75 * e.alpha; e.loop = null; }
    p.tint = SHRINE_TINT; p.tintA = ta;
    if (t < 5.3) FX().shake = Math.max(FX().shake, t < 1.1 ? 2 : 1.6);
    if (wdt > 0 && t > 1.1 && t < 5.1) {
      e.acc += wdt * 75;
      let n = 0;
      while (e.acc >= 1) { e.acc -= 1; shrineSlash(e); n++; }
      if (n && ok('slash', 45)) noise({ type: 'highpass', f0: rnd(3000, 5000), f1: 800, dur: 0.06, gain: 0.09, pan: pan(e.x) });
      if (n && ok('slash2', 300)) tone({ type: 'sawtooth', f0: rnd(1500, 2500), f1: 400, dur: 0.08, gain: 0.03, pan: pan(e.x) });
      e.kT -= wdt;
      if (e.kT <= 0) {
        e.kT = 0.3;
        for (const s of AC().students) if (busyFree(s) && s.state !== 'fly' && Math.abs(s.x - e.x) < e.R && Math.abs(s.y - 5 - e.cy) < e.R && Math.random() < 0.5) AC().launch(s, rnd(-140, 140), -rnd(120, 230), rnd(-25, 25));
        for (const c of AC().cars) if (c.state === 'drive' && Math.abs(c.x - e.x) < e.R && Math.abs(c.y - e.cy) < e.R && Math.random() < 0.3) AC().blast(c.x, c.y - 3, 6, 180, { soft: true, noPanic: true });
      }
      FX().light(e.x, e.cy, e.R, [255, 40, 40], 0.25, 0.06);
    }
    for (let i = e.slashes.length - 1; i >= 0; i--) { const s = e.slashes[i]; s.life -= wdt; if (s.life <= 0) { e.slashes[i] = e.slashes[e.slashes.length - 1]; e.slashes.pop(); } }
    if (t >= 6.4) { finish(e); return false; }
    return true;
  }
  function shrineSlash(e) {
    const clip = (px, py) => {
      const dx = px - e.x, dy = (py - e.cy) / 0.9, d = Math.hypot(dx, dy);
      return d <= e.R ? [px, py] : [e.x + dx / d * e.R, e.cy + dy / d * e.R * 0.9];
    };
    const a0 = rnd(0, TAU), d0 = Math.sqrt(Math.random()) * e.R;
    const cx = e.x + Math.cos(a0) * d0, cy = e.cy + Math.sin(a0) * d0 * 0.9;
    const ang = rnd(0, Math.PI), len = rnd(16, 66);
    const [x0, y0] = clip(cx - Math.cos(ang) * len / 2, cy - Math.sin(ang) * len / 2);
    const [x1, y1] = clip(cx + Math.cos(ang) * len / 2, cy + Math.sin(ang) * len / 2);
    const pts = [];
    for (let k = 0; k < 3; k++) { const u = Math.random(), qx = lerp(x0, x1, u), qy = lerp(y0, y1, u); if (W().solidAt(qx, qy)) pts.push([qx, qy, pixelAt(qx, qy)]); }
    W().carveLine(x0, y0, x1, y1, rnd(0.8, 1.2), { debris: 0, speed: 40, scorch: 0, core: 1.3 });
    for (const [qx, qy, c] of pts) if (c > 1) FX().debris(qx, qy, rnd(-50, 50), rnd(-70, -10), c, null);
    if (pts.length && Math.random() < 0.5) FX().spark(cx, cy, rnd(-60, 60), rnd(-60, 20), rnd(0.1, 0.25), '#ffd0d0');
    e.slashes.push({ x0, y0, x1, y1, life: 0.13 });
  }
  function shrineDraw(ctx) {
    const e = this, L = LL(), s = shrineSpr;
    const visH = Math.round(s.h * e.rise);
    if (visH < 1 || e.alpha <= 0) return;
    if (!e.tmp || e.tmp.c.width !== L.W || e.tmp.c.height !== L.H) e.tmp = GU.mk(L.W, L.H);
    const tc = e.tmp.x, dx = Math.round(e.x - s.w / 2), dy = L.gy + 2 - visH;
    tc.clearRect(0, 0, L.W, L.H);
    tc.globalAlpha = e.alpha;
    tc.drawImage(s.c, 0, 0, s.w, visH, dx, dy, s.w, visH);
    tc.globalAlpha = 1;
    // the shrine stands behind the building: cut out the building, the rubble and falling chunks
    const Wd = W();
    const bcan = (Wd.front && Wd.front.can && Wd.front.can.c) || (Wd.bCan && Wd.bCan.c);
    if (bcan) {
      // a ghost of the shrine shows through the building...
      ctx.globalAlpha = 0.3 * e.alpha;
      ctx.drawImage(s.c, 0, 0, s.w, visH, dx, dy, s.w, visH);
      ctx.globalAlpha = 1;
      // ...and it is solid wherever the building is gone
      tc.globalCompositeOperation = 'destination-out';
      tc.drawImage(bcan, 0, 0);
      if (Wd.heapCan && Wd.heapCan.c) tc.drawImage(Wd.heapCan.c, 0, 0);
      if (Wd.drawChunks) { try { Wd.drawChunks(tc); } catch (err) { /* layout changed */ } }
      tc.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(e.tmp.c, 0, 0);
    e.dx = dx; e.dy = dy; e.visH = visH;
  }
  function shrineDrawE(ctx, t) {
    const e = this, s = shrineSpr;
    if (e.visH && e.alpha > 0) {
      ctx.globalAlpha = e.alpha * (0.75 + 0.25 * Math.sin(t * 6));
      ctx.drawImage(s.g, 0, 0, s.w, e.visH, e.dx, e.dy, s.w, e.visH);
      ctx.globalAlpha = 1;
    }
    if (e.t > 1.0 && e.t < 5.4) {
      ctx.globalAlpha = 0.45; ctx.fillStyle = '#ff3030';
      dotRing(ctx, e.x, e.cy, e.R, e.R * 0.9, 160, t * 0.4, 2);
      ctx.globalAlpha = 1;
    }
    for (const sl of e.slashes) {
      const k = sl.life / 0.13;
      const dx = sl.x1 - sl.x0, dy = sl.y1 - sl.y0, d = Math.hypot(dx, dy) || 1, nx = Math.round(-dy / d), ny = Math.round(dx / d);
      ctx.globalAlpha = 0.7 * k; ctx.fillStyle = '#ff2a2a';
      pline(ctx, sl.x0 + nx, sl.y0 + ny, sl.x1 + nx, sl.y1 + ny, 1);
      ctx.globalAlpha = k; ctx.fillStyle = '#ffffff';
      pline(ctx, sl.x0, sl.y0, sl.x1, sl.y1, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- 21. THE WORLD: time stop ----------
  let rollerSpr = null;
  function buildRoller() {
    const w = 42, h = 30, c = GU.mk(w, h), x = c.x;
    const R = (col, x0, y0, ww, hh) => { x.fillStyle = col; x.fillRect(x0, y0, ww, hh); };
    const E = (cx, cy, r, col) => W().pxEllipse(x, cx, cy, r, r, col);
    // canopy and cab
    R('#1b1d22', 23, 0, 17, 3); R('#e8b923', 24, 1, 15, 1);
    R('#1b1d22', 25, 3, 2, 8); R('#1b1d22', 36, 3, 2, 8);
    R('#2a2d33', 29, 7, 5, 4); R('#9fd0e4', 30, 4, 4, 2);
    // body
    R('#1b1d22', 13, 10, 28, 13); R('#e8b923', 14, 11, 26, 11); R('#ffd860', 14, 11, 26, 1);
    R('#b8901a', 14, 19, 26, 3);
    for (let i = 0; i < 4; i++) R('#7a5f12', 33 + i * 2, 13, 1, 5);
    R('#1b1d22', 20, 13, 9, 1); R('#1b1d22', 20, 16, 9, 1);
    // drum yoke
    R('#1b1d22', 1, 6, 17, 5); R('#e8b923', 2, 7, 15, 3); R('#ffd860', 2, 7, 15, 1);
    // big front drum
    E(9.5, 19.5, 10, '#1b1d22'); E(9.5, 19.5, 9, '#4a4e56'); E(8.5, 18.5, 6.5, '#6d727c');
    R('#8d929a', 3, 16, 13, 1); R('#3a3d44', 3, 23, 13, 1);
    E(9.5, 19.5, 2, '#2a2d33'); R('#c3c9cf', 9, 19, 1, 1);
    // rear wheel
    E(32.5, 24.5, 5.5, '#141414'); E(32.5, 24.5, 2.2, '#8d929a'); R('#2a2d33', 32, 24, 1, 1);
    return { c: c.c, w, h };
  }
  function theWorld(x, y) {
    if (!rollerSpr) rollerSpr = buildRoller();
    const L = LL();
    const e = add({ k: 'theworld', w: 'theworld', x, y, t: 0, phase: 0, knives: [], tickT: 0.55, roller: null, update: twUpdate, draw: twDraw, drawE: twDrawE });
    e.cleanup = () => { GW.timeScale = 1; const p = post(); p.gray = 0; p.invert = 0; };
    guard(e);
    tone({ type: 'sine', f0: 180, f1: 40, dur: 1.4, gain: 0.5 });
    noise({ type: 'lowpass', f0: 3000, f1: 120, dur: 1.2, gain: 0.35 });
    tone({ type: 'square', f0: 2200, dur: 0.02, gain: 0.06, delay: 0.05 });
    const o = U.origin();
    e.base = Math.atan2(o.y - y, o.x - x);
    e.f = y >= L.gy ? y : U.floorFor(y);
  }
  const TW_STOP = 0.35, TW_RESUME = 5.6;
  function twUpdate(dt) {
    const e = this, L = LL(), p = post();
    e.t += dt;
    const t = e.t;
    if (t < TW_RESUME) {
      p.invert = t < 0.1 ? 1 : Math.max(0, 1 - (t - 0.1) / 0.3);
      p.gray = 0.8 * Math.min(1, Math.pow(t, 1.2));
      if (t >= TW_STOP) GW.timeScale = 0;
      e.tickT -= dt;
      if (e.tickT <= 0 && t > 0.5) { e.tickT = 1; tone({ type: 'square', f0: 1800, dur: 0.02, gain: 0.05 }); tone({ type: 'sine', f0: 140, f1: 90, dur: 0.12, gain: 0.3 }); }
      // knives thrown in stopped time stop in mid-air in a fan in front of the target
      const want = Math.min(14, Math.floor((t - 0.9) / 0.13) + 1);
      while (t > 0.9 && e.knives.length < want) {
        const i = e.knives.length, a = e.base + (i / 13 - 0.5) * 1.9, d = 26 + (i % 2) * 11;
        e.knives.push({ a, d, cur: d + 34, x: 0, y: 0, born: t, flying: false, hit: false });
        tone({ type: 'triangle', f0: 3200, f1: 2400, dur: 0.08, gain: 0.04 });
      }
      for (const k of e.knives) { k.cur = lerp(k.cur, k.d, Math.min(1, dt * 14)); k.x = e.x + Math.cos(k.a) * k.cur; k.y = e.y + Math.sin(k.a) * k.cur; }
      if (t > 3.3 && !e.roller) { e.roller = { x: e.x, y: -30, ty: Math.max(14, e.y - 70), vy: 0, ang: -0.25, phase: 'hang' }; noise({ type: 'lowpass', f0: 600, f1: 200, dur: 0.4, gain: 0.2 }); }
      if (e.roller) e.roller.y = lerp(e.roller.y, e.roller.ty, Math.min(1, dt * 8));
      return true;
    }
    if (e.phase === 0) {
      // time resumes
      e.phase = 1;
      GW.timeScale = 1;
      tone({ type: 'sine', f0: 40, f1: 180, dur: 0.6, gain: 0.4 });
      noise({ type: 'lowpass', f0: 120, f1: 3000, dur: 0.5, gain: 0.3 });
      for (const k of e.knives) k.flying = true;
      if (e.roller) e.roller.phase = 'fall';
    }
    const r = t - TW_RESUME;
    p.invert = r < 0.08 ? 1 : Math.max(0, 1 - (r - 0.08) / 0.3);
    p.gray = Math.max(0, 0.8 * (1 - r / 0.45));
    for (const k of e.knives) {
      if (k.hit) continue;
      k.cur -= 420 * dt;
      k.x = e.x + Math.cos(k.a) * Math.max(0, k.cur); k.y = e.y + Math.sin(k.a) * Math.max(0, k.cur);
      if (k.cur <= 1) {
        k.hit = true;
        FX().impact(e.x + rnd(-3, 3), e.y + rnd(-3, 3), 1.4);
        if (ok('knife', 30)) tone({ type: 'triangle', f0: rnd(2000, 3200), dur: 0.05, gain: 0.05 });
      }
    }
    const R = e.roller;
    if (R && R.phase === 'fall') {
      R.vy += 1100 * dt;
      const step = R.vy * dt, n = Math.max(1, Math.ceil(step));
      for (let i = 0; i < n && R.phase === 'fall'; i++) {
        R.y += step / n;
        const by = R.y + 9;
        if ((by >= e.y && (W().solidAt(e.x, e.y) || e.y >= L.gy)) || (by >= e.y && W().anySolidNear(e.x | 0, by | 0, 2)) || by >= e.f) {
          R.phase = 'crashed'; R.t = 0;
          FX().explode(e.x, Math.min(by, e.f), 22, { fireMul: 0.6, shake: 11, debris: 500 });
          FX().flash(0.5, '#fff6d0');
        }
      }
    } else if (R && R.phase === 'crashed') {
      R.t += dt;
      if (R.t > 1.4 && !R.poof) { R.poof = true; for (let i = 0; i < 16; i++) FX().smoke(R.x + rnd(-14, 14), R.y + rnd(-6, 8), 'dark', rnd(3, 5)); }
    }
    if (r > 3) { finish(e); return false; }
    return true;
  }
  function drawKnife(ctx, x, y, a) {
    // tip points at the target (angle a + PI)
    const ux = -Math.cos(a), uy = -Math.sin(a), nx = -uy, ny = ux;
    const P = (k, o) => ctx.fillRect(Math.round(x + ux * k + nx * o), Math.round(y + uy * k + ny * o), 1, 1);
    ctx.fillStyle = '#3a3d44'; for (let k = 0; k <= 6; k++) P(k, 1);
    ctx.fillStyle = '#e6eaee'; for (let k = 0; k <= 7; k++) P(k, 0);
    ctx.fillStyle = '#ffffff'; P(8, 0); P(2, 0); P(3, 0);
    ctx.fillStyle = '#c9a227'; for (let o = -2; o <= 2; o++) P(-1, o);
    ctx.fillStyle = '#5a3a1c'; for (let k = 2; k <= 4; k++) P(-k, 0);
    ctx.fillStyle = '#c9a227'; P(-5, 0);
  }
  function twDraw(ctx) {
    const e = this;
    for (const k of e.knives) if (!k.hit) drawKnife(ctx, k.x, k.y, k.a);
    const R = e.roller;
    if (R && !(R.phase === 'crashed' && R.t > 1.4)) {
      ctx.save(); ctx.translate(Math.round(R.x), Math.round(R.y)); ctx.rotate(R.phase === 'crashed' ? 0.1 : R.ang);
      if (R.phase === 'crashed') ctx.filter = 'brightness(0.5)';
      ctx.drawImage(rollerSpr.c, -Math.round(rollerSpr.w / 2), -Math.round(rollerSpr.h / 2));
      ctx.filter = 'none';
      ctx.restore();
    }
  }
  function twDrawE(ctx, t) {
    const e = this;
    const sphere = (r, a) => {
      if (r < 1) return;
      ctx.globalAlpha = 0.16 * a; ell(ctx, e.x, e.y, r, r, '#ffcc33');
      ctx.globalAlpha = 0.9 * a; ctx.fillStyle = '#ffd23f';
      dotRing(ctx, e.x, e.y, r, r, Math.min(900, Math.round(r * 6.3)), 0);
      ctx.fillStyle = '#fff3b0'; dotRing(ctx, e.x, e.y, r - 2, r - 2, Math.min(900, Math.round(r * 6.3)), 0.01, 2);
      ctx.globalAlpha = 1;
    };
    if (e.t < 1.0) sphere(600 * Math.pow(e.t, 1.4), 1 - e.t * 0.5);
    else if (e.t > TW_RESUME && e.t < TW_RESUME + 0.45) sphere(560 * (1 - ease((e.t - TW_RESUME) / 0.45)), 0.8);
    for (const k of e.knives) {
      const age = e.t - k.born;
      if (age < 0.25 && !k.flying) { ctx.fillStyle = '#ffffff'; const s = age < 0.12 ? 2 : 1; ctx.fillRect(Math.round(k.x) - s, Math.round(k.y), s * 2 + 1, 1); ctx.fillRect(Math.round(k.x), Math.round(k.y) - s, 1, s * 2 + 1); }
    }
    if (e.roller && e.roller.phase !== 'crashed' && e.t < TW_RESUME) {
      ctx.globalAlpha = 0.5; ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 4; i++) ctx.fillRect(Math.round(e.roller.x - 12 + i * 8), Math.round(e.roller.y - 22 - (i % 2) * 3), 1, 6);
      ctx.globalAlpha = 1;
    }
  }

  // ---------- 22. Hollow Purple ----------
  function purple(x, y) {
    const e = add({ k: 'purple', w: 'purple', x, y, ox: x, t: 0, phase: 0, v: 0, sp: [], update: purpleUpdate, drawE: purpleDrawE });
    tone({ type: 'sine', f0: 220, dur: 1.1, gain: 0.05, pan: pan(x) });
    tone({ type: 'sawtooth', f0: 110, dur: 1.1, gain: 0.03, pan: pan(x) });
    return e;
  }
  function purpleUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    for (let i = e.sp.length - 1; i >= 0; i--) { const p = e.sp[i]; p.life -= wdt; p.x += p.vx * wdt; p.y += p.vy * wdt; if (p.life <= 0) { e.sp[i] = e.sp[e.sp.length - 1]; e.sp.pop(); } }
    if (e.phase === 0) {
      const k = Math.min(1, e.t / 1.1), r = 22 * (1 - ease(k)), a = Math.PI / 2 + k * 3 * Math.PI;
      e.bx = e.x + Math.cos(a) * r; e.by = e.y + Math.sin(a) * r * 0.8;
      e.rx = e.x - Math.cos(a) * r; e.ry = e.y - Math.sin(a) * r * 0.8;
      // blue pulls in, red pushes out
      for (let i = 0; i < 2; i++) { const b = rnd(0, TAU), d = rnd(10, 18); e.sp.push({ x: e.bx + Math.cos(b) * d, y: e.by + Math.sin(b) * d, vx: -Math.cos(b) * d / 0.25, vy: -Math.sin(b) * d / 0.25, life: 0.25, c: '#7fe8ff' }); }
      for (let i = 0; i < 2; i++) { const b = rnd(0, TAU), s = rnd(30, 60); e.sp.push({ x: e.rx, y: e.ry, vx: Math.cos(b) * s, vy: Math.sin(b) * s, life: 0.3, c: '#ff6a5a' }); }
      FX().light(e.bx, e.by, 20, [80, 160, 255], 0.5, 0.05); FX().light(e.rx, e.ry, 20, [255, 70, 60], 0.5, 0.05);
      if (k >= 1) {
        e.phase = 1; e.t = 0;
        FX().flash(0.35, '#e0c0ff'); FX().addShake(3);
        noise({ type: 'highpass', f0: 5000, dur: 0.3, gain: 0.12 });
        tone({ type: 'sine', f0: 1760, f1: 110, dur: 0.5, gain: 0.12 });
      }
      return true;
    }
    if (e.phase === 1) {
      e.r = 14 * ease(e.t / 0.35);
      for (let i = 0; i < 4; i++) { const b = rnd(0, TAU); e.sp.push({ x: e.x + Math.cos(b) * 20, y: e.y + Math.sin(b) * 20, vx: -Math.cos(b) * 60, vy: -Math.sin(b) * 60, life: 0.3, c: '#d9b3ff' }); }
      FX().light(e.x, e.y, 60, [190, 120, 255], 0.8, 0.05);
      if (e.t >= 0.4) {
        e.phase = 2; e.t = 0; e.px = e.x;
        noise({ type: 'lowpass', f0: 900, f1: 200, dur: 2.2, gain: 0.45, pan: pan(e.x) });
        tone({ type: 'sine', f0: 60, f1: 30, dur: 2.2, gain: 0.35 });
      }
      return true;
    }
    e.v = Math.min(320, e.v + 900 * wdt);
    const px = e.x;
    e.x -= e.v * wdt;
    W().carveLine(px, e.y, e.x, e.y, 14, { debris: 1, speed: 30, scorch: 1.4, core: 14 });
    for (let i = 0; i < 6; i++) FX().glow(e.x + rnd(-2, 16), e.y + rnd(-14, 14), pick(['#c9a0ff', '#8a4dff', '#f0e0ff']), rnd(0.4, 0.9));
    if (Math.random() < 0.5) FX().spark(e.x + rnd(0, 10), e.y + rnd(-14, 14), rnd(40, 120), rnd(-60, 60), rnd(0.2, 0.4), Math.random() < 0.5 ? '#ff6a5a' : '#7fe8ff');
    if (e.y + 14 >= L.gy && Math.abs(e.x - (e.lastScorch || 1e9)) > 6) { e.lastScorch = e.x; W().scorchFloor(e.x, clamp(e.y + 8, L.gy + 1, L.H - 2), 7); }
    FX().light(e.x, e.y, 70, [190, 120, 255], 0.9, 0.06);
    FX().shake = Math.max(FX().shake, 3);
    AC().blast(e.x, e.y, 26, 230, { soft: true });
    return e.x > -30;
  }
  function purpleDrawE(ctx, t) {
    const e = this;
    for (const p of e.sp) { ctx.globalAlpha = Math.min(1, p.life * 4); ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); }
    ctx.globalAlpha = 1;
    if (e.phase === 0) {
      ell(ctx, e.bx, e.by, 4.5, 4.5, '#2f86c8'); ell(ctx, e.bx, e.by, 3, 3, '#7fe8ff'); ell(ctx, e.bx, e.by, 1.4, 1.4, '#ffffff');
      ell(ctx, e.rx, e.ry, 4.5, 4.5, '#8e1b17'); ell(ctx, e.rx, e.ry, 3, 3, '#e0302a'); ell(ctx, e.rx, e.ry, 1.4, 1.4, '#ffd0c8');
      return;
    }
    const r = e.phase === 1 ? e.r : 14 + Math.sin(t * 30) * 0.6;
    if (e.phase === 2) {
      for (let i = 0; i < 40; i += 2) { ctx.globalAlpha = 0.35 * (1 - i / 40); ctx.fillStyle = '#8a4dff'; ctx.fillRect(Math.round(e.x + r * 0.3 + i), Math.round(e.y - r * 0.8 * (1 - i / 50)), 2, Math.max(1, Math.round(r * 1.6 * (1 - i / 50)))); }
      ctx.globalAlpha = 1;
    }
    ctx.globalAlpha = 0.45; ell(ctx, e.x, e.y, r + 3, r + 3, '#6a1fb0');
    ctx.globalAlpha = 1; ell(ctx, e.x, e.y, r, r, '#9b4dff');
    ell(ctx, e.x, e.y, r * 0.68, r * 0.68, '#d9b3ff');
    ell(ctx, e.x, e.y, r * 0.32, r * 0.32, '#ffffff');
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * TAU + t * 5 * (i % 2 ? 1 : -1);
      ctx.fillStyle = i % 2 ? '#ff6a5a' : '#7fe8ff';
      ctx.fillRect(Math.round(e.x + Math.cos(a) * (r + 1)), Math.round(e.y + Math.sin(a) * (r + 1)), 1, 1);
    }
  }

  // ---------- 23. Kamehameha ----------
  function kame(x, y) {
    const L = LL();
    const e = add({ k: 'kame', w: 'kamehameha', px: L.playW - 8, y: clamp(y, 12, L.H - 12), head: L.playW - 8, t: 0, phase: 0, pts: [], r: 9.5, update: kameUpdate, drawE: kameDrawE });
    noise({ type: 'bandpass', f0: 250, f1: 2200, q: 1.2, dur: 1.2, gain: 0.25, a: 0.9, pan: pan(e.px) });
    tone({ type: 'sawtooth', f0: 110, f1: 440, dur: 1.2, gain: 0.05, a: 1.0, pan: pan(e.px) });
  }
  function kameUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    for (let i = e.pts.length - 1; i >= 0; i--) {
      const p = e.pts[i];
      p.v += 220 * wdt; p.r -= p.v * wdt; p.a += 2 * wdt;
      if (p.r < 3) { e.pts[i] = e.pts[e.pts.length - 1]; e.pts.pop(); }
    }
    if (e.phase === 0) {
      const k = e.t / 1.2;
      if (e.t < 1.1) for (let i = 0; i < 5; i++) e.pts.push({ a: rnd(0, TAU), r: rnd(24, 60), v: rnd(20, 60) });
      FX().light(e.px, e.y, 20 + 50 * k, [110, 190, 255], 0.4 + 0.5 * k, 0.05);
      FX().shake = Math.max(FX().shake, 0.8 * k);
      if (Math.random() < 0.5) FX().spark(e.px + rnd(-4, 4), e.y + rnd(-4, 4), rnd(-40, 40), rnd(-40, 40), 0.15, '#bff3ff');
      if (e.t < 1.2) return true;
      e.phase = 1; e.t = 0; e.pts.length = 0;
      FX().flash(0.3, '#cfe8ff');
      SFX().boom(e.px, 22);
      noise({ type: 'lowpass', f0: 1800, f1: 250, dur: 1.9, gain: 0.6 });
      tone({ type: 'sawtooth', f0: 70, f1: 50, dur: 1.9, gain: 0.07 });
      return true;
    }
    const prev = e.head;
    e.head = Math.max(-22, e.head - 560 * wdt);
    const rr = e.t < 1.35 ? e.r : Math.max(0, e.r * (1 - (e.t - 1.35) / 0.4));
    if (e.t < 1.35) {
      if (e.head < prev) W().carveLine(prev, e.y, e.head, e.y, e.r, { debris: 2, speed: 140, vx: -160, scorch: 2.4, core: e.r - 1 });
      for (let i = 0; i < 2; i++) { const hx = rnd(e.head, e.px); W().carve(hx, e.y + rnd(-1.5, 1.5), e.r + rnd(0.5, 1.6), { debris: 2, speed: 80, vx: -120, scorch: 2, core: e.r }); }
      for (let lx = e.head; lx < e.px; lx += 60) FX().light(lx, e.y, 50, [120, 200, 255], 0.55, 0.05);
      FX().light(e.head, e.y, 70, [160, 220, 255], 0.8, 0.05);
      FX().shake = Math.max(FX().shake, 4.5);
      if (e.head > -20) {
        AC().blast(e.head, e.y, 22, 300, { noPanic: e.t > 0.2 });
        for (let i = 0; i < 4; i++) FX().spark(e.head, e.y + rnd(-e.r, e.r), rnd(-160, -40), rnd(-80, 80), rnd(0.2, 0.5), Math.random() < 0.5 ? '#bff3ff' : '#ffffff');
        if (Math.random() < 0.5) FX().smoke(e.head + 4, e.y + rnd(-e.r, e.r), 'steam', rnd(2, 3), rnd(-30, 0), rnd(-20, 0), rnd(0.6, 1.2));
      }
      for (let bx = e.head + 20; bx < e.px; bx += 40) AC().blast(bx, e.y, 14, 200, { noPanic: true });
      if (e.y + e.r > L.gy && e.head > -10) W().scorchFloor(e.head, Math.max(L.gy + 1, e.y + e.r - 2), 4);
    }
    e.rr = rr;
    return e.t < 1.75;
  }
  function kameDrawE(ctx, t) {
    const e = this;
    for (const p of e.pts) {
      ctx.fillStyle = p.r < 14 ? '#ffffff' : '#7fe8ff';
      ctx.fillRect(Math.round(e.px + Math.cos(p.a) * p.r), Math.round(e.y + Math.sin(p.a) * p.r * 0.8), 1, 1);
    }
    if (e.phase === 0) {
      const k = e.t / 1.2, r = 2 + 5 * k + Math.sin(t * 40) * 0.5;
      ctx.globalAlpha = 0.5; ell(ctx, e.px, e.y, r + 3, r + 3, '#2f86c8');
      ctx.globalAlpha = 1; ell(ctx, e.px, e.y, r + 1, r + 1, '#7fe8ff'); ell(ctx, e.px, e.y, r * 0.5, r * 0.5, '#ffffff');
      return;
    }
    const rr = e.rr === undefined ? e.r : e.rr;
    if (rr <= 0.3) return;
    const x0 = Math.round(e.head), x1 = Math.round(e.px), y = e.y;
    const band = (r, col, a) => { ctx.globalAlpha = a; ctx.fillStyle = col; ctx.fillRect(x0, Math.round(y - r), x1 - x0, Math.max(1, Math.round(r * 2))); };
    band(rr + 3, '#2f86c8', 0.4);
    band(rr + 1, '#5fc8ff', 0.85);
    band(rr * 0.62, '#bff3ff', 1);
    band(rr * 0.28, '#ffffff', 1);
    ctx.globalAlpha = 0.9; ctx.fillStyle = '#9fe8ff';
    for (let xx = x0; xx < x1; xx += 2) {
      const off = Math.sin(xx * 0.4 + t * 40) * 1.5;
      ctx.fillRect(xx, Math.round(y - rr - 2 - off), 1, 1); ctx.fillRect(xx, Math.round(y + rr + 1 + off), 1, 1);
    }
    ctx.globalAlpha = 1;
    ell(ctx, e.head, y, rr * 1.45, rr * 1.35, '#7fe8ff');
    ell(ctx, e.head, y, rr * 0.95, rr * 0.9, '#e8fbff');
    ell(ctx, e.px, y, rr * 0.8, rr * 0.8, '#ffffff');
  }

  // ---------- 24. Rasengan ----------
  function rasengan(x, y) {
    tone({ type: 'sine', f0: 600, f1: 1400, dur: 2.4, gain: 0.05, pan: pan(x) });
    noise({ type: 'bandpass', f0: 1500, q: 4, dur: 2.4, gain: 0.14, a: 0.2, pan: pan(x) });
    add({ k: 'rasengan', w: 'rasengan', tx: x, ty: y, x: x + 18, y: y + 6, t: 0, phase: 0, rs: 0, spin: 0, burstT: 0, loop: 'wind', update: rasUpdate, drawE: rasDrawE });
  }
  function rasUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt; e.spin += wdt * 18;
    if (e.phase === 0) {
      const k = Math.min(1, e.t / 0.4);
      e.x = lerp(e.tx + 18, e.tx, ease(k)); e.y = lerp(e.ty + 6, e.ty, ease(k)); e.rs = 4 * k;
      for (let i = 0; i < 3; i++) { const a = rnd(0, TAU); FX().spark(e.x + Math.cos(a) * 9, e.y + Math.sin(a) * 9, -Math.sin(a) * 60 - Math.cos(a) * 40, Math.cos(a) * 60 - Math.sin(a) * 40, 0.15, '#bff3ff'); }
      if (k >= 1) { e.phase = 1; e.t = 0; }
      return true;
    }
    if (e.phase === 1) {
      const k = Math.min(1, e.t / 2);
      e.rs = 4 + 5 * k;
      const rr = 3 + 13 * k;
      for (let j = 0; j < 3; j++) {
        const a = e.spin + j * TAU / 3, px = e.x + Math.cos(a) * rr * (0.5 + 0.5 * Math.random()), py = e.y + Math.sin(a) * rr * (0.5 + 0.5 * Math.random());
        W().carve(px, py, 2.2, { debris: 3, speed: 50, vx: -Math.sin(a) * 90, vy: Math.cos(a) * 90, core: 2.2, scorch: 0.8 });
        const sa = a + 0.4, sx = e.x + Math.cos(sa) * (rr + 3), sy = e.y + Math.sin(sa) * (rr + 3);
        if (W().solidAt(sx, sy)) W().tintPixel(sx, sy, '#7fc8ff', 0.25);
      }
      W().carve(e.x, e.y, e.rs * 0.9, { debris: 3, speed: 40, core: e.rs * 0.9, scorch: 0.8 });
      for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), d = e.rs + rnd(1, 5); FX().spark(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, -Math.sin(a) * 120, Math.cos(a) * 120, rnd(0.1, 0.25), Math.random() < 0.5 ? '#ffffff' : '#9fdcff'); }
      FX().light(e.x, e.y, 30 + e.rs * 3, [140, 210, 255], 0.7, 0.05);
      FX().shake = Math.max(FX().shake, 1.5);
      AC().blast(e.x, e.y, e.rs + 6, 150, { soft: true, noPanic: true });
      if (e.y >= L.gy && Math.random() < 0.3) W().scorchFloor(e.x, e.y, 3);
      if (k >= 1) {
        e.phase = 2; e.t = 0; e.loop = null;
        W().carve(e.x, e.y, 15, { debris: 200, speed: 160, core: 11, scorch: 1 });
        // the burst tears spiral arms out of the wall
        for (let arm = 0; arm < 4; arm++) for (let u = 0; u <= 1; u += 0.07) {
          const a = e.spin + arm * TAU / 4 + u * 2.6, rr = 9 + u * 17;
          W().carve(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr, 3.4 - u * 1.8, { debris: 3, speed: 120, core: 3, scorch: 0.8, vx: -Math.sin(a) * 120, vy: Math.cos(a) * 120 });
        }
        if (e.y >= L.gy - 4) W().crater(e.x, Math.max(e.y, L.gy + 2), 12);
        FX().ring(e.x, e.y, 60, 200, '#bff3ff'); FX().ring(e.x, e.y, 36, 140, '#ffffff');
        for (let i = 0; i < 110; i++) { const a = rnd(0, TAU), s = rnd(60, 260); FX().spark(e.x, e.y, Math.cos(a) * s - Math.sin(a) * 80, Math.sin(a) * s + Math.cos(a) * 80, rnd(0.3, 0.8), pick(['#ffffff', '#bff3ff', '#7fc8ff'])); }
        for (let i = 0; i < 16; i++) FX().smoke(e.x + rnd(-10, 10), e.y + rnd(-10, 10), 'steam', rnd(2, 4));
        FX().flash(0.2, '#cfefff'); FX().addShake(6);
        FX().light(e.x, e.y, 110, [160, 220, 255], 1, 0.5);
        SFX().boom(e.x, 18);
        noise({ type: 'bandpass', f0: 2500, f1: 400, q: 1, dur: 0.5, gain: 0.3, pan: pan(e.x) });
        AC().blast(e.x, e.y, 50, 250);
      }
      return true;
    }
    return e.t < 0.45;
  }
  function rasDrawE(ctx, t) {
    const e = this;
    if (e.phase === 2) {
      const k = e.t / 0.45, R = 6 + 40 * k;
      ctx.globalAlpha = 1 - k; ctx.fillStyle = '#bff3ff';
      for (let arm = 0; arm < 2; arm++) for (let i = 0; i < 30; i++) {
        const a = arm * Math.PI + i * 0.09 + e.t * 9, r = R * (0.6 + i / 75);
        ctx.fillRect(Math.round(e.x + Math.cos(a) * r), Math.round(e.y + Math.sin(a) * r), 1, 1);
      }
      ctx.globalAlpha = 1;
      return;
    }
    const r = e.rs;
    if (r < 0.5) return;
    ctx.globalAlpha = 0.55; ell(ctx, e.x, e.y, r + 2, r + 2, '#2f86c8');
    ctx.globalAlpha = 1; ell(ctx, e.x, e.y, r, r, '#7fe8ff');
    ell(ctx, e.x, e.y, r * 0.55, r * 0.55, '#e8fbff');
    ctx.fillStyle = '#ffffff';
    for (let arm = 0; arm < 3; arm++) for (let i = 0; i < 8; i++) {
      const u = i / 8, a = e.spin * 1.6 + arm * TAU / 3 + u * 2.6, d = u * r;
      ctx.fillRect(Math.round(e.x + Math.cos(a) * d), Math.round(e.y + Math.sin(a) * d), 1, 1);
    }
    ctx.globalAlpha = 0.75; ctx.fillStyle = '#bff3ff';
    for (let i = 0; i < 20; i++) {
      if (i % 5 > 2) continue;
      const a = -e.spin * 1.2 + i / 20 * TAU, rr = r + 3 + (i % 2);
      ctx.fillRect(Math.round(e.x + Math.cos(a) * rr), Math.round(e.y + Math.sin(a) * rr * 0.9), 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- 25. Spirit Bomb ----------
  function genki(x, y) {
    const L = LL();
    const e = add({ k: 'genki', w: 'genkidama', x, y: 34, ty: clamp(y, 34, L.gy + 6), R: 0, t: 0, phase: 0, vy: 0, st: [], update: genkiUpdate, drawE: genkiDrawE });
    noise({ type: 'bandpass', f0: 200, f1: 1200, q: 1, dur: 2.2, gain: 0.3, a: 1.5 });
    tone({ type: 'sine', f0: 110, f1: 220, dur: 2.2, gain: 0.15, a: 1.5 });
    tone({ type: 'triangle', f0: 330, f1: 660, dur: 2.2, gain: 0.04, a: 1.5 });
    return e;
  }
  function genkiUpdate(dt) {
    const e = this, L = LL(), wdt = dt * ts();
    if (wdt <= 0) return true;
    e.t += wdt;
    for (let i = e.st.length - 1; i >= 0; i--) {
      const p = e.st[i];
      const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy) || 1;
      p.v += 260 * wdt;
      p.px = p.x; p.py = p.y;
      p.x += dx / d * p.v * wdt; p.y += dy / d * p.v * wdt;
      if (d < Math.max(3, e.R * 0.8)) { e.st[i] = e.st[e.st.length - 1]; e.st.pop(); }
    }
    if (e.phase === 0) {
      e.R = 24 * ease(e.t / 2.1);
      if (e.st.length < 220) {
        for (let i = 0; i < 6; i++) {
          const side = (Math.random() * 3) | 0;
          const p = side === 0 ? { x: rnd(0, L.playW), y: -2 } : side === 1 ? { x: Math.random() < 0.5 ? -2 : L.playW + 2, y: rnd(0, L.gy) } : { x: rnd(0, L.playW), y: rnd(L.gy, L.H) };
          p.v = rnd(40, 90); p.px = p.x; p.py = p.y;
          e.st.push(p);
        }
        const studs = AC().students;
        if (studs.length && Math.random() < 0.5) { const s = pick(studs); if (busyFree(s)) e.st.push({ x: s.x, y: s.y - 12, px: s.x, py: s.y - 12, v: 30 }); }
      }
      FX().light(e.x, e.y, 30 + e.R * 4, [160, 220, 255], 0.8, 0.06);
      if (e.t >= 2.2) { e.phase = 1; e.t = 0; tone({ type: 'sine', f0: 220, f1: 110, dur: 2.5, gain: 0.12 }); }
      return true;
    }
    if (e.phase === 1) {
      e.vy = Math.min(90, e.vy + 40 * wdt);
      e.y += e.vy * wdt;
      FX().light(e.x, e.y, 30 + e.R * 4, [160, 220, 255], 0.85, 0.06);
      FX().shake = Math.max(FX().shake, 1.2);
      if (Math.random() < 0.5) FX().spark(e.x + rnd(-e.R, e.R), e.y + rnd(-e.R, e.R), rnd(-40, 40), rnd(-40, 40), rnd(0.2, 0.4), '#e8fbff');
      if (e.y + e.R * 0.5 > L.b.top && W().anySolidNear(e.x | 0, (e.y + e.R * 0.8) | 0, 3) && Math.random() < 0.5) {
        for (let i = 0; i < 3; i++) FX().spark(e.x + rnd(-e.R, e.R) * 0.6, e.y + e.R * 0.8, rnd(-80, 80), rnd(-120, -20), rnd(0.2, 0.5), '#ffffff');
      }
      if (e.y >= e.ty) {
        e.phase = 2; e.t = 0;
        W().carve(e.x, e.y, 40, { debris: 700, speed: 260, core: 30, scorch: 8 });
        if (e.y >= L.gy - 40) W().crater(e.x, Math.max(e.y, L.gy + 4), 30);
        FX().light(e.x, e.y, 260, [190, 230, 255], 1, 2.2);
        FX().ring(e.x, e.y, 200, 260, '#ffffff'); FX().ring(e.x, e.y, 140, 180, '#bff3ff'); FX().ring(e.x, e.y, 90, 120, '#7fc8ff');
        for (let i = 0; i < 260; i++) { const a = rnd(0, TAU), s = rnd(60, 360); FX().spark(e.x, e.y, Math.cos(a) * s, Math.sin(a) * s - 40, rnd(0.4, 1.2), pick(['#ffffff', '#dff4ff', '#9fd0ff'])); }
        for (let i = 0; i < 90; i++) FX().glow(e.x + rnd(-30, 30), e.y + rnd(-30, 30), Math.random() < 0.5 ? '#bff3ff' : '#ffffff', rnd(0.6, 1.4));
        for (let i = 0; i < 50; i++) { const a = rnd(0, TAU), d = rnd(0, 36); FX().smoke(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d * 0.6, i % 3 ? 'steam' : 'smoke', rnd(3, 6), Math.cos(a) * rnd(10, 40), rnd(-30, -5), rnd(2, 4)); }
        FX().addShake(14);
        AC().blast(e.x, e.y, 300, 700);
        AC().scorchProps(e.x, e.y, 120);
        SFX().boom(e.x, 40);
        if (SFX().nuke) SFX().nuke(e.x);
      }
      return true;
    }
    const k = e.t / 1.6;
    FX().flash(0.95 * Math.pow(Math.max(0, 1 - k), 0.7), '#eaf6ff');
    return e.t < 1.6;
  }
  function genkiDrawE(ctx, t) {
    const e = this;
    for (const p of e.st) {
      const dx = p.x - p.px, dy = p.y - p.py;
      ctx.fillStyle = '#4fb8ff'; ctx.globalAlpha = 0.55; pline(ctx, p.x - dx * 4, p.y - dy * 4, p.x, p.y, 1);
      ctx.fillStyle = '#9fe8ff'; ctx.globalAlpha = 0.9; pline(ctx, p.x - dx * 1.5, p.y - dy * 1.5, p.x, p.y, 1);
      ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 1; ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    if (e.phase === 2 || e.R < 0.6) return;
    const R = e.R + Math.sin(t * 9) * 0.6;
    ctx.globalAlpha = 0.18; ell(ctx, e.x, e.y, R + 7, R + 7, '#9fdcff');
    ctx.globalAlpha = 0.5; ell(ctx, e.x, e.y, R + 2.5, R + 2.5, '#6cc6ff');
    ctx.globalAlpha = 0.95; ell(ctx, e.x, e.y, R, R, '#bfeaff');
    ctx.globalAlpha = 1; ell(ctx, e.x, e.y, R * 0.62, R * 0.62, '#eef9ff'); ell(ctx, e.x, e.y, R * 0.3, R * 0.3, '#ffffff');
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 14; i++) {
      const a = GU.hash2(i, (t * 6) | 0) * TAU, d = GU.hash2(i + 9, (t * 6) | 0) * R;
      ctx.fillRect(Math.round(e.x + Math.cos(a) * d), Math.round(e.y + Math.sin(a) * d), 1, 1);
    }
    ctx.globalAlpha = 0.8; ctx.fillStyle = '#e8fbff';
    dotRing(ctx, e.x, e.y, R + 1, R + 1, Math.round(R * 6), t * 2, 3);
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // registration (menu order inside each category = order here)
  // =====================================================================
  const reg = def => { try { Wp.register(def); } catch (err) { console.error('pack B: ' + def.id, err); } };

  reg({
    id: 'meteors', cat: 'nature', ru: 'МЕТЕОРИТНЫЙ ДОЖДЬ', en: 'METEOR SHOWER', cd: 1.2, max: 2, fire: meteorShower,
    icon: ['.........y..', '........yo..', '.......oo..y', '..y...bm..yo', '.yo..bmm.oo.', '.oo..mm.bm..', 'bm......mm..', 'mm..........', '......y.....', '.....yo.....', '....bo......', '...bmm......'],
  });
  reg({
    id: 'volcano', cat: 'nature', ru: 'ВУЛКАН', en: 'VOLCANO', cd: 3, max: 1, fire: volcano,
    icon: ['.o...y...o..', '...o.yo.o...', '.....oy.....', '....kyok....', '...kmoomk...', '...kmmomk...', '..kmmmmomk..', '..kmvmmmmk..', '.kmmmmmvmmk.', '.kmvmmmmmmk.', 'kmmmmmmmmmmk', 'kkkkkkkkkkkk'],
  });
  reg({
    id: 'flood', cat: 'nature', ru: 'ПОТОП', en: 'FLOOD', cd: 6, max: 1, fire: flood,
    icon: ['............', '....wwww....', '..wwcccww...', '.wccCCCcw...', '.cCCC..wcw..', 'cCC.....ww..', 'CCC......w..', 'CCC.....w...', 'CCCc...wc...', 'CCCCccccCcc.', 'CCCCCCCCCCCC', 'BBBBBBBBBBBB'],
  });
  reg({
    id: 'blizzard', cat: 'nature', ru: 'ЛЕДЯНАЯ БУРЯ', en: 'BLIZZARD', cd: 2, max: 2, fire: blizzard,
    icon: ['....w.......', '.w..w..w....', '..w.w.w.....', '...www......', 'wwwwcwwww...', '...www......', '..w.w.w.....', '.w..w..w....', '....w.......', '......cccccc', '..cccc......', '.......ccccc'],
  });
  reg({
    id: 'hail', cat: 'nature', ru: 'ГРАД ИЗ ЛЬДА', en: 'HAILSTORM', cd: 2, max: 2, fire: hail,
    icon: ['..eeeee.....', '.eggggge.e..', 'egggggggege.', 'eggggggggge.', '.eeeeeeeee..', '............', '.ws...ws....', '.ss.c.ss..ws', '....c.....ss', '..ws...ws...', '..ss...ss...', 'kkkkkkkkkkkk'],
  });
  reg({
    id: 'firenado', cat: 'nature', ru: 'ОГНЕННЫЙ ТОРНАДО', en: 'FIRE TORNADO', cd: 2, max: 1, fire: firenado,
    icon: ['roooooooooor', '.ryyyyyyyyr.', '..roooooooor', '...ryyyyyr..', '....rooooor.', '.....ryyr...', '....roor....', '.....ryr....', '....ror.....', '.....r......', '............', '.r.o..y.o.r.'],
  });
  reg({
    id: 'sinkhole', cat: 'nature', ru: 'ПРОВАЛ', en: 'SINKHOLE', cd: 2, max: 2, fire: sinkhole,
    icon: ['.....kkkkk..', '....kBsBsk..', '....kssssk..', '...kBsBsk...', '...kssssk...', '...kkkkkk...', 'mmmmk..kmmmm', 'vmmk....kmmv', 'vvk..e...kvv', 'vvvk....kvvv', 'vvvvk..kvvvv', 'vvvvvkkvvvvv'],
  });

  reg({
    id: 'railgun', cat: 'scifi', ru: 'РЕЛЬСОТРОН', en: 'RAILGUN', cd: 0.9, fire: railgun,
    icon: ['', '', '...kkkkkkkk.', '..kllllllllc', 'kkkCcCcCcCkw', 'kgkCcCcCcCkc', '..kllllllllc', '.kgkkkkkkkk.', '.kgk........', 'kggk........', 'kkkk........'],
  });
  reg({ id: 'plasma', cat: 'scifi', ru: 'ПЛАЗМОГАН', en: 'PLASMA GUN', tick: plasmaTick, start() { plasmaAcc = 0.1; }, icon: ['', '.........GG.', '..kkkk..GwwG', '.kDGGGk..GG.', 'kgggggggk...', 'kgGgGgggkG..', 'kkkkkkkkk...', '.kgk........', '.kgk........', '.kkk........'] });
  reg({
    id: 'ion', cat: 'scifi', ru: 'ИОННАЯ ПУШКА', en: 'ION CANNON', cd: 1.6, max: 2, fire: ion,
    icon: ['....cwwc....', '....cwwc....', '....cwwc....', '....cwwc....', '...cwwwwc...', '...cwwwwc...', '..ccwwwwcc..', '.r.cwwwwc.r.', 'r..ccwwcc..r', 'r....cc....r', '.r........r.', '..rrrrrrrr..'],
  });
  reg({
    id: 'freezeray', cat: 'scifi', ru: 'ЗАМОРАЖИВАТЕЛЬ', en: 'FREEZE RAY', tick: freezeTick, start: freezeStart, stop: freezeStop, loop: 'fizz',
    icon: ['..........w.', '.........cwc', '..kkkk....w.', '.kCcCCkkk.c.', 'kCcCCCCllkc.', 'kCCCCCCkk...', '.kCCCCk.....', '..kkgk......', '...kgk......', '...kgk......', '...kkk......'],
  });
  reg({
    id: 'gravgun', cat: 'scifi', ru: 'ГРАВИПУШКА', en: 'GRAVITY GUN', tick: gravTick, start: gravStart, stop: gravStop, loop: 'laser',
    icon: ['.....o...o..', '......o.o...', '.kkkk.mmm...', 'kgggko.mm.o.', 'kgyyggkmmo..', 'kgggko......', '.kkkk..o.o..', '..kgk...o...', '..kgk.......', '..kkk.......'],
  });
  reg({
    id: 'goo', cat: 'scifi', ru: 'НАНОБОТЫ', en: 'NANOBOTS', cd: 0.8, max: 3, fire: goo,
    icon: ['..w.........', '.wlw...w....', '..w..eeee...', '...eegggge..', '..egggggggw.', '.egggkgggge.', '.egggggkgge.', '.eggkgggge..', '..eggggge...', '...eegee..w.', '.....e...wlw', '..........w.'],
  });
  reg({
    id: 'ufo', cat: 'scifi', ru: 'НЛО', en: 'UFO', cd: 3, max: 1, fire: ufo,
    icon: ['....cccc....', '...cwcGcc...', '.eellllllee.', 'ellyllyllyle', '.gggggggggg.', '...gkcckg...', '....cccc....', '...c.cc.c...', '..c..ww..c..', '.c...ww...c.', 'c...w..w...c'],
  });

  reg({
    id: 'anvil', cat: 'fun', ru: 'НАКОВАЛЬНЯ', en: 'ANVIL', cd: 0.5, max: 4, fire: anvil,
    icon: ['', 'kkkkkkkkkkk.', 'kllllllllllk', '.kkgggggggk.', '...kkgggkk..', '.....kgk....', '.....kgk....', '....kgggk...', '...kgggggk..', '...kkkkkkk..'],
  });
  reg({
    id: 'boulder', cat: 'fun', ru: 'ВАЛУН', en: 'BOULDER', cd: 1, max: 3, fire: boulder,
    icon: ['....kkkk....', '..kkmbmmkk..', '.kmbbmmmmmk.', '.kbmmmmvmmk.', 'kmmmmmmmmvmk', 'kmvmmmmmmmmk', 'kmmmmmvmmmmk', 'kmmmmmmmmvmk', '.kmvmmmmmvk.', '.kvvmmvvvvk.', '..kkvvvvkk..', '....kkkk....'],
  });
  reg({
    id: 'bowling', cat: 'fun', ru: 'ШАР ДЛЯ БОУЛИНГА', en: 'BOWLING BALL', cd: 0.5, max: 4, fire: bowling,
    icon: ['........kk..', '.......kwwk.', '.......kwwk.', '...kkk.krrk.', '..kpppkkwwk.', '.kpwppPkwwwk', '.kpPpkPkwwwk', '.kppppPkwwwk', '.kpkpPPkwwk.', '..kPPPkkwwk.', '...kkk..kk..'],
  });
  reg({
    id: 'paint', cat: 'fun', ru: 'КРАСКА', en: 'PAINT BOMBS', cd: 0.35, fire: paint,
    icon: ['..a.........', '.aaa...yy...', 'aaaaa.yyyy..', '.aaa...yy.G.', '..a..a....GG', '...........G', '.cc...ooo...', 'cccc.ooooo..', '.ccc..ooo...', '..c....o....', '.......o....'],
    iconPal: { a: '#ff3fa4' },
  });
  reg({
    id: 'piano', cat: 'fun', ru: 'ПИАНИНО', en: 'PIANO', cd: 0.6, max: 3, fire: piano,
    icon: ['.kkkkkkkkkk.', 'knnnnnnnnnnk', 'knbbbbbbbbnk', 'knbnnnnnnbnk', 'knbbbbbbbbnk', 'kkkkkkkkkkkk', 'wkwkwwkwkwkw', 'wkwkwwkwkwkw', 'wwwwwwwwwwww', 'kkkkkkkkkkkk', '.kn......nk.', '.kk......kk.'],
  });

  reg({
    id: 'shrine', cat: 'anime', ru: 'ГРОБНИЦА ЗЛА', en: 'MALEVOLENT SHRINE', cd: 4, max: 1, fire: shrine,
    icon: ['r..........r', 'Rr........rR', '.Rr..ww..rR.', '..RRwkkwRR..', '.RRRRRRRRRR.', 'RR.RrRRrR.RR', '...RRRRRR...', 'RRRRRRRRRRRR', 'R.RkkkkkkR.R', '..RwkwwkwR..', '..RkkkkkkR..', '.RRRRRRRRRR.'],
  });
  reg({
    id: 'theworld', cat: 'anime', ru: 'THE WORLD', en: 'THE WORLD', cd: 6, max: 1, fire: theWorld,
    icon: ['....yyyy....', '.....yy.....', '...yyyyyy...', '..ywwwwwwy..', '.ywwwkwwwwy.', '.ywwwkwwwwy.', '.ywwwkkkwwy.', '.ywwwwwwwwy.', '.ywwwwwwwwy.', '..ywwwwwwy..', '...yyyyyy...'],
  });
  reg({
    id: 'purple', cat: 'anime', ru: 'ФИОЛЕТОВЫЙ', en: 'HOLLOW PURPLE', cd: 2, max: 2, fire: purple,
    icon: ['rr........CC', 'rRr......CcC', '.rr......CC.', '....PPPP....', '...PppppP...', '..PppwwppP..', '..PpwwwwpP..', '..PppwwppP..', '...PppppP...', '....PPPP....'],
  });
  reg({
    id: 'kamehameha', cat: 'anime', ru: 'КАМЕХАМЕХА', en: 'KAMEHAMEHA', cd: 2.5, max: 1, fire: kame,
    icon: ['', '', '.......CCC..', '.....CCcccC.', 'CCCCCcccwwcC', 'cccccccwwwwc', 'wwwwwwwwwwwc', 'cccccccwwwwc', 'CCCCCcccwwcC', '.....CCcccC.', '.......CCC..'],
  });
  reg({
    id: 'rasengan', cat: 'anime', ru: 'РАСЕНГАН', en: 'RASENGAN', cd: 1.5, max: 2, fire: rasengan,
    icon: ['....CCCC....', '..CCcccccC..', '.Ccccwwwccc.', '.Ccwwcccwwc.', 'Cccwccwwcwcc', 'Ccwccwcwcwcc', 'Ccwcwccwcwcc', 'Cccwcwwccwcc', '.Cccwccccwc.', '.Cccwwwwwcc.', '..CCcccccC..', '....CCCC....'],
  });
  reg({
    id: 'genkidama', cat: 'anime', ru: 'ГЕНКИДАМА', en: 'SPIRIT BOMB', cd: 4, max: 1, fire: genki,
    icon: ['..cccccccc..', '.ccwwwwwwcc.', 'ccwwwwwwwwcc', 'cwwwwwwwwwwc', 'cwwwwwwwwwwc', 'ccwwwwwwwwcc', '.ccwwwwwwcc.', '..cccccccc..', '............', '....l..l....', '.....ll.....', '.....ll.....'],
  });
})();
