# Nexus access screen: design catalog

Thirty-five concepts for the screen people see before they enter Nexus: a landing page with **Log in** and **Create account**, an animated transition, and the form (user and password; sign up adds confirm password).

Design **13, Loss landscape**, is the one built into Studio (drawn there with plain WebGL, without three.js). The others are kept here so the team can pick a different one.

## How to look at them

- Open [index.html](index.html) in a browser for a gallery of all the designs.
- Each file in [previews/](previews/) is a standalone, clickable prototype: both buttons, the transition, validation and the signed-in state work. Nothing is sent anywhere.
- The previews need no server. The font loads from Google Fonts, so offline they fall back to the system font. The five three.js designs load [previews/vendor/three.min.js](previews/vendor/three.min.js) (three.js r149, MIT licence).
- If the operating system has *reduce motion* switched on, the animations show a still frame.

The editable originals are two design canvases on claude.ai, private to their owner until shared:

- Designs 01 to 30: https://claude.ai/artifact/Pd3tCVtfYL4NNMjMqAoSm1
- Designs A1 to A5: https://claude.ai/artifact/BwxZDdUvZBzPdnzgSDYwMp

## Notes for whoever picks one

- The look uses the palette and the Figtree font already in Studio, under the Nexus name.
- Designs 01 to 10 were written before the brief changed, and their copy talks only about credit card models. The layout and transition still apply; the copy would be rewritten for the platform.
- The lines of business and stage captions in the copy are examples.
- The password rule in the prototypes (at least 8 characters) is a placeholder.

## Round 1: transitions

| # | Design | Technique | Preview |
|---|---|---|---|
| 01 | Split panel | CSS | [open](previews/01-split-panel.html) · [screenshot](screenshots/01-split-panel.jpg) |
| 02 | Iris reveal | CSS | [open](previews/02-iris-reveal.html) · [screenshot](screenshots/02-iris-reveal.jpg) |
| 03 | Card flip | CSS | [open](previews/03-card-flip.html) · [screenshot](screenshots/03-card-flip.jpg) |
| 04 | Rising sheet | CSS | [open](previews/04-rising-sheet.html) · [screenshot](screenshots/04-rising-sheet.jpg) |
| 05 | Button morph | CSS | [open](previews/05-button-morph.html) · [screenshot](screenshots/05-button-morph.jpg) |
| 06 | Zoom through | CSS | [open](previews/06-zoom-through.html) · [screenshot](screenshots/06-zoom-through.jpg) |
| 07 | Decile blinds | CSS | [open](previews/07-decile-blinds.html) · [screenshot](screenshots/07-decile-blinds.jpg) |
| 08 | Depth and map | CSS | [open](previews/08-depth-and-map.html) · [screenshot](screenshots/08-depth-and-map.jpg) |
| 09 | Film slide | CSS | [open](previews/09-film-slide.html) · [screenshot](screenshots/09-film-slide.jpg) |
| 10 | Corner hinge | CSS | [open](previews/10-corner-hinge.html) · [screenshot](screenshots/10-corner-hinge.jpg) |

## Round 2: platform, shaders and 3D

| # | Design | Technique | Preview |
|---|---|---|---|
| 11 | Aurora shader | GLSL shader | [open](previews/11-aurora-shader.html) · [screenshot](screenshots/11-aurora-shader.jpg) |
| 12 | Model globe | three.js | [open](previews/12-model-globe.html) · [screenshot](screenshots/12-model-globe.jpg) |
| 13 | Loss landscape | three.js | [open](previews/13-loss-landscape.html) · [screenshot](screenshots/13-loss-landscape.jpg) |
| 14 | Liquid shader | GLSL shader | [open](previews/14-liquid-shader.html) · [screenshot](screenshots/14-liquid-shader.jpg) |
| 15 | Contour shader | GLSL shader | [open](previews/15-contour-shader.html) · [screenshot](screenshots/15-contour-shader.jpg) |
| 16 | Shader portal | GLSL shader | [open](previews/16-shader-portal.html) · [screenshot](screenshots/16-shader-portal.jpg) |
| 17 | Pipeline graph | three.js | [open](previews/17-pipeline-graph.html) · [screenshot](screenshots/17-pipeline-graph.jpg) |
| 18 | Crystal core | three.js | [open](previews/18-crystal-core.html) · [screenshot](screenshots/18-crystal-core.jpg) |
| 19 | Warp tunnel | three.js | [open](previews/19-warp-tunnel.html) · [screenshot](screenshots/19-warp-tunnel.jpg) |
| 20 | Flow field | Canvas particles | [open](previews/20-flow-field.html) · [screenshot](screenshots/20-flow-field.jpg) |
| 21 | Constellation | Canvas | [open](previews/21-constellation.html) · [screenshot](screenshots/21-constellation.jpg) |
| 22 | Pipeline lanes | Canvas | [open](previews/22-pipeline-lanes.html) · [screenshot](screenshots/22-pipeline-lanes.jpg) |
| 23 | Dot wave | Canvas | [open](previews/23-dot-wave.html) · [screenshot](screenshots/23-dot-wave.jpg) |
| 24 | Particle wordmark | Canvas particles | [open](previews/24-particle-wordmark.html) · [screenshot](screenshots/24-particle-wordmark.jpg) |
| 25 | Kinetic marquee | CSS | [open](previews/25-kinetic-marquee.html) · [screenshot](screenshots/25-kinetic-marquee.jpg) |
| 26 | Bento scatter | CSS | [open](previews/26-bento-scatter.html) · [screenshot](screenshots/26-bento-scatter.jpg) |
| 27 | Isometric stack | CSS 3D | [open](previews/27-isometric-stack.html) · [screenshot](screenshots/27-isometric-stack.jpg) |
| 28 | Living blob | CSS | [open](previews/28-living-blob.html) · [screenshot](screenshots/28-living-blob.jpg) |
| 29 | Lifecycle orbits | CSS | [open](previews/29-lifecycle-orbits.html) · [screenshot](screenshots/29-lifecycle-orbits.jpg) |
| 30 | Pipeline wipe | SVG + CSS | [open](previews/30-pipeline-wipe.html) · [screenshot](screenshots/30-pipeline-wipe.jpg) |

## Aurora concepts

| # | Design | Technique | Preview |
|---|---|---|---|
| A1 | Aurora pipeline | GLSL shader + CSS | [open](previews/a1-aurora-pipeline.html) · [screenshot](screenshots/a1-aurora-pipeline.jpg) |
| A2 | Aurora glass bento | GLSL shader + CSS | [open](previews/a2-aurora-glass-bento.html) · [screenshot](screenshots/a2-aurora-glass-bento.jpg) |
| A3 | Aurora stage rail | GLSL shader + CSS | [open](previews/a3-aurora-stage-rail.html) · [screenshot](screenshots/a3-aurora-stage-rail.jpg) |
| A4 | Aurora run log flip | GLSL shader + CSS | [open](previews/a4-aurora-run-log-flip.html) · [screenshot](screenshots/a4-aurora-run-log-flip.jpg) |
| A5 | Aurora rolling stages | GLSL shader + CSS | [open](previews/a5-aurora-rolling-stages.html) · [screenshot](screenshots/a5-aurora-rolling-stages.jpg) |
