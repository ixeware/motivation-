'use strict';
// City services that react to the chaos: an ambulance picks up knocked-out people,
// a fire engine puts out fires with water, police cars come after big explosions.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util, rnd = U.rnd, clamp = U.clamp;
  const S = GW.services = {};
  let list = [], alarmT = 0, alarmX = 0, cdAmb = 0, cdFire = 0, cdPol = 0;

  S.init = function () { list = []; alarmT = 0; cdAmb = 8; cdFire = 6; cdPol = 4; };
  S.alarm = function (x, r) { if (r >= 9) { alarmT = 1; alarmX = x; } };
  S.busy = function () { return list.length > 0; };

  function siren(x, kind) {
    if (!GW.sfx.tone) return;
    const pan = GW.sfx.panOf(x);
    if (kind === 'amb') { GW.sfx.tone({ type: 'square', f0: 960, dur: 0.22, gain: 0.03, pan }); GW.sfx.tone({ type: 'square', f0: 760, dur: 0.22, gain: 0.03, pan, delay: 0.25 }); }
    else if (kind === 'pol') GW.sfx.tone({ type: 'sawtooth', f0: 600, f1: 1300, dur: 0.45, gain: 0.025, pan });
    else GW.sfx.tone({ type: 'square', f0: 520, dur: 0.4, gain: 0.025, pan });
  }

  function vehicle(kind, targetX) {
    const L = GW.world.L;
    const near = kind !== 'fire';
    const dir = near ? 1 : -1;
    const v = { kind, dir, x: dir > 0 ? -30 : L.W + 30, y: near ? L.carLaneNear : L.carLaneFar, tx: clamp(targetX, 30, L.playW - 30), state: 'in', t: 0, sirenT: 0, w: kind === 'fire' ? 26 : kind === 'amb' ? 20 : 17 };
    list.push(v);
    return v;
  }

  S.update = function (dt) {
    const A = GW.actors, L = GW.world.L;
    if (!A || !L) return;
    const scp = GW.world.scene.props || {};
    if (GW.world.scene.indoor || (scp.noCars && !scp.water)) return;
    cdAmb -= dt; cdFire -= dt; cdPol -= dt;
    const has = k => list.some(v => v.kind === k);
    // ambulance: two or more people knocked out
    const ko = A.students.filter(s => s.state === 'down' && s.downFor > 4 && !s.helped);
    if (ko.length >= 2 && !has('amb') && cdAmb <= 0) { const mx = ko.reduce((a, s) => a + s.x, 0) / ko.length; vehicle('amb', mx); cdAmb = 25; }
    // fire engine: a real fire going on
    const fires = GW.fx.fires;
    if (fires.length >= 10 && !has('fire') && cdFire <= 0) { const mx = fires.reduce((a, f) => a + f.x, 0) / fires.length; vehicle('fire', mx); cdFire = 30; }
    // police after big explosions
    if (alarmT > 0 && !has('pol') && cdPol <= 0) { vehicle('pol', alarmX + rnd(-40, 40)); cdPol = 40; }
    alarmT = 0;

    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i];
      v.t += dt;
      v.sirenT -= dt;
      if (v.sirenT <= 0) { v.sirenT = v.kind === 'pol' ? 0.5 : 0.5; if (v.state !== 'out' || v.t < 3) siren(v.x, v.kind); }
      if (v.state === 'in') {
        const dx = v.tx - v.x;
        v.x += Math.sign(dx) * Math.min(Math.abs(dx), 90 * dt);
        if (Math.abs(dx) < 1) { v.state = 'work'; v.t = 0; }
      } else if (v.state === 'work') {
        if (v.kind === 'amb') {
          // paramedics take everyone knocked out nearby
          for (const s of A.students) {
            if (s.state !== 'down' || s.helped || Math.abs(s.x - v.x) > 90) continue;
            s.state = 'carried'; s.carryT = 0; s.cx0 = s.x; s.cy0 = s.y;
          }
          for (const s of A.students) if (s.state === 'carried') {
            s.carryT += dt; const k = Math.min(1, s.carryT / 1.6);
            s.x = s.cx0 + (v.x - s.cx0) * k; s.y = s.cy0 + (v.y - 3 - s.cy0) * k; s.alpha = 1 - k;
            if (Math.random() < dt * 6) GW.fx.glow(s.x, s.y - 6, '#ff5a5a', 0.5);
            if (k >= 1) s.state = 'gone';
          }
          A.students = A.students.filter(s => s.state !== 'gone');
          if (v.t > 4) { v.state = 'out'; v.t = 0; }
        } else if (v.kind === 'fire') {
          // water arcs onto the nearest fires
          const nearF = fires.filter(f => Math.abs(f.x - v.x) < 200);
          for (let k = 0; k < 3; k++) {
            const f = nearF[(Math.random() * nearF.length) | 0];
            if (!f) break;
            const sx = v.x - 6, sy = v.y - 12, tt = 0.7;
            GW.fx.drop(sx, sy, (f.x - sx) / tt + rnd(-8, 8), (f.y - sy) / tt - 0.5 * 300 * tt + rnd(-10, 10), Math.random() < 0.5 ? '#8fd0ff' : '#d8f0ff');
            f.life -= dt * 2.5;
            if (Math.random() < dt * 6) GW.fx.smoke(f.x, f.y - 2, 'steam', 2, rnd(-4, 4), rnd(-16, -6), rnd(1, 2));
          }
          if (v.t > 10 || nearF.length === 0) { v.state = 'out'; v.t = 0; }
        } else if (v.t > 9) { v.state = 'out'; v.t = 0; }
      } else {
        v.x += v.dir * 70 * dt;
        if (v.x < -60 || v.x > L.W + 60) list.splice(i, 1);
      }
    }
  };

  function px(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
  S.draw = function (ctx) {
    for (const v of list) {
      const x0 = Math.round(v.x - v.w / 2), yb = Math.round(v.y);
      const flip = v.dir < 0;
      const X = (dx) => flip ? x0 + v.w - 1 - dx : x0 + dx;
      const R = (dx, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(flip ? x0 + v.w - dx - w : x0 + dx, y, w, h); };
      if (v.kind === 'amb') {
        R(0, yb - 9, 15, 7, '#f4f4f0'); R(15, yb - 6, 5, 4, '#f4f4f0'); R(15, yb - 8, 3, 2, '#9fc3d9');
        R(0, yb - 5, 20, 1, '#d42a30'); R(5, yb - 8, 3, 1, '#d42a30'); R(6, yb - 9, 1, 3, '#d42a30');
        R(0, yb - 2, 20, 1, '#8a8a86');
      } else if (v.kind === 'fire') {
        R(0, yb - 10, 26, 8, '#c62a22'); R(19, yb - 12, 7, 2, '#c62a22'); R(21, yb - 11, 4, 2, '#9fc3d9');
        R(1, yb - 12, 16, 1, '#c9ced2'); for (let k = 2; k < 16; k += 3) R(k, yb - 13, 1, 1, '#c9ced2');
        R(0, yb - 6, 26, 1, '#f2f2f2'); R(0, yb - 2, 26, 1, '#5a1a16');
      } else {
        R(0, yb - 5, 17, 3, '#f2f4f6'); R(4, yb - 8, 9, 3, '#f2f4f6'); R(5, yb - 7, 3, 2, '#1b2a33'); R(9, yb - 7, 3, 2, '#1b2a33');
        R(0, yb - 4, 17, 1, '#2f5c9a'); R(0, yb - 2, 17, 1, '#8a8a86');
      }
      if (GW.actors.water) { R(-1, yb - 2, v.w + 2, 3, '#f2f2ee'); R(-1, yb - 1, v.w + 2, 1, '#2f5c9a'); R(1, yb + 1, v.w - 2, 1, '#c9ccce'); }
      else for (const wx of [3, v.w - 5]) { R(wx - 1, yb - 2, 3, 3, '#141414'); R(wx, yb - 1, 1, 1, '#9a9a9a'); }
      void X;
    }
  };
  // flashing lights, drawn after the night tint
  S.drawE = function (ctx, t) {
    for (const v of list) {
      const x0 = Math.round(v.x - v.w / 2), yb = Math.round(v.y);
      const on = ((t * 6) | 0) % 2 === 0;
      const top = v.kind === 'fire' ? yb - 14 : v.kind === 'amb' ? yb - 10 : yb - 9;
      const cx = x0 + (v.kind === 'fire' ? 20 : v.kind === 'amb' ? 8 : 8);
      if (v.kind === 'pol') { px(ctx, cx - 2, top, 2, 1, on ? '#ff3030' : '#661010'); px(ctx, cx, top, 2, 1, on ? '#102266' : '#3a7aff'); }
      else px(ctx, cx, top, 2, 1, on ? '#3a8aff' : '#ff3030');
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.25;
      px(ctx, cx - 4, top - 2, 10, 5, on ? (v.kind === 'pol' ? '#ff3030' : '#3a8aff') : (v.kind === 'pol' ? '#3a7aff' : '#ff3030'));
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  };
})();
