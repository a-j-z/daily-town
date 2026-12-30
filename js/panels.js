// Building panels, the plan and the daily reports.
import { CONFIG } from "./config.js";
import { TILES, UNITS, TRAINING, upkeepOf, produced, storageCap, times, population, typeOf, isFeat, unit, unitCost, queued, totalCost, checkUpgrade, checkTrain, away, available, stored, onOffer, resolveTown, featCost } from "./rules.js";
import { incoming, myOffers } from "./match.js";
import { $, RESOURCES, ART, featArt, match, state, orders, reports, tut } from "./shared.js";
import { card, cells, table, resourceName, goods, count, editable } from "./cards.js";
import { scoutCards } from "./intel.js";
import { marchCards, homeCards, incomingCard, awayCard, battleCard, unsend, openSend } from "./march.js";
import { openMap } from "./globe.js";
import { openMarket, untake } from "./market.js";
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
  return `<p class="step">Each stage is 1 point, and so is each artifact you hold. Killing rivals' units earns points too. The most points at the end of day ${CONFIG.days} wins. Everyone sees your total, but not what it is made of.</p>`
    // The stages go on without end: those built or planned, and the next two.
    + Array.from({ length: target + 2 }, (_, i) => {
      const cost = featCost(i + 1);
      let need = 1;
      while (storageCap(need) < Math.max(...Object.values(cost))) need++;
      return `<p><strong>Stage ${i + 1}</strong> ${i < built ? "✅ Built" : i < target ? "<i class=i-hammer></i> Planned" : ""}<br>${costText(cost)}${need > 1 ? `. Needs storage level ${need}` : ""}</p>`;
    }).join("")
    + `<p><i class=i-artifact></i> <strong>Artifacts at home: ${state.artifacts}.</strong> They lie on empty sites behind guards. ${CONFIG.scouting.artifacts} scouts can find one, then a conquering army takes it. Rivals can take yours the same way.</p>`;
}

// ---------- Cards and tables, shared by the plan, reports and panels ----------
const costTable = (title, cost) => table([title, "Amount"], Object.entries(cost).map(([r, n]) => [resourceName(r), n]));
// What has been paid is shown taken away.
const spentTable = cost => table(["Resources spent", "Amount"], Object.entries(cost).map(([r, n]) => [resourceName(r), n ? `−${n}` : n]));
const lookOf = t => t.makes ? "field" : "build";

function changeTable(t, from, to) {
  const both = (label, value) => [label, value(from), value(to)];
  const rows = [];
  if (t.makes) rows.push(both(`${RESOURCES[t.makes][1]} per day`, produced));
  else if (t.type === "storage") rows.push(both("Storage per resource", storageCap));
  else if (t.type === "townCenter") rows.push(both("Level limit for others", l => l + CONFIG.levelsAboveTownCenter));
  else if (t.type === "barracks") UNITS.forEach(k => Object.keys(CONFIG.units[k].cost)
    .forEach(r => rows.push(both(`${RESOURCES[r][1]} per ${k.slice(0, -1)}`, l => unitCost(k, l)[r]))));
  else rows.push(both("Feat stages", l => l));
  rows.push(both(`Population (${CONFIG.populationUpkeep} grain each)`, l => l));
  return table(["Changes", "Before", "After"], rows);
}

function upgradeCard(id, from, to, cancel) {
  const t = typeOf(id);
  return card(lookOf(t), `<img class="thumb" src="${isFeat(t) ? featArt(to) : ART[t.type]}" alt="">${t.name}: ${unit(t)} ${from} → ${to}`,
    changeTable(t, from, to) + spentTable(totalCost(t, from, to)),
    cancel ? `<button type="button" data-cancel="${id}" aria-label="Cancel ${t.name} ${unit(t)} ${to}">✕</button>` : "");
}

// One card per kind of unit that something happened to.
const UNIT_NAMES = { soldiers: "Soldiers", scouts: "Scouts" };
function armyCard(army, kind, planning) {
  const a = army[kind], name = kind.slice(0, -1);
  const fell = a.fell + a.fellAway, moved = a.sent || a.back;
  if (!a.trained && !a.deserted && !fell && !moved) return "";
  const { upkeep } = CONFIG.units[kind];
  const before = a.before + a.awayBefore, after = a.after + a.away;
  const out = a.awayBefore || a.away;
  // In the plan, a card with training on it leads to the barracks.
  const { data, link } = planning && a.trained && !tut ? editable(`data-edit="train" data-kind="${kind}"`) : { data: "", link: "" };
  return card("troops", `<i class=i-${name}></i>${UNIT_NAMES[kind]}: ${before} → ${after}`,
    table(["Changes", "Before", "After"], [["At home", a.before, a.after], ...(out ? [["Away", a.awayBefore, a.away]] : []),
      ["Grain they eat a day", before * upkeep, after * upkeep]])
    + (a.trained ? spentTable(a.cost) : "")
    + (a.trained && fell ? `<p>${a.trained} trained.</p>` : "")
    + (fell ? `<p class="warn">${fell} fell in battle.</p>` : "")
    + (a.deserted ? `<p class="warn">${a.deserted} left: not enough grain</p>` : "") + link,
    planning && a.trained ? `<button type="button" data-train="-1" data-unit="${kind}" aria-label="Cancel 1 ${name}">✕</button>` : "", data);
}

