// Building panels, the plan and the daily reports.
import { CONFIG } from "./config.js";
import { TILES, produced, storageCap, times, population, typeOf, isFeat, unit, soldierCost, queued, totalCost, checkUpgrade, checkTrain, armySize, away, available, protectedAmount, resolveTown } from "./rules.js";
import { incoming } from "./match.js";
import { $, RESOURCES, ART, match, state, orders, reports, tut } from "./shared.js";
import { card, cells, table, resourceName } from "./cards.js";
import { marchCard, homeCard, incomingCard, awayCard, battleCard, unsend } from "./march.js";
import { openMap } from "./globe.js";
import { render, place } from "./town.js";

export let selected;   // id of the tile whose panel is open
const costText = cost => Object.entries(cost)
  .map(([r, n]) => `${RESOURCES[r][0]} ${n} ${r}`).join(", ");

function detail(t) {
  const level = state.levels[t.id];
  if (t.makes) return `Makes ${produced(level)} ${t.makes} a day`;
  if (t.type === "storage") return `Holds ${storageCap(level)} of each resource`;
  if (t.type === "townCenter") return `Other buildings can reach level ${level + CONFIG.levelsAboveTownCenter}`;
  if (isFeat(t)) return featHtml();
  return armyHtml(level);
}

function featHtml() {
  const built = state.levels.featSite, target = built + queued(orders, "featSite");
  return `<p class="step">Finish all ${CONFIG.featStages.length} stages by the end of day ${CONFIG.days}.</p>` + CONFIG.featStages.map((cost, i) => {
    let need = 1;
    while (storageCap(need) < Math.max(...Object.values(cost))) need++;
    return `<p><strong>Stage ${i + 1}</strong> ${i < built ? "✅ Built" : i < target ? "<i class=i-hammer></i> Planned" : ""}<br>${costText(cost)}${need > 1 ? `. Needs storage level ${need}` : ""}</p>`;
  }).join("");
}

// ---------- Cards and tables, shared by the plan, reports and panels ----------
const costTable = (title, cost) => table([title, "Amount"], Object.entries(cost).map(([r, n]) => [resourceName(r), n]));
const lookOf = t => t.makes ? "field" : "build";

function changeTable(t, from, to) {
  const both = (label, value) => [label, value(from), value(to)];
  const rows = [];
  if (t.makes) rows.push(both(`${RESOURCES[t.makes][1]} per day`, produced));
  else if (t.type === "storage") rows.push(both("Storage per resource", storageCap));
  else if (t.type === "townCenter") rows.push(both("Level limit for others", l => l + CONFIG.levelsAboveTownCenter));
  else if (t.type === "barracks") Object.keys(CONFIG.soldier.cost)
    .forEach(r => rows.push(both(`${RESOURCES[r][1]} per soldier`, l => soldierCost(l)[r])));
  else rows.push(both("Feat stages", l => l));
  rows.push(both(`Population (${CONFIG.populationUpkeep} grain each)`, l => l));
  return table(["Changes", "Before", "After"], rows);
}

function upgradeCard(id, from, to, cancel) {
  const t = typeOf(id);
  return card(lookOf(t), `<img class="thumb" src="${ART[isFeat(t) ? "feat" + to : t.type]}" alt="">${t.name}: ${unit(t)} ${from} → ${to}`,
    changeTable(t, from, to) + costTable("Resources spent", totalCost(t, from, to)),
    cancel ? `<button type="button" data-cancel="${id}" aria-label="Cancel ${t.name} ${unit(t)} ${to}">✕</button>` : "");
}

