// What I know about other places: scout reports, visits, and how old each is.
import { CONFIG } from "./config.js";
import { TILES, typeOf, isFeat } from "./rules.js";
import { $, match, state, placeName, RESOURCES } from "./shared.js";
import { card, table, cells, resourceName, count, units, relics } from "./cards.js";

export const known = site => match.towns[0].seen[site];
const isTown = site => match.towns.some(t => t.state.site === site);

export function age(day) {
  const days = state.day - day;
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}
const when = day => `day ${day} (${age(day)})`;

const left = visit => `${count(visit.soldiers, "soldier")}, ${count(visit.scouts, "scout")}`;

// What was last seen of artifacts at a place.
function lair(site) {
  const seen = known(site)?.relics;
  if (!seen) return "";
  if (!seen.artifacts) return isTown(site) ? "" : "<br>No artifact there";
  return `<br><b>${relics(seen.artifacts)}</b> (${age(seen.day)})`;
}

// The newest thing known about a place, in a few words. Null if nothing is.
export function summary(site) {
  const text = sighting(site);
  return text && text + lair(site);
}

function sighting(site) {
  const { scout, visit } = known(site) || {};
  if (scout && (!visit || scout.day >= visit.day))
    return `Scouted ${when(scout.day)}: ${scout.soldiers != null
      ? `${count(scout.soldiers, "soldier")}, ${count(scout.scouts, "scout")}`
      : `${count(scout.guards, "guard")}${scout.resources ? `, ${Object.values(scout.resources).reduce((a, b) => a + b, 0)} resources` : ""}`}`;
  if (!visit) return null;
  return `Visited ${when(visit.day)}: ${isTown(site) ? `${left(visit)} left` : `took ${visit.took}, ${count(visit.soldiers ?? 0, "guard")} left`}`;
}

// Buildings in as few rows as will hold them.
function buildingRows(levels) {
  const by = type => TILES.filter(t => t.type === type).map(t => levels[t.id]).join(" and ");
  return ["townCenter", "storage", "barracks", "woodcutter", "quarry", "farm", "featSite"]
    .filter(type => TILES.some(t => t.type === type && levels[t.id] !== undefined)).map(type => {
    const t = typeOf(TILES.find(x => x.type === type).id);
    return [isFeat(t) ? "Feat stages" : t.makes ? `${t.name.split(" ")[1].replace(/^./, c => c.toUpperCase())}s`.replace(/ys$/, "ies") : t.name, by(type)];
  });
}

// What one scout report holds. `scout` is from a report or from memory.
function found(scout, town) {
  const { detail, artifacts } = CONFIG.scouting;
  const resources = scout.resources && table(["In store", "Amount"],
    Object.entries(scout.resources).map(([r, n]) => [resourceName(r), n]));
  // Artifacts are the thing most worth knowing, so they get a big line of their own.
  const relic = scout.artifacts === undefined ? ""
    : scout.artifacts ? `<p class="found"><i class=i-artifact></i> ${count(scout.artifacts, "artifact")} ${town ? "held here" : "here"}!</p>`
    : `<p>No artifact ${town ? "held here" : "here"}.</p>`;
  const more = [
    !(town ? scout.levels : scout.resources) && `${detail} surviving scouts also see ${town ? "buildings and resources" : "stored resources"}.`,
    scout.artifacts === undefined && `${artifacts} surviving scouts also see ${town ? "Feat stages and artifacts" : "artifacts"}.`
  ].filter(Boolean);
  return relic
    + table([], town ? [["Soldiers at home", scout.soldiers], ["Scouts at home", scout.scouts]] : [["Guards", scout.guards]])
    + (resources || "")
    + (scout.levels ? table(["Buildings", "Level"], buildingRows(scout.levels)) : "")
    + more.map(text => `<p class="note">${text}</p>`).join("")
    + scout.others.map(o => `<p>Also there: <strong>${o.seat === 0 ? "you" : match.towns[o.seat].alias}</strong> with ${units(o)}.</p>`).join("");
}