// ---------- Trade ----------
// Today's trade orders, each tappable to go to the market.
function tradeOrders({ day, trade }) {
  const order = (title, rows, note, attribute, name) => {
    const { data, link } = tut ? { data: "", link: "" } : editable(`data-edit="market"`);
    return card("trade", title, table([], rows) + note + link,
      `<button type="button" ${attribute} aria-label="${name}">✕</button>`, data);
  };
  const posted = trade.offer && order("⇄ Your new offer",
    [["You give", goods(trade.offer.give, trade.offer.amount)], ["You ask", goods(trade.offer.want, trade.offer.ask)]],
    `<p>Others can take it for ${CONFIG.trade.days} days, starting tomorrow. Until then the ${trade.offer?.give} stays in your storage, where raiders can take it.</p>`,
    "data-unoffer", "Remove your offer");
  const taken = trade.accept.map(o => order("⇄ Taking an offer",
    [["You pay", goods(o.want, o.ask)], ["You get", goods(o.give, o.amount)], ["Arrives", `day ${day + o.days}`]],
    `<p>Goods change hands after the fighting. If either town has been raided, the trade shrinks to match.</p>`,
    `data-untake="${o.id}"`, "Cancel taking this offer"));
  // Offers of mine that run out tonight.
  const ending = tut ? [] : myOffers(match, 0).filter(o => o.left === 1).map(o => card("trade", "⇄ Offer ends tonight",
    `<p>If nobody takes your offer of ${goods(o.give, o.amount)} for ${goods(o.want, o.ask)}, your ${o.give} is free to spend again tomorrow.</p>`));
  return (posted || "") + taken.join("") + ending.join("");
}

// What a deal or a failed one says to me. `short` and `mine` say whose goods ran low.
function tradeLine(e, when) {
  const offered = goods(e.give, e.amount);
  if (e.kind === "sold") return `<strong>Your offer was taken:</strong> ${goods(e.want, e.price)} for your ${goods(e.give, e.goods)}. ${when(e.arrive)}`
    + (e.short ? `<br><span class="warn">The offer was for ${e.amount}, but ${e.short === "me" ? `you no longer had it all` : `the other town couldn't pay in full`}, so the trade shrank to match.</span>` : "");
  if (e.kind === "bought") return `<strong>You paid ${goods(e.want, e.price)}</strong> for ${goods(e.give, e.goods)}. ${when(e.arrive)}`
    + (e.short ? `<br><span class="warn">The offer was for ${e.amount}, but ${e.short === "me" ? `you could no longer pay in full` : `the other town no longer had it all`}, so the trade shrank to match.</span>` : "");
  if (e.kind === "off") return e.mine
    ? `<strong>Your offer of ${offered} is cancelled.</strong> A town took it, but you had no ${e.give} left.`
    : `<strong>The offer of ${offered} you took is cancelled:</strong> the other town had no ${e.give} left. You paid nothing.`;
  if (e.kind === "unpaid") return e.mine
    ? `<strong>Trade cancelled:</strong> you had no ${e.want} left to pay for the offer of ${offered}.`
    : `<strong>Trade cancelled:</strong> a town took your offer of ${offered} but had no ${e.want} left to pay. ${e.open ? "The offer is still open." : "The offer has now ended."}`;
  if (e.kind === "expired") return `Nobody took your offer, so your ${goods(e.give, e.amount)} is free to spend again.`;
  return `Another town got the offer of ${offered}, being closer or winning a draw. You paid nothing.`;
}

// What happened in the market on a day, as one card.
function tradeCard({ day, trade }) {
  const when = arrive => arrive <= day + 1 ? "It has arrived." : `It arrives on day ${arrive}.`;
  const { offer, events, arrived } = trade;
  const lines = [
    ...(offer ? [`You posted an offer: ${goods(offer.give, offer.amount)} for ${goods(offer.want, offer.ask)}.`] : []),
    ...events.map(e => tradeLine(e, when)),
    // Goods from deals made on earlier days.
    ...arrived.filter(s => s.sent < day).map(s => `${goods(s.res, s.amount)} arrived from a trade.`)
  ];
  return lines.length ? card("trade", "⇄ Market", lines.map(l => `<p>${l}</p>`).join("")) : "";
}

// Shut until tapped. Its heading still says how the amount changed, and flags any loss.
// The rows come in the order the rules apply them, each with the amount left after it:
// orders are paid, raiders take, armies get home, production, upkeep, then the storage limit.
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
    ...some("Sent in trade", -(r.sent || 0)),
    ...some("Brought home", r.brought),
    ...some("Trade goods arrived", r.goods),
    row("Production", r.made),
    ...some("Population upkeep", -(r.popAte || 0)),
    ...some("Unit upkeep", -(r.eaten || 0)),
    ...some(`<span class="warn">Lost, storage full</span>`, -r.lost)
  ], ["Total", "", r.after])
    + (r.held ? `<p>${r.held} of it is on offer: you can't spend it, but raiders can take it.</p>` : "");
}

