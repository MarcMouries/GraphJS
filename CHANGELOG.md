# Changelog

All notable changes to **GraphJS** are documented here. This project adheres to
[Keep a Changelog](https://keepachangelog.com/) and
[Semantic Versioning](https://semver.org/).

## [0.0.8] — 2026-07-25

Completes the renderer (Phase 2): built-in interactivity and a Canvas backend for
scale. No breaking changes.

### Added

- **`GraphChart` interactivity** (on by default):
  - wheel-zoom (about the cursor, clamped to `minZoom`/`maxZoom`) and drag-to-pan;
  - drag a node → pins it to the layout, release → unpins;
  - **hover-highlight** — emphasise a node + its neighbours + incident links, dim the rest;
  - `fitToView(padding)`, `centerOnNode(id, scale)`, `setZoom`, `panBy`,
    `screenToWorld`, `hitTestNode`, `setHighlight`;
  - `setTooltipRenderer((node) => html)` — a positioned tooltip.
- **`CanvasChart` — a Canvas backend** for large graphs (scales to thousands of
  nodes where per-element SVG bogs down). Same binding, interaction, links
  (curves/arrows/labels), templates (`rect`/`circle`/`hexagon`/`diamond`), and a
  canvas `setNodeRenderer((node, ctx) => …)`. *SVG-only features — a `setNodeRenderer`
  returning an SVG string, and `foreignObject` HTML cards — don't apply to Canvas.*
- **`createChart(container, { renderer })`** — `'svg'` (default) / `'canvas'` /
  `'auto'` (Canvas past `threshold` nodes, else SVG; pass `graph` or `nodeCount`).

### Notes

- **99 tests** pass via `bun test` (adds interactivity + Canvas suites).

## [0.0.7] — 2026-07-24

A **reusable renderer**, graph mutation, and a viewport constraint. No breaking
changes.

### Added

- **`GraphChart` — an SVG renderer** (`import { GraphChart } from "graphjs"`).
  Mounts an `<svg>` into a container, binds to a layout via `render(graph, layout)`,
  and repositions nodes + links on every `tick`. Customisation:
  - `setNodeRenderer((node, g) => htmlString | void)` — imperative;
  - `setNodeTemplate((node) => spec)` — declarative shapes (`rect`/`circle`/
    `hexagon`/`diamond`) or an HTML card via `<foreignObject>`;
  - `setLinkRenderer((link, pathEl) => void)` and
    `setLinkLabelRenderer((link) => string)` (labels with a background pill);
  - **curved parallel edges** (edges sharing a node pair fan apart), **arrowheads**
    (`arrows` option / per-link `link.arrow`, via a `<defs>` marker), `setSize`,
    `nodeElement(id)` (drag), `destroy`. DOM access is injectable for testing.
- **`Graph` mutation API** — robust `removeNode` (also drops incident links,
  adjacency, and parent/child refs) and `removeLink(source, target)`, plus bulk
  `addNodes` / `addLinks` / `removeNodes` / `removeLinks`.
- **`ForceDirected` bounding box** — `bounds: { minX, minY, maxX, maxY }` clamps
  nodes into a box each tick (velocity zeroed at the wall; drags clamp too).

### Changed

- CI runs on **bun** (`.github/workflows/ci.yml`: `bun install` / `bun test` /
  `bun run build` on push + PR, modern actions). Replaces the old npm/Node-16
  publish-on-release workflow, which failed on this bun repo; publishing stays a
  manual `bun publish`.

### Notes

- **81 tests** pass via `bun test` (adds GraphChart + graph-mutation suites).

## [0.0.6] — 2026-07-24

Layout **correctness**, a much faster force simulation, and new generic
(schema-agnostic) graph algorithms. No breaking changes — everything here is
additive or a bug fix, so `0.0.5` code keeps working.

### Added

- **`Graph.getShortestPath(sourceId, targetId, { weighted })`** — undirected
  shortest path returning the node-id path (or `null`). Minimises hop count by
  default (BFS); pass `{ weighted: true }` to minimise the summed link `weight`
  (Dijkstra).
- **`Graph.filterNodes(predicate)`** — the nodes matching `(node) => boolean`.
- **`Graph.search(query, { fields, limit })`** — find nodes by a **string**
  (case-insensitive substring over the id and scalar `data` values), a
  **RegExp**, or a **predicate**. `fields` limits which data keys are searched;
  `limit` caps results.
- **`RadialLayout` — `ringOf(node, { depth, parent, link })` option.** Override a
  node's ring (radius) instead of using the default BFS depth — e.g. place nodes
  on rings by category or by the relationship (`link`) that reached them. Each
  placed node now also exposes `node.ring`.
- **`ForceDirected` — Barnes-Hut repulsion (O(n log n)).** New `theta` option
  (default `0.9`; `theta: 0`, or ≤16 nodes, keeps the exact all-pairs path).
  Measured **~9× faster repulsion at 4,000 nodes** (≈106ms → ≈12ms per tick),
  scaling with *n* instead of *n²*. Coincident points are handled safely (no
  NaNs, no infinite recursion).

### Fixed

- **`TreeLayout` no longer overlaps nodes.** The previous layout was a partial
  Walker's-algorithm port whose conflict resolution only ran at the immediate
  child level, so deep nodes in adjacent subtrees of unequal depth collided. It
  is now the **Buchheim–Jünger–Leipert** linear-time tidy-tree algorithm: every
  pair of nodes keeps at least `nodeWidth + max(siblingSpacing, subtreeSeparation)`
  centre-to-centre on each level. `getTreeDimension()` now returns real bounds
  (was a stub), and verbose debug logging was removed.
- **`RadialLayout` re-centres from any node.** It walked directed adjacency
  (`getAdjacents()`), so centring on a node reached only by incoming edges left
  the rest of the graph unplaced (nodes stacked on the centre). Traversal is now
  **undirected** (rings = graph distance in hops), with a `getAdjacents()`
  fallback for child-modelled graphs.

### Changed

- **Examples & demos.** README thumbnails are a uniform light 460×360 (the
  org-chart uses employee name/title cards). Four **interactive demos**
  (force-directed, radial, org-chart, tree) now run directly from GitHub Pages,
  importing committed browser bundles (`examples/graphjs.esm.js`,
  `examples/graphjs.iife.js`, rebuilt with `bun run examples:lib`). The
  `test/*.html` harnesses were repointed from the un-published `dist/` bundle to
  a committed one so they load on Pages too.

### Notes

- **55 tests** pass via `bun test` (added suites for tidy-tree overlaps, radial
  re-centring + `ringOf`, the new graph algorithms, and Barnes-Hut accuracy).
- Build outputs (`dist/`) are generated on demand and are not committed; run
  `bun run build`.

## [0.0.5]

Initial published release.

- Bun build pipeline emitting ESM / CJS / IIFE bundles (Rollup/Babel removed).
- `ForceDirected` simulation (animation loop, damping, alpha-decay convergence,
  link spring, repulsion, gravity, events, pinning, warm restart, collision
  force) and `RadialLayout` (ported from LinkAnalysis's `MRadialLayout`).
- `Graph` data model with `Link` metadata (`label`/`type`/`color`/`width`/
  `dashArray`/`opacity`/`weight`/`data`), an `edges` alias in `loadJSON`, and
  `getNeighbors` / `getCentrality`.

[0.0.8]: https://github.com/MarcMouries/GraphJS/releases/tag/v0.0.8
[0.0.7]: https://github.com/MarcMouries/GraphJS/releases/tag/v0.0.7
[0.0.6]: https://github.com/MarcMouries/GraphJS/releases/tag/v0.0.6
[0.0.5]: https://www.npmjs.com/package/graphjs/v/0.0.5
