// What the screen files share: the current game, saving, names and art.
import { newMatch } from "./match.js";

export const $ = id => document.getElementById(id);

export const RESOURCES = { wood: ["<i class=i-wood></i>", "Wood", "woodcutters"], stone: ["<i class=i-stone></i>", "Stone", "quarries"], grain: ["<i class=i-grain></i>", "Grain", "farms"] };

export const ART = Object.fromEntries(
  ["townCenter", "storage", "barracks", "feat0", "feat1", "feat2", "feat3", "farm", "woodcutter", "quarry"]
    .map(name => [name, `assets/img/${name}.webp`]));
// The Feat has art for up to three stages; higher ones keep the last.
export const featArt = stages => ART[`feat${Math.min(stages, 3)}`];

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

// The game being played. Other files read these directly and change them through the setters.
export let match = newMatch(randomSeed());
export let state = match.towns[0].state;   // my town; the tutorial swaps in a practice one
const noOrders = () => ({ upgrades: [], train: 0, trainScouts: 0, march: [], offer: null, accept: [] });
export let orders = noOrders();
export const reports = [];   // one per finished day, oldest first
export let seenHelp = false;
export let tut = null;       // set while the tutorial runs

export function setTown(town, newOrders = noOrders()) { state = town; orders = { ...noOrders(), ...newOrders }; }

// What a place on the map is called.
export const placeName = site => match.towns.find(t => t.state.site === site)?.alias ?? `Site ${site + 1}`;
export function setMatch(next, newOrders) { match = next; setTown(next.towns[0].state, newOrders); }
export function startNewMatch() { setMatch(newMatch(randomSeed())); }
export function setSeenHelp(value) { seenHelp = value; }
export function setTut(value) { tut = value; }

// ---------- Autosave ----------
const SAVE_KEY = "daily-town-v2";

export function save() {
  if (tut) return;   // the tutorial never touches the real game
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ match, orders, reports, seenHelp })); } catch (e) {}
}
export function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved?.match?.towns[0].state.battle === undefined) return;   // saves from before battle points start over
    setMatch(saved.match, saved.orders);
    seenHelp = saved.seenHelp;
    reports.push(...saved.reports);
  } catch (e) {}
}