function armyCard(a, cancel) {
  const fell = (a.fell || 0) + (a.fellAway || 0), moved = a.sent || a.back;
  if (!a.trained && !a.deserted && !fell && !moved) return "";
  const { upkeep } = CONFIG.soldier;
  const before = a.before + (a.awayBefore || 0), after = a.after + (a.away || 0);
  const out = a.awayBefore || a.away;
  return card("troops", `<i class=i-soldier></i>Soldiers: ${before} → ${after}`,
    table(["Changes", "Before", "After"], [["At home", a.before, a.after], ...(out ? [["Away", a.awayBefore, a.away]] : []),
      ["Grain they eat a day", before * upkeep, after * upkeep]])
    + (a.trained ? costTable("Resources spent", a.cost) : "")
    + (a.trained && fell ? `<p>${a.trained} trained.</p>` : "")
    + (fell ? `<p class="warn">${fell} fell in battle.</p>` : "")
    + (a.deserted ? `<p class="warn">${a.deserted} left: not enough grain</p>` : ""),
    cancel && a.trained ? `<button type="button" data-train="-1" aria-label="Cancel 1 soldier">✕</button>` : "");
}

// Shut until tapped. Its heading still says how the amount changed, and flags any loss.
// The rows come in the order the rules apply them, each with the amount left after it:
// orders are paid, raiders take, armies get home, production, the storage limit, then upkeep.
function resourceTable(r, army) {
  const units = army.cost[r.res] || 0;
  let running = r.before;
  const row = (label, change) => {
    running += change;
    return [label, change < 0 ? `−${-change}` : `+${change}`, `→ ${running}`];
  };
  const some = (label, change) => change ? [row(label, change)] : [];
  return table([], [
    ["Starting amount", "", r.before],
    ...some("Spent on upgrades", units - r.spent),
    ...some("Spent on units", -units),
    ...some(`<span class="warn">Taken by raiders</span>`, -(r.taken || 0)),
    ...some("Brought home", r.brought),
    row("Production", r.made),
    ...some(`<span class="warn">Lost, storage full</span>`, -r.lost),
    ...some("Population upkeep", -(r.popAte || 0)),
    ...some("Unit upkeep", -(r.eaten || 0))
  ], ["Total", "", r.after]);
}

function resourceCard(r, army, planning) {
  const losses = planning ? ""   // the plan has its own warning for these
    : [r.taken && `raiders took ${r.taken}`, r.lost && `${r.lost} lost, storage full`].filter(Boolean).join(", ");
  return `<details class="card amount" data-res="${r.res}"><summary class="cardHead"><span>${resourceName(r.res)}</span>
    <span class="change">${r.before} → ${r.after}</span>${losses ? `<small class="warn">${losses}</small>` : ""}</summary>`
    + resourceTable(r, army) + `</details>`;
}

// Things that happened in the world that every town hears of.
function newsCard(news) {
  if (!news?.length) return "";
  return card("news", "📣 World news", news.map(({ stage, seats }) => {
    const names = [...seats].sort((a, b) => a - b).map(s => s === 0 ? "You" : match.towns[s].alias);
    const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
    const are = names.length > 1 || seats[0] === 0 ? "are" : "is";
    return `<p><strong>${who}</strong> ${are} the first to reach Feat stage ${stage}.</p>`;
  }).join(""));
}
const battleCards = report => (report.battles || []).map(b => battleCard(b, report.army.sent)).join("");

// Battles come first in a report, then the news.
const dayCards = (report, planning) =>
  (battleCards(report) + newsCard(report.news) + incomingCard(report.incoming)
    + report.finished.map(f => upgradeCard(f.id, f.from, f.level, planning)).join("") + armyCard(report.army, planning)
    + (report.departed || []).map(a => marchCard(a, planning)).join("")
    + (report.returned || []).map(a => homeCard(a, planning)).join("")
    || `<p>${planning ? "Nothing planned yet. Tap a building or field to upgrade it, the barracks to train soldiers or the empty plot to build the Feat." : "A quiet day: no upgrades, training or marching."}</p>`)
  + "<hr>" + (planning ? `<h3 class="resTitle">Resources for tomorrow</h3>` : "") + report.resources.map(r => resourceCard(r, report.army, planning)).join("");

const ordinal = n => n + (["st", "nd", "rd"][((n + 90) % 100 - 10) % 10 - 1] || "th");

