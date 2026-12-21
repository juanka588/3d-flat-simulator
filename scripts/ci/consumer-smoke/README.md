# Consumer smoke test (P12)

A tiny Vite app OUTSIDE the pnpm workspace (it is not in `pnpm-workspace.yaml`) that installs the packed `@flat/scene`,
`@flat/assets` and `@flat/viewer` tarballs with npm and draws the Charme fixture with `<FlatCanvas>`. `pnpm smoke:consumer`
builds the libraries, packs them, runs `check-no-retailer` on the tarballs and on the built app, installs the app under
`.tmp/consumer-smoke/`, type-checks it, builds it, serves it and drives it with headless Chromium (SwiftShader): the
canvas must show non-blank pixels and the console must stay free of errors. The screenshot lands in
`.tmp/consumer-smoke/charme.png`.

## Custom element pages (P14)

The same build has two more pages, written in plain TypeScript with no React import:

- `element.html` / `src/element.ts`: `<flat-viewer lighting="evening">` from `@flat/viewer/element`. `run.mjs` asserts that it renders, that the windowless
  rooms (WC, SDB) are lit by their lamps (luminance of the middle of the top view of each, so not black), that a click on the Chambre 1 wardrobe fires `flat-select`,
  that `flyTo('tv-sejour')` moves the camera, that camera keys aimed at the page are not taken, and that a bad `scene-url` shows a readable error with `flat-error`.
- `ha-card.html` / `src/ha-card.ts`: a Home-Assistant-style card (a plain custom element, no Lit, no Home Assistant code) that maps a mocked `hass.states` to a
  `liveState` with a hand-written bindings table. `run.mjs` switches the mocked lights off and checks the picture changes. See `docs/embedding.md`.

Screenshots: `.tmp/consumer-smoke/element-*.png`, `ha-card*.png`.
