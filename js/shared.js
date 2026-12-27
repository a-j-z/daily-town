// What the screen files share: the current game, saving, names and art.
import { newState } from "./rules.js";

export const $ = id => document.getElementById(id);

export const RESOURCES = { wood: ["<i class=i-wood></i>", "Wood", "woodcutters"], stone: ["<i class=i-stone></i>", "Stone", "quarries"], grain: ["<i class=i-grain></i>", "Grain", "farms"] };

export const ART = Object.fromEntries(
  ["townCenter", "storage", "barracks", "feat0", "feat1", "feat2", "feat3", "farm", "woodcutter", "quarry"]
    .map(name => [name, `assets/img/${name}.webp`]));

// The game being played. Other files read these directly and change them through the setters.
export let state = newState();
export let orders = { upgrades: [], train: 0 };
export const reports = [];   // one per finished day, oldest first
export let seenHelp = false;
export let tut = null;       // set while the tutorial runs

export function setGame(newGame, newOrders = { upgrades: [], train: 0 }) { state = newGame; orders = newOrders; }
export function setSeenHelp(value) { seenHelp = value; }
export function setTut(value) { tut = value; }

// ---------- Autosave ----------
const SAVE_KEY = "daily-town-v1";

export function save() {
  if (tut) return;   // the tutorial never touches the real game
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ state, orders, reports, seenHelp })); } catch (e) {}
}
export function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved?.state?.levels?.featSite === undefined) return;
    ({ state, orders, seenHelp } = saved);
    reports.push(...saved.reports);
  } catch (e) {}
}
