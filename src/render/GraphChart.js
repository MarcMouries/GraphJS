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
		this.nodeTemplate = options.nodeTemplate || null;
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

	// Declarative alternative to setNodeRenderer: (node) => spec object, e.g.
	//   { shape:'rect', width:160, height:48, cornerRadius:8, fill, stroke,
	//     strokeWidth, cssClass, label, html, htmlWidth, htmlHeight }
	// shape ∈ 'rect' | 'circle' | 'hexagon' | 'diamond'. `html` renders an HTML
	// card via <foreignObject>. Precedence: nodeRenderer > nodeTemplate > default.
	setNodeTemplate(fn) {
		this.nodeTemplate = fn;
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
			// Precedence: imperative renderer > declarative template > default.
			if (this.nodeRenderer) {
				const out = this.nodeRenderer(node, g);
				if (typeof out === "string") g.innerHTML = out;
			} else if (this.nodeTemplate) {
				this._buildTemplateNode(node, g, this.nodeTemplate(node) || {});
			} else {
				this._defaultNode(node, g);
			}
			this.nodeLayer.appendChild(g);
			this._nodeEls.set(node.id, g);
		}
	}

	// Build a node <g> from a declarative template spec.
	_buildTemplateNode(node, g, spec) {
		if (spec.cssClass) g.setAttribute("class", "gjs-node " + spec.cssClass);

		// Shape: an explicit shape name, or a default circle when there's no HTML
		// card. `shape: null/false` (or an html-only spec) skips the shape.
		const wantShape = spec.shape != null || (spec.shape === undefined && spec.html == null);
		if (wantShape) {
			const shape = this._shapeElement(spec);
			if (shape) g.appendChild(shape);
		}

		if (spec.html != null) {
			const w = spec.htmlWidth ?? spec.width ?? 120;
			const h = spec.htmlHeight ?? spec.height ?? 40;
			const fo = this._el("foreignObject");
			fo.setAttribute("x", -w / 2);
			fo.setAttribute("y", -h / 2);
			fo.setAttribute("width", w);
			fo.setAttribute("height", h);
			const div = this.doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
			div.setAttribute("class", "gjs-card");
			div.innerHTML = spec.html;
			fo.appendChild(div);
			g.appendChild(fo);
		} else {
			const label = spec.label != null ? spec.label : (node.data && node.data.name) || node.id;
			if (label !== false && label !== "") {
				const t = this._el("text");
				t.setAttribute("text-anchor", "middle");
				const half = (spec.shape === "circle" || spec.shape === undefined ? (spec.radius ?? this.nodeRadius) : (spec.height ?? this.nodeRadius * 2) / 2);
				t.setAttribute("dy", spec.labelDy ?? half + 14);
				t.setAttribute("font-size", "11");
				t.setAttribute("fill", spec.labelColor ?? this.labelColor);
				t.textContent = String(label);
				g.appendChild(t);
			}
		}
	}

	// Create the SVG shape element for a template spec (centred on the origin).
	_shapeElement(spec) {
		const fill = spec.fill ?? this.nodeFill;
		const stroke = spec.stroke ?? "#ffffff";
		const strokeWidth = spec.strokeWidth ?? 2;
		const w = spec.width ?? (spec.radius ? spec.radius * 2 : this.nodeRadius * 2);
		const h = spec.height ?? w;
		let el;
		switch (spec.shape) {
			case "rect":
				el = this._el("rect");
				el.setAttribute("x", -w / 2);
				el.setAttribute("y", -h / 2);
				el.setAttribute("width", w);
				el.setAttribute("height", h);
				if (spec.cornerRadius) el.setAttribute("rx", spec.cornerRadius);
				break;
			case "hexagon":
				el = this._el("polygon");
				el.setAttribute("points", `${-w / 4},${-h / 2} ${w / 4},${-h / 2} ${w / 2},0 ${w / 4},${h / 2} ${-w / 4},${h / 2} ${-w / 2},0`);
				break;
			case "diamond":
				el = this._el("polygon");
				el.setAttribute("points", `0,${-h / 2} ${w / 2},0 0,${h / 2} ${-w / 2},0`);
				break;
			case "circle":
			default:
				el = this._el("circle");
				el.setAttribute("r", spec.radius ?? w / 2);
				break;
		}
		el.setAttribute("fill", fill);
		el.setAttribute("stroke", stroke);
		el.setAttribute("stroke-width", strokeWidth);
		return el;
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
