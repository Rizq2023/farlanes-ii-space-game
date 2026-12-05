// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical area;
// the renderer scales it to the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Ship handling: thrust in world units per second squared, turn in radians per second. */
export const SHIP = {
  turn: 3.4,
  drag: 0.55,
  maxSpeed: 420,
  brake: 2.6,
  thrustFuel: 1.5,
  idleFuel: 0.06,
  collideDamage: 22,
  collideSpeed: 240,
};

/** Scanning: hold E near a world or an anomaly; progress fills, then the discovery lands. */
export const SCAN = { range: 220, rangePerLevel: 0.4, seconds: 4, speedPerLevel: 0.5 };

/** Mining: hold the mouse on an asteroid. yield is ore per second at drill level 1. */
export const MINE = { range: 260, yieldPerSecond: 1.6, speedPerLevel: 0.6, overheatSeconds: 9 };

/** Docking: how close to the station (or a convoy) the dock prompt appears. */
export const DOCK = { range: 150, stationRange: 190 };

/** The market: prices drift a little every few seconds, never far from base. */
export const MARKET = { driftSeconds: 7, drift: 0.06, min: 0.8, max: 1.25 };

/** Hazards: damage per second while inside a world's hazard ring. */
export const HAZARD = { dps: 6, ring: 40 };

/** Pirates: a nest's gun range, shot speed and damage; a pirate ship's speed. */
export const PIRATE = { range: 320, shotSpeed: 320, damage: 9, shotSeconds: 1.4, shipSpeed: 170, hull: 30 };

/** Events: a random event every 90 to 150 seconds. */
export const EVENT = { minSeconds: 90, maxSeconds: 150 };

/** The rescue tug: what a stranded pilot pays, and the fuel it leaves them with. */
export const RESCUE = { cost: 400, fuel: 25 };

export const PALETTE = {
  backdrop: '#070a12',
  space: '#0b1020',
  nebula1: '#1a2340',
  nebula2: '#241a3a',
  star: '#e8ecf4',
  station: '#f2c94c',
  stationRing: '#d8a93a',
  ship: '#7fd4ff',
  shipDark: '#2a6a8a',
  flame: '#ffb347',
  laser: '#7dffb0',
  scan: '#7fd4ff',
  panel: '#141a2a',
  panelEdge: '#2a3550',
  text: '#eef1f5',
  muted: '#93a0b8',
  dim: '#5c6a84',
  credit: '#f2c94c',
  fuel: '#4fc3f7',
  hull: '#e5534b',
  good: '#7dffb0',
  warn: '#ffb347',
  bad: '#e5534b',
  planetLabel: '#dfe6f2',
  log: '#b8c4d8',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best run is kept between visits (this browser only). */
export const BEST_KEY = 'farlanes-ii.best';
