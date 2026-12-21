# Headless Blender runner for the product-modelling skill (.claude/skills/model-product). `blender -b` only: no GUI, no MCP server, no open port.
#
#   docker build --platform linux/amd64 -t flat-blender tools/blender        (Blender publishes NO official Linux arm64 build: on an
#                                                                             Apple-silicon Mac this runs under emulation, slowly)
#   node scripts/models/blender/model.mjs render <model.py> <outdir> --docker
#
# Blender 5.2 LTS official tarball from download.blender.org, SHA-256 pinned (from blender-5.2.6.sha256 on the same server).
ARG UBUNTU=ubuntu:24.04

FROM ${UBUNTU} AS fetch
ARG BLENDER_VERSION=5.2.6
ARG BLENDER_SHA256=cb46b4a3f2cb033e4a1813d024ca5b184bd8738194e5aca8e6d313cd8a4cde4e
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils && rm -rf /var/lib/apt/lists/*
WORKDIR /dl
RUN curl -fsSL -o blender.tar.xz "https://download.blender.org/release/Blender${BLENDER_VERSION%.*}/blender-${BLENDER_VERSION}-linux-x64.tar.xz" \
    && echo "${BLENDER_SHA256}  blender.tar.xz" | sha256sum -c - \
    && mkdir /opt/blender && tar -xJf blender.tar.xz -C /opt/blender --strip-components=1

FROM ${UBUNTU}
# Minimal shared libraries for `blender -b` (X11/GL client libs are linked even when no window opens; libegl1 + mesa for headless GL).
RUN apt-get update && apt-get install -y --no-install-recommends \
        libx11-6 libxext6 libxi6 libxrender1 libxfixes3 libxxf86vm1 libxkbcommon0 libsm6 libice6 \
        libgl1 libegl1 libgles2 libglx-mesa0 libgl1-mesa-dri libdrm2 libgomp1 libsndfile1 libfontconfig1 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=fetch /opt/blender /opt/blender
RUN useradd --create-home --uid 10001 blender && mkdir -p /out && chown blender:blender /out
USER blender
ENV PATH=/opt/blender:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONNOUSERSITE=1 \
    NVIDIA_VISIBLE_DEVICES=all \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility,graphics
WORKDIR /out
# Scripts run with the repo mounted read-only at /repo and an output folder at /out (see model.mjs --docker).
ENTRYPOINT ["blender", "-b", "--disable-autoexec"]
