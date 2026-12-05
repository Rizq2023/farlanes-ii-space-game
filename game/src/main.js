// FARLANES II — boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the renderer paints
// what is there. The game moves between five screens (title, play, paused, game over, won)
// and, while docked or by key, five panels (station, convoy, codex, map, help).
//
// ?seed=N fixes the sector. ?shot=start|play|station|anomaly (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { SHIPS, UPGRADES, WORLD } from './data.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_CONTRACT, EVENT_DISCOVER, EVENT_HIT, EVENT_OVER, EVENT_SCAN, EVENT_STRANDED } from './world.js';
import {
  ACTION_ACCEPT, ACTION_BUYSHIP, ACTION_CODEX, ACTION_CONFIRM, ACTION_HELP, ACTION_INTERACT_PRESS,
  ACTION_MAP, ACTION_PAUSE, ACTION_REFUEL, ACTION_REPAIR, ACTION_SELL, ACTION_TAB, ACTION_UNDOCK,
  createInput,
} from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WON } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

// A handle for headless play-tests: the world, its state and a way to read them.
window.__game = world;

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, scene.best, scene.ui, performance.now() / 1000);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  const ui = { panel: null, stationTab: 'shop', selected: 0, thrusting: false };

  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    ui.panel = null;
    ui.stationTab = 'shop';
    ui.selected = 0;
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce('Playing. Scan Meridian first — hold E near it.');
  }

  function endGame(won) {
    screen = won ? SCREEN_WON : SCREEN_OVER;
    const surveyed = world.surveyedCount();
    if (surveyed > best) {
      best = surveyed;
      saveBest(best);
    }
    announce(won ? `Survey complete. ${surveyed} worlds charted.` : `Lost. ${world.state.outcomeReason}`);
  }

  /** The station panel tab under Tab, and the shop/contract/ship rows under the mouse. */
  function handlePanelClick(fx, fy) {
    if (ui.panel !== 'station' || world.state.dockedAt !== 'station') return;
    if (ui.stationTab === 'shop') {
      for (let i = 0; i < UPGRADES.length; i += 1) {
        if (fx >= 220 && fx <= 1060 && fy >= 190 + i * 30 && fy < 190 + (i + 1) * 30) {
          if (world.buyUpgrade(UPGRADES[i].id)) announce(`Bought ${UPGRADES[i].name}.`);
          return;
        }
      }
    } else if (ui.stationTab === 'contracts') {
      for (let i = 0; i < world.contracts.length; i += 1) {
        if (fx >= 220 && fx <= 1060 && fy >= 220 + i * 24 && fy < 220 + (i + 1) * 24) {
          if (world.acceptContract(world.contracts[i].def.id)) announce(`Contract taken: ${world.contracts[i].def.title}`);
          return;
        }
      }
    } else if (ui.stationTab === 'ships') {
      for (let i = 0; i < SHIPS.length; i += 1) {
        if (fx >= 220 && fx <= 1060 && fy >= 190 + i * 84 && fy < 190 + (i + 1) * 84) {
          if (world.buyShip(SHIPS[i].id)) announce(`Bought the ${SHIPS[i].name}.`);
          return;
        }
      }
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    const digit = input.takeDigit();
    const select = input.takeSelect();
    const clicks = input.takeClicks();
    const st = world.state;

    if (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_WON) {
      if (actions & ACTION_CONFIRM) startGame();
      return;
    }
    if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
      return;
    }
    // Playing.
    if (actions & ACTION_PAUSE) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
      return;
    }
    if (actions & ACTION_MAP) {
      ui.panel = ui.panel === 'map' ? null : 'map';
      return;
    }
    if (actions & ACTION_CODEX) {
      ui.panel = ui.panel === 'codex' ? null : 'codex';
      return;
    }
    if (actions & ACTION_HELP) {
      ui.panel = ui.panel === 'help' ? null : 'help';
      return;
    }
    // Docked: the station and convoy panels answer keys and clicks.
    if (st.docked) {
      if (actions & (ACTION_UNDOCK | ACTION_INTERACT_PRESS)) {
        ui.panel = null;
        st.docked = false;
        st.dockedAt = null;
        announce('Undocked. Fly safe.');
        return;
      }
      if (ui.panel === 'station' && st.dockedAt === 'station') {
        if (actions & ACTION_TAB) {
          ui.stationTab = ui.stationTab === 'shop' ? 'contracts' : ui.stationTab === 'contracts' ? 'ships' : 'shop';
          ui.selected = 0;
        }
        if (digit >= 1 && digit <= 10 && ui.stationTab === 'shop') {
          if (world.buyUpgrade(UPGRADES[digit - 1].id)) announce(`Bought ${UPGRADES[digit - 1].name}.`);
        }
        if (select.up) ui.selected = Math.max(0, ui.selected - 1);
        if (select.down) ui.selected = Math.min(world.contracts.length - 1, ui.selected + 1);
        if (actions & ACTION_ACCEPT && ui.stationTab === 'contracts') {
          const c = world.contracts[ui.selected];
          if (c && world.acceptContract(c.def.id)) announce(`Contract taken: ${c.def.title}`);
        }
        if (actions & ACTION_BUYSHIP && ui.stationTab === 'ships') {
          const ship = SHIPS[ui.selected % SHIPS.length];
          if (world.buyShip(ship.id)) announce(`Bought the ${ship.name}.`);
        }
      }
      if (actions & ACTION_SELL) {
        const total = world.sellAll();
        if (total > 0) announce(`Sold ore for ${total} credits.`);
      }
      if (actions & ACTION_REFUEL) world.buyFuelFull();
      if (actions & ACTION_REPAIR) world.repairFull();
      for (const click of clicks) {
        const f = renderer.toField(click.x, click.y);
        handlePanelClick(f.x, f.y);
      }
      return;
    }
    // Not docked: clicks only mine (the pointer already does that); close a panel on click.
    if (clicks.length > 0 && ui.panel) ui.panel = null;
    // A stranded pilot calls the rescue tug with E.
    if (st.stranded && (actions & ACTION_INTERACT_PRESS)) {
      if (world.callRescue()) announce('Rescue tug on its way.');
      else announce('Not enough credits for the rescue tug.');
    }
  }

  function step() {
    const st = world.state;
    if (screen === SCREEN_TITLE) {
      world.step(STEP, { rotate: 0, thrust: false, brake: false, interact: false, mine: false }, true);
      return;
    }
    // The laser aims where the mouse points, in world coordinates.
    const aim = input.aim();
    const aimWorld = renderer.toWorld(aim.x, aim.y, world, SCREEN_PLAY);
    const control = {
      rotate: input.direction(),
      thrust: input.thrusting(),
      brake: input.braking(),
      interact: input.interacting(),
      mine: input.mining(),
      aimX: aimWorld.x,
      aimY: aimWorld.y,
      undock: false,
    };
    const events = world.step(STEP, control, false);
    ui.thrusting = control.thrust && st.fuel > 0;
    if (events & EVENT_HIT) announce(`Hull hit. ${Math.floor(st.hull)} hull left.`);
    if (events & EVENT_SCAN) announce(`Survey logged. ${world.surveyedCount()} of 12 worlds charted.`);
    if (events & EVENT_CONTRACT) announce(`Contract complete. ${money(st.credits)} credits.`);
    if (events & EVENT_DISCOVER) announce('Discovery logged to the codex.');
    if (events & EVENT_STRANDED) announce('Fuel empty — press E to call the rescue tug.');
    // Docking opens the right panel on its own.
    if (st.docked && !ui.panel) {
      ui.panel = st.dockedAt === 'station' ? 'station' : 'convoy';
      ui.stationTab = 'shop';
      ui.selected = 0;
    }
    if (!st.docked && (ui.panel === 'station' || ui.panel === 'convoy')) ui.panel = null;
    if (events & EVENT_OVER) endGame(st.outcome === 'won');
  }

  function money(n) {
    return `${Math.floor(n).toLocaleString('en-US')} cr`;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world, screen, best, ui, now / 1000);
  }

  // Leaving the tab pauses a running game rather than letting it fly unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('FARLANES II. Press Space or click to launch.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
