# GraphJS
[![npm](https://img.shields.io/npm/v/graphjs.svg)](https://www.npmjs.com/package/graphjs)
[![release](https://img.shields.io/github/v/release/marcmouries/Graphjs?include_prereleases)](https://img.shields.io/github/v/release/marcmouries/Graphjs?include_prereleases)
![GitHub commit activity (branch)](https://img.shields.io/github/commit-activity/w/marcmouries/GraphJS?style=plastic)

GraphJS is a framework for easily representing and displaying graphs in JavaScript. 

## Objective

Very easy to use.

```JavaScript
import { Graph, ForceDirected } from "graphjs";

// Load a graph from JSON ({ nodes, links } or { nodes, edges })
const graph = new Graph();
graph.loadJSON({
  nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
  edges: [{ source: "a", target: "b" }, { source: "b", target: "c" }],
});

// Lay it out with the force-directed simulation
const layout = new ForceDirected(graph, { center: { x: 400, y: 300 } });
layout.on("tick", () => { /* nodes have updated x / y — draw them */ });
layout.on("end",  () => { /* simulation settled */ });
layout.start();
```

## Layouts

<table>
  <thead>
    <tr><th>Org Chart — <code>TreeLayout</code></th><th>Force-Directed — <code>ForceDirected</code></th><th>Radial — <code>RadialLayout</code></th></tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="https://marcmouries.github.io/GraphJS/examples/org-chart.html"><img src="examples/img/org-chart.svg" width="300" alt="Org chart / tree layout"></a></td>
      <td><a href="https://marcmouries.github.io/GraphJS/examples/force-directed.html"><img src="examples/img/force-directed.svg" width="300" alt="Force-directed layout"></a></td>
      <td><a href="https://marcmouries.github.io/GraphJS/examples/radial.html"><img src="examples/img/radial.svg" width="300" alt="Radial layout"></a></td>
    </tr>
    <tr align="center">
      <td>▶ <a href="https://marcmouries.github.io/GraphJS/examples/org-chart.html">Play with it</a></td>
      <td>▶ <a href="https://marcmouries.github.io/GraphJS/examples/force-directed.html">Play with it</a></td>
      <td>▶ <a href="https://marcmouries.github.io/GraphJS/examples/radial.html">Play with it</a></td>
    </tr>
  </tbody>
</table>

## Examples

**Interactive demos** (click a thumbnail above, or open them directly):

| Demo | Try it | Play with |
|------|--------|-----------|
| GraphChart (SVG renderer) | [graph-chart.html](https://marcmouries.github.io/GraphJS/examples/graph-chart.html) | drag · zoom · hover · toggle node/link renderers — the chart draws the SVG |
| Canvas backend (scale) | [canvas-scale.html](https://marcmouries.github.io/GraphJS/examples/canvas-scale.html) | ~1,280 nodes on the Canvas backend (auto-selected) — same drag/zoom/hover |
| Org chart | [org-chart.html](https://marcmouries.github.io/GraphJS/examples/org-chart.html) | click a card to collapse · drag to pan · scroll to zoom |
| Force-directed | [force-directed.html](https://marcmouries.github.io/GraphJS/examples/force-directed.html) | drag any node and watch the simulation settle |
| Radial | [radial.html](https://marcmouries.github.io/GraphJS/examples/radial.html) | click any node to re-center the rings around it |
| Tree (Walker's) | [tree-layout.html](https://marcmouries.github.io/GraphJS/examples/tree-layout.html) | hover to trace lineage · click a node to collapse |

Each demo is a single self-contained HTML page that imports the library bundle
([`examples/graphjs.esm.js`](examples/graphjs.esm.js)) — no build step, no server; open the file and it runs.

**Headless SVG scripts** — the thumbnails above are produced by the scripts in [`examples/`](examples/).
Each builds a graph, runs a layout, and renders an SVG (see [`examples/render.js`](examples/render.js)
for the tiny headless renderer):

| Script | Layout |
|--------|--------|
| [`examples/org-chart.js`](examples/org-chart.js) | `TreeLayout` (Walker's algorithm) |
| [`examples/force-directed.js`](examples/force-directed.js) | `ForceDirected` |
| [`examples/radial.js`](examples/radial.js) | `RadialLayout` |

Regenerate them with:

```bash
bun run examples        # writes examples/img/*.svg
bun run examples:lib    # rebuilds examples/graphjs.esm.js (the demo bundle)
```

## Development

GraphJS is bundled with [Bun](https://bun.sh) (no Rollup/Webpack). The source is native ES modules.

```bash
bun install        # install dev tooling (nothing external is required to build)
bun run build      # produce dist/esm, dist/cjs and dist/umd bundles
bun test           # run the test suite
bun run dev        # rebuild the ESM bundle on change (watch mode)
```

### Build outputs

| Field     | File                        | Format |
|-----------|-----------------------------|--------|
| `module`  | `dist/esm/index.js`         | ESM (`import`) |
| `main`    | `dist/cjs/index.cjs`        | CommonJS (`require`) |
| `browser` | `dist/umd/graphjs.min.js`   | IIFE — exposes `window.graphjs` |

Build artifacts under `dist/` are generated on demand (and on `prepublishOnly`); they are not
committed. For a `<script>` tag, load the UMD bundle and use the `graphjs` global:

```html
<script src="dist/umd/graphjs.min.js"></script>
<script>
  const graph = new graphjs.Graph();
  const layout = new graphjs.ForceDirected(graph, { center: { x: 400, y: 300 } });
</script>
```
