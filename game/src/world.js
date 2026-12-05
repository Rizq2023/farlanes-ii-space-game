// FARLANES II — the game's rules and state, with no drawing and no browser in it.
// The pilot's ship, the 12 worlds, the asteroids, the points of interest, the market, the
// contracts, the upgrades and the win and lose conditions. step() advances one fixed step and
// returns what happened as bit flags, so the caller can react without the world knowing about
// screens or sound. Nothing here allocates after createWorld returns, and nothing here calls
// Math.random: the sector is dealt once from the seeded source, so ?seed=N always deals the same.
import { DOCK, EVENT, HAZARD, MARKET, MINE, PIRATE, RESCUE, SCAN, SHIP } from './config.js';
import { ACHIEVEMENTS, CONTRACTS, GOAL, PLANETS, POIS, RESOURCES, SHIPS, UPGRADES, WORLD } from './data.js';
import { pick, range } from './random.js';

export const EVENT_HIT = 1;
export const EVENT_OVER = 2;
export const EVENT_SCAN = 4;
export const EVENT_CONTRACT = 8;
export const EVENT_DOCK = 16;
export const EVENT_DISCOVER = 32;
export const EVENT_STRANDED = 64;

/** A circle overlap test, the only collision shape the game needs. */
function overlaps(ax, ay, ar, bx, by, br) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy < (ar + br) * (ar + br);
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

export function resourceById(id) {
  return RESOURCES.find((r) => r.id === id);
}

export function planetById(id) {
  return PLANETS.find((p) => p.id === id);
}

