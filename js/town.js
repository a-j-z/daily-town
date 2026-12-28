// The town view with its top and bottom bars.
import { CONFIG } from "./config.js";
import { TILES, isFeat, unit, population, queued, storageCap, available, checkUpgrade, resolveTown, armySize, away, artifactsOwned } from "./rules.js";
import { incoming } from "./match.js";
import { $, RESOURCES, ART, match, state, orders, reports, tut, save } from "./shared.js";
import { select, showReport, renderPlan, showResource } from "./panels.js";
import { openMap } from "./globe.js";

// ---------- Top bar, town and bottom bar ----------
// What the next Feat stage that isn't ordered yet needs, and which of it is there.
function needs() {
  const stage = state.levels.featSite + queued(orders, "featSite");
  const cost = CONFIG.featStages[stage], held = state.artifacts, owned = artifactsOwned(state);
  const item = (icon, text, met, label) => `<span class="${met ? "met" : ""}" aria-label="${label}">${icon}${text}</span>`;
  if (!cost) return owned ? `<p class="needs">${item("<i class=i-artifact></i>", owned, true, `${owned} artifacts held`)}</p>` : "";
  const left = available(state, orders), want = CONFIG.featArtifacts[stage] || 0;
  return `<p class="needs"><b>Next:</b>${Object.entries(cost).map(([r, n]) =>
    item(RESOURCES[r][0], n, left[r] >= n, `${n} ${r}`)).join("")}${want || owned
    ? item("<i class=i-artifact></i>", want ? `${held}/${want}` : held, held >= want, `${held} of ${want} artifacts at home`) : ""}</p>`;
}

export function render() {
  const stages = CONFIG.featStages;
  $("day").textContent = `Day ${state.day} of ${CONFIG.days}`;
  const used = (state.day - 1) / (CONFIG.days - 1);   // green, then yellow, then red
  $("dayFill").style.cssText = `width:${state.day / CONFIG.days * 100}%;background:hsl(${120 * (1 - used)},72%,50%)`;
  $("feat").innerHTML = `<div class="featInfo">
    <h2><span>The Feat</span><span>${state.levels.featSite} of ${stages.length}</span></h2>
    <small>Finish by day ${CONFIG.days}, ahead of ${CONFIG.bots.length} rivals.</small>
    <div class="stages" aria-hidden="true">${stages.map((_, i) =>
      `<span class="${i < state.levels.featSite ? "done" : ""}"></span>`).join("")}</div>${needs()}</div>
    <button type="button">${state.levels.featSite < stages.length ? "Build" : "View"}</button>`;

  $("town").innerHTML = `` + TILES.filter(t => !tut || tut.show.includes(t.id)).map(t => {
    const level = state.levels[t.id], target = level + queued(orders, t.id);
    const can = !checkUpgrade(state, orders, t.id).reason;
    const badge = `<b class="${can ? "yes" : "no"}">${target > level ? `${level}→${target}` : level}${can ? " ▲" : ""}</b>`;
    const look = t.makes || (t.type === "featSite" ? "site" : "building");
    return `<button type="button" class="tile ${look}" data-id="${t.id}" style="grid-area:${t.row}/${t.col}"
      aria-label="${t.name}${level ? `, ${unit(t)} ${level}` : ""}, ${can ? "can upgrade now" : "cannot upgrade now"}"><img src="${ART[isFeat(t) ? "feat" + level : t.type]}" alt="">${level || target || isFeat(t) ? badge : ""}${orders.upgrades.includes(t.id) ? `<em title="Upgrading"><i class=i-hammer></i></em>` : ""}</button>`;
  }).join("");

  const cap = storageCap(state.levels.storage);
  const left = available(state, orders);
  const preview = resolveTown(state, orders).report;   // my town only
  const width = n => Math.min(100, n / cap * 100);
  const columns = Object.entries(RESOURCES).map(([id, [icon, name]], i) => {
    const have = left[id];
    const r = preview && preview.resources.find(x => x.res === id);
    return `<button type="button" class="res" data-res="${id}" aria-label="${name}: ${have} of ${cap}${r ? `, tomorrow ${r.after}` : ""}. Show details"${preview ? "" : " disabled"}><span>${icon} ${have}</span>
      <div class="bar${r && r.lost ? " full" : ""}">${r ? `<i class="soon" style="width:${width(Math.max(have, r.after))}%"></i>` : ""}<i style="width:${width(r ? Math.min(have, r.after) : have)}%"></i></div>
      ${r ? `<small>Next day<br><span class="${r.lost || (id === "grain" && preview.army.deserted) ? "warn" : r.after < have ? "down" : ""}">${r.after >= have ? "+" : "−"}${Math.abs(r.after - have)} → ${r.after}${r.lost || (id === "grain" && preview.army.deserted) ? `<b class="flag" title="Warning">!</b>` : ""}</span></small>` : ""}</button>`;
  }).join("");
  const pop = population(state.levels), popNext = pop + orders.upgrades.length;
  const trend = (now, then) => then === now ? now : `${now} → ${then}`;
  const scouts = state.scouts + away(state, "scouts");
  const scoutsNext = preview ? preview.army.scouts.after + preview.army.scouts.away : scouts;
  $("bar").innerHTML = `<div class="stock"><div class="people${scouts || scoutsNext ? " many" : ""}">
      <span><i class=i-people></i> <em>Population</em> ${trend(pop, popNext)}</span>
      <span><i class=i-soldier></i> <em>Army</em> ${trend(armySize(state), preview ? preview.army.soldiers.after + preview.army.soldiers.away : armySize(state))}${away(state) ? `<small>${away(state)} away</small>` : ""}</span>
      ${scouts || scoutsNext ? `<span><i class=i-scout></i> <em>Scouts</em> ${trend(scouts, scoutsNext)}${away(state, "scouts") ? `<small>${away(state, "scouts")} away</small>` : ""}</span>` : ""}
    </div><div class="resrow">${columns}</div></div><div class="actions"><button type="button" id="reports">Reports</button>
    <button type="button" id="plan"><i class=i-moon></i> Plan</button></div>`;

  // the next army due at my town, if one can be seen
  const next = tut || state.over ? null : incoming(match, 0)[0];
  $("alarm").hidden = !next;
  if (next) {
    $("alarm").textContent = `⚠️ Attack on day ${next.arrive}`;
    $("alarm").dataset.site = match.towns[next.seat].state.site;
  }

  renderPlan(preview, columns);
  save();
}

