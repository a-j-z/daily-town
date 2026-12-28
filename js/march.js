// Sending soldiers out, and the cards that tell what marching armies did.
import { CONFIG } from "./config.js";
import { UNITS, headcount, freeToSend, trip } from "./rules.js";
import { $, match, state, orders, placeName } from "./shared.js";
import { pressure } from "./combat.js";
import { card, table, amounts, count, units, relics } from "./cards.js";
import { summary, showIntel, known } from "./intel.js";
import { render } from "./town.js";

const days = n => count(n, "day");
const NAMES = { soldiers: "Soldiers", scouts: "Scouts" };
const INTENTS = {
  loot: ["Loot", "Grab resources and pull back. Some get home even from a stronger side."],
  conquer: ["Conquer", "Fight to the last. Unless you are stronger, all of them are lost."]
};

export const planned = to => orders.march.find(m => m.to === to);
export function unsend(to) { orders.march = orders.march.filter(m => m.to !== to); }

// ---------- The send panel ----------
let draft = null, existing = false, done = () => {};

// Soldiers who must survive to carry one artifact.
const CARRIERS = CONFIG.artifacts.carry / CONFIG.units.soldiers.carry;

// Whether scouts sent alone would be noticed, and what an army can expect.
function hint(to, group, intent) {
  const town = match.towns.some(t => t.state.site === to);
  if (known(to)?.relics?.artifacts && group.soldiers)
    return intent === "conquer" ? `To take an artifact you must beat every defender and have ${CARRIERS} soldiers left to carry it.`
      : "A looting army leaves artifacts behind. Choose Conquer to take one.";
  if (town && group.scouts && !group.soldiers)
    return "Scouts alone go unnoticed if the town has fewer scouts than you send.";
  if (town && group.soldiers && trip(state, to).days > 1) return "They will see your army coming, but not how big it is.";
  return "";
}

function draw() {
  const { to, intent } = draft;
  const max = Object.fromEntries(UNITS.map(k => [k, freeToSend(state, orders, to, k)]));
  const total = headcount(draft);
  const { days: each, arrive, home } = trip(state, to);
  const late = arrive > CONFIG.days + 1;   // the last day's fighting still happens
  const step = (kind, add, label, off) => `<button type="button" class="act ${add === "all" || add < 0 ? "less" : ""}"
    data-unit="${kind}" data-add="${add}" aria-label="${add === "all" ? `Send all ${kind}` : `${add < 0 ? "Remove" : "Add"} ${count(Math.abs(add), kind.slice(0, -1))}`}"
    ${off ? "disabled" : ""}>${label}</button>`;
  const row = k => `<p class="pick"><span><i class=i-${k.slice(0, -1)}></i> ${NAMES[k]}: <b>${draft[k]}</b></span><small>${max[k]} free</small></p>
    <div class="actRow stepper">${step(k, -5, "−5", !draft[k])}${step(k, -1, "−1", !draft[k])}${step(k, 1, "+1", draft[k] >= max[k])}${step(k, 5, "+5", draft[k] >= max[k])}${step(k, "all", "All", draft[k] >= max[k])}</div>`;
  const strength = UNITS.reduce((sum, k) => sum + draft[k] * CONFIG.units[k].attack, 0);
  const carry = UNITS.reduce((sum, k) => sum + draft[k] * CONFIG.units[k].carry, 0);
  const staying = UNITS.map(k => `${max[k] - draft[k]}`);
  const warn = late ? "The game ends before they would get there."
    : !headcount(max) ? "Nobody is free. Train units at the barracks; they can march from the next day."
    : home > CONFIG.days + 1 ? "They won't be home before the game ends, so their loot won't count." : "";
  const seen = summary(to);
  $("sendTitle").textContent = `Send to ${placeName(to)}`;
  $("sendBody").innerHTML = `<p class="when">${days(each)} each way<br>Arrive day ${arrive}, home day ${home}</p>`
    + (warn ? `<p class="warn">${warn}</p>` : "")
    + card("troops", "", UNITS.map(row).join("")
      + table([], [["Attack strength", strength], ["Can carry", carry], ["Left at home", `${count(+staying[0], "soldier")}, ${count(+staying[1], "scout")}`]]))
    + `<div class="actRow choice">${Object.entries(INTENTS).map(([id, [name]]) =>
      `<button type="button" data-intent="${id}" class="${id === intent ? "on" : ""}" aria-pressed="${id === intent}">${name}</button>`).join("")}</div>
    <p>${INTENTS[intent][1]}</p>`
    + (hint(to, draft, intent) ? `<p>${hint(to, draft, intent)}</p>` : "")
    + `<div class="intel"><p>${seen || "You know nothing about this place yet."}</p>${seen ? `<button type="button" data-intel>Details</button>` : ""}</div>`;
  $("sendGo").disabled = late || (!total && !existing);
  $("sendGo").textContent = !total && existing ? "Cancel this march" : total ? `Send ${units(draft)}` : "Choose how many";
}

