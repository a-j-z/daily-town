// Startup and moving to the next day.
import { resolveDay } from "./rules.js";
import { $, ART, state, orders, reports, seenHelp, setGame, save, load } from "./shared.js";
import { render, place } from "./town.js";
import { showReport } from "./panels.js";
import { showHelp } from "./tutorial.js";

// ---------- Next day ----------
$("next").addEventListener("click", () => {
  const result = resolveDay(state, orders);
  if (!result.report) return;
  setGame(result.state);
  render();
  place();
  $("planBox").close();
  reports.push(result.report);
  save();
  showReport(reports.length - 1);
});

// ---------- Start ----------
Object.values(ART).forEach(src => new Image().src = src);   // so sprites appear at once
load();
render();
place();
if (!seenHelp) showHelp();
