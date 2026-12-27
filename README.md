# Daily Town

A once-a-day town-building strategy game. This is the Step 0 prototype: one town, 30 days.

## Run it

You need [Node.js](https://nodejs.org). There are no packages to install.

    npm run dev

Then open http://localhost:5173 and reload the page after you edit a file. To play on a phone on the same Wi-Fi, run `npm run dev -- --host` and open the address it prints.

GitHub Pages serves these files as they are, with no build step.

## Files

| File | Holds |
|---|---|
| `index.html`, `styles.css` | The page and how it looks |
| `js/config.js` | All game numbers |
| `js/rules.js` | Game rules, including `resolveDay`. No screen code |
| `js/town.js` | Town view, top and bottom bars |
| `js/panels.js` | Building panels, plan, reports |
| `js/tutorial.js` | Welcome, reset, tutorial |
| `js/main.js` | Startup and next day |
| `js/shared.js` | The current game, saving, names and art |
| `assets/` | Images and fonts |

The embedded fonts are covered by `FONT-LICENSES.txt`.