export function openSend(to, after) {
  const old = planned(to);
  existing = !!old;
  draft = old ? { ...old } : { to, soldiers: 0, scouts: 0, intent: "loot" };
  done = after;
  draw();
  $("sendBox").showModal();
  $("sendBody").scrollTop = 0;
}

$("sendBody").addEventListener("click", e => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.hasAttribute("data-intel")) return showIntel(draft.to);
  const { add, unit, intent } = button.dataset;
  if (add) {
    const max = freeToSend(state, orders, draft.to, unit);
    draft[unit] = add === "all" ? max : Math.max(0, Math.min(max, draft[unit] + +add));
  }
  if (intent) draft.intent = intent;
  draw();
});
$("sendGo").addEventListener("click", () => {
  unsend(draft.to);
  if (headcount(draft)) orders.march.push(draft);
  $("sendBox").close();
  render();
  done();
});
$("sendClose").addEventListener("click", () => $("sendBox").close());

// ---------- Cards for the plan, the reports and the barracks ----------
// An army ordered or just sent. `cancel` adds the button that takes the order back.
export function marchCard(a, cancel) {
  const name = placeName(a.to);
  const when = a.arrive ? a : trip(state, a.to);
  return card("troops", `<i class=i-${a.soldiers ? "soldier" : "scout"}></i>${cancel ? "March" : "Marched"} to ${name}`,
    table([], [...UNITS.filter(k => a[k]).map(k => [NAMES[k], a[k]]), ["Orders", INTENTS[a.intent][0]],
      ["Arrive", `Day ${when.arrive}`], ["Home again", `Day ${when.home}`]]),
    cancel ? `<button type="button" data-unsend="${a.to}" aria-label="Cancel the march to ${name}">✕</button>` : "");
}

export function homeCard(a, coming) {
  const loot = [a.artifacts && relics(a.artifacts), amounts(a.loot)].filter(Boolean).join(", ");
  return card("troops", `<i class=i-${a.soldiers ? "soldier" : "scout"}></i>${coming ? "Coming home" : "Home"} from ${placeName(a.from)}`,
    `<p>${units(a)}${loot ? `, bringing ${loot}` : a.soldiers ? ", empty-handed" : ""}.</p>`);
}

export const incomingCard = list => !list?.length ? "" : card("alarm", "⚠️ An army is on the way",
  list.map(a => `<p><strong>${match.towns[a.seat].alias}</strong> attacks your town on day ${a.arrive}.</p>`).join("")
  + `<p>You can't see how big it is or what it means to do.</p>`);

// Every army now out, for the barracks.
export function awayCard() {
  const rows = state.armies.map(a => [`${placeName(a.to)}<small>${a.loot ? "Coming home" : INTENTS[a.intent][0]}${a.artifacts ? `, ${relics(a.artifacts)}` : ""}</small>`,
    a.soldiers, a.scouts, a.loot ? "—" : `Day ${a.arrive}`, `Day ${a.home}`]);
  return rows.length ? card("troops", "Armies out", table(["Where", "Soldiers", "Scouts", "Arrive", "Home"], rows)) : "";
}

// Why my side lost what it did.
function why(battle, me, others) {
  const S = me.strength, E = Math.round(pressure(me, battle.sides) * S);   // the damage aimed at me
  const split = others.filter(s => s.strength).length > 1;
  const conquest = battle.sides.some(s => s.role === "conquer");
  const share = Math.round(headcount(me.lost) / headcount(me) * 100);
  if (me.role === "defend" && !headcount(me)) return "You had nobody at home, so nothing stood in the way.";
  if (!E) return "There was nobody to fight.";
  const odds = split ? `Your strength was ${S}. The others divided theirs among their enemies, and ${E} of it hit you.`
    : `Your strength was ${S}, theirs ${E}.`;
  if (me.role === "loot") return `${odds} A looting army pulls back instead of fighting to the end: at those odds it loses ${share}%.`;
  if (me.role === "defend" && !conquest) return `${odds} Against raiders a defender loses half as many as a looter would: here ${share}%.`;
  const reason = me.role === "defend" ? "They came to conquer, a fight to the last." : "A conquest is a fight to the last.";
  if (headcount(me) > headcount(me.lost))
    return `${odds} ${reason} You were the strongest, so you survived and lost ${share}%. The further ahead an army is, the smaller its share of losses.`;
  if (!split) return `${odds} ${reason} The side that isn't stronger is wiped out.`;
  const best = others.every(s => s.role === "loot" || s.strength < S);
  return `${odds} ${reason} ${best ? "You were the strongest, but not by enough for anyone to survive."
    : "Only the strongest side survives, so yours was wiped out."}`;
}

