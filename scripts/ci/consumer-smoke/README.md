# Consumer smoke test (P12)

A tiny Vite app OUTSIDE the pnpm workspace (it is not in `pnpm-workspace.yaml`) that installs the packed `@flat/scene`,
`@flat/assets` and `@flat/viewer` tarballs with npm and draws the Charme fixture with `<FlatCanvas>`. `pnpm smoke:consumer`
builds the libraries, packs them, runs `check-no-retailer` on the tarballs and on the built app, installs the app under
`.tmp/consumer-smoke/`, type-checks it, builds it, serves it and drives it with headless Chromium (SwiftShader): the
canvas must show non-blank pixels and the console must stay free of errors. The screenshot lands in
`.tmp/consumer-smoke/charme.png`.
