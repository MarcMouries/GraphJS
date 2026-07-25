export { default as GraphChart } from "./GraphChart.js";
export { default as CanvasChart } from "./CanvasChart.js";

import GraphChart from "./GraphChart.js";
import CanvasChart from "./CanvasChart.js";

/**
 *  Create a chart, picking the backend:
 *    renderer: 'svg'    → GraphChart (default; rich — SVG-string renderers, HTML cards)
 *    renderer: 'canvas' → CanvasChart (fast — scales to thousands of nodes)
 *    renderer: 'auto'   → CanvasChart when the graph is large, else GraphChart.
 *  For 'auto', pass `graph` (or `nodeCount`) so the size is known up front; the
 *  cutover is `threshold` (default 1000).
 */
export function createChart(container, options = {}) {
	const mode = options.renderer || "svg";
	if (mode === "canvas") return new CanvasChart(container, options);
	if (mode === "auto") {
		const count = options.nodeCount ?? (options.graph && typeof options.graph.getNodeCount === "function" ? options.graph.getNodeCount() : 0);
		return count > (options.threshold ?? 1000) ? new CanvasChart(container, options) : new GraphChart(container, options);
	}
	return new GraphChart(container, options);
}
