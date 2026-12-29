// The map screen: a globe to drag round and a list of towns and known sites by travel time.
import { CONFIG } from "./config.js";
import { SITES, arc, travelDays } from "./map.js";
import { mapView, incoming } from "./match.js";
import { $, ART, match, state, orders, placeName } from "./shared.js";
import { freeToSend, trip } from "./rules.js";
import { openSend, planned, unsend } from "./march.js";
import { render } from "./town.js";
import { summary, showIntel, age } from "./intel.js";
import { units, count } from "./cards.js";

const canvas = $("globe"), box = $("mapBox"), ctx = canvas.getContext("2d");
const sprite = new Image();
sprite.onload = () => draw();
sprite.src = ART.townCenter;

const view = { lat: 0, lon: 0 };   // the point facing me, in radians
let towns = [], chosen = null;     // chosen is a site number
let width = 0, height = 0, radius = 0, turning = 0;

const home = () => towns.find(t => t.seat === 0);
const townAt = site => towns.find(t => t.site === site);
// The view that looks straight at a site, or halfway between two.
const facing = (a, b = a) => {
  const [x, y, z] = unitLength(mix(SITES[a], SITES[b], 1, 1));
  return { lat: Math.asin(y), lon: Math.atan2(x, z) };
};
const days = n => `${n} ${n === 1 ? "day" : "days"}`;
const capital = word => word[0].toUpperCase() + word.slice(1);
// My army ordered or marching to a site, and the armies coming at me from one.
const sending = site => planned(site) || state.armies.find(a => a.to === site && !a.loot);
const threat = site => incoming(match, 0).find(a => match.towns[a.seat].state.site === site);
const seen = site => match.towns[0].seen[site];
const holds = site => seen(site)?.relics?.artifacts || 0;   // as last seen

// Where a point of the sphere lands on the canvas. z is below 0 on the far side.
function project([x, y, z]) {
  const east = x * Math.cos(view.lon) - z * Math.sin(view.lon);
  const near = x * Math.sin(view.lon) + z * Math.cos(view.lon);
  const up = y * Math.cos(view.lat) - near * Math.sin(view.lat);
  return { x: width / 2 + radius * east, y: height / 2 - radius * up, z: y * Math.sin(view.lat) + near * Math.cos(view.lat) };
}

// A line over the surface. The parts on the far side are left out.
function line(points) {
  ctx.beginPath();
  let drawing = false;
  points.map(project).forEach(p => {
    if (p.z >= 0) drawing ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    drawing = p.z >= 0;
  });
  ctx.stroke();
}

const mix = (a, b, wa, wb) => a.map((v, i) => v * wa + b[i] * wb);
const unitLength = v => { const n = Math.hypot(...v) || 1; return v.map(c => c / n); };

// The circle of points a given angle from a site.
function ring(site, degrees) {
  const c = SITES[site], a = degrees * Math.PI / 180;
  const u = unitLength(Math.abs(c[1]) < 0.9 ? [c[2], 0, -c[0]] : [0, -c[2], c[1]]);
  const v = [c[1] * u[2] - c[2] * u[1], c[2] * u[0] - c[0] * u[2], c[0] * u[1] - c[1] * u[0]];
  return Array.from({ length: 121 }, (_, i) => {
    const t = i / 120 * 2 * Math.PI, side = mix(u, v, Math.cos(t), Math.sin(t));
    return mix(c, side, Math.cos(a), Math.sin(a));
  });
}