function standingsHtml(rows) {
  const { place } = rows.find(r => r.seat === 0);
  const shared = rows.filter(r => r.place === place).length > 1;
  return `<div class="rank place${Math.min(place, 4)}"><small>${shared ? "Tied for" : "You placed"}</small><b>${ordinal(place)}</b></div>
    <table class="standings"><tr><th>#</th><th>Town</th><th>Feat</th><th>Army</th><th>Population</th><th>Resources</th></tr>${rows.map(r =>
      `<tr class="${r.seat === 0 ? "you" : ""}">${cells([r.place, r.seat === 0 ? `${r.alias}<small>You</small>` : r.alias,
        r.feat, r.army, r.population, r.resources])}</tr>`).join("")}</table>
    <p class="ties">Ranked by each column from left to right.</p>`;
}

function summaryHtml(report) {
  const built = state.levels.featSite, all = CONFIG.featStages.length;
  return `<div class="summary"><img class="trophy" src="${ART["feat" + built]}" alt=""><h3>${built === all ? "You built the Feat!" : "The Feat is unfinished"}</h3>
    ${standingsHtml(report.standings)}
    <button type="button" class="act" id="again">Play again</button></div>`
    + newsCard(report.news) + battleCards(report);
}

// ---------- Building and field panel ----------
function panelCards(t) {
  const level = state.levels[t.id], target = level + queued(orders, t.id);
  const { cost, maxed } = checkUpgrade(state, orders, t.id);
  return (target > level ? upgradeCard(t.id, level, target, true) : "")
    + (maxed ? "" : card(`${lookOf(t)} next`, `Next ${unit(t)}: ${target} → ${target + 1}`,
      changeTable(t, target, target + 1) + costTable("Cost", cost)));
}

// Buttons sit at the bottom of the panel. Messages go above them so they never move.
function panelButtons(t) {
  const level = state.levels[t.id], target = level + queued(orders, t.id);
  const { reason, maxed } = checkUpgrade(state, orders, t.id);
  const button = (text, data, off, look = "") =>
    `<button type="button" class="act ${look}" ${data} ${off ? "disabled" : ""}>${text}</button>`;
  const messages = reason ? [`${isFeat(t) ? "Feat" : "Upgrade"}: ${reason}`] : [];
  const rows = `<div class="actRow">${button(maxed ? "Highest reached" : `<i class=i-hammer></i> ` + (isFeat(t) ? `Build stage ${target + 1}` : `Upgrade to ${target + 1}`), `data-upgrade="${t.id}"`, reason)}</div>`;
  return messages.map(m => `<p class="warn">${m}</p>`).join("") + rows;
}

// Order or take back units, right on their card.
function trainButtons() {
  const one = checkTrain(state, orders), five = checkTrain(state, orders, 5);
  const step = (n, off) => `<button type="button" class="act ${n < 0 ? "less" : ""}" data-train="${n}"
    aria-label="${n < 0 ? "Remove" : "Train"} ${Math.abs(n)} ${Math.abs(n) > 1 ? "soldiers" : "soldier"}" ${off ? "disabled" : ""}>${n < 0 ? "−" : "+"}${Math.abs(n)}</button>`;
  const reason = one.reason ? `Training: ${one.reason}` : five.reason ? `+5: ${five.reason}` : "";
  return `<div class="actRow stepper">${step(-5, orders.train < 5)}${step(-1, orders.train < 1)}${step(1, one.reason)}${step(5, five.reason)}</div>`
    + (reason ? `<p class="warn">${reason}</p>` : "");
}