// In the daily report: what my scouts just saw.
const scoutCard = scout => card("troops", `<i class=i-scout></i>Scouts reached ${placeName(scout.site)}`,
  found(scout, scout.town !== null));

// What scouts saw at several sites, a row each. Towns have too much to tell, so each keeps a card.
function siteCard(list) {
  const stores = list.some(s => s.resources), looked = list.some(s => s.artifacts !== undefined);
  const res = Object.keys(list.find(s => s.resources)?.resources || {});
  const head = ["Site", "Guards", ...(stores ? res.map(r => `<span role="img" aria-label="${r}">${RESOURCES[r][0]}</span>`) : []),
    ...(looked ? [`<i class=i-artifact role="img" aria-label="Artifacts"></i>`] : [])];
  const rows = list.map(s => [placeName(s.site), s.guards,
    ...(stores ? res.map(r => s.resources ? s.resources[r] : "?") : []),
    ...(looked ? [s.artifacts === undefined ? "?" : s.artifacts ? `<b class="yes">${s.artifacts}</b>` : "no"] : [])]);
  // What was found comes first, in big letters.
  const finds = list.filter(s => s.artifacts).map(s =>
    `<p class="found"><i class=i-artifact></i> ${count(s.artifacts, "artifact")} at ${placeName(s.site)}!</p>`).join("");
  const others = list.flatMap(s => s.others.map(o =>
    `<p>At ${placeName(s.site)}: <strong>${o.seat === 0 ? "you" : match.towns[o.seat].alias}</strong> with ${units(o)}.</p>`)).join("");
  const { detail, artifacts } = CONFIG.scouting;
  const more = [
    list.some(s => !s.resources) && `${detail} surviving scouts also see stored resources.`,
    list.some(s => s.artifacts === undefined) && `${artifacts} surviving scouts also see artifacts.`
  ].filter(Boolean);
  return card("troops", `<i class=i-scout></i>Scouts reached ${list.length} sites`,
    finds + table(head, rows) + (more.length ? `<p class="note">${looked || stores ? "? means not seen. " : ""}${more.join(" ")}</p>` : "") + others);
}

// Today's scout reports.
export function scoutCards(list) {
  const sites = list.filter(s => s.town === null);
  if (sites.length < 2) return list.map(scoutCard).join("");
  return siteCard(sites) + list.filter(s => s.town !== null).map(scoutCard).join("");
}

// Everything known about one place.
function intelCards(site) {
  const { scout, visit, relics: seen } = known(site) || {};
  const town = isTown(site);
  // Artifacts get their own card when the scout report above it doesn't already say.
  const apart = seen && (!scout || scout.artifacts === undefined || seen.day > scout.day);
  return (apart ? card("amount", `<i class=i-artifact></i>Seen ${when(seen.day)}`, `<p>${seen.artifacts
      ? `${count(seen.artifacts, "artifact")}${seen.guards != null ? ` behind ${count(seen.guards, "guard")}` : ""}.` : "No artifact there."}</p>`) : "")
    + (scout ? card("troops", `<i class=i-scout></i>Scouted ${when(scout.day)}`, found(scout, town)) : "")
    + (visit ? card("amount", `<i class=i-${visit.scoutsOnly ? "scout" : "soldier"}></i>Visited ${when(visit.day)}`,
      `<p>${town ? `They had ${left(visit)} left after the fight. ` : ""}${visit.scoutsOnly ? "Only your scouts were there." : `You took ${visit.took} resources.`}${town ? "" : ` ${count(visit.soldiers ?? 0, "guard")} survived.`}</p>`) : "")
    || `<p class="empty">You know nothing about this place yet. Send a scout to look.</p>`;
}

// Shown in the same small panel as a resource's table.
export function showIntel(site) {
  $("resTitle").textContent = placeName(site);
  $("resBody").innerHTML = intelCards(site);
  $("resBox").showModal();
  $("resBody").scrollTop = 0;
}