function text(value, x, y, color = "#4a2f27") {
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#fffdf6";
  ctx.strokeText(value, x, y);
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function draw() {
  if (!box.open || !radius) return;
  const ratio = window.devicePixelRatio || 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = ctx.lineCap = "round";

  ctx.beginPath();
  ctx.arc(width / 2, height / 2, radius, 0, 2 * Math.PI);
  ctx.fillStyle = "#b7dc8e";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#8a5a3b";
  ctx.stroke();

  // grid lines, so the turning shows
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255,255,255,.55)";
  const point = (lat, lon) => [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  const steps = Array.from({ length: 73 }, (_, i) => i / 72);
  for (let i = 0; i < 8; i++) line(steps.map(s => point((s - .5) * Math.PI, i * Math.PI / 4)));
  for (const lat of [-60, -30, 0, 30, 60]) line(steps.map(s => point(lat * Math.PI / 180, s * 2 * Math.PI)));

  // how far one and two days reach from my town
  const reach = [1, 2].map(n => ({ n, points: ring(home().site, n * CONFIG.map.degreesPerDay) }));
  ctx.setLineDash([7, 6]);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#2f7a6b";
  reach.forEach(r => line(r.points));
  if (chosen !== null && chosen !== home().site) {
    const a = SITES[home().site], b = SITES[chosen];
    ctx.setLineDash([2, 7]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#c94a55";
    line(steps.map(s => unitLength(mix(a, b, 1 - s, s))));
  }
  // armies: mine going out in brown, anyone's coming at me in red
  const route = (from, to, color) => {
    ctx.strokeStyle = color;
    line(steps.map(s => unitLength(mix(SITES[from], SITES[to], 1 - s, s))));
  };
  ctx.setLineDash([12, 6]);
  ctx.lineWidth = 4;
  SITES.forEach((_, site) => { if (site !== home().site && sending(site)) route(home().site, site, "#8a5a3b"); });
  incoming(match, 0).forEach(a => route(match.towns[a.seat].state.site, home().site, "#d92c3c"));
  ctx.setLineDash([]);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "800 11px Nunito, system-ui, sans-serif";

  // sites and towns, the far ones first
  SITES.map((p, site) => ({ site, ...project(p) })).filter(p => p.z > 0).sort((a, b) => a.z - b.z).forEach(p => {
    const town = townAt(p.site), depth = 0.6 + 0.4 * p.z;
    const size = town ? { small: 28, medium: 36, large: 44 }[town.size] * depth : 0;
    if (p.site === chosen || town?.seat === 0) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, town ? size * 0.62 : 10, 0, 2 * Math.PI);
      ctx.fillStyle = town?.seat === 0 ? "#ffd23f" : "rgba(255,253,246,.7)";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.site === chosen ? "#c94a55" : "#b97d0a";
      ctx.stroke();
    }
    if (!town) {
      const visited = seen(p.site) || sending(p.site);
      ctx.beginPath();
      ctx.arc(p.x, p.y, (visited ? 6 : 4) * depth, 0, 2 * Math.PI);
      ctx.fillStyle = visited ? "#8a5a3b" : "#8a7a4a";
      ctx.fill();
      if (visited && p.z > 0.3) text(placeName(p.site), p.x, p.y + 13);
      return;
    }
    ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
    if (p.z > 0.08) {
      const name = town.seat === 0 ? "You" : town.alias;
      text(`${threat(p.site) ? "⚠️ " : ""}${name}${town.score ? ` ★${town.score}` : ""}`, p.x, p.y + size / 2 + 7);
    }
  });
  // a gem over every place last seen holding an artifact
  SITES.forEach((point, site) => {
    if (!holds(site) || site === home().site) return;
    const p = project(point);
    if (p.z <= 0.05) return;
    ctx.beginPath();
    const y = p.y - (townAt(site) ? 20 : 12);
    [[0, -9], [7, -2], [0, 8], [-7, -2]].forEach(([dx, dy], i) => i ? ctx.lineTo(p.x + dx, y + dy) : ctx.moveTo(p.x + dx, y + dy));
    ctx.closePath();
    ctx.fillStyle = "#b98cf0";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#4b2a7a";
    ctx.stroke();
  });
  reach.forEach(({ n, points }) => {
    const top = points.map(project).filter(p => p.z > 0.15).sort((a, b) => a.y - b.y)[0];
    if (top) text(days(n), top.x, top.y, "#2f7a6b");
  });
}

// News of armies to or from a site, if there is any.
function news(site) {
  const coming = threat(site), mine = sending(site);
  return (coming ? `<br><b class="bad">Their army attacks you on day ${coming.arrive}</b>` : "")
    + (mine ? `<br><b>${units(mine)} ${planned(site) ? "ordered here" : "marching here"}${mine.soldiers ? `: ${mine.intent}` : ""}</b>` : "");
}

