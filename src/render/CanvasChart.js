// =============================================================
//  CanvasChart — Canvas backend for large graphs (Phase 2, slice 4b)
// -------------------------------------------------------------
//  Same binding + interaction model as GraphChart, but draws to a <canvas>
//  instead of SVG, so it scales to thousands of nodes where per-element SVG
//  bogs down. It supports the PORTABLE part of the renderer API:
//     setNodeTemplate((node) => spec)   // rect/circle/hexagon/diamond + label
//     setNodeRenderer((node, ctx) => …)  // imperative canvas drawing (at origin)
//     setLinkLabelRenderer((link) => …)
//  SVG-only features (setNodeRenderer returning an SVG string, foreignObject
//  HTML cards) do not apply to Canvas — use GraphChart for those.
//
//  Interactivity (drag / wheel-zoom / pan / hover-highlight / tooltip) matches
//  GraphChart. Use `createChart(container, { renderer: 'canvas' | 'auto' })` to
//  pick a backend.
// =============================================================

const TAU = Math.PI * 2;

export default class CanvasChart {
	constructor(container, options = {}) {
		this.container = container;
		this.doc = options.document || (typeof document !== "undefined" ? document : null);
		this.width = options.width || 800;
		this.height = options.height || 600;
		this.dpr = options.dpr || (typeof devicePixelRatio !== "undefined" ? Math.min(devicePixelRatio, 2) : 1);
		this.nodeRadius = options.nodeRadius ?? 14;
		this.linkColor = options.linkColor || "#b6c2cf";
		this.labelColor = options.labelColor || "#1f2328";
		this.nodeFill = options.nodeFill || "#1f6feb";

		this.nodeRenderer = options.nodeRenderer || null; // (node, ctx) => void, drawn at the origin
		this.nodeTemplate = options.nodeTemplate || null;
		this.linkLabelRenderer = options.linkLabelRenderer || null;

		this.arrows = options.arrows || false;
		this.curveParallel = options.curveParallel !== false;
		this.curveStep = options.curveStep ?? 22;
		this.endGap = options.endGap ?? this.nodeRadius + 7;

		this.interactive = options.interactive !== false;
		this.minZoom = options.minZoom ?? 0.2;
		this.maxZoom = options.maxZoom ?? 4;
		this.tooltipRenderer = options.tooltipRenderer || null;

		this.graph = null;
		this.layout = null;
		this._tx = 0; this._ty = 0; this._scale = 1;
		this._adj = new Map();
		this._hover = null;
		this._drag = null;
		this._pan = null;
		this._tooltip = null;
		this._listeners = [];
		this._onTick = () => this.draw();

		if (this.doc && container) this._mount();
	}

	_mount() {
		this.canvas = this.doc.createElement("canvas");
		this.ctx = typeof this.canvas.getContext === "function" ? this.canvas.getContext("2d") : null;
		this.setSize(this.width, this.height);
		this.container.appendChild(this.canvas);
		if (this.interactive) this._bindInteraction();
	}

	setSize(width, height) {
		this.width = width;
		this.height = height;
		if (this.canvas) {
			this.canvas.width = Math.round(width * this.dpr);
			this.canvas.height = Math.round(height * this.dpr);
			if (this.canvas.style) { this.canvas.style.width = width + "px"; this.canvas.style.height = height + "px"; }
		}
		this.draw();
		return this;
	}

	setNodeRenderer(fn) { this.nodeRenderer = fn; this.draw(); return this; }
	setNodeTemplate(fn) { this.nodeTemplate = fn; this.draw(); return this; }
	setLinkLabelRenderer(fn) { this.linkLabelRenderer = fn; this.draw(); return this; }
	setTooltipRenderer(fn) { this.tooltipRenderer = fn; return this; }

	render(graph, layout) {
		if (this.layout && this.layout.off) {
			this.layout.off("tick", this._onTick);
			this.layout.off("end", this._onTick);
		}
		this.graph = graph;
		this.layout = layout || null;
		this._buildAdjacency();
		if (this.layout && typeof this.layout.on === "function") {
			this.layout.on("tick", this._onTick);
			this.layout.on("end", this._onTick);
		}
		this.draw();
		return this;
	}