function armyHtml() {
  const { upkeep } = CONFIG.soldier;
  const have = state.soldiers, n = orders.train, { cost } = checkTrain(state, orders);
  const farms = TILES.filter(t => t.makes === "grain")
    .reduce((sum, t) => sum + produced(state.levels[t.id] + queued(orders, t.id)), 0);
  const people = (population(state.levels) + orders.upgrades.length) * CONFIG.populationUpkeep;
  const all = armySize(state), gone = away(state);
  return card("troops", `<i class=i-soldier></i>Soldiers: ${have}${n ? ` → ${have + n}` : ""}${gone ? ` <small>+ ${gone} away</small>` : ""}`,
    trainButtons()
    + table(["Army", "Now", "With plan"], [["Soldiers", all, all + n], ["Grain they eat a day", all * upkeep, (all + n) * upkeep]])
    + costTable("Each soldier costs", cost)
    + (n ? costTable("Resources spent", times(cost, n)) : ""))
    + orders.march.map(m => marchCard(m, true)).join("") + awayCard()
    + (tut ? "" : `<div class="actRow"><button type="button" class="act" data-open="map">Send soldiers (map)</button></div>`)
    + `<p>Each soldier eats ${upkeep} grain every day, even while away. With your plan, farms make ${farms}, population eats ${people} and soldiers eat ${(all + n) * upkeep}.</p>`
    + (queued(orders, "barracks") ? `<p>The cheaper price starts after the barracks upgrade finishes.</p>` : "");
}

// An army that lands tonight, and what it could carry off if it wins.
function attackWarning() {
  const tonight = incoming(match, 0).filter(a => a.arrive === state.day + 1);
  if (!tonight.length) return "";
  const names = tonight.map(a => match.towns[a.seat].alias).join(" and ");
  const safe = protectedAmount(state.levels.storage + queued(orders, "storage"));
  const open = Object.entries(available(state, orders)).filter(([, n]) => n > safe).map(([r, n]) => `${n - safe} ${r}`);
  return `<strong>⚠️ ${names} attacks tonight</strong>${open.length ? `Raiders could take ${open.join(", ")}. Spend it or defend it. ` : "All your resources are protected. "}`;
}

// ---------- Plan ----------
export function renderPlan(preview, columns) {
  $("planRes").innerHTML = columns;
  const leaving = preview ? preview.army.deserted : 0;
  const attack = preview && !tut ? attackWarning() : "";
  $("planWarn").hidden = !leaving && !attack;
  $("planWarn").innerHTML = attack + (leaving ? `<strong>⚠️ Soldiers who will leave: ${leaving}</strong>Not enough grain to feed them. ${orders.train ? "Cancel training or upgrade a farm." : "Upgrade a farm."} ` : "");

  $("next").disabled = state.over;
  $("next").innerHTML = state.over ? "Game over" : "<i class=i-sun></i> Next day";
  $("planTitle").innerHTML = state.over ? `<span class="ribbon">The game is over</span>`
    : `<span class="ribbon">Done for the day?</span><small>You’ll have more resources tomorrow.</small>`;
  const opened = [...$("planBody").querySelectorAll("details[open]")].map(d => d.dataset.res);
  $("planBody").innerHTML = preview ? dayCards(preview, true) : `<p>The game is over.</p>`;
  $("planBody").querySelectorAll("details").forEach(d => d.open = opened.includes(d.dataset.res));
}

// ---------- One resource, from the cards along the bottom ----------
// The same table as in the plan: what happens to it between now and tomorrow.
export function showResource(res) {
  const preview = resolveTown(state, orders).report;
  if (!preview) return;   // the game is over, so there is no tomorrow
  $("resTitle").innerHTML = `${RESOURCES[res][1]} tomorrow`;
  $("resBody").innerHTML = card("amount", resourceName(res), resourceTable(preview.resources.find(r => r.res === res), preview.army));
  $("resBox").showModal();
}
$("resClose").addEventListener("click", () => $("resBox").close());
$("resBox").addEventListener("click", e => { if (e.target === $("resBox")) $("resBox").close(); });   // a tap outside
$("planRes").addEventListener("click", e => {
  const button = e.target.closest(".res");
  if (button) showResource(button.dataset.res);
});

