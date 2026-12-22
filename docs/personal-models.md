# Personal models

Models you made or own (a Blender model of your oven, a scan, a GLB you bought) as products of a `personal` provider. They are personal data like the retailer catalogue:
local to the machine that runs the scene server, never committed, never in a build or a package.

## Folder

`apps/server/local-assets/personal-models/<id>/` (gitignored; `PERSONAL_MODELS_DIR` overrides, `FLAT_PERSONAL_MODELS=off` ignores it; a temporary `LOCAL_ASSETS_DIR=<x>/3d-future` moves it to `<x>/personal-models`).

| File | |
|---|---|
| `model.glb` | binary glTF in the repo conventions: metres, front +z, bottom y=0, footprint centred, at most 40k triangles and 20 MB |
| `meta.json` | `{ "format": "flat-personal-model", name, category, dims: {w,d,h}, colour?, price?, currency?, notes?, source?, created, "personalUseOnly": true }` (`dims` in metres: width x, depth z, height y) |
| `thumb.webp` | optional; served as the product photo |

`<id>` is a lowercase slug (`[a-z0-9][a-z0-9_-]{0,63}`). Make them with `pnpm models:personal add|list|remove` or `pnpm models:blender normalise ... --personal <id>` (see `.claude/skills/model-product/SKILL.md`).
`meta.json` carries the marker `flat-personal-model`, which `scripts/ci/check-no-retailer.mjs` refuses anywhere in the tree, a build or a package (as do `denyDirs: personal-models` and `**/*.glb`).

## Server

`apps/server/src/providers/personal.ts`. It is enabled when the folder exists at start-up (restart the server after the first `add`; no `FLAT_PROVIDERS` entry needed). It reads files only: no network, no politeness queue, nothing cached (an edited model shows on the next request).
It answers the usual product routes: `GET /api/products/search` (the "Personal" chip of the web catalogue, MCP `search_products`), `GET /api/products/personal:<id>`, `GET /api/products/personal:<id>/photo`, and the GLB at
`GET /api/assets/products/personal/<id>.glb`, with the same Origin / `Sec-Fetch-Site` guards as retailer models. Records have `dimsSource: 'user'`, `price` 0 (TTC) unless set, `has3d: true`, `source: 'personal'`.

## `url` of a personal product

A snapshot has no shop page. `ProductSnapshot.url` / `ProductRecord.url` / `photoUrl` accept, besides `http(s)`, the internal reference `local:personal/<id>` (`LocalUrl`, `ProductUrl`, `isLocalUrl` in `@flat/scene`).
Chosen because it is the least invasive: the field stays required and a string, Scene stays `version: 1` (additive: scenes without personal items are unchanged), and no code opens it (the UI hides "Product page" for a `local:` url).
`ProviderId` was already any slug, so `personal` needed no change there.

## In the scene

`item.place` with `productRef { provider: 'personal', sku: '<id>' }`, `mesh { kind: 'provider' }`, `product` snapshot (`url: "local:personal/<id>"`) and dims from `meta.json`; the MCP `place_item` / the web "Add to room" do all of it from the product id `personal:<id>`.
The viewer loads the GLB from `modelOrigin` like any provider model; without a server (Pages, another machine, an embed without `model-origin`) the item falls back to the category stand-in at the same dims.

## Publishing a personal model as own work

A model you made yourself (photo-referenced, logo-free, procedural or flat-colour materials) can be published to the public library as a CC0 "inspiration" model under a generic, brand-free id and name, so the viewer
can use it as a lookalike on the static site: `node scripts/models/own.mjs import <model.glb> <generic_slug>`, a `source.kind: "own"` entry in `scripts/models/manifest-hd.json`, then `node scripts/models/build-hd.mjs --own-only`.
The live scene keeps using the `personal:` ids; the published copy is separate (`own:<slug>`). Never for a model derived from a retailer's own 3D file. Details: `.claude/skills/model-product/SKILL.md`, section 0.