	_buildAdjacency() {
		this._adj = new Map();
		for (const l of (this.graph && this.graph.linkList) || []) {
			if (!this._adj.has(l.source.id)) this._adj.set(l.source.id, new Set());
			if (!this._adj.has(l.target.id)) this._adj.set(l.target.id, new Set());
			this._adj.get(l.source.id).add(l.target.id);
			this._adj.get(l.target.id).add(l.source.id);
		}
	}

	// ---- drawing -------------------------------------------------------------
	draw() {
		const ctx = this.ctx;
		if (!ctx || !this.graph) return;
		ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		ctx.clearRect(0, 0, this.width, this.height);
		ctx.save();
		ctx.translate(this._tx, this._ty);
		ctx.scale(this._scale, this._scale);

		const links = this.graph.linkList || [];
		const pairKey = (l) => (l.source.id < l.target.id ? l.source.id + " " + l.target.id : l.target.id + " " + l.source.id);
		const totals = new Map();
		for (const l of links) totals.set(pairKey(l), (totals.get(pairKey(l)) || 0) + 1);
		const seen = new Map();
		const lit = this._hover != null ? new Set([this._hover, ...(this._adj.get(this._hover) || [])]) : null;

		// Links
		ctx.lineCap = "round";
		for (const link of links) {
			const key = pairKey(link);
			const idx = seen.get(key) || 0;
			seen.set(key, idx + 1);
			const n = totals.get(key);
			const curve = this.curveParallel && n > 1 ? this.curveStep * (idx - (n - 1) / 2) : 0;
			const arrow = !!(this.arrows || link.arrow);
			const incident = this._hover == null || link.source.id === this._hover || link.target.id === this._hover;

			let x1 = link.source.x, y1 = link.source.y, x2 = link.target.x, y2 = link.target.y;
			const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
			if (arrow) { const g = Math.min(this.endGap, len * 0.5); x2 -= (dx / len) * g; y2 -= (dy / len) * g; }

			ctx.globalAlpha = this._hover != null && !incident ? 0.12 : 1;
			ctx.strokeStyle = link.color || this.linkColor;
			ctx.lineWidth = link.width || 1.5;
			ctx.setLineDash(link.dashArray ? String(link.dashArray).split(",").map(Number) : []);
			ctx.beginPath();
			let lx, ly, ang;
			if (curve) {
				const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
				const cx = mx + nx * curve, cy = my + ny * curve;
				ctx.moveTo(x1, y1);
				ctx.quadraticCurveTo(cx, cy, x2, y2);
				lx = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
				ly = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
				ang = Math.atan2(y2 - cy, x2 - cx);
			} else {
				ctx.moveTo(x1, y1);
				ctx.lineTo(x2, y2);
				lx = (x1 + x2) / 2; ly = (y1 + y2) / 2;
				ang = Math.atan2(y2 - y1, x2 - x1);
			}
			ctx.stroke();
			if (arrow) this._arrowHead(ctx, x2, y2, ang, link.color || this.linkColor);
			if (this.linkLabelRenderer) {
				const t = this.linkLabelRenderer(link);
				if (t != null && t !== "") this._linkLabel(ctx, String(t), lx, ly);
			}
		}
		ctx.setLineDash([]);

		// Nodes
		for (const node of this.graph.getNodes()) {
			ctx.globalAlpha = lit && !lit.has(node.id) ? 0.25 : 1;
			ctx.save();
			ctx.translate(node.x, node.y);
			if (this.nodeRenderer) this.nodeRenderer(node, ctx);
			else this._drawTemplate(ctx, node, this.nodeTemplate ? this.nodeTemplate(node) || {} : null);
			ctx.restore();
		}
		ctx.globalAlpha = 1;
		ctx.restore();
	}

	_arrowHead(ctx, x, y, ang, color) {
		const s = 8;
		ctx.beginPath();
		ctx.moveTo(x, y);
		ctx.lineTo(x - s * Math.cos(ang - Math.PI / 7), y - s * Math.sin(ang - Math.PI / 7));
		ctx.lineTo(x - s * Math.cos(ang + Math.PI / 7), y - s * Math.sin(ang + Math.PI / 7));
		ctx.closePath();
		ctx.fillStyle = color;
		ctx.fill();
	}

