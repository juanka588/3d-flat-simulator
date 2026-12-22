---
name: model-product
description: Model a real product (appliance, gadget, built-in unit, e.g. "model my Bosch microwave in 3D", "make a 3D model of the robot vacuum for the flat") as a clean low-poly GLB in headless Blender from exact dimensions plus 1-3 product photos, with a render-and-compare loop, acceptance gates and licence rules. Use when the user wants a 3D model of a specific product for the flat simulator and neural image-to-3D meshes are too noisy or too big.
---
# Model a product in headless Blender

Harness: `scripts/models/blender/` (tracked). One CLI, `pnpm models:blender <render|sheet|normalise|where>` (= `node scripts/models/blender/model.mjs`).
No MCP server and no open port: Blender runs as `blender -b --python`, so the only code executed is the Python you write under `.tmp/`.

## 0. Rules (read first)
- **Scratch** only under `.tmp/<task>/` (never `/tmp`). One folder per product: `.tmp/model-<id>/{photos,vN,final}`.
- **Licence / privacy.** A model traced from a manufacturer or retailer photo is **personal use**: outputs (GLB, thumbs, renders that show the product, `.blend`, photos, the model `.py` if it copies the design) stay under the gitignored `apps/server/local-assets/personal-models/<id>/`. That folder is in `.gitignore` and denied by `scripts/ci/retailer-hosts.json` (`denyDirs`, `**/*.glb`, `**/*.blend`), so `node scripts/ci/check-no-retailer.mjs --worktree` fails if any of it is staged or built. Never write such output into `apps/web/public/models*`, never commit it, never print tokens.
  A model built **from dimensions only** (public niche/standard dims, generic design, no logo, no photo traced) may be published. The committed template is `scripts/models/blender/examples/generic_oven_60.py`.
  **Own-work publishing (only when the user asks).** A model that is the user's own Blender work, **photo-referenced** but **logo-free**, **renamed** to a generic id and name (no brand, series or product code anywhere) and with procedural or flat-colour materials, may be published to the public library as an "inspiration" model under **CC0-1.0** (`source.kind: "own"` in `scripts/models/manifest-hd.json`). Steps: `node scripts/models/own.mjs import <personal model.glb> <generic_slug> [--rename old=new,...]` (scrubs every node / mesh / material / image / extras name, the copyright and generator fields; fails on a brand word; writes `scripts/models/own/<slug>.glb`), add the manifest entry (`slug`, generic `name`, `category`, `dims`, `styleTags`, `source: { kind: "own", author, licence: "CC0-1.0", file }`), then `node scripts/models/build-hd.mjs --own-only` (offline; normalises, thumbnails, writes `apps/web/public/models-hd`, the catalog and `docs/MODELS-CREDITS.md`). The viewer then picks it as a lookalike for items of that category and size (<= 25 % distortion). CI (`scripts/ci/check-models.mjs`, `scripts/models/own.test.mjs`) fails on any word of `scripts/models/brands.mjs` in a public own-work model; the textures must be the model's own procedural images, never a product photo (drop the texture and use a flat colour otherwise). Do not copy `sources.txt`, photos, thumbnails of the product or `model.py` files that name a brand or a URL.
  **Never published, whatever the user says:** a model **derived from a retailer's or manufacturer's own 3D file** (a downloaded GLB / USDZ / glTF of the product, recoloured or not) is retailer content: it stays in `personal-models/` and `check-no-retailer` keeps it out of the repository and the build.
- Personal examples (Deebot T80 OMNI station, Tapo C210, Bosch HBA573BR0 oven) are **not** in the repo; they live in the user's main checkout under `.tmp/twin/blender/skill-draft/examples/` if they want a more detailed pattern (arc bands, visors, lathes). Use `generic_oven_60.py` as the template.
- Frame: X width, Y depth (front = -Y), Z up, metres, origin at the footprint centre on the floor. Blender exports it to glTF with front = +Z, the repo convention.
- Budget: <= 30k tris (aim 3-10k), <= 2 MB (HD tier), PBR principled materials only, no textures, no logo geometry (text costs 1-40k tris; omit it).

## 1. Inputs
1. Spec dims W x D x H in mm (+ sub-part dims: handle depth, robot height, ...). Without a datasheet, say the dims are **unverified** and ask.
2. 1-3 photos, ideally on a white background (front 3/4, side). Save under `.tmp/model-<id>/photos/` and list URLs/origin in `sources.txt`. Read each photo (Read tool), estimate part proportions in px, convert to mm with the known height, and write the numbers in the model's docstring.
3. Blender: `pnpm models:blender where` shows what will run (`$BLENDER`, `/Applications/Blender.app`, Windows Program Files, `blender` on PATH, or `--docker` / `BLENDER_DOCKER=1`, see `tools/blender/README.md`). No Blender and no Docker: stop and tell the user.

