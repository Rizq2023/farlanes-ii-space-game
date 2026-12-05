// FARLANES II — the screenshot scenes behind ?shot=start|play|station|anomaly.
// Each one plays the real rules forward from a fresh world for a fixed number of steps, steered
// by a simple autopilot (turn toward the target, thrust when lined up, hold E to scan, hold the
// laser on the nearest rock), so the frame is what a short game really looks like and the same
// seed always gives the same frame. No scene is a mockup: every number on screen was earned.
import { DOCK, STEP } from './config.js';
import { PLANETS, WORLD } from './data.js';
import { SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { EVENT_SCAN } from './world.js';

/** Steer toward a world point: turn to face it, thrust when lined up, brake when close. */
function steerTo(ship, tx, ty) {
  const dx = tx - ship.x;
  const dy = ty - ship.y;
  const d = Math.hypot(dx, dy);
  const want = Math.atan2(dy, dx);
  let diff = want - ship.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const rotate = diff > 0.25 ? 1 : diff < -0.25 ? -1 : 0;
  const thrust = Math.abs(diff) < 0.6 && d > 60;
  const brake = d < 80 && Math.hypot(ship.vx, ship.vy) > 60;
  return { rotate, thrust, brake, dist: d };
}

/** The nearest asteroid that still holds ore, from a world point. */
function nearestRock(world, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const rock of world.asteroids) {
    if (rock.amount <= 0) continue;
    const d = Math.hypot(rock.x - x, rock.y - y);
    if (d < bestD) { best = rock; bestD = d; }
  }
  return best;
}

/**
 * Set `world` to the named scene and return the screen and panel to draw over it.
 * start: the title over the station. play: scan Meridian, then mine a rock. station: do that,
 * then dock and open the shop. anomaly: scan Meridian, then fly out and decode The Hum.
 */
export function stageShot(name, world) {
  world.reset();
  const ship = world.state.ship;
  if (name !== 'play' && name !== 'station' && name !== 'anomaly') {
    for (let i = 0; i < 5 / STEP; i += 1) world.step(STEP, { rotate: 0, thrust: false, brake: false, interact: false, mine: false }, true);
    return { screen: SCREEN_TITLE, best: 0, ui: { panel: null, stationTab: 'shop', thrusting: false } };
  }

  const meridian = PLANETS.find((p) => p.id === 'meridian');
  const hum = world.pois.find((p) => p.def.id === 'hum');
  let phase = 'scan';
  let phaseTime = 0;
  const limit = 240;
  for (let t = 0; t < limit; t += STEP) {
    phaseTime += STEP;
    let control = { rotate: 0, thrust: false, brake: false, interact: false, mine: false, aimX: ship.x, aimY: ship.y };
    if (phase === 'scan') {
      const s = steerTo(ship, meridian.x, meridian.y - meridian.radius - 120);
      control = { ...control, ...s };
      if (s.dist < meridian.radius + 200) control.interact = true;
      const planet = world.planets.find((p) => p.def.id === 'meridian');
      if (planet.surveyed) phase = name === 'anomaly' ? 'anomaly' : 'mine';
    } else if (phase === 'mine') {
      const rock = nearestRock(world, ship.x, ship.y);
      if (!rock) { phase = name === 'station' ? 'dock' : 'done'; }
      else {
        const s = steerTo(ship, rock.x, rock.y);
        control = { ...control, ...s, mine: true, aimX: rock.x, aimY: rock.y };
        const cargo = world.cargoUsed();
        if (cargo >= 12 || phaseTime > 60) phase = name === 'station' ? 'dock' : 'done';
      }
    } else if (phase === 'anomaly') {
      const s = steerTo(ship, hum.x, hum.y);
      control = { ...control, ...s };
      if (s.dist < 200) control.interact = true;
      if (hum.done) phase = 'done';
      if (phaseTime > 120) phase = 'done';
    } else if (phase === 'dock') {
      const s = steerTo(ship, WORLD.stationX, WORLD.stationY);
      control = { ...control, ...s };
      if (s.dist < DOCK.stationRange - 20) control.interact = true;
      if (world.state.docked) phase = 'done';
      if (phaseTime > 120) phase = 'done';
    } else {
      break;
    }
    const events = world.step(STEP, control, false);
    if (events & EVENT_SCAN && phase === 'scan') phase = name === 'anomaly' ? 'anomaly' : 'mine';
    if (world.state.outcome) break;
    if (phase === 'done') break;
  }

  if (name === 'station') {
    return { screen: SCREEN_PLAY, best: 0, ui: { panel: 'station', stationTab: 'shop', thrusting: false } };
  }
  if (name === 'anomaly') {
    return { screen: SCREEN_PLAY, best: 0, ui: { panel: 'codex', stationTab: 'shop', thrusting: false } };
  }
  return { screen: SCREEN_PLAY, best: 0, ui: { panel: null, stationTab: 'shop', thrusting: false } };
}