	_linkLabel(ctx, text, lx, ly) {
		ctx.font = "10px -apple-system, Segoe UI, sans-serif";
		const w = ctx.measureText(text).width + 10, h = 16;
		ctx.fillStyle = "#ffffff";
		ctx.strokeStyle = "#d0d7de";
		ctx.lineWidth = 1;
		this._roundRect(ctx, lx - w / 2, ly - h / 2, w, h, 8);
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = this.labelColor;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText(text, lx, ly + 0.5);
	}

	// Draw a template spec (or the default) with the origin at the node centre.
	_drawTemplate(ctx, node, spec) {
		const s = spec || {};
		const fill = s.fill ?? this.nodeFill;
		const stroke = s.stroke ?? "#ffffff";
		const sw = s.strokeWidth ?? 2;
		const w = s.width ?? (s.radius ? s.radius * 2 : this.nodeRadius * 2);
		const h = s.height ?? w;
		ctx.beginPath();
		switch (s.shape) {
			case "rect": this._roundRect(ctx, -w / 2, -h / 2, w, h, s.cornerRadius || 0); break;
			case "hexagon": this._poly(ctx, [[-w / 4, -h / 2], [w / 4, -h / 2], [w / 2, 0], [w / 4, h / 2], [-w / 4, h / 2], [-w / 2, 0]]); break;
			case "diamond": this._poly(ctx, [[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]]); break;
			default: ctx.arc(0, 0, s.radius ?? w / 2, 0, TAU);
		}
		ctx.fillStyle = fill;
		ctx.fill();
		if (sw > 0) { ctx.lineWidth = sw; ctx.strokeStyle = stroke; ctx.stroke(); }

		const label = s.label != null ? s.label : (node.data && node.data.name) || node.id;
		if (label !== false && label !== "") {
			ctx.fillStyle = s.labelColor ?? this.labelColor;
			ctx.font = "11px -apple-system, Segoe UI, sans-serif";
			ctx.textAlign = "center";
			ctx.textBaseline = "top";
			ctx.fillText(String(label), 0, (s.shape === "circle" || s.shape === undefined ? s.radius ?? this.nodeRadius : h / 2) + 4);
		}
	}

	_roundRect(ctx, x, y, w, h, r) {
		const rr = Math.min(r, w / 2, h / 2);
		ctx.moveTo(x + rr, y);
		ctx.arcTo(x + w, y, x + w, y + h, rr);
		ctx.arcTo(x + w, y + h, x, y + h, rr);
		ctx.arcTo(x, y + h, x, y, rr);
		ctx.arcTo(x, y, x + w, y, rr);
		ctx.closePath();
	}
	_poly(ctx, pts) {
		ctx.moveTo(pts[0][0], pts[0][1]);
		for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
		ctx.closePath();
	}

	// ---- viewport (identical model to GraphChart; _applyTransform = redraw) ---
	_applyTransform() { this.draw(); }
	screenToWorld(px, py) { return { x: (px - this._tx) / this._scale, y: (py - this._ty) / this._scale }; }
	setZoom(scale, cx, cy) {
		const s = Math.max(this.minZoom, Math.min(this.maxZoom, scale));
		if (cx != null && cy != null) {
			const w = this.screenToWorld(cx, cy);
			this._scale = s; this._tx = cx - w.x * s; this._ty = cy - w.y * s;
		} else { this._scale = s; }
		this._applyTransform();
		return this;
	}
	panBy(dx, dy) { this._tx += dx; this._ty += dy; this._applyTransform(); return this; }
	fitToView(padding = 40) {
		const nodes = this.graph ? this.graph.getNodes() : [];
		if (!nodes.length) return this;
		let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		for (const n of nodes) { if (n.x < minX) minX = n.x; if (n.y < minY) minY = n.y; if (n.x > maxX) maxX = n.x; if (n.y > maxY) maxY = n.y; }
		const spanX = maxX - minX || 1, spanY = maxY - minY || 1;
		this._scale = Math.max(this.minZoom, Math.min(this.maxZoom, Math.min((this.width - 2 * padding) / spanX, (this.height - 2 * padding) / spanY)));
		this._tx = (this.width - (minX + maxX) * this._scale) / 2;
		this._ty = (this.height - (minY + maxY) * this._scale) / 2;
		this._applyTransform();
		return this;
	}
	centerOnNode(id, scale) {
		const n = this.graph && this.graph.getNode(id);
		if (!n) return this;
		if (scale != null) this._scale = Math.max(this.minZoom, Math.min(this.maxZoom, scale));
		this._tx = this.width / 2 - n.x * this._scale;
		this._ty = this.height / 2 - n.y * this._scale;
		this._applyTransform();
		return this;
	}
	hitTestNode(px, py) {
		const w = this.screenToWorld(px, py);
		const r = this.nodeRadius + 6;
		let best = null, bestD = r * r;
		for (const n of this.graph ? this.graph.getNodes() : []) {
			const dx = w.x - n.x, dy = w.y - n.y, d2 = dx * dx + dy * dy;
			if (d2 <= bestD) { bestD = d2; best = n; }
		}
		return best;
	}
	setHighlight(nodeId) { this._hover = nodeId; this.draw(); return this; }

