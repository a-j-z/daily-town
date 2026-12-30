// The welcome panel, reset and the hands-on tutorial.
import { CONFIG } from "./config.js";
import { TILES, newState, produced, storageCap, queued, available, battleCost } from "./rules.js";
import { $, ART, match, state, orders, reports, tut, setTown, setMatch, startNewMatch, setSeenHelp, setTut, save } from "./shared.js";
import { render, place, pan } from "./town.js";
import { select, selected } from "./panels.js";

// ---------- Welcome and reset ----------
export function showHelp() {
  const tip = (icon, text) => `<div class="tip">${icon}<p>${text}</p></div>`;
  $("helpBody").innerHTML = `<div class="hero"><img src="${ART.feat3}" alt=""></div>`
    + tip(`<i class=i-hammer></i>`, `<strong>Earn the most points in ${CONFIG.days} days.</strong> Each stage of your architectural feat is a point, and so is each artifact you hold.`)
    + tip(`<i class=i-might></i>`, `<strong>Battles earn points too.</strong> Each rival unit you kill, attacking or defending, is worth its strength in battle points. ${battleCost(1)} of them make your first point, and each point after takes more.`)
    + tip(`<i class=i-soldier></i>`, `<strong>Beat ${CONFIG.bots.length} rival towns.</strong> Everyone can see each other's points. Ties go to whoever has earned the most battle points.`)
    + tip(`<i class=i-artifact></i>`, `Guards keep <strong>artifacts</strong> on empty sites: ${CONFIG.scouting.artifacts} scouts can find one, then a conquering army takes it. Rivals can take yours.`)
    + `<div class="key"><i class=i-moon></i><p><strong>Your orders happen on the next day.</strong> Make your choices, tap <b class="chip planChip">Plan</b> to check them, then tap <b class="chip nextChip">Next day</b>.</p></div>`
    + tip(`<img src="${ART.townCenter}" alt="">`, `Tap any tile in town to see what it does and how to upgrade it. A green level ▲ can be upgraded now, a red one can't. Soldiers are trained at the barracks.`)
    + tip(`<i class=i-grain></i>`, `Orders cost resources, your people and soldiers eat grain, and anything over your storage limit is lost.`)
    + tip(`<i class=i-people></i>`, `Something not clear? Please tell Abdul!`)
    + `<button type="button" class="act cancel" id="restart">Reset everything (new player)</button>`;
  $("helpStart").textContent = state.day === 1 ? "Skip to the game" : "Back to game";
  $("helpBox").showModal();
}

function restart() {
  startNewMatch();
  reports.length = 0;
  pan.x = pan.y = 0;
  $("helpBox").close();
  $("reportBox").close();
  render();
  place();
}

$("help").addEventListener("click", showHelp);
$("helpStart").addEventListener("click", () => $("helpBox").close());
$("helpBox").addEventListener("close", () => { if (!$("helpBox").open) { setSeenHelp(true); save(); } });
$("helpBody").addEventListener("click", e => {
  const button = e.target.closest("#restart");
  if (!button) return;
  if (button.dataset.sure) {
    restart();
    setSeenHelp(false);
    save();
    showHelp();
    $("helpBody").scrollTop = 0;
  }
  else { button.dataset.sure = "1"; button.textContent = "Tap again to erase everything"; }
});
$("reportBody").addEventListener("click", e => { if (e.target.closest("#again")) restart(); });