function info() {
  if (chosen === null) return `Drag to turn. Tap a town or site.<br>Rings show 1 and 2 days away.`;
  const town = townAt(chosen), away = travelDays(home().site, chosen);
  const known = summary(chosen);
  const intel = known ? `<br>${known} <button type="button" data-intel>Details</button>` : "";
  if (!town) return `${known ? placeName(chosen) : "Unexplored site"}: ${days(away)} each way${intel}${news(chosen)}`;
  const about = `${capital(town.size)} town, ${count(town.score, "point")}`;
  return town.seat === 0 ? `${town.alias}: your town<br>${about}` : `${town.alias}: ${days(away)} each way<br>${about}${intel}${news(chosen)}`;
}

function list() {
  const from = home().site;
  // Every town, and every site I have been to or am headed for.
  const sites = SITES.map((_, site) => site).filter(site => townAt(site) || seen(site) || sending(site))
    .sort((a, b) => arc(from, a) - arc(from, b));
  $("townList").innerHTML = `<div class="row names"><span>Town</span><span>Size</span><span>Points</span><span>Travel</span></div>`
    + sites.map(site => {
      const t = townAt(site), mine = t?.seat === 0;
      const flags = `${threat(site) ? " ⚠️" : ""}${!mine && sending(site) ? " ⚔️" : ""}`;
      const looked = seen(site)?.scout || seen(site)?.visit;
      const gem = !mine && holds(site) ? " <i class=i-artifact></i>" : "";
      return `<button type="button" class="row ${mine ? "you" : ""} ${site === chosen ? "on" : ""}" data-site="${site}">
      <span>${t ? t.alias : placeName(site)}${mine ? " (you)" : ""}${gem}${flags}${t && looked ? `<small>${seen(site).scout ? "Scouted" : "Visited"} ${age(Math.max(seen(site).scout?.day ?? 0, seen(site).visit?.day ?? 0))}</small>` : ""}</span>${t
        ? `<span>${capital(t.size)}</span><span>${t.score}</span>`
        : `<span class="wide">${looked ? `Seen ${age(Math.max(seen(site).scout?.day ?? 0, seen(site).visit?.day ?? 0))}` : "Unexplored"}</span>`}<span>${mine ? "Home" : days(travelDays(from, site))}</span></button>`;
    }).join("");
}

function choose(site) {
  chosen = site;
  $("siteInfo").innerHTML = info();
  sendButton();
  scoutButtons();
  document.querySelectorAll("#townList button").forEach(el => el.classList.toggle("on", +el.dataset.site === site));
  draw();
}

// Turns the globe until a site faces me.
function turnTo(site) {
  cancelAnimationFrame(turning);
  const from = { ...view }, to = facing(site), began = performance.now();
  const lon = Math.atan2(Math.sin(to.lon - from.lon), Math.cos(to.lon - from.lon));   // the short way round
  const still = window.matchMedia("(prefers-reduced-motion:reduce)").matches;
  const step = now => {
    const t = still ? 1 : Math.min(1, Math.max(0, now - began) / 350), ease = t * (2 - t);
    view.lat = from.lat + (to.lat - from.lat) * ease;
    view.lon = from.lon + lon * ease;
    draw();
    if (t < 1) turning = requestAnimationFrame(step);
  };
  turning = requestAnimationFrame(step);
}

function fit() {
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  radius = Math.max(0, Math.min(width, height) / 2 - 14);   // room for towns at the rim
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  draw();
}

// Soldiers can be sent to anywhere but home.
function sendButton() {
  $("mapSend").disabled = match.over || chosen === null || chosen === home().site;
  $("mapSend").textContent = chosen !== null && planned(chosen) ? "Change orders" : "Send units";
}

// Scouts sent with a single tap: as many as it takes for each thing they can see. A second tap takes
// a lone party back.
const { detail, artifacts } = CONFIG.scouting;
const PARTIES = [1, detail, artifacts];
const scoutButton = n => $(`mapScout${n}`);
const lone = (order, scouts) => order?.scouts === scouts && !order.soldiers;

// What that many scouts add to what fewer would see.
const sees = town => town ? ["their units", "+ buildings, stores", "+ Feat, artifacts"] : ["guards", "+ resources", "+ artifacts"];