	_showTooltip(node, px, py) {
		if (!this.tooltipRenderer || !this.doc || typeof this.doc.createElement !== "function") return;
		if (!this._tooltip) {
			this._tooltip = this.doc.createElement("div");
			this._tooltip.setAttribute("class", "gjs-tooltip");
			this._tooltip.style.position = "absolute";
			this._tooltip.style.pointerEvents = "none";
			this.container.appendChild(this._tooltip);
		}
		this._tooltip.innerHTML = this.tooltipRenderer(node);
		this._tooltip.style.display = "block";
		this._tooltip.style.left = px + 14 + "px";
		this._tooltip.style.top = py + 14 + "px";
	}
	_hideTooltip() { if (this._tooltip) this._tooltip.style.display = "none"; }

	_bindInteraction() {
		const el = this.canvas;
		if (!el || typeof el.addEventListener !== "function") return;
		const add = (t, ev, fn, opts) => { t.addEventListener(ev, fn, opts); this._listeners.push([t, ev, fn]); };
		const pos = (e) => { const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0, top: 0 }; return { x: e.clientX - r.left, y: e.clientY - r.top }; };
		add(el, "mousedown", (e) => {
			const p = pos(e);
			const n = this.hitTestNode(p.x, p.y);
			if (n && this.layout && this.layout.pinNode) {
				const w = this.screenToWorld(p.x, p.y);
				this._drag = n; this.layout.pinNode(n.id, w.x, w.y);
				if (this.layout.restart) this.layout.restart(0.5);
			} else { this._pan = p; }
		});
		add(el, "mousemove", (e) => {
			const p = pos(e);
			if (this._drag) {
				const w = this.screenToWorld(p.x, p.y);
				this.layout.pinNode(this._drag.id, w.x, w.y);
				if (this.layout.restart) this.layout.restart(0.35);
			} else if (this._pan) {
				this.panBy(p.x - this._pan.x, p.y - this._pan.y); this._pan = p;
			} else {
				const n = this.hitTestNode(p.x, p.y);
				const id = n ? n.id : null;
				if (id !== this._hover) this.setHighlight(id);
				if (n) this._showTooltip(n, p.x, p.y); else this._hideTooltip();
				if (el.style) el.style.cursor = n ? "pointer" : "grab";
			}
		});
		add(this.doc, "mouseup", () => {
			if (this._drag && this.layout && this.layout.unpinNode) {
				this.layout.unpinNode(this._drag.id);
				if (this.layout.restart) this.layout.restart(0.2);
			}
			this._drag = null; this._pan = null;
		});
		add(el, "wheel", (e) => {
			if (e.preventDefault) e.preventDefault();
			const p = pos(e);
			this.setZoom(this._scale * Math.exp(-(e.deltaY || 0) * 0.0015), p.x, p.y);
		}, { passive: false });
	}

	destroy() {
		if (this.layout && this.layout.off) {
			this.layout.off("tick", this._onTick);
			this.layout.off("end", this._onTick);
		}
		for (const [t, ev, fn] of this._listeners) if (t.removeEventListener) t.removeEventListener(ev, fn);
		this._listeners = [];
		if (this._tooltip && this._tooltip.parentNode) this._tooltip.parentNode.removeChild(this._tooltip);
		this._tooltip = null;
		if (this.canvas && this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
	}
}
