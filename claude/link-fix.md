# Addresses with no file of their own (tabs, live screen, second team ids)

Keep these together when changing `prerender.js` or `wrangler.jsonc`:

- `prerender.js` writes `link-map.json` (games, merged player ids, team names) and a few extra pages
  (`stats/…`, `wowy`, `shift`, `compare/lineups`, linked teams missing from a Teams list).
- `worker.js` runs only when a request matches no file. It answers with the nearest real page, retitled, or
  301s a merged player or second team id to the listed one. A new tab type in the app needs its name added
  in `worker.js`, or its links answer 404 again.
- `wrangler.jsonc`: `main`, the `ASSETS` binding and the flag `assets_navigation_has_no_effect` (without the
  flag, browsers get 404.html and the script never runs).
- `autosync/run.py` rebuilds when `worker.js` or `wrangler.jsonc` change.
- `_site/stats/` holds both the prerendered Stats pages and the lineup, clutch and shot data, so `run.py`
  copies the data in with `dirs_exist_ok=True` (without it every build fails).