function scoutButtons() {
  const away = chosen !== null && chosen !== home().site;
  const order = away ? planned(chosen) : null;
  const ordered = order?.scouts || 0;
  const free = away ? freeToSend(state, orders, chosen, "scouts") - ordered : 0;
  const shut = match.over || !away || trip(state, chosen).arrive > CONFIG.days + 1;
  const labels = sees(away && townAt(chosen));

  PARTIES.forEach((n, i) => {
    // One more scout can always be added. A party is only topped up to its number.
    const more = n === 1 ? 1 : n - ordered;
    const undo = lone(order, n);
    const short = away && more > 0 && free < more;
    const text = undo ? `Unsend ${count(n, "scout")}`
      : n === 1 && ordered ? "Add a scout"
      : ordered && more > 0 ? `Make it ${count(n, "scout")}`
      : short ? (n === 1 ? "No scouts free" : `Under ${n} free`)
      : `Send ${count(n, "scout")}`;
    scoutButton(n).disabled = shut || (!undo && (more <= 0 || short));
    scoutButton(n).innerHTML = `${text}<small>${labels[i]}</small>`;
  });
}

// Brings the order to the chosen place up to `scouts`, or takes back a lone party of that many.
function sendScouts(scouts) {
  const order = planned(chosen);
  if (lone(order, scouts)) unsend(chosen);
  else if (order) order.scouts = scouts === 1 ? order.scouts + 1 : Math.max(scouts, order.scouts);
  else orders.march.push({ to: chosen, soldiers: 0, scouts, intent: "loot" });
  render();
  refresh();
}

function refresh() {
  list();
  choose(chosen);
}

// `site` opens the map already looking at that place.
export function openMap(site) {
  towns = mapView(match);
  chosen = typeof site === "number" ? site : null;
  // Opened on another place, the globe shows the way there from home, so both are in sight.
  Object.assign(view, chosen === null ? facing(home().site) : facing(...[home().site, chosen]));
  box.showModal();
  refresh();
  $("townList").scrollTop = 0;
  fit();
}

// ---------- Dragging and tapping ----------
let start = null, moved = false;

canvas.addEventListener("pointerdown", e => {
  if (!e.isPrimary) return;
  cancelAnimationFrame(turning);
  start = { x: e.clientX, y: e.clientY, lat: view.lat, lon: view.lon };
  moved = false;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", e => {
  if (!start || !e.isPrimary) return;
  const dx = e.clientX - start.x, dy = e.clientY - start.y;
  if (!moved && Math.hypot(dx, dy) < 8) return;   // a small wobble is still a tap
  moved = true;
  view.lon = start.lon - dx / radius;
  view.lat = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, start.lat + dy / radius));
  draw();
});
canvas.addEventListener("pointerup", e => {
  if (!start || !e.isPrimary) return;
  start = null;
  if (moved) return;
  const edge = canvas.getBoundingClientRect();
  const near = SITES.map((p, site) => ({ site, ...project(p) }))
    .filter(p => p.z > 0)
    .map(p => ({ site: p.site, far: Math.hypot(p.x - (e.clientX - edge.left), p.y - (e.clientY - edge.top)) - (townAt(p.site) ? 10 : 0) }))
    .sort((a, b) => a.far - b.far)[0];   // towns are a little easier to hit
  choose(near && near.far < 22 ? near.site : null);
});
canvas.addEventListener("pointercancel", () => start = null);

$("mapButton").addEventListener("click", () => openMap());
$("mapSend").addEventListener("click", () => openSend(chosen, refresh));
PARTIES.forEach(n => scoutButton(n).addEventListener("click", () => sendScouts(n)));
$("mapClose").addEventListener("click", () => box.close());
$("mapHome").addEventListener("click", () => { choose(null); turnTo(home().site); });
$("townList").addEventListener("click", e => {
  const row = e.target.closest("button");
  if (!row) return;
  choose(+row.dataset.site);
  turnTo(+row.dataset.site);
});
if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => box.open && fit()).observe(canvas);

$("siteInfo").addEventListener("click", e => { if (e.target.closest("[data-intel]")) showIntel(chosen); });
