# Game previews (`#/c/<cid>/preview/<mid>`)

A page for every game still to be played with both teams known: chance at tip-off, recent form, head to head,
players to watch and the season side by side. All of it is worked out in the browser from the competition's
results and box scores (`assets/app4zs_preview.js`); no new data file.

Keep these together:

- `hasPreview(g)` decides which games have one. `prerender.js` writes a page for each of them.
- The box score address of such a game shows the preview too (`app5_rest.js`, `app4t_meta.js`, `worker.js`).
- Once the game is final its preview page is no longer written: `worker.js` sends the address on to the box score.
- Links in: schedule rows, Home (next game and Coming up), the MBL page, the team page's "Next" line and the
  pre-game live screen.
- "Head to head" and "Recent form" match a team by `teamKey` + squad, within the same sex and age group.
