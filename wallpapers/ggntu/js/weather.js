'use strict';
// Seasons (from the date) and weather (changes on its own): rain, storms, snow, fog,
// snow caps on every roof and ledge, snow cover, wet ground, seasonal trees.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util, rnd = U.rnd, clamp = U.clamp, lerp = U.lerp;
  const Wx = GW.weather = {};
  const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
  const TYPES = ['clear', 'clouds', 'rain', 'storm', 'snow', 'fog', 'blizzard'];
  // weights per season for the automatic weather
  const ODDS = {
    winter: { clear: 3, clouds: 3, snow: 4, fog: 1.5, blizzard: 1, rain: 0.4 },
    spring: { clear: 4, clouds: 3, rain: 3, storm: 0.8, fog: 0.6 },
    summer: { clear: 6, clouds: 2, storm: 1.6, rain: 0.8 },
    autumn: { clear: 2, clouds: 3.5, rain: 3.5, fog: 1.6, storm: 0.4 },
  };
  Wx.seasonMode = 0; Wx.weatherMode = 0;
  Wx.season = 'summer'; Wx.type = 'clear'; Wx.next = null;
  Wx.k = 0;          // intensity of the current type 0..1
  Wx.timer = 60;     // seconds until the next automatic change
  Wx.cover = 0;      // snow on the ground 0..1
  Wx.capDepth = 0;   // snow on roofs 0..2 px
  Wx.wet = 0;        // wet ground 0..1
  Wx.wind = 0;
  let drops = [], flakes = [], splashes = [], bolt = null, boltT = 0, thunderT = 8, capsT = 0;
  let capCan = null, capDirty = true, groundCan = null, stormCloud = null;

  function seasonByDate() {
    const m = new Date().getMonth();
    return m === 11 || m <= 1 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn';
  }
  function pickWeather() {
    const odds = ODDS[Wx.season];
    let sum = 0; for (const k in odds) sum += odds[k];
    let r = Math.random() * sum;
    for (const k in odds) { r -= odds[k]; if (r <= 0) return k; }
    return 'clear';
  }
  Wx.setSeasonMode = function (i) {
    Wx.seasonMode = i | 0;
    Wx.season = Wx.seasonMode ? SEASONS[Wx.seasonMode - 1] : seasonByDate();
    applySeason(true);
  };
  Wx.setWeatherMode = function (i) {
    Wx.weatherMode = i | 0;
    if (Wx.weatherMode) { Wx.next = TYPES[Wx.weatherMode - 1]; Wx.timer = 1e9; }
    else { Wx.next = pickWeather(); Wx.timer = rnd(180, 420); }
  };
  Wx.set = function (type) { if (TYPES.includes(type)) { Wx.next = type; Wx.timer = 1e9; } };

  function applySeason(jump) {
    if (GW.actors) GW.actors.season = Wx.season;
    if (jump) {
      Wx.cover = Wx.season === 'winter' ? 0.85 : 0;
      Wx.capDepth = Wx.season === 'winter' ? 2 : 0;
    }
    buildGround();
  }

  // called by main after the world is (re)built
  Wx.init = function () {
    const L = GW.world.L;
    capCan = U.mk(L.W, L.H);
    stormCloud = U.mk(L.W, 40);
    const c = stormCloud.x;
    for (let i = 0; i < 60; i++) GW.world.pxEllipse(c, rnd(0, L.W), rnd(6, 26), rnd(14, 36), rnd(5, 10), i % 3 ? '#5b6270' : '#4a505c');
    if (!Wx._booted) {
      Wx._booted = true;
      Wx.season = Wx.seasonMode ? SEASONS[Wx.seasonMode - 1] : seasonByDate();
      Wx.type = Wx.weatherMode ? TYPES[Wx.weatherMode - 1] : pickWeather();
      Wx.k = 1;
      Wx.timer = rnd(150, 360);
      applySeason(true);
    } else applySeason(false);
    drops = []; flakes = []; splashes = [];
    capDirty = true;
  };
  Wx.onRebuild = function () { capDirty = true; };

  // snow-covered ground overlay (pattern, alpha by Wx.cover)
  function buildGround() {
    const L = GW.world.L;
    if (!L) return;
    groundCan = U.mk(L.W, L.H);
    const p = U.painter(L.W, L.H);
    const gy = L.gy;
    const white = U.hex32('#f1f5f8'), blue = U.hex32('#d9e4ee'), slush = U.hex32('#a9b1b8'), slushD = U.hex32('#8c939a');
    const water = L.waterY !== undefined;
    for (let y = gy; y < L.H; y++) for (let x = 0; x < L.W; x++) {
      const r = y - gy;
      if (water && r > 19) continue;
      let c;
      if (r >= 28 && r < 47) {
        // road: two dark wheel tracks per lane, slush between
        const lane = r < 37 ? r - 28 : r - 37;
        if (lane === 3 || lane === 4 || lane === 7) continue;
        c = U.hash2(x, y) < 0.5 ? slush : slushD;
        if (U.hash2(x * 3, y) < 0.5) continue;
      } else {
        c = U.hash2(x, y) < 0.18 ? blue : white;
        if (r === 20 || r === 27 || r === 47) c = blue;
      }
      p.set(x, y, c);
    }
    groundCan.x.putImageData(p.img, 0, 0);
  }

  // upward-facing surfaces of both destructible layers and the rubble heap get snow
  function buildCaps() {
    const world = GW.world, L = world.L, W = L.W;
    const p = U.painter(W, L.H);
    const snow = U.hex32('#f4f8fb'), snowS = U.hex32('#d6e2ec');
    const depth = Math.round(Wx.capDepth);
    if (depth > 0) {
      const F = world.front.b.p, B = world.back.b.p, Hp = world.heap.p;
      const y0 = Math.max(1, Math.min(world.front.bb.y0, world.back.bb.y0));
      for (let y = y0; y < L.gy; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, a = i - W;
        const f = F[i] >>> 24, b = B[i] >>> 24, h = Hp[i] !== 0;
        let surf = false;
        if (f && !(F[a] >>> 24) && !Hp[a]) surf = true;
        else if (!f && b && !(B[a] >>> 24) && !(F[a] >>> 24)) surf = true;
        else if (h && !Hp[a] && !(F[a] >>> 24)) surf = true;
        if (!surf) continue;
        for (let d = 1; d <= depth; d++) {
          const j = i - d * W;
          if (j < 0 || (F[j] >>> 24)) break;
          p.p[j] = d === depth ? snow : snowS;
        }
      }
    }
    capCan.x.clearRect(0, 0, W, L.H);
    capCan.x.putImageData(p.img, 0, 0);
  }

  Wx.update = function (dt, realDt) {
    const world = GW.world;
    if (!world || !world.L || !capCan) return;
    const L = world.L;
    // automatic weather changes
    Wx.timer -= realDt;
    if (Wx.timer <= 0 && !Wx.weatherMode) { Wx.next = pickWeather(); Wx.timer = rnd(180, 480); }
    if (Wx.next && Wx.next !== Wx.type) {
      Wx.k -= realDt / 6;
      if (Wx.k <= 0) { Wx.type = Wx.next; Wx.next = null; Wx.k = 0; }
    } else { Wx.next = null; Wx.k = Math.min(1, Wx.k + realDt / 8); }
    const t = Wx.type, k = Wx.k;
    const raining = (t === 'rain' || t === 'storm') ? k : 0;
    const snowing = (t === 'snow' || t === 'blizzard') ? k : 0;
    Wx.rain = raining; Wx.snow = snowing;
    Wx.wind = lerp(Wx.wind, t === 'blizzard' ? 70 : t === 'storm' ? 40 : t === 'rain' ? 12 : t === 'snow' ? 8 : 0, realDt * 0.3);
    // accumulation
    const cold = Wx.season === 'winter' || snowing > 0;
    if (snowing > 0) { Wx.cover = Math.min(1, Wx.cover + dt * 0.01 * snowing); Wx.capDepth = Math.min(2, Wx.capDepth + dt * 0.02 * snowing); }
    else if (!cold) { Wx.cover = Math.max(0, Wx.cover - dt * 0.01); Wx.capDepth = Math.max(0, Wx.capDepth - dt * 0.02); }
    Wx.wet = clamp(Wx.wet + (raining > 0 ? dt * 0.05 * raining : -dt * 0.008), 0, 1);
    if (raining > 0.5) Wx.cover = Math.max(0, Wx.cover - dt * 0.004);

    // particles: rain
    const nRain = Math.round(raining * (t === 'storm' ? 420 : 260));
    while (drops.length < nRain) drops.push({ x: rnd(-20, L.W + 20), y: rnd(-L.H, 0), v: rnd(260, 340) });
    if (drops.length > nRain) drops.length = nRain;
    for (const d of drops) {
      d.y += d.v * dt; d.x -= Wx.wind * dt * 0.8;
      const floor = d.f || (d.f = rnd(L.gy, L.H));
      let hitRoof = false;
      if (d.y > 0 && d.y < L.gy && ((d.y | 0) % 2 === 0) && world.solidAt(d.x, d.y)) hitRoof = true;
      if (d.y >= floor || hitRoof) {
        if (splashes.length < 160 && Math.random() < 0.5) splashes.push({ x: d.x, y: d.y, t: 0.12 });
        d.x = rnd(-20, L.W + 40); d.y = rnd(-30, -2); d.f = 0;
      }
    }
    for (let i = splashes.length - 1; i >= 0; i--) { splashes[i].t -= dt; if (splashes[i].t <= 0) splashes.splice(i, 1); }
    // snow
    const nSnow = Math.round(snowing * (t === 'blizzard' ? 520 : 260));
    while (flakes.length < nSnow) flakes.push({ x: rnd(-20, L.W + 20), y: rnd(-L.H, 0), v: rnd(14, 30), p: rnd(0, 6), s: Math.random() < 0.15 ? 2 : 1 });
    if (flakes.length > nSnow) flakes.length = nSnow;
    for (const f of flakes) {
      f.p += dt * 2;
      f.y += f.v * dt * (t === 'blizzard' ? 2 : 1);
      f.x += (Math.sin(f.p) * 10 - Wx.wind * 0.9) * dt;
      const floor = f.f || (f.f = rnd(L.gy, L.H));
      if (f.y >= floor || (f.y > 0 && f.y < L.gy && world.solidAt(f.x, f.y))) { f.x = rnd(-20, L.W + 60); f.y = rnd(-20, -2); f.f = 0; }
    }
    // storm lightning: mostly in the sky, sometimes hits the tallest roof
    if (t === 'storm' && k > 0.6) {
      thunderT -= realDt;
      if (thunderT <= 0) {
        thunderT = rnd(6, 16);
        const x = rnd(20, L.playW - 20);
        let y = rnd(40, 90);
        const strike = Math.random() < 0.25;
        if (strike) { y = 0; while (y < L.gy - 1 && !world.solidAt(x, y)) y++; }
        const pts = [];
        const n = 10;
        for (let i = 0; i <= n; i++) pts.push([x + (i > 0 && i < n ? rnd(-6, 6) : 0) + rnd(-20, 20) * (1 - i / n), (y * i) / n]);
        bolt = pts; boltT = 0.3;
        GW.fx.flash(0.25, '#e8f0ff');
        GW.sfx.thunder(x);
        if (strike && y < L.gy - 1) {
          world.carve(x, y, 3, { debris: 14 });
          GW.fx.fireAt(x, y + 1, rnd(3, 6));
          for (let i = 0; i < 12; i++) GW.fx.spark(x, y, rnd(-90, 90), rnd(-120, 10), rnd(0.2, 0.5), '#dfe9ff');
        }
      }
    }
    if (boltT > 0) boltT -= realDt;
    // fires burn out faster in rain
    if (raining > 0.3) for (const f of GW.fx.fires) f.life -= dt * raining * 0.6;
    // snow caps follow the damage
    capsT -= realDt;
    if (capsT <= 0 && (capDirty || world.dirtyAny || Wx.capDepth > 0)) { capsT = 0.6; capDirty = false; buildCaps(); }
  };

  // sky: overcast dimming and storm clouds (drawn over the sky gradient)
  Wx.drawSky = function (ctx, t) {
    if (GW.world.scene.indoor) return;
    const L = GW.world.L;
    const over = Wx.overcast();
    if (over > 0.01) {
      ctx.globalAlpha = Math.min(0.92, over * (Wx.type === 'storm' || Wx.type === 'blizzard' ? 1.12 : 0.75));
      ctx.fillStyle = Wx.type === 'storm' ? '#3a404c' : Wx.type === 'fog' ? '#b9c0c6' : '#8a929c';
      ctx.fillRect(0, 0, L.W, L.gy);
      ctx.globalAlpha = 1;
      if ((Wx.type === 'storm' || Wx.type === 'rain' || Wx.type === 'blizzard') && stormCloud) {
        ctx.globalAlpha = Wx.k * 0.9;
        const off = (t * 4) % L.W;
        ctx.drawImage(stormCloud.c, -off, 0); ctx.drawImage(stormCloud.c, L.W - off, 0);
        ctx.globalAlpha = 1;
      }
    }
  };
  Wx.overcast = function () {
    const t = Wx.type;
    const base = t === 'clear' ? 0 : t === 'clouds' ? 0.45 : t === 'fog' ? 0.6 : t === 'snow' ? 0.5 : 0.8;
    return base * Wx.k;
  };

  // ground: snow cover, wet sheen, seasonal grass
  Wx.drawGround = function (ctx) {
    if (GW.world.scene.indoor) return;
    const L = GW.world.L, gy = L.gy;
    const s = Wx.season;
    if (s === 'autumn') { ctx.globalAlpha = 0.35; ctx.fillStyle = '#b8862e'; ctx.fillRect(0, gy + 21, L.W, 6); ctx.globalAlpha = 1; }
    else if (s === 'summer') { ctx.globalAlpha = 0.18; ctx.fillStyle = '#c8b84a'; ctx.fillRect(0, gy + 21, L.W, 6); ctx.globalAlpha = 1; }
    else if (s === 'spring') { ctx.globalAlpha = 0.12; ctx.fillStyle = '#7fd04a'; ctx.fillRect(0, gy + 21, L.W, 6); ctx.globalAlpha = 1; }
    if (Wx.wet > 0.02) {
      ctx.globalAlpha = Wx.wet * 0.28; ctx.fillStyle = '#1d2630';
      ctx.fillRect(0, gy, L.W, L.H - gy);
      ctx.globalAlpha = Wx.wet * 0.25; ctx.fillStyle = '#9fb3c8';
      for (let x = 0; x < L.W; x += 23) ctx.fillRect(x + ((x * 7) % 11), gy + 30 + ((x * 3) % 14), 6, 1);
      ctx.globalAlpha = 1;
    }
    if (Wx.cover > 0.02 && groundCan) { ctx.globalAlpha = Math.min(1, Wx.cover); ctx.drawImage(groundCan.c, 0, 0); ctx.globalAlpha = 1; }
  };

  Wx.drawCaps = function (ctx) {
    if (GW.world.scene.indoor) return; if (capCan && Wx.capDepth > 0.3) ctx.drawImage(capCan.c, 0, 0); };

  // precipitation and fog in front of everything (before the night tint)
  Wx.drawFront = function (ctx, t) {
    if (GW.world.scene.indoor) return;
    const L = GW.world.L;
    if (drops.length) {
      ctx.fillStyle = 'rgba(190,210,230,0.55)';
      const sl = Wx.wind > 20 ? -1 : 0;
      for (const d of drops) { const x = d.x | 0, y = d.y | 0; ctx.fillRect(x, y, 1, 1); ctx.fillRect(x + sl, y + 1, 1, 1); ctx.fillRect(x + sl * 2, y + 2, 1, 1); }
      ctx.fillStyle = 'rgba(220,235,250,0.7)';
      for (const s of splashes) { ctx.fillRect((s.x | 0) - 1, s.y | 0, 1, 1); ctx.fillRect((s.x | 0) + 1, s.y | 0, 1, 1); }
    }
    if (flakes.length) {
      ctx.fillStyle = '#f6f9fc';
      for (const f of flakes) ctx.fillRect(f.x | 0, f.y | 0, f.s, f.s);
    }
    if (Wx.type === 'fog' && Wx.k > 0.01) {
      const g = ctx.createLinearGradient(0, L.gy - 150, 0, L.H);
      g.addColorStop(0, 'rgba(210,216,222,0)');
      g.addColorStop(0.55, 'rgba(210,216,222,' + (0.55 * Wx.k).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(210,216,222,' + (0.25 * Wx.k).toFixed(3) + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, L.W, L.H);
    }
    if (bolt && boltT > 0 && ((boltT * 40) | 0) % 3 !== 2) {
      ctx.fillStyle = '#f4f8ff';
      for (let i = 0; i < bolt.length - 1; i++) {
        const [ax, ay] = bolt[i], [bx, by] = bolt[i + 1];
        const n = Math.max(1, Math.ceil(Math.abs(by - ay)));
        for (let k = 0; k <= n; k++) ctx.fillRect(Math.round(lerp(ax, bx, k / n)), Math.round(lerp(ay, by, k / n)), 1, 1);
      }
    }
  };

  // darker, cooler light under clouds
  Wx.tint = function (tint) {
    const o = Wx.overcast();
    if (o < 0.01) return tint;
    const k = o * (Wx.type === 'storm' ? 0.45 : 0.28);
    return [lerp(tint[0], tint[0] * 0.72, k / 0.45) | 0, lerp(tint[1], tint[1] * 0.76, k / 0.45) | 0, lerp(tint[2], tint[2] * 0.84, k / 0.45) | 0];
  };

  Wx.label = function (lang) {
    const ru = { clear: 'ЯСНО', clouds: 'ОБЛАЧНО', rain: 'ДОЖДЬ', storm: 'ГРОЗА', snow: 'СНЕГ', fog: 'ТУМАН', blizzard: 'МЕТЕЛЬ' };
    const en = { clear: 'CLEAR', clouds: 'CLOUDY', rain: 'RAIN', storm: 'STORM', snow: 'SNOW', fog: 'FOG', blizzard: 'BLIZZARD' };
    return (lang === 'en' ? en : ru)[Wx.type];
  };
})();