function resourceCard(r, army) {
  const losses = [r.taken && `raiders took ${r.taken}`, r.lost && `${r.lost} lost, storage full`].filter(Boolean).join(", ");
  return `<details class="card amount" data-res="${r.res}"><summary class="cardHead"><span>${resourceName(r.res)}</span>
    <span class="change">${r.before} → ${r.after}</span>${losses ? `<small class="warn">${losses}</small>` : ""}</summary>`
    + resourceTable(r, army) + `</details>`;
}

// Things that happened in the world that every town hears of.
function newsCard(news) {
  if (!news?.length) return "";
  return card("news", "📣 World news", news.map(({ score, seats }) => {
    const names = [...seats].sort((a, b) => a - b).map(s => s === 0 ? "You" : match.towns[s].alias);
    const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
    const are = names.length > 1 || seats[0] === 0 ? "are" : "is";
    return `<p><strong>${who}</strong> ${are} the first to reach ${count(score, "point")}.</p>`;
  }).join(""));
}
const sentBy = army => army.soldiers.sent || army.scouts.sent ? { soldiers: army.soldiers.sent, scouts: army.scouts.sent } : null;
const battleCards = report => (report.battles || []).map(b => battleCard(b, sentBy(report.army))).join("");

// Battles come first in a report, then the news.
const dayCards = (report, planning) =>
  (battleCards(report) + scoutCards(report.scouted || []) + newsCard(report.news) + incomingCard(report.incoming)
    + report.finished.map(f => upgradeCard(f.id, f.from, f.level, planning)).join("")
    + UNITS.map(k => armyCard(report.army, k, planning)).join("")
    // Once armies have gone, the battle and scout cards tell what they did.
    + (planning ? marchCards(report.departed || [], !tut) : "")
    + homeCards(report.returned || [], planning)
    + (planning ? tradeOrders(report) : tradeCard(report))
    || `<p>${planning ? "Nothing planned yet. Tap a building or field to upgrade it, the barracks to train soldiers or the empty plot to build the Feat." : "A quiet day: no upgrades, training or marching."}</p>`)
  // The plan leaves resources out: the cards along the bottom show them.
  + (planning ? "" : "<hr>" + report.resources.map(r => resourceCard(r, report.army)).join(""));

const ordinal = n => n + (["st", "nd", "rd"][((n + 90) % 100 - 10) % 10 - 1] || "th");

function standingsHtml(rows) {
  const { place } = rows.find(r => r.seat === 0);
  const shared = rows.filter(r => r.place === place).length > 1;
  return `<div class="rank place${Math.min(place, 4)}"><small>${shared ? "Tied for" : "You placed"}</small><b>${ordinal(place)}</b></div>
    <table class="standings"><tr><th>#</th><th>Town</th><th>Points</th><th>Battle pts</th><th>Pop.</th><th>Resources</th></tr>${rows.map(r =>
      `<tr class="${r.seat === 0 ? "you" : ""}">${cells([r.place, r.seat === 0 ? `${r.alias}<small>You</small>` : r.alias,
        `${r.score}<small>${r.feat} Feat<br>${r.artifacts} <i class=i-artifact></i> ${r.might} <i class=i-might></i></small>`, r.battle, r.population, r.resources])}</tr>`).join("")}</table>
    <p class="ties">Most points wins. Ties go to total battle points, then defense.</p>`;
}

