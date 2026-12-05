// FARLANES II — drawing only: the world's state and the current screen in, pixels out.
// The 1280x720 playfield is scaled to fit the window and centred; inside it a camera follows
// the ship across the 4200x3000 sector. Flat shapes and canvas text: planets that read as
// places, a ship silhouette you know, and a HUD whose numbers stay readable when the screenshot
// is shrunk to a contact sheet. No rule lives here; every number comes from the world.
import { DOCK, FIELD, FONT, PALETTE } from './config.js';
import { ACHIEVEMENTS, GOAL, PLANETS, POI_TYPES, RESOURCES, SHIPS, UPGRADES, WORLD } from './data.js';
import { resourceById } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_WON = 'won';

/** The camera window, in world units: the field shows this much of the sector at once. */
const VIEW_W = 1280;
const VIEW_H = 720;

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/** A deterministic wobble for a planet's surface marks, from its id alone. */
function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const stars = [];
  {
    let s = 1234567;
    const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 240; i += 1) stars.push({ x: next() * WORLD.width, y: next() * WORLD.height, r: 0.6 + next() * 1.6, a: 0.35 + next() * 0.65 });
  }
  const nebulae = [
    { x: 900, y: 700, r: 700, color: 'rgba(38,52,96,0.35)' },
    { x: 3300, y: 2200, r: 800, color: 'rgba(58,32,74,0.32)' },
    { x: 2100, y: 2600, r: 650, color: 'rgba(24,60,66,0.30)' },
    { x: 3600, y: 500, r: 550, color: 'rgba(70,44,30,0.28)' },
  ];

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align) {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.fillText(value, x, y);
  }
  function bar(x, y, w, h, frac, color, bg) {
    context.fillStyle = bg || '#202838';
    context.fillRect(x, y, w, h);
    context.fillStyle = color;
    context.fillRect(x, y, w * clamp(frac, 0, 1), h);
  }
  function panelBox(x, y, w, h) {
    context.fillStyle = PALETTE.panel;
    context.fillRect(x, y, w, h);
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }
  function money(n) {
    return `${Math.floor(n).toLocaleString('en-US')} cr`;
  }

  /** Where the camera looks: on the ship in play, on the station on the title screen. */
  function cameraFor(world, screen) {
    if (screen === SCREEN_TITLE) return { x: WORLD.stationX - VIEW_W / 2, y: WORLD.stationY - VIEW_H / 2 };
    const s = world.state.ship;
    return {
      x: clamp(s.x - VIEW_W / 2, 0, WORLD.width - VIEW_W),
      y: clamp(s.y - VIEW_H / 2, 0, WORLD.height - VIEW_H),
    };
  }

  function drawStars(cam, t) {
    for (const neb of nebulae) {
      const g = context.createRadialGradient(neb.x - cam.x, neb.y - cam.y, 0, neb.x - cam.x, neb.y - cam.y, neb.r);
      g.addColorStop(0, neb.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      context.fillStyle = g;
      context.fillRect(neb.x - cam.x - neb.r, neb.y - cam.y - neb.r, neb.r * 2, neb.r * 2);
    }
    for (const st of stars) {
      const x = st.x - cam.x;
      const y = st.y - cam.y;
      if (x < -4 || x > VIEW_W + 4 || y < -4 || y > VIEW_H + 4) continue;
      const tw = 0.75 + 0.25 * Math.sin(t * 2 + st.x * 0.01 + st.y * 0.013);
      context.globalAlpha = st.a * tw;
      context.fillStyle = PALETTE.star;
      context.fillRect(x, y, st.r, st.r);
    }
    context.globalAlpha = 1;
  }

/** The scan progress the world reports this frame; the planet ring reads it. */
let scanningProgress = 0;

  function drawPlanet(planet, cam, t, scanning) {
    const d = planet.def;
    const x = d.x - cam.x;
    const y = d.y - cam.y;
    if (x < -d.radius - 80 || x > VIEW_W + d.radius + 80 || y < -d.radius - 80 || y > VIEW_H + d.radius + 80) return;
    const glow = context.createRadialGradient(x, y, d.radius * 0.6, x, y, d.radius * 1.7);
    glow.addColorStop(0, d.air + '55');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = glow;
    context.fillRect(x - d.radius * 1.7, y - d.radius * 1.7, d.radius * 3.4, d.radius * 3.4);
    const body = context.createRadialGradient(x - d.radius * 0.35, y - d.radius * 0.4, d.radius * 0.1, x, y, d.radius);
    body.addColorStop(0, d.air);
    body.addColorStop(0.55, d.color);
    body.addColorStop(1, '#0a0d16');
    context.fillStyle = body;
    context.beginPath();
    context.arc(x, y, d.radius, 0, Math.PI * 2);
    context.fill();
    // Surface marks: a few darker patches, fixed per planet.
    let s = hashSeed(d.id);
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    context.fillStyle = 'rgba(0,0,0,0.22)';
    for (let i = 0; i < 5; i += 1) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * d.radius * 0.62;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      context.beginPath();
      context.arc(px, py, d.radius * (0.12 + rnd() * 0.16), 0, Math.PI * 2);
      context.fill();
    }
    context.strokeStyle = d.air;
    context.lineWidth = 1.5;
    context.globalAlpha = 0.7;
    context.beginPath();
    context.arc(x, y, d.radius + 2, 0, Math.PI * 2);
    context.stroke();
    context.globalAlpha = 1;
    context.textBaseline = 'alphabetic';
    text(d.name, x, y + d.radius + 22, 17, PALETTE.planetLabel, 'center');
    if (planet.surveyed) {
      text('SURVEYED ✓', x, y + d.radius + 42, 13, PALETTE.good, 'center');
    } else {
      text(`TIER ${d.tier} · ${d.ores.map((o) => resourceById(o).name).join(' / ')}`, x, y + d.radius + 42, 13, PALETTE.muted, 'center');
    }
    if (scanning === d.id) {
      context.strokeStyle = PALETTE.scan;
      context.lineWidth = 4;
      context.beginPath();
      context.arc(x, y, d.radius + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * scanningProgress);
      context.stroke();
    }
  }

  function drawStation(cam, t) {
    const x = WORLD.stationX - cam.x;
    const y = WORLD.stationY - cam.y;
    if (x < -140 || x > VIEW_W + 140 || y < -140 || y > VIEW_H + 140) return;
    context.strokeStyle = PALETTE.stationRing;
    context.lineWidth = 7;
    context.beginPath();
    context.arc(x, y, 74, 0, Math.PI * 2);
    context.stroke();
    context.strokeStyle = PALETTE.station;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(x, y, 58, 0, Math.PI * 2);
    context.stroke();
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + t * 0.05;
      context.beginPath();
      context.moveTo(x + Math.cos(a) * 58, y + Math.sin(a) * 58);
      context.lineTo(x + Math.cos(a) * 74, y + Math.sin(a) * 74);
      context.stroke();
    }
    context.fillStyle = PALETTE.station;
    context.beginPath();
    context.arc(x, y, 22, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#0b1020';
    context.beginPath();
    context.arc(x, y, 12, 0, Math.PI * 2);
    context.fill();
    const blink = Math.floor(t * 2) % 2 === 0;
    if (blink) {
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(x + 74, y, 4, 0, Math.PI * 2);
      context.fill();
    }
    context.textBaseline = 'alphabetic';
    text('MERIDIAN GATE', x, y + 100, 16, PALETTE.station, 'center');
    text('home station — press E to dock', x, y + 120, 13, PALETTE.muted, 'center');
  }

  function drawAsteroid(rock, cam, sensor) {
    const x = rock.x - cam.x;
    const y = rock.y - cam.y;
    if (x < -50 || x > VIEW_W + 50 || y < -50 || y > VIEW_H + 50) return;
    const depleted = rock.amount <= 0;
    context.save();
    context.translate(x, y);
    context.rotate(rock.angle);
    context.fillStyle = depleted ? '#3a3f4a' : '#6a6258';
    context.strokeStyle = depleted ? '#2c3038' : '#8a8072';
    context.lineWidth = 1.5;
    context.beginPath();
    const n = 7;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      const r = rock.radius * (0.78 + 0.22 * Math.sin(i * 2.7 + rock.angle));
      if (i === 0) context.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else context.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    context.closePath();
    context.fill();
    context.stroke();
    context.restore();
    if (!depleted && sensor) {
      const ore = resourceById(rock.ore);
      context.fillStyle = ore.color;
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawPoi(poi, cam, t, sensor) {
    const x = poi.x - cam.x;
    const y = poi.y - cam.y;
    if (x < -90 || x > VIEW_W + 90 || y < -90 || y > VIEW_H + 90) return;
    const type = poi.def.type;
    context.textBaseline = 'alphabetic';
    if (type === 'anomaly') {
      const pulse = 14 + 6 * Math.sin(t * 3);
      context.strokeStyle = '#a98fe8';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(x, y, pulse + 10, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = '#a98fe8';
      text('?', x, y + 6, 20, '#a98fe8', 'center');
    } else if (type === 'pirate') {
      if (poi.done) return;
      context.fillStyle = '#e5534b';
      context.beginPath();
      context.moveTo(x, y - 14);
      context.lineTo(x + 13, y + 10);
      context.lineTo(x - 13, y + 10);
      context.closePath();
      context.fill();
      text('!', x, y + 6, 16, '#ffffff', 'center');
    } else if (type === 'derelict') {
      if (poi.done) return;
      context.strokeStyle = '#8b93a3';
      context.lineWidth = 2;
      context.strokeRect(x - 16, y - 8, 32, 16);
      context.beginPath();
      context.moveTo(x - 22, y - 14);
      context.lineTo(x + 22, y + 14);
      context.stroke();
      text('?', x, y - 18, 15, '#8b93a3', 'center');
    } else if (type === 'debris') {
      context.fillStyle = '#8a8072';
      for (let i = 0; i < 6; i += 1) {
        const a = i * 1.1;
        context.fillRect(x + Math.cos(a) * 18 - 2, y + Math.sin(a) * 12 - 2, 4, 4);
      }
    } else if (type === 'convoy') {
      context.fillStyle = '#f2c94c';
      context.beginPath();
      context.moveTo(x + 14, y);
      context.lineTo(x - 10, y - 8);
      context.lineTo(x - 5, y);
      context.lineTo(x - 10, y + 8);
      context.closePath();
      context.fill();
      context.strokeStyle = 'rgba(242,201,76,0.4)';
      context.beginPath();
      context.moveTo(x - 10, y);
      context.lineTo(x - 34, y);
      context.stroke();
    } else if (type === 'deposit') {
      const ore = poi.def.id === 'motherlode' ? resourceById('ferrite') : poi.def.id === 'seam' ? resourceById('titanium') : resourceById('voidshard');
      context.fillStyle = ore.color;
      for (let i = 0; i < 5; i += 1) {
        const a = i * 1.26;
        context.beginPath();
        context.arc(x + Math.cos(a) * 16, y + Math.sin(a) * 11, 4.5, 0, Math.PI * 2);
        context.fill();
      }
    }
    if (sensor || type === 'pirate' || type === 'anomaly') {
      text(poi.def.name, x, y + 30, 13, PALETTE.muted, 'center');
    }
  }

  function drawShip(ship, cam, t, thrusting) {
    const x = ship.x - cam.x;
    const y = ship.y - cam.y;
    // Blink while invulnerable after a hit: hidden on every other tenth of a second.
    if (ship.invuln > 0 && Math.floor(ship.invuln * 10) % 2 === 0) return;
    context.save();
    context.translate(x, y);
    context.rotate(ship.angle);
    if (thrusting) {
      const flick = 14 + Math.sin(t * 40) * 5;
      context.fillStyle = PALETTE.flame;
      context.beginPath();
      context.moveTo(-12, -5);
      context.lineTo(-12 - flick, 0);
      context.lineTo(-12, 5);
      context.closePath();
      context.fill();
    }
    context.fillStyle = PALETTE.ship;
    context.beginPath();
    context.moveTo(20, 0);
    context.lineTo(-12, -11);
    context.lineTo(-6, 0);
    context.lineTo(-12, 11);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.shipDark;
    context.beginPath();
    context.arc(4, 0, 4, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function drawHud(world, ui) {
    const s = world.state.ship;
    const st = world.state;
    context.textBaseline = 'top';
    // Top-left: credits, fuel, hull, cargo.
    panelBox(14, 12, 330, 118);
    text(money(st.credits), 28, 22, 26, PALETTE.credit, 'left');
    text('FUEL', 28, 56, 13, PALETTE.muted, 'left');
    bar(78, 56, 150, 12, s.fuel / s.maxFuel, PALETTE.fuel);
    text(`${Math.floor(s.fuel)}/${s.maxFuel}`, 236, 54, 13, PALETTE.text, 'left');
    text('HULL', 28, 76, 13, PALETTE.muted, 'left');
    bar(78, 76, 150, 12, s.hull / s.maxHull, s.hull / s.maxHull > 0.35 ? PALETTE.good : PALETTE.hull);
    text(`${Math.floor(s.hull)}/${s.maxHull}`, 236, 74, 13, PALETTE.text, 'left');
    text('CARGO', 28, 96, 13, PALETTE.muted, 'left');
    bar(78, 96, 150, 12, world.cargoUsed() / s.cargoMax, PALETTE.credit);
    text(`${Math.floor(world.cargoUsed())}/${s.cargoMax}`, 236, 94, 13, PALETTE.text, 'left');
    // Cargo contents as coloured dots with counts.
    let cx = 28;
    context.textBaseline = 'top';
    for (const ore of RESOURCES) {
      const qty = s.cargo[ore.id] || 0;
      if (qty <= 0) continue;
      context.fillStyle = ore.color;
      context.beginPath();
      context.arc(cx + 5, 122, 4, 0, Math.PI * 2);
      context.fill();
      text(`${ore.name} ${Math.floor(qty)}`, cx + 12, 116, 12, PALETTE.text, 'left');
      cx += 12 + 8 + ore.name.length * 7 + 24;
      if (cx > 330) break;
    }
    // Discovery log, bottom-left. Drawn first so the centred lines below land on top of
    // its panel instead of being covered by it.
    context.textBaseline = 'top';
    const lines = st.log.slice(-4);
    panelBox(14, FIELD.height - 24 - lines.length * 20 - 12, 470, lines.length * 20 + 12);
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i].text, 26, FIELD.height - 24 - lines.length * 20 + i * 20, 13, PALETTE.log, 'left');
    }
    // Objective line, bottom centre.
    const surveyed = world.surveyedCount();
    context.textBaseline = 'top';
    text(`SURVEY ${surveyed}/12 WORLDS   ·   ${money(st.credits)} / ${money(GOAL.creditsToBank)}   ·   ${st.contractsDone} CONTRACTS DONE`, FIELD.width / 2, FIELD.height - 30, 16, PALETTE.text, 'center');
    // Current contract, above the objective.
    const active = world.activeContracts()[0];
    if (active) {
      const c = active.def;
      const prog = c.kind === 'deliver' ? `${Math.min(Math.floor(s.cargo[c.target] || 0), c.qty)}/${c.qty} ${resourceById(c.target).name}` : c.kind === 'survey' ? 'scan the world' : c.kind === 'clear' ? 'destroy the nest' : c.timeLeft > 0 ? `${Math.ceil(c.timeLeft)}s left` : '';
      text(`CONTRACT: ${c.title} — ${prog} · ${money(c.reward)}`, FIELD.width / 2, FIELD.height - 82, 15, PALETTE.credit, 'center');
    }
    // Controls hint, under the minimap at the top-right: the bottom of the screen is
    // where the worlds drift, and a dim hint drawn over a bright planet is unreadable.
    text('W thrust · A/D turn · E scan / dock · mouse mines · M map · C codex · P pause', FIELD.width - 16, 178, 12, PALETTE.dim, 'right');
    // Scan progress, centre.
    if (st.scanTarget && st.scanProgress > 0) {
      const name = st.scanTarget;
      context.textBaseline = 'top';
      text(`SCANNING ${name.toUpperCase()}… ${Math.floor(st.scanProgress * 100)}%`, FIELD.width / 2, 130, 20, PALETTE.scan, 'center');
      bar(FIELD.width / 2 - 140, 160, 280, 10, st.scanProgress, PALETTE.scan);
    }
    if (st.stranded) {
      text('STRANDED — press E to call the rescue tug (400 cr)', FIELD.width / 2, 190, 20, PALETTE.warn, 'center');
    }
    // Nav arrow toward the next unsurveyed world.
    drawNavArrow(world);
    // Minimap, top-right.
    drawMinimap(world);
  }

  function drawNavArrow(world) {
    const s = world.state.ship;
    let target = null;
    const active = world.activeContracts()[0];
    if (active && active.def.kind === 'survey') target = PLANETS.find((p) => p.id === active.def.target);
    if (!target) {
      const next = world.planets.find((p) => !p.surveyed);
      if (next) target = next.def;
    }
    if (!target) return;
    const dx = target.x - s.x;
    const dy = target.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d < 500) return;
    const a = Math.atan2(dy, dx);
    const cx = FIELD.width / 2;
    const cy = FIELD.height / 2 - 40;
    const ex = cx + Math.cos(a) * 190;
    const ey = cy + Math.sin(a) * 190;
    context.strokeStyle = PALETTE.scan;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(ex, ey);
    context.lineTo(ex - Math.cos(a - 0.4) * 16, ey - Math.sin(a - 0.4) * 16);
    context.moveTo(ex, ey);
    context.lineTo(ex - Math.cos(a + 0.4) * 16, ey - Math.sin(a + 0.4) * 16);
    context.stroke();
    context.fillStyle = PALETTE.scan;
    context.beginPath();
    context.arc(ex, ey, 3, 0, Math.PI * 2);
    context.fill();
    context.textBaseline = 'alphabetic';
    text(`${target.name} ${Math.round(d)}u`, ex, ey - 12, 13, PALETTE.scan, 'center');
  }

  function drawMinimap(world) {
    const mw = 210;
    const mh = 142;
    const mx = FIELD.width - mw - 14;
    const my = 12;
    const sx = mw / WORLD.width;
    const sy = mh / WORLD.height;
    panelBox(mx, my, mw, mh);
    context.fillStyle = '#0b1020';
    context.fillRect(mx + 2, my + 2, mw - 4, mh - 4);
    for (const p of world.planets) {
      context.fillStyle = p.surveyed ? PALETTE.good : p.def.color;
      context.beginPath();
      context.arc(mx + p.def.x * sx, my + p.def.y * sy, p.surveyed ? 4 : 3, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = PALETTE.station;
    context.beginPath();
    context.arc(mx + WORLD.stationX * sx, my + WORLD.stationY * sy, 4, 0, Math.PI * 2);
    context.fill();
    const s = world.state.ship;
    context.fillStyle = '#ffffff';
    context.save();
    context.translate(mx + s.x * sx, my + s.y * sy);
    context.rotate(s.angle);
    context.beginPath();
    context.moveTo(6, 0);
    context.lineTo(-4, -4);
    context.lineTo(-4, 4);
    context.closePath();
    context.fill();
    context.restore();
    context.textBaseline = 'top';
    text('SECTOR MAP', mx + 6, my + mh + 6, 11, PALETTE.dim, 'left');
  }

  function drawStationPanel(world, ui) {
    const st = world.state;
    const s = st.ship;
    const tab = ui.stationTab || 'shop';
    panelBox(190, 60, 900, 600);
    context.textBaseline = 'top';
    text('MERIDIAN GATE — STATION', 220, 78, 26, PALETTE.station, 'left');
    text(`${money(st.credits)}   ·   cargo ${Math.floor(world.cargoUsed())}/${s.cargoMax}   ·   fuel ${Math.floor(s.fuel)}/${s.maxFuel}   ·   hull ${Math.floor(s.hull)}/${s.maxHull}`, 220, 112, 15, PALETTE.text, 'left');
    const tabs = [['shop', 'SHOP [1]'], ['contracts', 'CONTRACTS [2]'], ['ships', 'SHIPS [3]']];
    let tx = 220;
    for (const [id, label] of tabs) {
      context.fillStyle = tab === id ? PALETTE.panelEdge : '#0e1422';
      context.fillRect(tx, 140, 150, 34);
      text(label, tx + 75, 148, 15, tab === id ? PALETTE.text : PALETTE.muted, 'center');
      tx += 160;
    }
    let y = 190;
    if (tab === 'shop') {
      for (let i = 0; i < UPGRADES.length; i += 1) {
        const u = UPGRADES[i];
        const lv = world.upgradeLevel(u.id);
        const cost = lv >= 3 ? 'MAX' : money(u.cost[lv]);
        const pips = '●'.repeat(lv) + '○'.repeat(3 - lv);
        text(`${i + 1}. ${u.name}`, 220, y, 17, PALETTE.text, 'left');
        text(pips, 470, y, 17, PALETTE.credit, 'left');
        text(u.effect, 560, y, 14, PALETTE.muted, 'left');
        text(cost, 1020, y, 17, lv >= 3 ? PALETTE.dim : PALETTE.credit, 'right');
        y += 30;
      }
      y += 8;
      text('Press 1–0 to buy an upgrade. S sells all ore. F refuels. R repairs.', 220, y, 14, PALETTE.muted, 'left');
      y += 26;
      let sellValue = 0;
      for (const key of Object.keys(s.cargo)) sellValue += Math.floor(s.cargo[key]) * world.sellPriceOf(key);
      text(`Your ore sells for ${money(sellValue)} right now.`, 220, y, 15, PALETTE.good, 'left');
    } else if (tab === 'contracts') {
      text('Take up to 3 contracts at once. Deliver contracts complete when you dock with the ore.', 220, y, 14, PALETTE.muted, 'left');
      y += 30;
      for (let i = 0; i < world.contracts.length; i += 1) {
        const c = world.contracts[i];
        if (y > 620) break;
        const mark = c.status === 'done' ? '✓ DONE' : c.status === 'active' ? '● ACTIVE' : c.status === 'failed' ? '✗ FAILED' : '○';
        const detail = c.def.kind === 'deliver' ? `${c.def.qty} ${resourceById(c.def.target).name}` : c.def.kind === 'survey' ? PLANETS.find((p) => p.id === c.def.target).name : c.def.kind === 'clear' ? 'destroy the nest' : `${Math.ceil(c.timeLeft)}s`;
        text(`${mark} ${c.def.title}`, 220, y, 15, c.status === 'active' ? PALETTE.credit : c.status === 'done' ? PALETTE.good : PALETTE.text, 'left');
        text(detail, 640, y, 14, PALETTE.muted, 'left');
        text(money(c.def.reward), 1020, y, 15, PALETTE.credit, 'right');
        y += 24;
      }
      text('Click a contract to take it (or press A on the selected one).', 220, 626, 14, PALETTE.muted, 'left');
    } else {
      for (let i = 0; i < SHIPS.length; i += 1) {
        const ship = SHIPS[i];
        const owned = ship.id === s.shipId;
        text(`${ship.name}${owned ? ' — YOUR SHIP' : ''}`, 220, y, 18, owned ? PALETTE.good : PALETTE.text, 'left');
        text(ship.blurb, 220, y + 24, 14, PALETTE.muted, 'left');
        text(`cargo ${ship.cargo} · fuel ${ship.fuel} · thrust ${ship.thrust} · hull ${ship.hull} · drill ${ship.drill}`, 220, y + 46, 14, PALETTE.text, 'left');
        text(owned ? 'OWNED' : money(ship.cost), 1020, y, 18, owned ? PALETTE.good : PALETTE.credit, 'right');
        y += 84;
      }
      text('Click a ship to buy it (your cargo stays at the station).', 220, y + 8, 14, PALETTE.muted, 'left');
    }
    text('E undock   ·   S sell all   ·   F refuel   ·   R repair', 220, 626, 14, PALETTE.muted, 'left');
  }

  function drawConvoyPanel(world) {
    const st = world.state;
    const s = st.ship;
    panelBox(340, 200, 600, 320);
    context.textBaseline = 'top';
    text('TRADE CONVOY', 370, 220, 26, PALETTE.credit, 'left');
    text('They buy ore at a premium and sell fuel dear.', 370, 256, 15, PALETTE.muted, 'left');
    let sellValue = 0;
    for (const key of Object.keys(s.cargo)) sellValue += Math.floor(s.cargo[key]) * Math.round(world.sellPriceOf(key) * 1.25);
    text(`Your ore here: ${money(sellValue)} (25% over station price)`, 370, 300, 16, PALETTE.good, 'left');
    text(`Fuel here: 3 cr a unit (station: 2 cr). Your fuel ${Math.floor(s.fuel)}/${s.maxFuel}.`, 370, 330, 15, PALETTE.text, 'left');
    text('S sell all   ·   F refuel   ·   E cast off', 370, 380, 15, PALETTE.muted, 'left');
    void st;
  }

  function drawCodexPanel(world) {
    const st = world.state;
    panelBox(190, 60, 900, 600);
    context.textBaseline = 'top';
    text('CODEX — WHAT THE VERGE TAUGHT YOU', 220, 78, 24, PALETTE.text, 'left');
    let y = 122;
    text(`WORLDS SURVEYED ${world.surveyedCount()}/12`, 220, y, 16, PALETTE.credit, 'left');
    y += 30;
    for (const p of world.planets) {
      if (!p.surveyed) continue;
      text(`✓ ${p.def.name} — ${p.def.blurb}`, 220, y, 14, PALETTE.text, 'left');
      y += 22;
      if (y > 330) break;
    }
    y = Math.max(y + 8, 350);
    text('ORES FOUND', 220, y, 16, PALETTE.credit, 'left');
    y += 28;
    for (const ore of RESOURCES) {
      if (!st.codex.ores[ore.id]) continue;
      text(`● ${ore.name} (tier ${ore.tier}) — ${ore.blurb} — sells ${money(world.sellPriceOf(ore.id))}`, 220, y, 14, PALETTE.text, 'left');
      y += 22;
      if (y > 480) break;
    }
    y = Math.max(y + 6, 500);
    text('MEDALS', 220, y, 16, PALETTE.credit, 'left');
    y += 28;
    const medals = ACHIEVEMENTS.map((a) => `${st.achievements[a.id] ? '✓' : '○'} ${a.name}`).join('   ');
    text(medals, 220, y, 14, PALETTE.text, 'left');
    y += 26;
    text(`DISCOVERIES ${st.discovered}   ·   CONTRACTS DONE ${st.contractsDone}   ·   CREDITS EARNED ${money(st.creditsEarned)}`, 220, y, 14, PALETTE.muted, 'left');
    text('C close', 220, 626, 14, PALETTE.muted, 'left');
  }

  function drawMapPanel(world) {
    panelBox(190, 60, 900, 600);
    context.textBaseline = 'top';
    text('SECTOR MAP — THE VERGE', 220, 78, 24, PALETTE.text, 'left');
    const mw = 840;
    const mh = 480;
    const mx = 220;
    const my = 120;
    const sx = mw / WORLD.width;
    const sy = mh / WORLD.height;
    context.fillStyle = '#0b1020';
    context.fillRect(mx, my, mw, mh);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(mx, my, mw, mh);
    for (const p of world.planets) {
      context.fillStyle = p.surveyed ? PALETTE.good : p.def.color;
      context.beginPath();
      context.arc(mx + p.def.x * sx, my + p.def.y * sy, p.surveyed ? 8 : 6, 0, Math.PI * 2);
      context.fill();
      text(p.def.name, mx + p.def.x * sx + 10, my + p.def.y * sy - 6, 13, p.surveyed ? PALETTE.good : PALETTE.text, 'left');
    }
    context.fillStyle = PALETTE.station;
    context.beginPath();
    context.arc(mx + WORLD.stationX * sx, my + WORLD.stationY * sy, 8, 0, Math.PI * 2);
    context.fill();
    text('MERIDIAN GATE', mx + WORLD.stationX * sx + 10, my + WORLD.stationY * sy - 6, 13, PALETTE.station, 'left');
    for (const poi of world.pois) {
      if (poi.done) continue;
      context.fillStyle = poi.def.type === 'pirate' ? '#e5534b' : poi.def.type === 'anomaly' ? '#a98fe8' : '#8b93a3';
      context.beginPath();
      context.arc(mx + poi.x * sx, my + poi.y * sy, 4, 0, Math.PI * 2);
      context.fill();
    }
    const s = world.state.ship;
    context.fillStyle = '#ffffff';
    context.save();
    context.translate(mx + s.x * sx, my + s.y * sy);
    context.rotate(s.angle);
    context.beginPath();
    context.moveTo(10, 0);
    context.lineTo(-7, -6);
    context.lineTo(-7, 6);
    context.closePath();
    context.fill();
    context.restore();
    text('M close   ·   green worlds are surveyed   ·   red dots are pirate nests   ·   violet dots are anomalies', 220, 626, 14, PALETTE.muted, 'left');
  }

  function drawHelpPanel() {
    panelBox(340, 140, 600, 440);
    context.textBaseline = 'top';
    text('HOW TO FLY', 370, 160, 26, PALETTE.text, 'left');
    const lines = [
      'W / ↑ — thrust (burns fuel)',
      'A / D — turn the ship',
      'S / ↓ — brake',
      'E — scan a world or anomaly (hold), dock at the station',
      'Mouse — aim the mining laser; hold to mine rock',
      'M — sector map   ·   C — codex   ·   P — pause',
      '',
      'THE JOB: survey all 12 worlds and bank 10,000 credits.',
      'Mine ore, sell it at Meridian Gate, buy upgrades,',
      'take contracts, and push further out — the rich ore',
      'lives far from home, and the fuel only stretches so far.',
      '',
      'If your fuel runs out, press E to call the rescue tug (400 cr).',
      'If your hull hits zero, the run is over.',
    ];
    let y = 210;
    for (const line of lines) { text(line, 370, y, 15, PALETTE.text, 'left'); y += 24; }
    text('H close', 370, 540, 14, PALETTE.muted, 'left');
  }

  function drawTitlePanel(best) {
    // Dim the sector behind the title: Meridian sits dead centre, and without this its
    // label and scan ring fight the launch line for the same pixels.
    context.fillStyle = 'rgba(7, 10, 20, 0.72)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.textBaseline = 'alphabetic';
    text('FARLANES II', FIELD.width / 2, 210, 72, PALETTE.text, 'center');
    text('chart 12 worlds · run 24 contracts · mine 8 ores · fit 10 upgrades', FIELD.width / 2, 258, 22, PALETTE.credit, 'center');
    text('and bring the survey home before the fuel runs out', FIELD.width / 2, 290, 22, PALETTE.credit, 'center');
    text('A survey skiff, a sector to chart, and a hold to fill. Scan the worlds,', FIELD.width / 2, 350, 18, PALETTE.muted, 'center');
    text('sell the ore, buy the upgrades, and finish the survey of the Verge.', FIELD.width / 2, 378, 18, PALETTE.muted, 'center');
    text('Press Space or click to launch', FIELD.width / 2, 460, 24, PALETTE.good, 'center');
    text('W thrust · A/D turn · E scan / dock · mouse mines · M map · C codex', FIELD.width / 2, 500, 16, PALETTE.dim, 'center');
    if (best > 0) text(`Best survey so far: ${best} worlds`, FIELD.width / 2, 540, 16, PALETTE.muted, 'center');
  }

  function drawEndPanel(world, won) {
    const st = world.state;
    const mins = Math.floor(st.elapsed / 60);
    const secs = Math.floor(st.elapsed % 60);
    panelBox(340, 150, 600, 420);
    context.textBaseline = 'alphabetic';
    text(won ? 'SURVEY COMPLETE' : 'LOST IN THE DARK', FIELD.width / 2, 230, 40, won ? PALETTE.good : PALETTE.bad, 'center');
    context.textBaseline = 'top';
    text(st.outcomeReason, FIELD.width / 2, 260, 16, PALETTE.text, 'center');
    const lines = [
      `Time flown: ${mins}m ${secs}s`,
      `Worlds surveyed: ${world.surveyedCount()} / 12`,
      `Credits banked: ${money(st.credits)} (earned ${money(st.creditsEarned)})`,
      `Contracts done: ${st.contractsDone}   ·   Discoveries: ${st.discovered}`,
      `Pirate nests destroyed: ${st.nestsDestroyed}`,
    ];
    let y = 310;
    for (const line of lines) { text(line, FIELD.width / 2, y, 17, PALETTE.text, 'center'); y += 30; }
    text('Press Space or click to fly again', FIELD.width / 2, 510, 20, PALETTE.good, 'center');
  }

  /** Paint one frame: the sector, then the HUD or a panel for the screen the game is on. */
  function draw(world, screen, best, ui, t) {
    scanningProgress = world.state.scanProgress;
    const time = t || 0;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    const cam = cameraFor(world, screen);
    context.save();
    context.beginPath();
    context.rect(0, 0, FIELD.width, FIELD.height);
    context.clip();
    context.fillStyle = PALETTE.space;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    drawStars(cam, time);
    for (const planet of world.planets) drawPlanet(planet, cam, time, world.state.scanTarget);
    drawStation(cam, time);
    const sensor = world.upgradeLevel('sensor') > 0;
    for (const rock of world.asteroids) drawAsteroid(rock, cam, sensor);
    for (const poi of world.pois) drawPoi(poi, cam, time, sensor);
    // Pirate ships and their shots.
    for (const p of world.state.pirates) {
      const x = p.x - cam.x;
      const y = p.y - cam.y;
      context.fillStyle = '#e5534b';
      context.save();
      context.translate(x, y);
      context.rotate(Math.atan2(world.state.ship.y - p.y, world.state.ship.x - p.x));
      context.beginPath();
      context.moveTo(14, 0);
      context.lineTo(-10, -8);
      context.lineTo(-10, 8);
      context.closePath();
      context.fill();
      context.restore();
    }
    for (const s of world.state.shots) {
      context.fillStyle = '#ff8a7a';
      context.beginPath();
      context.arc(s.x - cam.x, s.y - cam.y, 3, 0, Math.PI * 2);
      context.fill();
    }
    // Mining laser.
    const target = world.state.mineTarget;
    if (target) {
      const s = world.state.ship;
      const tx = (target.x !== undefined ? target.x : target.def ? target.def.x : s.x) - cam.x;
      const ty = (target.y !== undefined ? target.y : target.def ? target.def.y : s.y) - cam.y;
      context.strokeStyle = PALETTE.laser;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(s.x - cam.x + Math.cos(s.angle) * 20, s.y - cam.y + Math.sin(s.angle) * 20);
      context.lineTo(tx, ty);
      context.stroke();
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(tx, ty, 4, 0, Math.PI * 2);
      context.fill();
    }
    // The event cache and the storm.
    if (world.state.event) {
      const ev = world.state.event;
      if (ev.kind === 'cache') {
        context.fillStyle = PALETTE.credit;
        context.fillRect(ev.x - cam.x - 10, ev.y - cam.y - 10, 20, 20);
        text('$', ev.x - cam.x, ev.y - cam.y + 5, 16, '#0b1020', 'center');
      } else if (ev.kind === 'storm') {
        context.fillStyle = 'rgba(229,83,75,0.16)';
        context.beginPath();
        context.arc(ev.x - cam.x, ev.y - cam.y, ev.radius, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = 'rgba(229,83,75,0.6)';
        context.stroke();
      }
    }
    drawShip(world.state.ship, cam, time, ui.thrusting);
    context.restore();

    if (screen === SCREEN_TITLE) {
      drawTitlePanel(best);
      return;
    }
    // A panel is a modal: the HUD, minimap and log hide behind it, so they are not drawn
    // at all while one is open (the panel repeats the numbers that matter).
    if (!ui || !ui.panel) drawHud(world, ui);
    if (screen === SCREEN_PAUSED) {
      panelBox(490, 280, 300, 160);
      context.textBaseline = 'alphabetic';
      text('PAUSED', FIELD.width / 2, 350, 36, PALETTE.text, 'center');
      text('Press P to resume', FIELD.width / 2, 390, 18, PALETTE.credit, 'center');
      return;
    }
    if (screen === SCREEN_OVER) { drawEndPanel(world, false); return; }
    if (screen === SCREEN_WON) { drawEndPanel(world, true); return; }
    if (!ui) return;
    if (ui.panel === 'station' && world.state.dockedAt === 'station') drawStationPanel(world, ui);
    else if (ui.panel === 'convoy' && world.state.dockedAt && world.state.dockedAt !== 'station') drawConvoyPanel(world);
    else if (ui.panel === 'codex') drawCodexPanel(world);
    else if (ui.panel === 'map') drawMapPanel(world);
    else if (ui.panel === 'help') drawHelpPanel();
  }

  resize();
  window.addEventListener('resize', resize);

  /** A mouse position in canvas CSS pixels, turned into playfield coordinates. */
  function toField(cssX, cssY) {
    const ratio = window.devicePixelRatio || 1;
    return { x: (cssX * ratio - view.x) / view.scale, y: (cssY * ratio - view.y) / view.scale };
  }

  /** A mouse position in canvas CSS pixels, turned into sector (world) coordinates. */
  function toWorld(cssX, cssY, world, screen) {
    const f = toField(cssX, cssY);
    const cam = cameraFor(world, screen);
    return { x: f.x + cam.x, y: f.y + cam.y };
  }

  return { draw, toField, toWorld };
}
