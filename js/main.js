// Startup and moving to the next day.
import { resolveTown } from "./rules.js";
import { playDay } from "./match.js";
import { $, ART, match, state, orders, reports, seenHelp, tut, setTown, setMatch, save, load } from "./shared.js";
import { render, place } from "./town.js";
import { showReport } from "./panels.js";
import { showHelp } from "./tutorial.js";
import "./globe.js";
import "./march.js";
import "./market.js";

// ---------- Next day ----------
// Resolves the whole match and returns my report. The tutorial has only its practice town.
function nextDay() {
  if (tut) {
    const result = resolveTown(state, orders);
    setTown(result.state);
    return result.report;
  }
  const result = playDay(match, orders);
  if (!result.reports) return null;
  setMatch(result.match);
  const report = result.reports[0];
  if (result.standings) report.standings = result.standings;
  return report;
}

$("next").addEventListener("click", () => {
  if (state.over) return;
  const report = nextDay();
  render();
  place();
  $("planBox").close();
  reports.push(report);
  save();
  showReport(reports.length - 1);
});

// ---------- Start ----------
Object.values(ART).forEach(src => new Image().src = src);   // so sprites appear at once
load();
render();
place();
if (!seenHelp) showHelp();