// ---------- Tap and drag ----------
const map = $("map");
export const pan = { x: 0, y: 0 };
let start = null, moved = false;

export function place() {
  const town = $("town");
  // The map fills the screen. The town is centred in the space between the top and bottom bars.
  const space = map.parentElement.getBoundingClientRect();
  const x = space.left + space.width / 2, y = space.top + space.height / 2;
  town.style.left = `${x}px`;
  town.style.top = `${y}px`;
  // Keep the middle of that space within the town so it can't get lost.
  const limitX = town.offsetWidth / 2, limitY = town.offsetHeight / 2;
  pan.x = Math.max(-limitX, Math.min(limitX, pan.x));
  pan.y = Math.max(-limitY, Math.min(limitY, pan.y));
  town.style.transform = `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px))`;
  // keep the grass squares lined up with the town
  map.style.backgroundPosition = `${x + pan.x}px ${y + pan.y}px`;
}

map.addEventListener("pointerdown", e => {
  if (!e.isPrimary) return;
  start = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  moved = false;
});
map.addEventListener("pointermove", e => {
  if (!start || !e.isPrimary) return;
  const dx = e.clientX - start.x, dy = e.clientY - start.y;
  if (!moved && Math.hypot(dx, dy) < 8) return;   // a small wobble is still a tap
  if (!moved) map.setPointerCapture(e.pointerId);
  moved = true;
  pan.x = start.panX + dx;
  pan.y = start.panY + dy;
  place();
});
["pointerup", "pointercancel"].forEach(type => map.addEventListener(type, () => start = null));
map.addEventListener("click", e => {
  if (moved && e.detail !== 0) return;             // that was a drag
  select(e.target.closest(".tile")?.dataset.id);   // tapping grass closes the panel
});

$("feat").addEventListener("click", e => { if (e.target.closest("button")) select("featSite"); });
$("alarm").addEventListener("click", () => openMap(+$("alarm").dataset.site));
$("bar").addEventListener("click", e => {
  if (e.target.closest("#reports")) return showReport(reports.length - 1);
  const res = e.target.closest(".res");
  if (res) return showResource(res.dataset.res);
  // the plan always opens at the top
  if (e.target.closest("#plan")) { select(); $("planBox").showModal(); $("planBody").scrollTop = 0; }
});
// the space changes when a bar grows, for instance when the tutorial card appears
if (typeof ResizeObserver !== "undefined") {
  const watch = new ResizeObserver(place);
  watch.observe(map);
  watch.observe(map.parentElement);
}
