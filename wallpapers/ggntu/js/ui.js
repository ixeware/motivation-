'use strict';
// Right-hand weapon menu, tooltips, destruction meter, buttons and the crosshair.
var GW = window.GW || (window.GW = {});

(function () {
  const UI = GW.ui = {};
  UI.collapsed = false; UI.hidden = false; UI.lang = 'ru';
  UI.hover = -1; UI.hoverBtn = null; UI.mx = -100; UI.my = -100; UI.moveT = 0; UI.selFlash = 0;

  const T = {
    ru: { title: 'АРСЕНАЛ', rebuild: 'ВОССТАНОВИТЬ', sound: 'ЗВУК', hide: 'СКРЫТЬ МЕНЮ', show: 'ПОКАЗАТЬ МЕНЮ', ruin: 'РАЗРУШЕНО' },
    en: { title: 'ARSENAL', rebuild: 'REBUILD', sound: 'SOUND', hide: 'HIDE MENU', show: 'SHOW MENU', ruin: 'DESTROYED' },
  };
  UI.t = k => T[UI.lang][k];

  UI.layout = function (W, H) {
    const n = 20, cell = 19;
    let cols = 2;
    while (cols < 5 && 22 + Math.ceil(n / cols) * cell + 20 > H) cols++;
    const rows = Math.ceil(n / cols);
    UI.cols = cols; UI.rows = rows; UI.cell = cell;
    UI.w = cols * cell + 7;
    UI.h = 22 + rows * cell + 17;
    UI.x = W - UI.w;
    UI.y = Math.max(0, Math.round((H - UI.h) / 2));
    UI.W = W; UI.H = H;
    UI.tab = { x: W - 8, y: Math.round(H / 2) - 13, w: 8, h: 26 };
    const fy = UI.y + 22 + rows * cell + 2;
    const bw = 12, gap = Math.floor((UI.w - 3 * bw) / 4);
    UI.btns = [
      { id: 'rebuild', x: UI.x + gap, y: fy, w: bw, h: 11 },
      { id: 'sound', x: UI.x + gap * 2 + bw, y: fy, w: bw, h: 11 },
      { id: 'hide', x: UI.x + gap * 3 + bw * 2, y: fy, w: bw, h: 11 },
    ];
    return UI.w;
  };

  function cellRect(i) {
    const col = i % UI.cols, row = (i / UI.cols) | 0;
    return { x: UI.x + 4 + col * UI.cell, y: UI.y + 21 + row * UI.cell, w: UI.cell - 1, h: UI.cell - 1 };
  }
  const inside = (x, y, r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

  UI.over = function (x, y) {
    if (UI.hidden) return false;
    if (UI.collapsed) return inside(x, y, UI.tab);
    return x >= UI.x && y >= UI.y && y < UI.y + UI.h;
  };

  UI.move = function (x, y) {
    UI.mx = x; UI.my = y; UI.moveT = 3;
    UI.hover = -1; UI.hoverBtn = null;
    if (UI.hidden) return;
    if (UI.collapsed) { if (inside(x, y, UI.tab)) UI.hoverBtn = 'show'; return; }
    for (let i = 0; i < 20; i++) if (inside(x, y, cellRect(i))) UI.hover = i;
    for (const b of UI.btns) if (inside(x, y, b)) UI.hoverBtn = b.id;
  };

  UI.click = function (x, y) {
    if (UI.hidden) return false;
    if (UI.collapsed) {
      if (inside(x, y, UI.tab)) { UI.collapsed = false; GW.sfx.ensure(); GW.sfx.click(); UI.save(); return true; }
      return false;
    }
    if (!UI.over(x, y)) return false;
    GW.sfx.ensure();
    for (let i = 0; i < 20; i++) if (inside(x, y, cellRect(i))) { GW.weapons.select(i); UI.selFlash = 1.6; GW.sfx.click(); UI.save(); return true; }
    for (const b of UI.btns) if (inside(x, y, b)) {
      GW.sfx.click();
      if (b.id === 'rebuild') GW.world.startRebuild();
      if (b.id === 'sound') GW.sfx.setMuted(!GW.sfx.muted);
      if (b.id === 'hide') UI.collapsed = true;
      UI.save();
      return true;
    }
    return true;
  };

  UI.save = function () {
    try { localStorage.setItem('ggntu-ui', JSON.stringify({ sel: GW.weapons.sel, collapsed: UI.collapsed, muted: GW.sfx.muted })); } catch (e) { /* storage unavailable */ }
  };
  UI.load = function () {
    try {
      const s = JSON.parse(localStorage.getItem('ggntu-ui') || '{}');
      if (typeof s.sel === 'number') GW.weapons.select(s.sel);
      UI.collapsed = !!s.collapsed;
      if (s.muted) GW.sfx.setMuted(true);
    } catch (e) { /* storage unavailable */ }
  };

  UI.update = function (dt) {
    UI.moveT -= dt;
    if (UI.selFlash > 0) UI.selFlash -= dt;
  };

  function frame(ctx, x, y, w, h, bg, border, hl) {
    ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = border;
    ctx.fillRect(x, y, w, 1); ctx.fillRect(x, y + h - 1, w, 1); ctx.fillRect(x, y, 1, h); ctx.fillRect(x + w - 1, y, 1, h);
    if (hl) { ctx.fillStyle = hl; ctx.fillRect(x + 1, y + 1, w - 2, 1); }
  }

  function tooltip(ctx, text, rx, y) {
    const F = GW.font;
    const w = F.width(text) + 6;
    const x = Math.max(1, rx - w - 2);
    frame(ctx, x, y, w, 9, 'rgba(12,20,36,0.94)', '#3a4d70', null);
    F.draw(ctx, text, x + 3, y + 2, '#f3f1e8');
  }

  function drawBtnIcon(ctx, id, x, y, on) {
    const c = on ? '#ffd23f' : '#d7dbe3';
    ctx.fillStyle = c;
    if (id === 'rebuild') {
      // circular arrow
      const pts = [[4, 1], [5, 1], [6, 1], [7, 2], [8, 3], [8, 4], [8, 5], [7, 6], [6, 7], [5, 7], [4, 7], [3, 6], [2, 5], [2, 4], [2, 3]];
      for (const [px, py] of pts) ctx.fillRect(x + 1 + px, y + 1 + py, 1, 1);
      ctx.fillRect(x + 1, y + 2, 3, 1); ctx.fillRect(x + 2, y + 1, 1, 3);
    } else if (id === 'sound') {
      ctx.fillRect(x + 2, y + 4, 2, 3); ctx.fillRect(x + 4, y + 3, 1, 5); ctx.fillRect(x + 5, y + 2, 1, 7);
      if (!GW.sfx.muted) { ctx.fillRect(x + 7, y + 4, 1, 3); ctx.fillRect(x + 9, y + 3, 1, 5); }
      else { ctx.fillStyle = '#e0302a'; for (let i = 0; i < 4; i++) { ctx.fillRect(x + 7 + i, y + 3 + i, 1, 1); ctx.fillRect(x + 10 - i, y + 3 + i, 1, 1); } }
    } else if (id === 'hide' || id === 'show') {
      const dir = id === 'hide' ? 1 : -1;
      for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) {
        const ox = dir > 0 ? i : 2 - i;
        ctx.fillRect(x + 3 + k * 3 + ox, y + 3 + i, 1, 1); ctx.fillRect(x + 3 + k * 3 + ox, y + 7 - i, 1, 1);
      }
    }
  }

  UI.draw = function (ctx, t) {
    if (UI.hidden) { drawCursor(ctx); return; }
    const F = GW.font, Wp = GW.weapons, LIST = Wp.LIST;
    if (UI.collapsed) {
      const r = UI.tab;
      frame(ctx, r.x, r.y, r.w, r.h, 'rgba(12,20,36,0.85)', UI.hoverBtn === 'show' ? '#ffd23f' : '#3a4d70', null);
      drawBtnIcon(ctx, 'show', r.x - 2, r.y + 8, UI.hoverBtn === 'show');
      if (UI.hoverBtn === 'show') tooltip(ctx, UI.t('show'), r.x, r.y + 8);
      drawCursor(ctx);
      return;
    }
    // panel
    frame(ctx, UI.x, UI.y, UI.w + 1, UI.h, 'rgba(12,20,36,0.84)', '#2e3f60', 'rgba(255,255,255,0.06)');
    const title = UI.t('title');
    F.draw(ctx, title, UI.x + Math.round((UI.w - F.width(title)) / 2), UI.y + 3, '#ffd23f', '#3a1f0a');
    // destruction meter
    const dmg = GW.world.damage();
    const pct = Math.min(100, Math.round(dmg * 100)) + '%';
    const bw = UI.w - 9 - F.width('100%');
    const bx = UI.x + 3, by = UI.y + 12;
    ctx.fillStyle = '#1b2438'; ctx.fillRect(bx, by, bw, 4);
    ctx.fillStyle = dmg > 0.6 ? '#ff3a2a' : dmg > 0.25 ? '#ff8a1c' : '#ffd23f';
    ctx.fillRect(bx, by, Math.round(bw * Math.min(1, dmg)), 4);
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(bx, by, bw, 1);
    F.draw(ctx, pct, bx + bw + 2, by - 1, '#e8e6df');
    // cells
    for (let i = 0; i < LIST.length; i++) {
      const r = cellRect(i);
      const sel = i === Wp.sel, hov = i === UI.hover;
      frame(ctx, r.x, r.y, r.w, r.h, sel ? '#33476f' : hov ? '#26375a' : '#172238', sel ? '#ffd23f' : hov ? '#8ea6d4' : '#2a3a5a', sel ? 'rgba(255,210,63,0.25)' : null);
      const icon = Wp.icon(LIST[i].id);
      ctx.drawImage(icon, r.x + 3, r.y + 3);
      const cd = Wp.cd[i];
      const wdef = LIST[i];
      if (cd > 0 && wdef.cd) {
        const k = Math.min(1, cd / wdef.cd);
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(r.x + 1, r.y + 1 + Math.round((r.h - 2) * (1 - k)), r.w - 2, Math.round((r.h - 2) * k));
      }
    }
    for (const b of UI.btns) {
      const hov = UI.hoverBtn === b.id;
      frame(ctx, b.x, b.y, b.w, b.h, hov ? '#26375a' : '#172238', hov ? '#8ea6d4' : '#2a3a5a', null);
      drawBtnIcon(ctx, b.id, b.x, b.y, hov);
    }
    if (UI.hover >= 0) {
      const r = cellRect(UI.hover);
      tooltip(ctx, (LIST[UI.hover][UI.lang] || LIST[UI.hover].ru), UI.x, r.y + 4);
    } else if (UI.hoverBtn) {
      const b = UI.btns.find(q => q.id === UI.hoverBtn);
      if (b) tooltip(ctx, UI.t(b.id), UI.x, b.y + 1);
    }
    drawCursor(ctx);
  };

  function drawCursor(ctx) {
    if (UI.moveT <= 0 || UI.over(UI.mx, UI.my)) return;
    const x = Math.round(UI.mx), y = Math.round(UI.my);
    const arms = [[-4, 0], [-3, 0], [3, 0], [4, 0], [0, -4], [0, -3], [0, 3], [0, 4]];
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    for (const [dx, dy] of arms) ctx.fillRect(x + dx + 1, y + dy + 1, 1, 1);
    ctx.fillStyle = '#ffffff';
    for (const [dx, dy] of arms) ctx.fillRect(x + dx, y + dy, 1, 1);
    ctx.fillStyle = '#ff3a2a'; ctx.fillRect(x, y, 1, 1);
    if (UI.selFlash > 0) {
      const w = GW.weapons.LIST[GW.weapons.sel];
      const name = w[UI.lang] || w.ru;
      ctx.globalAlpha = Math.min(1, UI.selFlash * 2);
      GW.font.draw(ctx, name, x + 7, y + 5, '#ffd23f', '#1a1206');
      ctx.globalAlpha = 1;
    }
  }
})();
