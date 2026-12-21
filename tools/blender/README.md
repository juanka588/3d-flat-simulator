# Blender runner (product modelling)

Headless Blender 5.2.6 LTS for `.claude/skills/model-product` and `scripts/models/blender/model.mjs`. The native app is preferred where it exists (macOS: `/Applications/Blender.app`, or `$BLENDER`); this image is for machines without Blender (Windows with Docker Desktop, CI, Linux) and for reproducible runs.

| Service (`compose.yaml`) | What | Port |
|---|---|---|
| `blender` (`--profile headless`) | `blender -b` runner built from `Dockerfile`: official tarball, SHA-256 pinned, non-root (uid 10001), no network, repo mounted read-only | none |
| `blender-gui` (`--profile gui`, optional) | `lscr.io/linuxserver/blender:5.3.1` desktop in the browser (KasmVNC) | `127.0.0.1:3001` (https) |

The `gui` image is a third-party image for poking at a model by hand; the skill does not use it. Caveat from its documentation: a GPU is used only for the desktop workspace (viewport), **not for rendering**.

## Platform support
Blender publishes **no Linux arm64 build** (download.blender.org/release/Blender5.2 has `linux-x64` only), so the image is `linux/amd64`. On Apple silicon Docker runs it under emulation (Rosetta/QEMU): works, slower (a 920 px EEVEE render took about 25 s versus 0.3 s native; Cycles CPU 16 samples at 480 px took 2 s).

| Render mode in the container | Works | Notes |
|---|---|---|
| Cycles CPU | yes | no GL needed; the output was bit-identical to native macOS Blender (same seed, 0.00 mean pixel difference) |
| EEVEE | yes, software GL | Mesa llvmpipe through EGL; prints harmless `EGL_BAD_MATCH` lines; mean difference to native 0.4/255. With an NVIDIA GPU the EEVEE path may use it if the driver exposes EGL (`graphics` capability, set in the image) |
| Cycles CUDA / OptiX | with `--gpus all` (not tested here: no NVIDIA GPU on the build Mac) | Docker Desktop on Windows + WSL2 exposes CUDA to Linux containers; needs the Windows NVIDIA driver, not a driver inside WSL. `run_model.py --device AUTO` probes OPTIX, CUDA, METAL, HIP, ONEAPI and falls back to CPU; `stats.json` records `cycles_device` |
| Cycles Metal | no | Docker cannot reach the Metal GPU |

## Build and use
```sh
docker build --platform linux/amd64 -t flat-blender tools/blender       # once, about 1 min, 1.6 GB image; verifies the tarball SHA-256
# from the repo root, on the machine that has Docker:
node scripts/models/blender/model.mjs render scripts/models/blender/examples/generic_oven_60.py .tmp/oven --views front34,side --docker
BLENDER_DOCKER=1 pnpm models:blender sheet .tmp/oven/sheet.png a=.tmp/oven/render_front34.png b=.tmp/oven/render_side.png
node scripts/models/blender/model.mjs render ... --docker --gpu          # adds `docker run --gpus all` (NVIDIA only)
```
`--docker` runs `docker run --rm --network none --platform linux/amd64 --user <you>`, the repo at `/repo` read-only, each output folder read-write at `/out/N`, any input folder outside the repo read-only at `/in/N`. Set `BLENDER_IMAGE` for another tag. Run `... --dry-run` to see the exact command. `normalise` always runs in Node on the host (no Blender needed).

To bump Blender: change `BLENDER_VERSION` and `BLENDER_SHA256` (from `https://download.blender.org/release/Blender5.2/blender-<v>.sha256`, the `linux-x64.tar.xz` line) in the `Dockerfile`.

### Windows 11 + Docker Desktop (WSL2)
1. Docker Desktop with the WSL2 backend; for GPU rendering install the current NVIDIA Windows driver (CUDA in WSL needs no Linux driver). Check: `docker run --rm --gpus all ubuntu nvidia-smi`.
2. Build **interactively on the Windows host** (a terminal on the desktop, not over SSH: builds and pulls have failed over SSH sessions because the credential helper cannot prompt): `docker build --platform linux/amd64 -t flat-blender tools/blender`.
3. In PowerShell from the repo: `node scripts\models\blender\model.mjs render scripts\models\blender\examples\generic_oven_60.py .tmp\oven --docker --gpu`. Keep the repo on a Windows drive Docker Desktop shares, or inside WSL for speed.
4. From the Mac, either run the Mac's native Blender, or copy the model folder to the PC; there is no remote protocol on purpose (below).

Compose users: `docker compose -f tools/blender/compose.yaml -f tools/blender/compose.gpu.yaml --profile headless run --rm blender --python /repo/scripts/models/blender/run_model.py -- /repo/scripts/models/blender/examples/generic_oven_60.py /out/oven` (output goes to `BLENDER_OUT`, default `.tmp/blender`; `compose.gpu.yaml` adds the NVIDIA reservation).

## Security
- The runner exposes **no port and no MCP server**; it executes the Python files you give it, with the power of that container user. Only run model scripts you or the agent wrote under `.tmp/` or reviewed in the repo. Never mount untrusted `.blend` files or add-ons (`--factory-startup` and `--disable-autoexec` are always on).
- No network inside the container, read-only repo and root filesystem (compose), throw-away `/tmp`.
- The `gui` service publishes on `127.0.0.1` only, has no authentication beyond the image's own, and `seccomp:unconfined`; start it only when needed and do not expose it on a LAN.
- Outputs derived from manufacturer photos are personal use and stay under `apps/server/local-assets/personal-models/` (see the skill).
