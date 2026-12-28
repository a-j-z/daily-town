// The globe: where the sites are, how far apart they are and who starts where. No screen code.
import { CONFIG } from "./config.js";

// Sites spread evenly over a sphere (a Fibonacci sphere). Each is a point [x, y, z] 1 from the center.
const TURN = Math.PI * (3 - Math.sqrt(5));
export const SITES = Array.from({ length: CONFIG.map.sites }, (_, i) => {
  const y = 1 - 2 * (i + 0.5) / CONFIG.map.sites, r = Math.sqrt(1 - y * y);
  return [r * Math.cos(TURN * i), y, r * Math.sin(TURN * i)];
});

// The angle between two sites, in degrees, going the short way round.
export function arc(a, b) {
  const dot = SITES[a].reduce((sum, v, i) => sum + v * SITES[b][i], 0);
  return Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
}

// Days each way.
export const travelDays = (a, b) => a === b ? 0 : Math.ceil(arc(a, b) / CONFIG.map.degreesPerDay);

// A starting site for each town, none closer together than the minimum.
export function townSites(random, count) {
  const open = SITES.map((_, i) => i), picked = [];
  while (picked.length < count) {
    if (!open.length) { open.push(...SITES.map((_, i) => i)); picked.length = 0; }   // boxed in, so start over
    const [site] = open.splice(Math.floor(random() * open.length), 1);
    if (picked.every(other => arc(site, other) >= CONFIG.map.townSpacing)) picked.push(site);
  }
  return picked;
}

export const townSize = people => people >= CONFIG.townSize.large ? "large"
  : people >= CONFIG.townSize.medium ? "medium" : "small";