function summaryHtml(report) {
  const mine = report.standings.find(r => r.seat === 0);
  return `<div class="summary"><img class="trophy" src="${featArt(mine.feat)}" alt=""><h3>You scored ${count(mine.score, "point")}</h3>
    ${standingsHtml(report.standings)}
    <button type="button" class="act" id="again">Play again</button></div>`
    + newsCard(report.news) + battleCards(report) + scoutCards(report.scouted || []);
}

// ---------- Building and field panel ----------
function panelCards(t) {
  const level = state.levels[t.id], target = level + queued(orders, t.id);
  const { cost } = checkUpgrade(state, orders, t.id);
  return (target > level ? upgradeCard(t.id, level, target, true) : "")
    + card(`${lookOf(t)} next`, `Next ${unit(t)}: ${target} → ${target + 1}`,
      changeTable(t, target, target + 1) + costTable("Cost", cost));
}

// Buttons sit at the bottom of the panel. Messages go above them so they never move.
function panelButtons(t) {
  const level = state.levels[t.id], target = level + queued(orders, t.id);
  const { reason } = checkUpgrade(state, orders, t.id);
  const button = (text, data, off, look = "") =>
    `<button type="button" class="act ${look}" ${data} ${off ? "disabled" : ""}>${text}</button>`;
  const messages = reason ? [`${isFeat(t) ? "Feat" : "Upgrade"}: ${reason}`] : [];
  const rows = `<div class="actRow">${button(`<i class=i-hammer></i> ` + (isFeat(t) ? `Build stage ${target + 1}` : `Upgrade to ${target + 1}`), `data-upgrade="${t.id}"`, reason)}</div>`;
  return messages.map(m => `<p class="warn">${m}</p>`).join("") + rows;
}

// Order or take back units, right on their card.
function trainButtons(kind) {
  const one = checkTrain(state, orders, 1, kind), five = checkTrain(state, orders, 5, kind);
  const ordered = orders[TRAINING[kind]], name = kind.slice(0, -1);
  const step = (n, off) => `<button type="button" class="act ${n < 0 ? "less" : ""}" data-train="${n}" data-unit="${kind}"
    aria-label="${n < 0 ? "Remove" : "Train"} ${count(Math.abs(n), name)}" ${off ? "disabled" : ""}>${n < 0 ? "−" : "+"}${Math.abs(n)}</button>`;
  const reason = one.reason ? `Training: ${one.reason}` : five.reason ? `+5: ${five.reason}` : "";
  return `<div class="actRow stepper">${step(-5, ordered < 5)}${step(-1, ordered < 1)}${step(1, one.reason)}${step(5, five.reason)}</div>`
    + (reason ? `<p class="warn">${reason}</p>` : "");
}

// The card a kind of unit is trained on.
function unitCard(kind) {
  const { upkeep, attack, defense, carry } = CONFIG.units[kind];
  const have = state[kind], n = orders[TRAINING[kind]], { cost } = checkTrain(state, orders, 1, kind);
  const gone = away(state, kind), all = have + gone;
  return card("troops", `<i class=i-${kind.slice(0, -1)}></i>${UNIT_NAMES[kind]}: ${have}${n ? ` → ${have + n}` : ""}${gone ? ` <small>+ ${gone} away</small>` : ""}`,
    trainButtons(kind)
    + table(["Army", "Now", "With plan"], [[UNIT_NAMES[kind], all, all + n], ["Grain they eat a day", all * upkeep, (all + n) * upkeep]])
    + costTable(`Each ${kind.slice(0, -1)} costs`, cost)
    + table(["Strength", ""], [["Attacking", attack], ["Defending", defense], ["Carries", carry]])
    + (n ? spentTable(times(cost, n)) : ""), "", `data-card="${kind}"`);
}

function armyHtml() {
  const farms = TILES.filter(t => t.makes === "grain")
    .reduce((sum, t) => sum + produced(state.levels[t.id] + queued(orders, t.id)), 0);
  const people = (population(state.levels) + orders.upgrades.length) * CONFIG.populationUpkeep;
  const eaten = upkeepOf(state) + UNITS.reduce((sum, k) => sum + orders[TRAINING[k]] * CONFIG.units[k].upkeep, 0);
  return UNITS.map(unitCard).join("")
    + marchCards(orders.march, true) + awayCard()
    + (tut ? "" : `<div class="actRow"><button type="button" class="act" data-open="map">Send units (map)</button></div>`)
    + `<p>Units eat grain every day, even while away. With your plan, farms make ${farms}, population eats ${people} and units eat ${eaten}.</p>`
    + `<p>Scouts look at other places. One sees who is home at a town, or the guards at a site. ${CONFIG.scouting.detail} or more also see buildings and resources, ${CONFIG.scouting.artifacts} or more artifacts. At home they catch scouts who don't outnumber them.</p>`
    + (queued(orders, "barracks") ? `<p>The cheaper price starts after the barracks upgrade finishes.</p>` : "");
}

