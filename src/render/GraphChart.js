// =============================================================
//  GraphChart — reusable SVG renderer (Phase 2, slice 1)
// -------------------------------------------------------------
//  Turns layout positions into SVG: mounts an <svg> into a container, draws a
//  link layer + a node layer, and repositions them on every layout `tick`.
//  Customisation hooks:
//     chart.setNodeRenderer((node, g) => htmlString | void)   // append to the node's <g>
//     chart.setLinkRenderer((link, lineEl) => void)           // style the <line>
//
//  DOM access goes through an injectable `document` (defaults to the global one)
//  so the renderer is unit-testable headlessly with a fake SVG document.
//
//    const chart = new GraphChart(container, { width, height })
//      .setNodeRenderer((node, g) => `<circle r="16" fill="#1f6feb"/>`)
//      .render(graph, layout);   // subscribes to layout ticks
// =============================================================

const NS = "http://www.w3.org/2000/svg";

export default class GraphChart {
	constructor(container, options = {}) {
		this.container = container;
		this.doc = options.document || (typeof document !== "undefined" ? document : null);
		this.width = options.width || 800;
		this.height = options.height || 600;
		this.nodeRadius = options.nodeRadius ?? 14;
		this.linkColor = options.linkColor || "#b6c2cf";
		this.labelColor = options.labelColor || "#1f2328";
		this.nodeFill = options.nodeFill || "#1f6feb";

		this.nodeRenderer = options.nodeRenderer || null;
		this.linkRenderer = options.linkRenderer || null;

		this.graph = null;
		this.layout = null;
		this._nodeEls = new Map(); // id -> <g>
		this._linkEls = []; // [{ link, el }]
		this._onTick = () => this._position();

		if (this.doc && container) this._mount();
	}

	_el(tag) {
		return this.doc.createElementNS(NS, tag);
	}

	_mount() {
		this.svg = this._el("svg");
		this.setSize(this.width, this.height);
		this.linkLayer = this._el("g");
		this.linkLayer.setAttribute("class", "gjs-links");
		this.nodeLayer = this._el("g");
		this.nodeLayer.setAttribute("class", "gjs-nodes");
		this.svg.appendChild(this.linkLayer);
		this.svg.appendChild(this.nodeLayer);
		this.container.appendChild(this.svg);
	}

	setSize(width, height) {
		this.width = width;
		this.height = height;
		if (this.svg) {
			this.svg.setAttribute("width", width);
			this.svg.setAttribute("height", height);
			this.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
		}
		return this;
	}

	setNodeRenderer(fn) {
		this.nodeRenderer = fn;
		if (this.graph) { this._build(); this._position(); }
		return this;
	}

	setLinkRenderer(fn) {
		this.linkRenderer = fn;
		if (this.graph) { this._build(); this._position(); }
		return this;
	}

	// Bind a graph (and optionally its layout) and draw. Re-renders on each tick.
	render(graph, layout) {
		if (this.layout && this.layout.off) {
			this.layout.off("tick", this._onTick);
			this.layout.off("end", this._onTick);
		}
		this.graph = graph;
		this.layout = layout || null;
		this._build();
		if (this.layout && typeof this.layout.on === "function") {
			this.layout.on("tick", this._onTick);
			this.layout.on("end", this._onTick);
		}
		this._position();
		return this;
	}

	// (Re)create the SVG elements for the current graph.
	_build() {
		if (!this.doc || !this.graph) return;

		// Links
		this.linkLayer.textContent = "";
		this._linkEls = [];
		for (const link of this.graph.linkList || []) {
			const el = this._el("line");
			el.setAttribute("stroke", link.color || this.linkColor);
			el.setAttribute("stroke-width", link.width || 1.5);
			if (link.dashArray) el.setAttribute("stroke-dasharray", link.dashArray);
			if (this.linkRenderer) this.linkRenderer(link, el);
			this.linkLayer.appendChild(el);
			this._linkEls.push({ link, el });
		}

		// Nodes
		this.nodeLayer.textContent = "";
		this._nodeEls = new Map();
		for (const node of this.graph.getNodes()) {
			const g = this._el("g");
			g.setAttribute("class", "gjs-node");
			g.setAttribute("data-id", node.id);
			const out = this.nodeRenderer ? this.nodeRenderer(node, g) : this._defaultNode(node, g);
			if (typeof out === "string") g.innerHTML = out;
			this.nodeLayer.appendChild(g);
			this._nodeEls.set(node.id, g);
		}
	}

	// Default node visual: a filled circle + a label below it.
	_defaultNode(node, g) {
		const c = this._el("circle");
		c.setAttribute("r", this.nodeRadius);
		c.setAttribute("fill", (node.data && node.data.color) || this.nodeFill);
		c.setAttribute("stroke", "#ffffff");
		c.setAttribute("stroke-width", "2");
		g.appendChild(c);
		const t = this._el("text");
		t.setAttribute("text-anchor", "middle");
		t.setAttribute("dy", this.nodeRadius + 14);
		t.setAttribute("font-size", "11");
		t.setAttribute("fill", this.labelColor);
		t.textContent = (node.data && node.data.name) || String(node.id);
		g.appendChild(t);
	}

	// Move every element to its layout position (called on each tick).
	_position() {
		if (!this.doc || !this.graph) return;
		for (const { link, el } of this._linkEls) {
			el.setAttribute("x1", link.source.x);
			el.setAttribute("y1", link.source.y);
			el.setAttribute("x2", link.target.x);
			el.setAttribute("y2", link.target.y);
		}
		for (const node of this.graph.getNodes()) {
			const g = this._nodeEls.get(node.id);
			if (g) g.setAttribute("transform", `translate(${node.x}, ${node.y})`);
		}
	}

	// The node <g> for an id (e.g. to attach drag handlers).
	nodeElement(id) {
		return this._nodeEls.get(id);
	}

	destroy() {
		if (this.layout && this.layout.off) {
			this.layout.off("tick", this._onTick);
			this.layout.off("end", this._onTick);
		}
		if (this.svg && this.svg.parentNode) this.svg.parentNode.removeChild(this.svg);
		this._nodeEls.clear();
		this._linkEls = [];
	}
}