let real = null;   // the real game, set aside during the tutorial
// ---------- Tutorial ----------
const tile = id => `[data-id="${id}"]`;
const opened = id => () => selected === id;
const closed = id => () => !$(id).open;
const STEPS = [
  { part: 1, show: ["woodcutter1"], allow: tile("woodcutter1"), done: opened("woodcutter1"),
    text: () => "Welcome! This is your town. Tap the woodcutter, a resource field. Its green level ▲ means you can upgrade it now." },
  { part: 1, allow: '[data-upgrade="woodcutter1"]', done: () => queued(orders, "woodcutter1") > 0,
    text: () => `It makes ${produced(1)} wood a day. Level 2 makes ${produced(2)}. Check the cost below, then tap <b>Upgrade to 2</b>.` },
  { part: 1, allow: "#close", done: closed("panel"), text: () => "Ordered! Tap <b>×</b> at the bottom right." },
  { part: 1, next: "Got it",
    text: () => `Look at the bottom. You paid for the upgrade, leaving ${available(state, orders).wood} wood. The arrow shows tomorrow: you'll gain ${produced(2)} wood instead of ${produced(1)}.` },
  { part: 2, show: ["storage"], allow: tile("storage"), done: opened("storage"), text: () => "Buildings upgrade the same way. Tap the new storage." },
  { part: 2, allow: '[data-upgrade="storage"]', done: () => queued(orders, "storage") > 0,
    text: () => `Storage limits how much of each resource you can keep: ${storageCap(1)} now, ${storageCap(2)} at level 2. Anything over is lost. Tap <b>Upgrade to 2</b>.` },
  { part: 2, allow: "#close", done: closed("panel"), text: () => "Tap <b>×</b> to close." },
  { part: 3, allow: "#plan", done: () => $("planBox").open, text: () => "Your orders haven't happened yet. Tap <b>Plan</b>." },
  { part: 3, next: "Got it", text: () => "Plan shows everything set for the next day, what it costs and what you'll have. You can cancel an order with its <b>✕</b>. Scroll to look." },
  { part: 3, allow: "#next", done: () => reports.length > 0, text: () => "Happy with it? Tap <b>Next day</b>. Nothing happens until you do." },
  { part: 3, allow: "#reportClose", done: closed("reportBox"), text: () => "A day passed! This report shows what happened, laid out like the Plan. Scroll, then tap <b>×</b>." },
  { part: 4, show: ["townCenter", "barracks", "farm1"], allow: tile("townCenter"), done: opened("townCenter"), text: () => "Your town grew. Tap the town center." },
  { part: 4, allow: "#close", done: closed("panel"),
    text: () => `Other buildings can only go ${CONFIG.levelsAboveTownCenter} levels above your town center. Upgrade it to go higher. Tap <b>×</b>.` },
  { part: 4, allow: tile("barracks"), done: opened("barracks"), text: () => "Now tap the barracks." },
  { part: 4, allow: '[data-unit="soldiers"][data-train="1"]', done: () => orders.train > 0,
    text: () => `This is where soldiers are trained. Each costs resources once, then eats ${CONFIG.units.soldiers.upkeep} grain every day. Tap <b>+1</b>.` },
  { part: 4, allow: "#close", done: closed("panel"),
    text: () => `Every building and field level also adds a person who eats ${CONFIG.populationUpkeep} grain a day. <i class=i-grain></i> Farms grow grain. If it runs out, soldiers leave. Tap <b>×</b>.` },
  { part: 5, show: TILES.map(t => t.id), allow: "#featPill", done: opened("featSite"),
    text: () => `<b>Your goal:</b> the most points after ${CONFIG.days} days. Each Feat stage is one. Tap the yellow <b>Feat</b> button.` },
  { part: 5, allow: "#close", done: closed("panel"), text: () => "Each stage costs twice the one before, and later ones need bigger storage. Artifacts and battles earn points too. Tap <b>×</b>." },
  { part: 5, next: "Start the real game",
    text: () => `${CONFIG.bots.length} rival towns are building too. Can you finish with the most points? Remember: <b>Plan</b>, then <b>Next day</b>.` }
];

function tutMark() {
  const box = ["panel", "planBox", "reportBox"].map($).find(d => d.open);
  if (box) box.insertBefore($("coach"), box.children[1]);
  else document.querySelector("header").appendChild($("coach"));
  document.querySelectorAll(".glow").forEach(el => el.classList.remove("glow"));
  const { allow } = STEPS[tut.i];
  if (allow) document.querySelectorAll(allow).forEach(el => el.classList.add("glow"));
}

function tutShow() {
  const step = STEPS[tut.i];
  if (step.show) {
    step.show.forEach(id => { if (id !== "featSite" && !state.levels[id]) state.levels[id] = 1; });
    tut.show.push(...step.show);
  }
  document.body.classList.toggle("featOn", step.part === 5);
  render();
  place();
  $("coach").innerHTML = `<div class="coachHead"><i class=i-people></i><span>Tutorial: part ${step.part} of 5</span>
      <span class="dots" aria-hidden="true">${[1, 2, 3, 4, 5].map(n => `<span class="${n <= step.part ? "on" : ""}"></span>`).join("")}</span></div>
    <p>${step.text()}</p>
    <div class="coachFoot"><button type="button" id="tutSkip">Skip tutorial</button>${step.next ? `<button type="button" id="tutNext">${step.next}</button>` : ""}</div>`;
  tutMark();
}

function tutUpdate() {
  if (!tut) return;
  if (STEPS[tut.i].done?.()) { tut.i++; tutShow(); }
  else tutMark();
}

function startTutorial() {
  real = { orders, reports: reports.slice() };   // the match itself is left alone
  setTut({ i: 0, show: [] });
  setSeenHelp(true);
  setTown(newState());
  Object.keys(state.levels).forEach(id => { if (id !== "townCenter" && id !== "storage") state.levels[id] = 0; });
  state.resources = { ...CONFIG.tutorialResources };
  reports.length = 0;
  pan.x = pan.y = 0;
  $("helpBox").close();
  document.body.classList.add("tut");
  tutShow();
}

function endTutorial() {
  setTut(null);
  setMatch(match, real.orders);
  reports.length = 0;
  reports.push(...real.reports);
  ["panel", "planBox", "reportBox", "marketBox"].forEach(id => $(id).close());
  document.body.classList.remove("tut", "featOn");
  document.querySelectorAll(".glow").forEach(el => el.classList.remove("glow"));
  $("coach").innerHTML = "";
  select();
  render();
  place();
}

// Only the highlighted button works during the tutorial.
document.addEventListener("click", e => {
  const button = tut && e.target.closest("button");
  if (button && !button.closest("#coach") && !button.matches(STEPS[tut.i].allow || "nothing")) {
    e.stopPropagation();
    e.preventDefault();
  }
}, true);
document.addEventListener("click", () => setTimeout(tutUpdate, 0));
$("coach").addEventListener("click", e => {
  if (e.target.closest("#tutSkip")) return endTutorial();
  if (!e.target.closest("#tutNext")) return;
  if (tut.i === STEPS.length - 1) return endTutorial();
  tut.i++;
  tutShow();
});
$("tutorial").addEventListener("click", startTutorial);
