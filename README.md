# Daily Town

A once-a-day town-building strategy game. Step 1 is complete: a 30-day match against 7 bots on one map. Step 1.5, making the rules easy to learn, is next.

## Run it

You need [Node.js](https://nodejs.org). There are no packages to install.

    npm run dev

Then open http://localhost:5173 and reload the page after you edit a file. To play on a phone on the same Wi-Fi, run `npm run dev -- --host` and open the address it prints.

GitHub Pages serves these files as they are, with no build step.

## Check it

    npm test                 # rules tests
    npm run sim              # 200 bot matches: speed, replay check, results by strategy
    npm run sim -- 1000 50   # 1000 matches, starting from seed 50

## Files

| File | Holds |
|---|---|
| `index.html`, `styles.css` | The page and how it looks |
| `js/config.js` | All game numbers |
| `js/rules.js` | Town rules, including `resolveTown`. No screen code |
| `js/match.js` | The match: `resolveDay` for all towns, standings. No screen code |
| `js/combat.js` | Fighting and looting |
| `js/march.js` | Send panel, march and battle cards |
| `js/intel.js` | What I know about other places, and scout report cards |
| `js/market.js` | The market screen |
| `js/cards.js` | Card and table builders |
| `js/map.js` | Sites, distances and town placement. No screen code |
| `js/bots.js` | Bot players. No screen code |
| `js/town.js` | Town view, top and bottom bars |
| `js/globe.js` | The map screen |
| `js/panels.js` | Building panels, plan, reports |
| `js/tutorial.js` | Welcome, reset, tutorial |
| `js/main.js` | Startup and next day |
| `js/shared.js` | The current match, saving, names and art |
| `sim.js`, `test/` | Bot matches and rules tests, run with Node |
| `assets/` | Images and fonts |

The embedded fonts are covered by `FONT-LICENSES.txt`.