// `sent` is how many of my units had marched out before this battle at home.
export function battleCard(battle, sent) {
  const me = battle.sides.find(s => s.seat === 0);
  const others = battle.sides.filter(s => s !== me);
  const attackers = battle.sides.filter(s => s.role !== "defend");
  const name = s => s.seat === 0 ? "You" : s.seat === null ? "Guards" : match.towns[s.seat].alias;
  const guards = battle.sides.find(s => s.seat === null);
  const place = placeName(battle.site);
  const defending = me.role === "defend";
  const spies = !me.soldiers && !defending;
  const title = defending
    ? (attackers.length > 1 ? "Your town was attacked"
      : !attackers[0].soldiers ? `You caught ${name(attackers[0])}'s scouts`
      : `${name(attackers[0])} ${attackers[0].role === "loot" ? "raided" : "tried to conquer"} your town`)
    : spies && battle.town !== null ? `Your scouts were spotted at ${place}`
    : battle.town !== null ? `Your ${me.role === "loot" ? "raid" : "attack"} on ${place}`
    : guards && others.length === 1 ? (me.role === "loot" ? `You raided ${place}` : `You attacked the guards at ${place}`)
    : others.length ? `Fight at ${place}` : `You reached ${place}`;
  const role = { defend: "at home", loot: "looting", conquer: "conquering" };
  const haul = s => [s.artifacts && relics(s.artifacts), amounts(s.took)].filter(Boolean).join(", ");
  const survivors = Object.fromEntries(UNITS.map(k => [k, me[k] - me.lost[k]]));
  let spoils;
  if (defending) spoils = attackers.map(s => {
    const took = haul(s);
    return took ? `${name(s)} took ${took}.` : headcount(s) === headcount(s.lost) ? `None of ${name(s)}'s army survived.` : `${name(s)} took nothing.`;
  }).join(" ");
  else {
    const took = haul(me);
    // Why an artifact that was there to be seen stayed behind.
    const beaten = battle.sides.filter(s => s.role === "defend").every(s => headcount(s) === headcount(s.lost));
    const behind = !battle.left || !survivors.soldiers ? ""
      : me.role === "loot" ? "A looting army leaves artifacts behind. "
      : !beaten ? "The artifact stays while any defender remains. "
      : `Too few survived to carry ${me.artifacts ? "more artifacts" : "the artifact"}: each needs ${CARRIERS} soldiers. `;
    spoils = (battle.town !== null && !others.some(headcount) ? "Nobody was home to defend it. " : "")
      + (!headcount(survivors) ? `None of your ${spies ? "scouts" : "army"} survived.`
        : `${took ? `You took ${took}.` : spies ? "" : "There was nothing you could take."} ${behind}${units(survivors)} will be home on day ${me.home}.`);
  }
  const fought = others.some(headcount);
  const hurt = headcount(me.lost) || (defending && attackers.some(s => s.artifacts || Object.values(s.took).some(Boolean)));
  // A scouts column only when a scout was there to be seen.
  const kinds = UNITS.filter(k => k === "soldiers" || battle.sides.some(s => s[k]));
  const rows = [me, ...others].map(s => [`${name(s)}<small>${s.seat === null ? "on guard" : role[s.role]}</small>`,
    ...kinds.map(k => s[k]), headcount(s.lost), s.strength]);
  const { soldiers: soldier, scouts: scout } = CONFIG.units;
  return card(hurt ? "alarm" : "troops", `⚔️ ${title}`,
    (fought || defending ? table(["Army", ...kinds.map(k => NAMES[k]), "Lost", "Strength"], rows)
      + `<p class="note">A soldier's strength is ${soldier.defense} at home and ${soldier.attack} away.${guards ? " Guards count as soldiers at home." : ""}${kinds.length > 1 ? ` A scout's is ${scout.attack}.` : ""}</p>` : "")
    + (fought || defending ? `<p><strong>Why:</strong> ${why(battle, me, others)}${defending && sent ? ` The ${units(sent)} you sent out had already left.` : ""}</p>` : "")
    + `<p>${spoils}</p>`);
}
