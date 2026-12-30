// Fighting and looting. No screen code.
import { CONFIG } from "./config.js";

const KINDS = Object.keys(CONFIG.units);

// Every army at a site on the same day fights at once, each against all the others. Each splits its
// strength among its enemies in proportion to their size ("split fire"), so a side is only hurt by
// what is aimed at it. A conqueror, or a defender facing one, loses r^(2 − r) of its units, where r is
// the damage aimed at it over its own strength: the further ahead it is, the smaller its share of
// losses. At r = 1 or more it is wiped out. Of those fighting to the death, only the strongest can
// survive, and none does if two are equally strong. Looters aren't fighting to the death.
// A defender facing only looters loses half what a looter would. One with `overrun` set (neutral
// guards) is wiped out instead if the looters' strength, counted together, is that many times its own.
// A side is {role: "defend" | "loot" | "conquer", soldiers, scouts, overrun}. Returns each with its strength,
// and in `left` the survivors of each kind. All kinds on a side lose the same share.
export function fight(sides) {
  const rated = sides.map(s => ({ ...s, strength: KINDS.reduce((sum, k) =>
    sum + (s[k] || 0) * CONFIG.units[k][s.role === "defend" ? "defense" : "attack"], 0) }));
  const total = rated.reduce((sum, s) => sum + s.strength, 0);
  const conquest = rated.some(s => s.role === "conquer");
  const toTheDeath = side => side.role === "conquer" || (side.role === "defend" && conquest);
  const strongest = side => rated.every(o => o === side || !toTheDeath(o) || o.strength < side.strength);
  return rated.map(side => {
    const r = pressure(side, rated, total);
    let keep = 1;
    if (r) {
      const toll = r * r / (1 + r * r);
      if (side.role === "loot") keep = 1 - toll;
      else if (side.role === "defend" && !conquest) keep = side.overrun && total - side.strength >= side.overrun * side.strength ? 0 : 1 - toll / 2;
      else keep = r < 1 ? 1 - r ** (2 - r) : 0;
    }
    if (toTheDeath(side) && !strongest(side)) keep = 0;
    return { ...side, left: Object.fromEntries(KINDS.map(k => [k, Math.round((side[k] || 0) * keep)])) };
  });
}

// Battle points for each side of a fight. A unit that dies is worth the strength it fought with, split
// between the sides that aimed at it by how much of the damage was theirs. `counts` says whose dead are
// worth anything.
export function credit(fought, counts) {
  const total = fought.reduce((sum, s) => sum + s.strength, 0);
  const won = fought.map(() => 0);
  fought.forEach(side => {
    const worth = !counts(side) ? 0 : KINDS.reduce((sum, k) => sum
      + ((side[k] || 0) - side.left[k]) * CONFIG.units[k][side.role === "defend" ? "defense" : "attack"], 0);
    if (!worth) return;
    const aims = fought.map(o => o === side || !o.strength ? 0 : o.strength / (total - o.strength));
    const aimed = aims.reduce((a, b) => a + b, 0);
    if (aimed) aims.forEach((aim, i) => won[i] += worth * aim / aimed);
  });
  return won.map(Math.round);
}

// The damage aimed at a side, as a multiple of its own strength. Sides need only a `strength`.
export const pressure = (side, sides, total = sides.reduce((sum, s) => sum + s.strength, 0)) =>
  side.strength ? sides.reduce((sum, o) => o === side || !o.strength ? sum : sum + o.strength / (total - o.strength), 0) : 0;

// What each surviving army carries off from a store of resources. `carries` has one number per army.
// The load is split evenly between the resources; if one runs short, the others make it up.
// Armies share in proportion to what they can carry.
export function plunder(store, carries) {
  const capacity = carries.reduce((a, b) => a + b, 0);
  const take = { wood: 0, stone: 0, grain: 0 };
  let room = capacity;
  Object.keys(take).sort((a, b) => store[a] - store[b]).forEach((res, i, order) => {
    take[res] = Math.min(Math.max(0, store[res]), Math.floor(room / (order.length - i)));
    room -= take[res];
  });
  return carries.map(c => Object.fromEntries(Object.entries(take)
    .map(([res, n]) => [res, capacity ? Math.floor(n * c / capacity) : 0])));
}
