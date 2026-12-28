// Fighting and looting. No screen code.
import { CONFIG } from "./config.js";

// Every army at a site on the same day fights at once, each against all the others.
// A side is {role: "defend" | "loot" | "conquer", soldiers}. Returns each with its strength and survivors.
export function fight(sides) {
  const { attack, defense } = CONFIG.soldier;
  const rated = sides.map(s => ({ ...s, strength: s.soldiers * (s.role === "defend" ? defense : attack) }));
  const total = rated.reduce((sum, s) => sum + s.strength, 0);
  const conquest = rated.some(s => s.role === "conquer");
  return rated.map(side => {
    const S = side.strength, E = total - S;
    let keep = 1;
    if (S && E) {
      const toll = E * E / (S * S + E * E);
      if (side.role === "loot") keep = 1 - toll;
      else if (side.role === "defend" && !conquest) keep = 1 - toll / 2;
      else keep = S > E ? (S - E) / S : 0;
    }
    return { ...side, left: Math.round(side.soldiers * keep) };
  });
}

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