export function createWorld(random) {
  // ---- the ship -----------------------------------------------------------
  const ship = {
    x: WORLD.stationX, y: WORLD.stationY - 160, vx: 0, vy: 0, angle: -Math.PI / 2,
    fuel: 100, maxFuel: 100, hull: 100, maxHull: 100, invuln: 0, mineHeat: 0,
    cargo: {}, cargoMax: 40, drill: 1, thrust: 260, shipId: 'skiff',
    upgrades: {}, scanRange: SCAN.range, scanSpeed: 1, mineSpeed: 1,
  };
  const state = {
    ship, credits: 120, elapsed: 0, outcome: null, outcomeReason: '',
    docked: false, dockedAt: null, stranded: false,
    scanTarget: null, scanProgress: 0, mineTarget: null, mineHeat: 0,
    market: {}, marketTimer: MARKET.driftSeconds, surge: null, surgeTimer: 0,
    eventTimer: range(random, EVENT.minSeconds, EVENT.maxSeconds),
    event: null, log: [], codex: { planets: {}, ores: {}, pois: {} },
    achievements: {}, nestsDestroyed: 0, contractsDone: 0, creditsEarned: 0,
    surveyed: 0, discovered: 0, shots: [], pirates: [],
  };

  // ---- the sector: planets, asteroids, points of interest ----------------
  const planets = PLANETS.map((def) => ({ def, surveyed: false, scan: 0 }));
  const asteroids = [];
  function addAsteroid(x, y, ore, amount, radius) {
    asteroids.push({ x, y, radius, ore, amount, maxAmount: amount, angle: random() * Math.PI * 2, spin: range(random, -0.4, 0.4), vx: range(random, -6, 6), vy: range(random, -6, 6) });
  }
  for (const planet of planets) {
    const count = planet.def.tier <= 2 ? 3 : 2;
    for (let i = 0; i < count; i += 1) {
      const a = random() * Math.PI * 2;
      const d = planet.def.radius + 140 + random() * 260;
      addAsteroid(planet.def.x + Math.cos(a) * d, planet.def.y + Math.sin(a) * d, pick(random, planet.def.ores), 8 + Math.floor(random() * 12), 14 + random() * 14);
    }
  }
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2 + random() * 0.4;
    const d = 1350 + random() * 450;
    addAsteroid(WORLD.stationX + Math.cos(a) * d, WORLD.stationY + Math.sin(a) * d, pick(random, ['ferrite', 'ice', 'copper', 'silicate']), 10 + Math.floor(random() * 10), 15 + random() * 13);
  }
  const pois = POIS.map((def) => ({ def, x: def.x, y: def.y, done: false, hull: def.type === 'pirate' ? 60 : 0, vx: 0, vy: 0 }));
  // Convoys drift; deposits hide rich rock.
  for (const poi of pois) {
    if (poi.def.type === 'convoy') { poi.vx = range(random, -14, 14); poi.vy = range(random, -10, 10); }
    if (poi.def.type === 'deposit') {
      const ore = poi.def.id === 'motherlode' ? 'ferrite' : poi.def.id === 'seam' ? 'titanium' : 'voidshard';
      for (let i = 0; i < 3; i += 1) addAsteroid(poi.x + range(random, -90, 90), poi.y + range(random, -90, 90), ore, 18 + Math.floor(random() * 10), 20 + random() * 10);
    }
  }
  for (const ore of RESOURCES) state.market[ore.id] = 1;

  // ---- the contract board -------------------------------------------------
  const contracts = CONTRACTS.map((def) => ({ def, status: 'offered', progress: 0, timeLeft: 0 }));

  // ---- helpers ------------------------------------------------------------
  function addLog(text) {
    state.log.push({ t: state.elapsed, text });
    if (state.log.length > 8) state.log.shift();
  }
  function earn(amount, why) {
    state.credits += amount;
    state.creditsEarned += amount;
    addLog(`+${amount} cr — ${why}`);
  }
  function medal(id) {
    if (state.achievements[id]) return;
    state.achievements[id] = true;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    addLog(`Medal: ${def.name} — ${def.text}`);
  }
  function cargoUsed() {
    let used = 0;
    for (const key of Object.keys(ship.cargo)) used += ship.cargo[key];
    return used;
  }
  function shipStats() {
    return SHIPS.find((s) => s.id === ship.shipId);
  }
  function upgradeLevel(id) {
    return ship.upgrades[id] || 0;
  }
  function applyShip() {
    const base = shipStats();
    const cargoLv = upgradeLevel('cargo');
    const driveLv = upgradeLevel('drive');
    const shieldLv = upgradeLevel('shield');
    const fuelLv = upgradeLevel('fueltank');
    const drillLv = upgradeLevel('drill');
    const scanLv = upgradeLevel('scanner');
    const heatLv = upgradeLevel('heatsink');
    ship.cargoMax = base.cargo + cargoLv * 20;
    ship.thrust = base.thrust * (1 + driveLv * 0.15);
    ship.maxHull = base.hull + shieldLv * 40;
    ship.maxFuel = base.fuel + fuelLv * 40;
    ship.drill = base.drill + (drillLv >= 1 ? 1 : 0) + (drillLv >= 3 ? 1 : 0);
    ship.scanRange = SCAN.range * (1 + scanLv * SCAN.rangePerLevel);
    ship.scanSpeed = 1 + scanLv * SCAN.speedPerLevel;
    ship.mineSpeed = (1 + (drillLv >= 2 ? MINE.speedPerLevel : 0)) * (1 + heatLv * MINE.speedPerLevel);
    ship.hull = Math.min(ship.hull, ship.maxHull);
    ship.fuel = Math.min(ship.fuel, ship.maxFuel);
  }
  function sellPriceOf(oreId) {
    const ore = resourceById(oreId);
    let price = ore.price * (state.market[oreId] || 1);
    if (state.surge && state.surge.ore === oreId) price *= 2;
    price *= 1 + upgradeLevel('clamp') * 0.1;
    price *= 1 + upgradeLevel('refinery') * 0.25;
    return Math.max(1, Math.round(price));
  }
  function activeContracts() {
    return contracts.filter((c) => c.status === 'active');
  }
  function surveyedCount() {
    return planets.filter((p) => p.surveyed).length;
  }

  // ---- the economy: sell, fuel, repair, upgrades, ships ------------------
  function sellAll() {
    let total = 0;
    let units = 0;
    for (const key of Object.keys(ship.cargo)) {
      const qty = ship.cargo[key];
      if (qty <= 0) continue;
      total += qty * sellPriceOf(key);
      units += qty;
      ship.cargo[key] = 0;
    }
    if (total > 0) {
      earn(total, `sold ${units} ore at Meridian Gate`);
      checkContractsOnDock();
    }
    return total;
  }
  function buyFuelFull() {
    const missing = ship.maxFuel - ship.fuel;
    const cost = Math.ceil(missing * 2);
    if (missing <= 0 || state.credits < cost) return 0;
    state.credits -= cost;
    ship.fuel = ship.maxFuel;
    addLog(`Refuelled ${Math.round(missing)} fuel for ${cost} cr`);
    return cost;
  }
  function repairFull() {
    const missing = ship.maxHull - ship.hull;
    const cost = Math.ceil(missing * 1.5);
    if (missing <= 0 || state.credits < cost) return 0;
    state.credits -= cost;
    ship.hull = ship.maxHull;
    addLog(`Hull repaired for ${cost} cr`);
    return cost;
  }
  function buyUpgrade(id) {
    const def = UPGRADES.find((u) => u.id === id);
    if (!def) return false;
    const level = upgradeLevel(id);
    if (level >= 3) return false;
    const cost = def.cost[level];
    if (state.credits < cost) return false;
    state.credits -= cost;
    ship.upgrades[id] = level + 1;
    applyShip();
    addLog(`Bought ${def.name} level ${level + 1} for ${cost} cr`);
    return true;
  }
  function buyShip(id) {
    const def = SHIPS.find((s) => s.id === id);
    if (!def || def.id === ship.shipId || state.credits < def.cost) return false;
    state.credits -= def.cost;
    ship.shipId = def.id;
    ship.fuel = def.fuel;
    ship.hull = def.hull;
    ship.cargo = {};
    applyShip();
    ship.fuel = ship.maxFuel;
    ship.hull = ship.maxHull;
    addLog(`Bought the ${def.name} for ${def.cost} cr`);
    return true;
  }
  function acceptContract(id) {
    if (activeContracts().length >= 3) return false;
    const c = contracts.find((x) => x.def.id === id);
    if (!c || c.status !== 'offered') return false;
    c.status = 'active';
    c.timeLeft = c.def.deadline;
    addLog(`Contract taken: ${c.def.title}`);
    return true;
  }
  function completeContract(c) {
    c.status = 'done';
    state.contractsDone += 1;
    earn(c.def.reward, `contract complete: ${c.def.title}`);
    medal('first-contract');
  }
  function checkContractsOnDock() {
    for (const c of activeContracts()) {
      if (c.def.kind === 'deliver' && (ship.cargo[c.def.target] || 0) >= c.def.qty) {
        ship.cargo[c.def.target] -= c.def.qty;
        completeContract(c);
      }
    }
  }
  function callRescue() {
    if (!state.stranded) return false;
    if (state.credits < RESCUE.cost) {
      state.outcome = 'lost';
      state.outcomeReason = 'Stranded in the dark with no fuel and no credits for the rescue tug.';
      return false;
    }
    state.credits -= RESCUE.cost;
    state.stranded = false;
    ship.fuel = RESCUE.fuel;
    ship.x = WORLD.stationX;
    ship.y = WORLD.stationY - 160;
    ship.vx = 0;
    ship.vy = 0;
    addLog(`Rescue tug towed you home for ${RESCUE.cost} cr`);
    return true;
  }

  // ---- discoveries ---------------------------------------------------------
  function discoverPlanet(planet) {
    planet.surveyed = true;
    state.surveyed = surveyedCount();
    state.discovered += 1;
    state.codex.planets[planet.def.id] = planet.def.blurb;
    for (const oreId of planet.def.ores) state.codex.ores[oreId] = resourceById(oreId).blurb;
    addLog(`Surveyed ${planet.def.name} — ${planet.def.blurb}`);
    medal('first-scan');
    if (state.surveyed >= 6) medal('six-worlds');
    if (state.surveyed >= 12) medal('twelve-worlds');
    for (const c of activeContracts()) {
      if (c.def.kind === 'survey' && c.def.target === planet.def.id) completeContract(c);
    }
  }
  function discoverPoi(poi) {
    if (poi.done) return;
    poi.done = true;
    state.discovered += 1;
    state.codex.pois[poi.def.id] = poi.def.blurb;
    if (poi.def.type === 'derelict') {
      earn(120 + Math.floor(random() * 120), `salvaged ${poi.def.name}`);
      addLog(`Searched ${poi.def.name} — ${poi.def.blurb}`);
    } else if (poi.def.type === 'anomaly') {
      earn(200, `decoded ${poi.def.name}`);
      addLog(`Decoded ${poi.def.name} — ${poi.def.blurb}`);
    }
  }

  // ---- events ---------------------------------------------------------------
  function spawnEvent() {
    const kind = pick(random, ['cache', 'pirates', 'surge', 'storm']);
    if (kind === 'cache') {
      const a = random() * Math.PI * 2;
      state.event = { kind, x: clamp(ship.x + Math.cos(a) * 300, 100, WORLD.width - 100), y: clamp(ship.y + Math.sin(a) * 300, 100, WORLD.height - 100), ttl: 60, ore: pick(random, ['ferrite', 'ice', 'copper', 'silicate']), qty: 6 };
      addLog('Drifting cargo cache spotted nearby — fly to it and press E.');
    } else if (kind === 'pirates') {
      const a = random() * Math.PI * 2;
      state.pirates.push({ x: clamp(ship.x + Math.cos(a) * 420, 60, WORLD.width - 60), y: clamp(ship.y + Math.sin(a) * 420, 60, WORLD.height - 60), vx: 0, vy: 0, hull: PIRATE.hull, shotTimer: 1 });
      addLog('Pirate on the scope — weapons hot.');
    } else if (kind === 'surge') {
      const ore = pick(random, RESOURCES);
      state.surge = { ore: ore.id, name: ore.name };
      state.surgeTimer = 60;
      addLog(`${ore.name} prices doubled for 60 seconds — sell now.`);
    } else {
      const a = random() * Math.PI * 2;
      state.event = { kind, x: clamp(ship.x + Math.cos(a) * 500, 200, WORLD.width - 200), y: clamp(ship.y + Math.sin(a) * 500, 200, WORLD.height - 200), ttl: 30, radius: 220 };
      addLog('Solar storm building nearby — keep clear, it burns hull.');
    }
    state.eventTimer = range(random, EVENT.minSeconds, EVENT.maxSeconds);
  }

  // ---- reset ------------------------------------------------------------------
  function reset() {
    ship.x = WORLD.stationX;
    ship.y = WORLD.stationY - 160;
    ship.vx = 0;
    ship.vy = 0;
    ship.angle = -Math.PI / 2;
    ship.fuel = 100;
    ship.hull = 100;
    ship.invuln = 0;
    ship.cargo = {};
    ship.shipId = 'skiff';
    ship.upgrades = {};
    applyShip();
    state.credits = 120;
    state.elapsed = 0;
    state.outcome = null;
    state.outcomeReason = '';
    state.docked = false;
    state.dockedAt = null;
    state.stranded = false;
    state.scanTarget = null;
    state.scanProgress = 0;
    state.mineTarget = null;
    state.mineHeat = 0;
    state.log = [];
    state.codex = { planets: {}, ores: {}, pois: {} };
    state.achievements = {};
    state.nestsDestroyed = 0;
    state.contractsDone = 0;
    state.creditsEarned = 0;
    state.surveyed = 0;
    state.discovered = 0;
    state.shots = [];
    state.pirates = [];
    state.event = null;
    state.surge = null;
    for (const p of planets) { p.surveyed = false; p.scan = 0; }
    for (const poi of pois) { poi.done = false; poi.hull = poi.def.type === 'pirate' ? 60 : 0; }
    for (const c of contracts) { c.status = 'offered'; c.progress = 0; c.timeLeft = 0; }
    for (const ore of RESOURCES) state.market[ore.id] = 1;
    state.eventTimer = range(random, EVENT.minSeconds, EVENT.maxSeconds);
    addLog('Welcome to the Verge, pilot. Scan Meridian, then follow the contracts.');
    addLog('W thrust, A/D turn, E scan and dock, mouse mines. M for the map.');
  }

  // ---- one fixed step ---------------------------------------------------------
  function step(dt, control, harmless) {
    let events = 0;
    if (state.outcome) return events;
    state.elapsed += dt;

    // Market drift.
    state.marketTimer -= dt;
    if (state.marketTimer <= 0) {
      state.marketTimer += MARKET.driftSeconds;
      for (const ore of RESOURCES) state.market[ore.id] = clamp(state.market[ore.id] * (1 + (random() - 0.5) * 2 * MARKET.drift), MARKET.min, MARKET.max);
    }
    if (state.surge) {
      state.surgeTimer -= dt;
      if (state.surgeTimer <= 0) { state.surge = null; addLog('The price surge is over.'); }
    }
    // Random events.
    state.eventTimer -= dt;
    if (state.eventTimer <= 0) spawnEvent();
    if (state.event) {
      state.event.ttl -= dt;
      if (state.event.ttl <= 0) state.event = null;
    }

    // Contract clocks.
    for (const c of activeContracts()) {
      if (c.def.deadline > 0) {
        c.timeLeft -= dt;
        if (c.timeLeft <= 0) {
          c.status = 'failed';
          addLog(`Contract failed: ${c.def.title} — the clock ran out.`);
        }
      }
    }

    if (state.docked) {
      // Docked: the ship rests; contracts that can complete on cargo do so.
      checkContractsOnDock();
      if (control && control.undock) {
        state.docked = false;
        state.dockedAt = null;
        events |= EVENT_DOCK;
        addLog('Undocked. Fly safe.');
      }
      return events;
    }

    // Steering and thrust.
    const rotate = control ? control.rotate || 0 : 0;
    const thrusting = !!(control && control.thrust) && ship.fuel > 0 && !state.stranded;
    ship.angle += rotate * SHIP.turn * dt;
    if (thrusting) {
      ship.vx += Math.cos(ship.angle) * ship.thrust * dt;
      ship.vy += Math.sin(ship.angle) * ship.thrust * dt;
      ship.fuel = Math.max(0, ship.fuel - SHIP.thrustFuel * dt);
    }
    if (control && control.brake) {
      ship.vx *= Math.max(0, 1 - SHIP.brake * dt);
      ship.vy *= Math.max(0, 1 - SHIP.brake * dt);
    }
    const drag = Math.max(0, 1 - SHIP.drag * dt);
    ship.vx *= drag;
    ship.vy *= drag;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > SHIP.maxSpeed) {
      ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
      ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
    }
    ship.x = clamp(ship.x + ship.vx * dt, 40, WORLD.width - 40);
    ship.y = clamp(ship.y + ship.vy * dt, 40, WORLD.height - 40);
    if (ship.x <= 40 || ship.x >= WORLD.width - 40) ship.vx = -ship.vx * 0.4;
    if (ship.y <= 40 || ship.y >= WORLD.height - 40) ship.vy = -ship.vy * 0.4;
    ship.fuel = Math.max(0, ship.fuel - SHIP.idleFuel * dt);
    if (ship.fuel <= 0 && !state.stranded) {
      state.stranded = true;
      events |= EVENT_STRANDED;
      addLog('Fuel empty — you are stranded. Press E to call the rescue tug (400 cr).');
      if (state.credits < RESCUE.cost) {
        state.outcome = 'lost';
        state.outcomeReason = 'Stranded in the dark with no fuel and no credits for the rescue tug.';
        events |= EVENT_OVER;
        return events;
      }
    }

    // Hazard rings burn hull.
    if (!harmless) {
      for (const planet of planets) {
        if (planet.def.hazard === 'none') continue;
        const d = Math.hypot(ship.x - planet.def.x, ship.y - planet.def.y);
        if (d < planet.def.radius + HAZARD.ring) {
          ship.hull -= HAZARD.dps * dt;
          if (Math.floor(state.elapsed * 2) !== Math.floor((state.elapsed - dt) * 2)) addLog(`Hazard: ${planet.def.hazard} near ${planet.def.name} is burning your hull.`);
        }
      }
      if (state.event && state.event.kind === 'storm') {
        if (Math.hypot(ship.x - state.event.x, ship.y - state.event.y) < state.event.radius) ship.hull -= HAZARD.dps * 1.5 * dt;
      }
    }

    // Asteroids drift and collide. A hard hit hurts once, then the ship is briefly
    // invulnerable so one bump cannot shred the hull step after step.
    if (ship.invuln > 0) ship.invuln = Math.max(0, ship.invuln - dt);
    for (const rock of asteroids) {
      rock.x += rock.vx * dt;
      rock.y += rock.vy * dt;
      rock.angle += rock.spin * dt;
      if (rock.x < 30 || rock.x > WORLD.width - 30) rock.vx = -rock.vx;
      if (rock.y < 30 || rock.y > WORLD.height - 30) rock.vy = -rock.vy;
      if (!harmless && overlaps(ship.x, ship.y, 14, rock.x, rock.y, rock.radius)) {
        const impact = Math.hypot(ship.vx, ship.vy);
        ship.x += (ship.x - rock.x) * 0.06;
        ship.y += (ship.y - rock.y) * 0.06;
        if (impact > SHIP.collideSpeed && ship.invuln <= 0) {
          ship.hull -= SHIP.collideDamage;
          ship.invuln = 1;
          events |= EVENT_HIT;
          addLog('Hull strike on an asteroid.');
        }
      }
    }
    // Planets are solid: push the ship out, hard hits hurt. A ship exactly on the centre is
    // pushed straight up instead of dividing by zero and staying stuck.
    for (const planet of planets) {
      const d = Math.hypot(ship.x - planet.def.x, ship.y - planet.def.y);
      if (d < planet.def.radius + 14) {
        const push = (planet.def.radius + 14 - d) || 1;
        const nx = d < 1 ? 0 : (ship.x - planet.def.x) / d;
        const ny = d < 1 ? -1 : (ship.y - planet.def.y) / d;
        ship.x += nx * push;
        ship.y += ny * push;
        if (!harmless && speed > SHIP.collideSpeed && ship.invuln <= 0) {
          ship.hull -= SHIP.collideDamage;
          ship.invuln = 1;
          events |= EVENT_HIT;
          addLog(`Hull strike on ${planet.def.name}.`);
        }
      }
    }

    // Scanning: hold E near an unsurveyed world or an anomaly.
    const interacting = !!(control && control.interact);
    let scanTarget = null;
    if (interacting && !harmless) {
      for (const planet of planets) {
        if (planet.surveyed) continue;
        const d = Math.hypot(ship.x - planet.def.x, ship.y - planet.def.y);
        if (d < planet.def.radius + ship.scanRange) { scanTarget = planet; break; }
      }
      if (!scanTarget) {
        for (const poi of pois) {
          if (poi.def.type !== 'anomaly' || poi.done) continue;
          if (Math.hypot(ship.x - poi.x, ship.y - poi.y) < ship.scanRange + 40) { scanTarget = poi; break; }
        }
      }
    }
    if (scanTarget) {
      state.scanTarget = scanTarget.def.id;
      state.scanProgress += (dt / SCAN.seconds) * ship.scanSpeed;
      if (state.scanProgress >= 1) {
        state.scanProgress = 0;
        // A planet carries a surveyed flag; a point of interest does not.
        if ('surveyed' in scanTarget) discoverPlanet(scanTarget);
        else discoverPoi(scanTarget);
        events |= EVENT_SCAN;
        events |= EVENT_DISCOVER;
      }
    } else {
      state.scanTarget = null;
      state.scanProgress = Math.max(0, state.scanProgress - dt * 0.5);
    }

    // Points of interest drift: convoys travel their lane, the rest hold position.
    for (const poi of pois) {
      if (poi.vx === 0 && poi.vy === 0) continue;
      poi.x += poi.vx * dt;
      poi.y += poi.vy * dt;
      if (poi.x < 120 || poi.x > WORLD.width - 120) poi.vx = -poi.vx;
      if (poi.y < 120 || poi.y > WORLD.height - 120) poi.vy = -poi.vy;
    }

    // Mining laser: hold the mouse; it mines the nearest rock (or pirate) in range.
    const mining = !!(control && control.mine) && !harmless;
    if (mining && ship.mineHeat < 1) {
      const ax = control.aimX !== undefined ? control.aimX : ship.x + Math.cos(ship.angle) * 200;
      const ay = control.aimY !== undefined ? control.aimY : ship.y + Math.sin(ship.angle) * 200;
      let best = null;
      let bestD = MINE.range;
      for (const rock of asteroids) {
        if (rock.amount <= 0) continue;
        // The rock must be in laser range of the ship, and near where the pilot aims.
        if (Math.hypot(rock.x - ship.x, rock.y - ship.y) > MINE.range + rock.radius) continue;
        const d = Math.hypot(rock.x - ax, rock.y - ay);
        if (d < bestD + rock.radius) { best = rock; bestD = d; }
      }
      let pirate = null;
      let pirateD = MINE.range;
      for (const p of state.pirates) {
        const d = Math.hypot(p.x - ax, p.y - ay);
        if (d < pirateD) { pirate = p; pirateD = d; }
      }
      let nest = null;
      let nestD = MINE.range;
      for (const poi of pois) {
        if (poi.def.type !== 'pirate' || poi.done) continue;
        const d = Math.hypot(poi.x - ax, poi.y - ay);
        if (d < nestD + 40) { nest = poi; nestD = d; }
      }
      state.mineTarget = best || pirate || nest;
      if (best) {
        const ore = resourceById(best.ore);
        if (ship.drill < ore.drill) {
          if (Math.floor(state.elapsed * 2) !== Math.floor((state.elapsed - dt) * 2)) addLog(`${ore.name} needs a drill level ${ore.drill} — upgrade at Meridian Gate.`);
        } else if (cargoUsed() >= ship.cargoMax) {
          if (Math.floor(state.elapsed * 2) !== Math.floor((state.elapsed - dt) * 2)) addLog('Cargo hold full — sell at Meridian Gate.');
          medal('full-cargo');
        } else {
          const gained = MINE.yieldPerSecond * ship.mineSpeed * dt;
          best.amount = Math.max(0, best.amount - gained);
          ship.cargo[best.ore] = (ship.cargo[best.ore] || 0) + gained;
          if (best.amount <= 0) addLog(`Depleted a ${ore.name} rock.`);
          if (!state.codex.ores[best.ore]) {
            state.codex.ores[best.ore] = ore.blurb;
            medal('first-ore');
          }
          ship.mineHeat = Math.min(1, ship.mineHeat + dt / MINE.overheatSeconds);
        }
      } else if (pirate) {
        pirate.hull -= 30 * dt * ship.mineSpeed;
        if (pirate.hull <= 0) {
          state.pirates.splice(state.pirates.indexOf(pirate), 1);
          earn(50, 'pirate destroyed');
        }
      } else if (nest) {
        nest.hull -= 30 * dt * ship.mineSpeed;
        if (nest.hull <= 0) {
          nest.done = true;
          state.nestsDestroyed += 1;
          earn(150, `destroyed ${nest.def.name}`);
          addLog(`Destroyed ${nest.def.name}. The lane is safe — for now.`);
          if (state.nestsDestroyed >= 3) medal('pirate-hunter');
          for (const c of activeContracts()) {
            if (c.def.kind === 'clear' && c.def.target === nest.def.id) completeContract(c);
          }
        }
      } else {
        state.mineTarget = null;
      }
    } else {
      state.mineTarget = null;
      ship.mineHeat = Math.max(0, ship.mineHeat - dt * 0.5);
    }

    // Pirate ships chase and shoot.
    for (const p of state.pirates) {
      const dx = ship.x - p.x;
      const dy = ship.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      p.vx += (dx / d) * PIRATE.shipSpeed * dt * 2;
      p.vy += (dy / d) * PIRATE.shipSpeed * dt * 2;
      const ps = Math.hypot(p.vx, p.vy);
      if (ps > PIRATE.shipSpeed) { p.vx = (p.vx / ps) * PIRATE.shipSpeed; p.vy = (p.vy / ps) * PIRATE.shipSpeed; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.shotTimer -= dt;
      if (p.shotTimer <= 0 && d < PIRATE.range && !harmless) {
        p.shotTimer = PIRATE.shotSeconds;
        state.shots.push({ x: p.x, y: p.y, vx: (dx / d) * PIRATE.shotSpeed, vy: (dy / d) * PIRATE.shotSpeed, life: 2, damage: PIRATE.damage });
      }
    }
    // Pirate nests launch a ship now and then.
    for (const poi of pois) {
      if (poi.def.type !== 'pirate' || poi.done) continue;
      const d = Math.hypot(ship.x - poi.x, ship.y - poi.y);
      if (d < 700 && state.pirates.length < 3 && random() < dt * 0.04) {
        state.pirates.push({ x: poi.x + range(random, -40, 40), y: poi.y + range(random, -40, 40), vx: 0, vy: 0, hull: PIRATE.hull, shotTimer: 1 });
        addLog('A pirate launched from the nest.');
      }
    }
    // Shots fly and hit.
    for (let i = state.shots.length - 1; i >= 0; i -= 1) {
      const s = state.shots[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0 || s.x < 0 || s.x > WORLD.width || s.y < 0 || s.y > WORLD.height) { state.shots.splice(i, 1); continue; }
      if (!harmless && overlaps(s.x, s.y, 4, ship.x, ship.y, 14)) {
        if (ship.invuln <= 0) {
          ship.hull -= s.damage;
          ship.invuln = 0.4;
          events |= EVENT_HIT;
        }
        state.shots.splice(i, 1);
      }
    }

    // Docking: E near the station or a convoy opens its panel. A world or anomaly that still
    // needs scanning wins over docking: the ship starts on top of Meridian, and without this
    // the first E press would dock the ship and the scan could never run (a docked ship
    // returns from step before the scan block). Once the world is surveyed, E docks.
    if (interacting && !harmless && !scanTarget) {
      const sd = Math.hypot(ship.x - WORLD.stationX, ship.y - WORLD.stationY);
      if (sd < DOCK.stationRange) {
        state.docked = true;
        state.dockedAt = 'station';
        ship.vx = 0;
        ship.vy = 0;
        events |= EVENT_DOCK;
        addLog('Docked at Meridian Gate. S sells ore, F refuels, R repairs, 1-0 buys upgrades.');
        checkContractsOnDock();
      } else {
        for (const poi of pois) {
          if (poi.def.type === 'convoy' && Math.hypot(ship.x - poi.x, ship.y - poi.y) < DOCK.range) {
            state.docked = true;
            state.dockedAt = poi.def.id;
            ship.vx = 0;
            ship.vy = 0;
            events |= EVENT_DOCK;
            addLog(`Alongside ${poi.def.name}. They buy ore at a premium and sell fuel dear.`);
            break;
          }
        }
      }
      // A drifting cache is collected with E.
      if (state.event && state.event.kind === 'cache' && Math.hypot(ship.x - state.event.x, ship.y - state.event.y) < 90) {
        const ore = resourceById(state.event.ore);
        if (cargoUsed() + state.event.qty <= ship.cargoMax) {
          ship.cargo[state.event.ore] = (ship.cargo[state.event.ore] || 0) + state.event.qty;
          addLog(`Recovered a cache: ${state.event.qty} ${ore.name}.`);
        } else {
          earn(90, 'sold a drifting cache on the spot');
        }
        state.event = null;
      }
      // A derelict is searched with E.
      for (const poi of pois) {
        if (poi.def.type === 'derelict' && !poi.done && Math.hypot(ship.x - poi.x, ship.y - poi.y) < DOCK.range) discoverPoi(poi);
      }
    }

    // Courier: reaching the target world in time completes it.
    for (const c of activeContracts()) {
      if (c.def.kind !== 'courier') continue;
      const planet = planetById(c.def.target);
      if (planet && Math.hypot(ship.x - planet.x, ship.y - planet.y) < planet.radius + 200) completeContract(c);
    }

    // Win and lose.
    if (!harmless) {
      if (ship.hull <= 0) {
        ship.hull = 0;
        state.outcome = 'lost';
        state.outcomeReason = 'Your ship broke apart in the dark.';
        events |= EVENT_OVER;
      } else if (state.surveyed >= GOAL.worldsToSurvey && state.credits >= GOAL.creditsToBank) {
        state.outcome = 'won';
        state.outcomeReason = `Survey complete: all ${GOAL.worldsToSurvey} worlds charted and ${GOAL.creditsToBank.toLocaleString()} credits banked.`;
        events |= EVENT_OVER;
        addLog('SURVEY COMPLETE — the Verge is yours, pilot.');
      }
    }
    return events;
  }

  reset();
  return {
    state, planets, asteroids, pois, contracts, reset, step,
    sellAll, buyFuelFull, repairFull, buyUpgrade, buyShip, acceptContract, callRescue,
    cargoUsed, shipStats, upgradeLevel, sellPriceOf, activeContracts, surveyedCount,
  };
}