// ---------- Opening and closing the panel ----------
// The panel isn't a modal one, so that the bottom bar stays in use. This switches off what it covers.
const behind = off => document.querySelector("header").inert = $("map").inert = $("mapButton").inert = $("alarm").inert = off;
export function select(id) {
  if (id !== selected) $("panelText").scrollTop = 0;
  selected = id;
  const t = TILES.find(x => x.id === id);
  document.querySelectorAll(".tile").forEach(el => el.classList.toggle("selected", el.dataset.id === id));
  if (!t) { behind(false); if ($("panel").open) $("panel").close(); return; }
  const level = state.levels[t.id];
  $("panelTitle").textContent = isFeat(t) ? `The Feat: ${level} of ${CONFIG.featStages.length} stages` : `${t.name}, level ${level}`;
  $("panelText").innerHTML = `<div class="hero"><img src="${ART[isFeat(t) ? "feat" + level : t.type]}" alt=""></div>`
    + (isFeat(t) ? panelCards(t) + detail(t) : detail(t) + panelCards(t));
  $("panelActions").innerHTML = panelButtons(t);
  behind(true);
  if (!$("panel").open) $("panel").show();
}

$("close").addEventListener("click", () => select());
$("panel").addEventListener("close", () => select());
document.addEventListener("keydown", e => { if (e.key === "Escape" && $("panel").open) select(); });
if (typeof ResizeObserver !== "undefined")
  new ResizeObserver(() => $("panel").style.setProperty("--bar-h", $("bar").offsetHeight + 8 + "px")).observe($("bar"));

// ---------- Reports ----------
let shown = 0;

export function showReport(index) {
  select();
  shown = index;
  const report = reports[index];
  $("reportTitle").textContent = report ? (report.over ? "Game over" : `What happened on day ${report.day}`) : "Reports";
  $("reportBody").innerHTML = !report ? `<p>No reports yet. Open Plan and press Next day to get your first one.</p>`
    : report.standings ? summaryHtml(report) : dayCards(report);
  $("reportCount").textContent = report ? `${index + 1} of ${reports.length}` : "";
  const tabs = $("dayTabs");
  tabs.innerHTML = reports.map((r, i) =>
    `<button type="button" data-day="${i}" class="${i === index ? "on" : ""}" aria-current="${i === index}">Day ${r.day}</button>`).join("");
  $("older").disabled = index <= 0;
  $("newer").disabled = index >= reports.length - 1;
  if (!$("reportBox").open) $("reportBox").showModal();
  $("reportBody").scrollTop = 0;
  const on = tabs.querySelector?.(".on");   // keep the chosen day in view
  if (on) tabs.scrollLeft = on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2;
}

const panelTap = e => {
  const button = e.target.closest("button");
  if (!button) return;
  const { upgrade, cancel, train, unsend: to, open } = button.dataset;
  if (open === "map") { select(); return openMap(); }
  if (to !== undefined) unsend(+to);
  if (train > 0 && !checkTrain(state, orders, +train).reason) orders.train += +train;
  if (train < 0 && orders.train >= -train) orders.train += +train;
  if (upgrade && !checkUpgrade(state, orders, upgrade).reason) orders.upgrades.push(upgrade);
  if (cancel) orders.upgrades.splice(orders.upgrades.lastIndexOf(cancel), 1);
  render();
  place();
  select(selected);
};
$("panelText").addEventListener("click", panelTap);
$("panelActions").addEventListener("click", panelTap);

$("dayTabs").addEventListener("click", e => {
  const tab = e.target.closest("button");
  if (tab) showReport(+tab.dataset.day);
});
$("older").addEventListener("click", () => showReport(shown - 1));
$("newer").addEventListener("click", () => showReport(shown + 1));
$("reportClose").addEventListener("click", () => $("reportBox").close());
$("planClose").addEventListener("click", () => $("planBox").close());
$("planBox").addEventListener("close", () => $("planBody").querySelectorAll("details").forEach(d => d.open = false));
$("planBody").addEventListener("click", e => {
  const button = e.target.closest("button");
  if (!button) return;
  const { train, cancel, unsend: to } = button.dataset;
  if (train) orders.train--;
  else if (to !== undefined) unsend(+to);
  else if (cancel) orders.upgrades.splice(orders.upgrades.lastIndexOf(cancel), 1);
  render();
  place();
});