// An army that lands tonight, and what it could carry off if it wins.
function attackWarning() {
  const tonight = incoming(match, 0).filter(a => a.arrive === state.day + 1);
  if (!tonight.length) return "";
  const names = tonight.map(a => match.towns[a.seat].alias).join(" and ");
  const open = Object.entries(stored(state, orders)).filter(([, n]) => n > 0).map(([r, n]) => `${n} ${r}`);
  const offered = Object.keys(onOffer(state)).length || orders.offer || orders.accept.length
    ? " That includes goods in your trades." : "";
  const held = state.artifacts ? ` If they come to conquer and win, they can take your ${state.artifacts === 1 ? "artifact" : "artifacts"}.` : "";
  return `<strong>⚠️ ${names} attacks tonight</strong>${open.length ? `Raiders could take ${open.join(", ")}. Spend it or defend it.${offered}` : "You have no resources left to take."}${held} `;
}

// ---------- Plan ----------
export function renderPlan(preview, columns) {
  $("planRes").innerHTML = columns;
  const leaving = preview ? preview.army.deserted : 0;
  const attack = preview && !tut ? attackWarning() : "";
  $("planWarn").hidden = !leaving && !attack;
  $("planWarn").innerHTML = attack + (leaving ? `<strong>⚠️ Units who will leave: ${leaving}</strong>Not enough grain to feed them. ${orders.train || orders.trainScouts ? "Cancel training or upgrade a farm." : "Upgrade a farm."} ` : "");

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
const behind = off => document.querySelector("header").inert = $("map").inert = $("mapButton").inert = $("marketButton").inert = $("alarm").inert = off;
export function select(id) {
  if (id !== selected) $("panelText").scrollTop = 0;
  selected = id;
  const t = TILES.find(x => x.id === id);
  document.querySelectorAll(".tile").forEach(el => el.classList.toggle("selected", el.dataset.id === id));
  if (!t) { behind(false); if ($("panel").open) $("panel").close(); return; }
  const level = state.levels[t.id];
  $("panelTitle").textContent = isFeat(t) ? `The Feat: ${count(level, "stage")}` : `${t.name}, level ${level}`;
  $("panelText").innerHTML = `<div class="hero"><img src="${isFeat(t) ? featArt(level) : ART[t.type]}" alt=""></div>`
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
  const order = e.target.closest("[data-edit]");
  if (order && (!button || button.classList.contains("edit"))) return openSend(+order.dataset.to, () => select(selected));
  if (!button) return;
  const { upgrade, cancel, train, unit: kind, unsend: to, open } = button.dataset;
  if (open === "map") { select(); return openMap(); }
  if (to !== undefined) unsend(+to);
  if (train > 0 && !checkTrain(state, orders, +train, kind).reason) orders[TRAINING[kind]] += +train;
  if (train < 0 && orders[TRAINING[kind]] >= -train) orders[TRAINING[kind]] += +train;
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
// The barracks, scrolled to one kind of unit.
function openTraining(kind) {
  $("planBox").close();
  select("barracks");
  const text = $("panelText"), unitsCard = text.querySelector(`[data-card="${kind}"]`);
  text.scrollTop += unitsCard.getBoundingClientRect().top - text.getBoundingClientRect().top - 8;
}

$("planBody").addEventListener("click", e => {
  const button = e.target.closest("button");
  // Anywhere on an order's card, except its ✕, opens the place to change it.
  const order = e.target.closest("[data-edit]");
  if (order && (!button || button.classList.contains("edit"))) {
    if (order.dataset.edit === "march") return openSend(+order.dataset.to, () => {});
    if (order.dataset.edit === "market") { $("planBox").close(); return openMarket(); }
    return openTraining(order.dataset.kind);
  }
  if (!button) return;
  const { train, unit: kind, cancel, unsend: to, untake: offer } = button.dataset;
  if (button.dataset.unoffer !== undefined) orders.offer = null;
  else if (offer !== undefined) untake(+offer);
  else if (train) orders[TRAINING[kind]]--;
  else if (to !== undefined) unsend(+to);
  else if (cancel) orders.upgrades.splice(orders.upgrades.lastIndexOf(cancel), 1);
  render();
  place();
});
