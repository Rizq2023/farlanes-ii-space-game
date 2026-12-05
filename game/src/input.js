// FARLANES II — keyboard and pointer input. Held keys give steering and thrust; one-shot
// presses (start, pause, panels, shop keys) are queued and taken once by the loop, so a press
// between two frames is never lost and never counted twice. The mouse aims the mining laser
// and clicks panel rows; a click is reported once, with its position, for the loop to hit-test.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const THRUST = new Set(['ArrowUp', 'KeyW']);
const BRAKE = new Set(['ArrowDown', 'KeyS']);
const INTERACT = new Set(['KeyE']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);

export function createInput(target) {
  let left = false;
  let right = false;
  let thrust = false;
  let brake = false;
  let interact = false;
  let mining = false;
  let aimX = 0;
  let aimY = 0;
  let actions = 0;
  let digit = -1;
  let selectUp = false;
  let selectDown = false;
  let clicks = [];

  window.addEventListener('keydown', (event) => {
    if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (THRUST.has(event.code)) thrust = true;
    else if (BRAKE.has(event.code)) brake = true;
    else if (INTERACT.has(event.code)) {
      interact = true;
      if (!event.repeat) actions |= ACTION_INTERACT_PRESS;
    }
    else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (event.code === 'KeyM') actions |= 4;
    else if (event.code === 'KeyC') actions |= 8;
    else if (event.code === 'KeyH') actions |= 16;
    else if (event.code === 'KeyS' && !event.repeat) actions |= 32;
    else if (event.code === 'KeyF' && !event.repeat) actions |= 64;
    else if (event.code === 'KeyR' && !event.repeat) actions |= 128;
    else if (event.code === 'KeyQ' && !event.repeat) actions |= 256;
    else if (event.code === 'Tab' && !event.repeat) { actions |= 512; event.preventDefault(); }
    else if (event.code === 'KeyA' && !event.repeat) actions |= 1024;
    else if (event.code === 'KeyB' && !event.repeat) actions |= 2048;
    else if (event.code === 'ArrowUp' && !event.repeat) selectUp = true;
    else if (event.code === 'ArrowDown' && !event.repeat) selectDown = true;
    else if (/^Digit[0-9]$/.test(event.code) && !event.repeat) digit = Number(event.code.slice(5));
    else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (THRUST.has(event.code)) thrust = false;
    else if (BRAKE.has(event.code)) brake = false;
    else if (INTERACT.has(event.code)) interact = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    left = false;
    right = false;
    thrust = false;
    brake = false;
    interact = false;
    mining = false;
  });
  target.addEventListener('pointermove', (event) => {
    const rect = target.getBoundingClientRect();
    aimX = event.clientX - rect.left;
    aimY = event.clientY - rect.top;
  });
  target.addEventListener('pointerdown', (event) => {
    const rect = target.getBoundingClientRect();
    aimX = event.clientX - rect.left;
    aimY = event.clientY - rect.top;
    mining = true;
    actions |= ACTION_CONFIRM;
    clicks.push({ x: aimX, y: aimY });
  });
  window.addEventListener('pointerup', () => {
    mining = false;
  });

  return {
    /** -1 for left, 1 for right, 0 for neither or both. */
    direction() {
      return (right ? 1 : 0) - (left ? 1 : 0);
    },
    thrusting() {
      return thrust;
    },
    braking() {
      return brake;
    },
    interacting() {
      return interact;
    },
    mining() {
      return mining;
    },
    /** The mouse position in canvas pixels, for the laser aim. */
    aim() {
      return { x: aimX, y: aimY };
    },
    /** The one-shot presses since the last call, as ACTION_* flags plus panel flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The digit key (0-9) pressed since the last call, or -1. */
    takeDigit() {
      const d = digit;
      digit = -1;
      return d;
    },
    /** Selection moves since the last call. */
    takeSelect() {
      const up = selectUp;
      const down = selectDown;
      selectUp = false;
      selectDown = false;
      return { up, down };
    },
    /** Clicks since the last call, in canvas pixels. */
    takeClicks() {
      const taken = clicks;
      clicks = [];
      return taken;
    },
  };
}

/** Panel action flags (returned by takeActions alongside ACTION_*). */
export const ACTION_MAP = 4;
export const ACTION_CODEX = 8;
export const ACTION_HELP = 16;
export const ACTION_SELL = 32;
export const ACTION_REFUEL = 64;
export const ACTION_REPAIR = 128;
export const ACTION_UNDOCK = 256;
export const ACTION_TAB = 512;
export const ACTION_ACCEPT = 1024;
export const ACTION_BUYSHIP = 2048;
/** E pressed once (not held): undock when docked, call the rescue tug when stranded. */
export const ACTION_INTERACT_PRESS = 4096;
