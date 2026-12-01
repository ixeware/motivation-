'use strict';
// Boot, resize, main loop, input and Lively Wallpaper integration.
var GW = window.GW || (window.GW = {});

(function () {
  const U = GW.util;
  const view = document.getElementById('view');
  const ctx = view.getContext('2d');
  const cfg = GW.cfg = {
    lang: 'ru', density: 1, cars: true, autoRebuild: true, rebuildDelay: 30,
    timeMode: 0, volume: 0.5, pixel: 0, showMenu: true, fps: 60,
  };

  // URL overrides make testing easy: ?hour=22&lang=en&pixel=4
  const qs = new URLSearchParams(location.search);
  const forcedHour = qs.has('hour') ? parseFloat(qs.get('hour')) : null;
  if (qs.has('lang')) cfg.lang = qs.get('lang') === 'en' ? 'en' : 'ru';
  if (qs.has('pixel')) cfg.pixel = parseInt(qs.get('pixel'), 10) || 0;
  if (qs.has('mute')) GW.sfx.setMuted(true);

  let W = 0, H = 0, P = 4;
  let front = null, lightTmp = null;
  let t = 0, last = performance.now(), paused = false, acc = 0;
  let ready = false;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.max(320, Math.round(window.innerWidth * dpr));
    const ph = Math.max(200, Math.round(window.innerHeight * dpr));
    P = cfg.pixel > 0 ? cfg.pixel : Math.max(2, Math.round(ph / 270));
    W = Math.ceil(pw / P); H = Math.ceil(ph / P);
    if (H < 210) { H = 210; P = ph / H; W = Math.ceil(pw / P); }
    view.width = W; view.height = H;
    view.style.width = (W * P / dpr) + 'px';
    view.style.height = (H * P / dpr) + 'px';
    ctx.imageSmoothingEnabled = false;
    const menuW = GW.ui.layout(W, H);
    GW.world.init(W, H, menuW);
    GW.actors.density = cfg.density;
    GW.actors.carsOn = cfg.cars;
    GW.weapons.init();
    GW.world.setTime(hourNow());
    GW.actors.init();
    front = U.mk(W, H);
    lightTmp = U.mk(W, H);
    ready = true;
  }

  function hourNow() {
    if (forcedHour !== null && !isNaN(forcedHour)) return forcedHour;
    switch (cfg.timeMode) {
      case 1: return 8.2;
      case 2: return 13;
      case 3: return 18.9;
      case 4: return 23;
      case 5: return (performance.now() / 1000 / 240 * 24 + 7) % 24;
      default: { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }
    }
  }

  function update(dt) {
    t += dt;
    const hour = hourNow();
    GW.world.setTime(hour);
    GW.weapons.update(dt);
    GW.world.update(dt);
    GW.actors.update(dt, hour);
    GW.fx.update(dt);
    GW.ui.update(dt);
    const W0 = GW.world;
    if (cfg.autoRebuild && W0.dirtyAny && !W0.rb.active && W0.chunks.length === 0 && !GW.weapons.busy()
      && performance.now() / 1000 - W0.lastHit > cfg.rebuildDelay) W0.startRebuild();
  }

  function render() {
    const world = GW.world, fx = GW.fx, tod = world.tod;
    world.flush();
    // dynamic, non-emissive things go to their own layer so window lights can be masked by them
    const f = front.x;
    f.clearRect(0, 0, W, H);
    world.drawChunks(f);
    GW.actors.draw(f, t);
    GW.weapons.draw(f, t);
    fx.draw(f, false);

    ctx.save();
    if (fx.shake > 0.3) ctx.translate(Math.round(U.rnd(-1, 1) * fx.shake), Math.round(U.rnd(-1, 1) * fx.shake * 0.7));
    world.drawSky(ctx, t);
    world.drawBackground(ctx);
    world.drawBuilding(ctx, t);
    ctx.drawImage(front.c, 0, 0);

    let tint = tod.tint;
    if (fx.afterglow > 0) {
      const k = fx.afterglow * 0.55;
      tint = [U.lerp(tint[0], 255, k) | 0, U.lerp(tint[1], 160, k) | 0, U.lerp(tint[2], 110, k) | 0];
    }
    if (tint[0] < 254 || tint[1] < 254 || tint[2] < 254) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = U.rgbStr(tint);
      ctx.fillRect(-20, -20, W + 40, H + 40);
      ctx.globalCompositeOperation = 'source-over';
    }
    const la = U.clamp((tod.dark - 0.12) * 1.7, 0, 1);
    if (la > 0.01) {
      const l = lightTmp.x;
      l.clearRect(0, 0, W, H);
      l.globalAlpha = la;
      l.drawImage(world.bgLit.c, 0, 0);
      l.globalAlpha = 1;
      l.globalCompositeOperation = 'destination-out';
      l.drawImage(world.bCan.c, 0, 0);
      l.globalCompositeOperation = 'source-over';
      l.globalAlpha = la;
      l.drawImage(world.litCan.c, 0, 0);
      l.globalAlpha = 1;
      l.globalCompositeOperation = 'destination-out';
      l.drawImage(world.heapCan.c, 0, 0);
      l.drawImage(front.c, 0, 0);
      l.globalCompositeOperation = 'source-over';
      ctx.drawImage(lightTmp.c, 0, 0);
    }
    GW.actors.drawEmissive(ctx, tod.dark, t);
    fx.draw(ctx, true);
    GW.weapons.drawE(ctx, t);
    fx.drawLights(ctx, tod.dark, t);
    ctx.restore();

    if (fx.flashA > 0.01) {
      ctx.globalAlpha = Math.min(1, fx.flashA);
      ctx.fillStyle = fx.flashCol;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    GW.ui.draw(ctx, t);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!ready) return;
    let dt = (now - last) / 1000;
    if (paused) { last = now; return; }
    if (cfg.fps === 30) {
      acc += dt; last = now;
      if (acc < 1 / 31) return;
      dt = acc; acc = 0;
    } else last = now;
    dt = Math.min(0.05, Math.max(0, dt));
    update(dt);
    render();
  }

  // ---------- input ----------
  function toWorld(e) {
    const r = view.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H];
  }
  let downOnUI = false;
  window.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    const [x, y] = toWorld(e);
    GW.ui.move(x, y);
    if (GW.ui.click(x, y)) { downOnUI = true; return; }
    downOnUI = false;
    GW.weapons.press(x, y);
  });
  window.addEventListener('pointermove', e => {
    const [x, y] = toWorld(e);
    GW.ui.move(x, y);
    GW.weapons.move(x, y);
  });
  const up = () => { if (!downOnUI) GW.weapons.release(); downOnUI = false; };
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('blur', up);
  window.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('keydown', e => {
    const m = /^Digit(\d)$/.exec(e.code);
    if (m) {
      const d = +m[1];
      GW.weapons.select((d === 0 ? 9 : d - 1) + (e.shiftKey ? 10 : 0));
      GW.ui.selFlash = 1.6; GW.ui.save();
    } else if (e.code === 'KeyR') GW.world.startRebuild();
    else if (e.code === 'KeyM') { GW.sfx.setMuted(!GW.sfx.muted); GW.ui.save(); }
  });

  let rt = 0;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 250); });
  document.addEventListener('visibilitychange', () => { paused = document.hidden; last = performance.now(); });

  // ---------- Lively Wallpaper hooks ----------
  window.livelyPropertyListener = function (name, val) {
    switch (name) {
      case 'lang': cfg.lang = val === 1 ? 'en' : 'ru'; GW.ui.lang = cfg.lang; break;
      case 'timeMode': cfg.timeMode = val | 0; break;
      case 'students': cfg.density = Math.max(0, val) / 50; GW.actors.density = cfg.density; break;
      case 'cars': cfg.cars = !!val; GW.actors.carsOn = cfg.cars; break;
      case 'autoRebuild': cfg.autoRebuild = !!val; break;
      case 'rebuildDelay': cfg.rebuildDelay = Math.max(3, +val); break;
      case 'volume': cfg.volume = Math.max(0, Math.min(1, val / 100)); GW.sfx.setVolume(cfg.volume); break;
      case 'pixelSize': { const p = [0, 2, 3, 4, 5, 6][val | 0] || 0; if (p !== cfg.pixel) { cfg.pixel = p; resize(); } break; }
      case 'showMenu': cfg.showMenu = !!val; GW.ui.hidden = !cfg.showMenu; break;
      case 'fps': cfg.fps = (val | 0) === 1 ? 30 : 60; break;
      case 'rebuildNow': GW.world.startRebuild(); break;
    }
  };
  window.livelyWallpaperPlaybackChanged = function (data) {
    try { paused = !!JSON.parse(data).IsPaused; } catch (e) { paused = false; }
    last = performance.now();
    if (paused) GW.weapons.release();
  };

  // boot
  GW.ui.lang = cfg.lang;
  GW.sfx.setVolume(cfg.volume);
  resize();
  GW.ui.load();
  requestAnimationFrame(frame);
  GW.debug = { cfg, get W() { return W; }, get H() { return H; }, get P() { return P; }, step: (n, dt) => { for (let i = 0; i < n; i++) update(dt || 1 / 60); render(); } };
})();