## 2. Template
`cp scripts/models/blender/examples/generic_oven_60.py .tmp/model-<id>/model.py`. Top of file: `PARAMS` (real dims as parameters, so one script yields variants), `SPEC` = (w, d, h) metres target, `VIEWS` (az/el/lens; the first view should match the photo angle: az > 0 puts the camera on the +X side), `build(P)` using `from kit import *` (`rbox`, `plan_prism` + `rrect`, `lathe`, `cyl`, `uv_sphere`, `boolean`, `mat`). Big silhouette volumes first at exact dims, then bevels, glass/buttons/vents last.

## 3. Render-and-compare loop (4-6 iterations, ~1-5 s each with EEVEE)
```
pnpm models:blender render .tmp/model-<id>/model.py .tmp/model-<id>/v1 --views photo,front,side,top,back34
pnpm models:blender sheet  .tmp/model-<id>/v1/sheet.png photo=.tmp/model-<id>/photos/front.jpg render=.tmp/model-<id>/v1/render_photo.png
```
Read `sheet.png` and `stats.json`. **Before editing, list the 3 biggest differences** (proportion, band heights, missing parts, finish colour), fix those only, re-render into `v2`, repeat. Keep the sheet for the last iteration.
Use `--engine CYCLES --samples 64` only for a hero shot (slow on GPU-less hosts). `--params '{"w":0.3}'` rebuilds a variant.

## 4. Acceptance gates (all must hold; record them in the report)
- `stats.json`: `spec_err_mm` <= 1.5 on all three axes; `floating_groups` empty (a part not touching the rest is a modelling bug); `tris` <= 30000; `glb_bytes` fits the budget.
- Look at the **back, side and top** renders (photos never show them): no holes, no open boxes, sensible rear/underside.
- Finish colours read right on a white world (black plastic reflecting white looks grey: roughness ~0.1, spec 0.2).

## 5. Normalise and place
One step, straight into the `personal` provider (writes `model.glb`, `meta.json`, `thumb.webp` under `apps/server/local-assets/personal-models/<id>/`; `<id>` is a lowercase slug):
```
pnpm models:blender normalise .tmp/model-<id>/v4/model.glb --dims 0.595,0.548,0.594 --personal <id> --name "Bosch HBA573BR0 oven" --category appliance [--colour black] [--source "traced from the Bosch photo"]
```
`--dims` = width,depth,height in metres (runs `scripts/models/normalise.mjs`: front +z, bottom at y=0, welded, Meshopt, <= 40k tris, <= 2 MB, plus a thumb). Equivalent two steps: `models:blender normalise <in> <out> --dims ...` then
`pnpm models:personal add <id> --glb <out> --name ... --category ... [--dims ...] [--thumb]` (it refuses a GLB whose bounding box is more than 2 % off `--dims`; `--normalise` does the first step for you). `pnpm models:personal list` / `remove <id>`.
Also keep `model.py`, `sources.txt` and the final sheet in that folder. Then `node scripts/ci/check-no-retailer.mjs --worktree` must still pass.

Then it is a product of the scene server (restart it if it started before `personal-models/` existed): `search_products {q:"oven"}` / the web "Personal" chip finds `personal:<id>`, and the viewer streams the GLB from
`/api/assets/products/personal/<id>.glb` like a retailer model. Place it with the MCP `place_item` (productId `personal:<id>`) or `item.place` with
`productRef {provider:'personal', sku:'<id>'}`, `mesh {kind:'provider'}`, `dims` from `meta.json` and `product.url = "local:personal/<id>"` (no shop page; a `local:` url is valid for personal models only).
Without the server (Pages, another machine) the item shows the category stand-in at the same dims. Details: `docs/personal-models.md`.

## 6. Tips
- Squircle plans (`rrect`) beat ellipsoids for visors and panels; shrinkwrapped text is never worth it.
- Prefer inset boxes proud by 0.3-1 mm over EXACT booleans.
- If a part is invisible in the render, a larger neighbour covers it: compare protrusions.
- `--docker` runs the same scripts in the container with the repo read-only and no network; EEVEE works there through software GL (slow), Cycles CPU is bit-identical to native.
- Do not open untrusted `.blend` files or add-ons; `--factory-startup` and `--disable-autoexec` are on for a reason.
