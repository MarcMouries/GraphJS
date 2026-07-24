// =============================================================
// Force Directed Layout
// -------------------------------------------------------------
// A physics-based graph layout with a real animation loop.
//
//   const layout = new ForceDirected(graph, {
//     gravity: 0.05, repulsion: 800, damping: 0.9,
//     linkDistance: 180, linkStrength: 0.7,
//     center: { x: 600, y: 400 },
//   });
//   layout.on("tick", (nodes) => renderer.update(nodes));
//   layout.on("end", () => console.log("settled"));
//   layout.pinNode("subject_id", 600, 400);
//   layout.start();
//
// Node positions are exposed as `node.x` / `node.y` (canonical) and mirrored
// onto `node.pos` for renderers that read the Vector. Pinned nodes carry
// `node.fx` / `node.fy`.
// =============================================================
import AbstractGraphLayout from "./AbstractGraphLayout";

const DEFAULTS = {
	gravity: 0.05, // attraction strength toward `center`
	repulsion: 800, // node-node repulsion coefficient
	linkDistance: 180, // rest length of a link: number | (link) => number
	linkStrength: 0.7, // spring stiffness (0..1)
	damping: 0.9, // velocity retained each tick (0..1)
	alphaDecay: 0.0228, // cooling rate per tick
	alphaMin: 0.001, // simulation settles below this alpha
	center: null, // { x, y }; defaults to the origin
	collisionRadius: null, // number | (node) => number; null disables collision
	collisionStrength: 0.8, // how hard overlapping nodes are pushed apart (0..1)
	theta: 0.9, // Barnes-Hut accuracy: larger = faster/approximate, 0 = exact O(n²)
	bounds: null, // { minX, minY, maxX, maxY } — clamp node positions into this box
};

export default class ForceDirected extends AbstractGraphLayout {
	constructor(graph, options = {}) {
		super(graph);
		this.graph = graph;

		const o = options || {};
		this.options = {
			// Accept the legacy uppercase GRAVITY / REPULSION aliases.
			gravity: o.gravity ?? o.GRAVITY ?? DEFAULTS.gravity,
			repulsion: o.repulsion ?? o.REPULSION ?? DEFAULTS.repulsion,
			linkDistance: o.linkDistance ?? DEFAULTS.linkDistance,
			linkStrength: o.linkStrength ?? DEFAULTS.linkStrength,
			damping: o.damping ?? DEFAULTS.damping,
			alphaDecay: o.alphaDecay ?? DEFAULTS.alphaDecay,
			alphaMin: o.alphaMin ?? DEFAULTS.alphaMin,
			center: o.center ?? DEFAULTS.center ?? { x: 0, y: 0 },
			collisionRadius: o.collisionRadius ?? DEFAULTS.collisionRadius,
			collisionStrength: o.collisionStrength ?? DEFAULTS.collisionStrength,
			theta: o.theta ?? DEFAULTS.theta,
			bounds: o.bounds ?? DEFAULTS.bounds,
		};
		this.center = this.options.center;

		this.alpha = 1;
		this._running = false;
		this._ended = false;
		this._raf = null;
		this._listeners = { start: [], tick: [], end: [] };

		this.initNodes();
	}

	// -----------------------------------------------------------------
	//  Event emitter
	// -----------------------------------------------------------------
	on(event, handler) {
		(this._listeners[event] ||= []).push(handler);
		return this;
	}
	off(event, handler) {
		const list = this._listeners[event];
		if (list) this._listeners[event] = list.filter((h) => h !== handler);
		return this;
	}
	emit(event, ...args) {
		const list = this._listeners[event];
		if (list) for (const h of list.slice()) h(...args);
	}

	// -----------------------------------------------------------------
	//  Seeding
	// -----------------------------------------------------------------
	// Deterministic circular seed: reproducible layouts (no Math.random),
	// which also keeps the simulation and its tests stable.
	initNodes() {
		const nodes = this.graph.getNodes();
		const n = nodes.length || 1;
		const radius = this.options.linkDistance * Math.max(1, n / (2 * Math.PI));
		nodes.forEach((node, i) => {
			if (typeof node.x !== "number" || typeof node.y !== "number") {
				const angle = (2 * Math.PI * i) / n;
				node.x = this.center.x + radius * Math.cos(angle);
				node.y = this.center.y + radius * Math.sin(angle);
			}
			if (typeof node.vx !== "number") node.vx = 0;
			if (typeof node.vy !== "number") node.vy = 0;
			this._syncPos(node);
		});
	}

	_syncPos(node) {
		if (node.pos) {
			node.pos.x = node.x;
			node.pos.y = node.y;
		} else {
			node.pos = { x: node.x, y: node.y };
		}
	}

	_resolveLinkDistance(link) {
		const d = this.options.linkDistance;
		return typeof d === "function" ? d(link) : d;
	}

	_resolveCollisionRadius(node) {
		const c = this.options.collisionRadius;
		if (c == null) return 0;
		return typeof c === "function" ? c(node) : c;
	}

	// -----------------------------------------------------------------
	//  Pinning
	// -----------------------------------------------------------------
	pinNode(nodeId, x, y) {
		const node = this.graph.getNode(nodeId);
		if (!node) return this;
		node.fx = x != null ? x : node.x;
		node.fy = y != null ? y : node.y;
		node.x = node.fx;
		node.y = node.fy;
		node.vx = 0;
		node.vy = 0;
		this._syncPos(node);
		return this;
	}
	unpinNode(nodeId) {
		const node = this.graph.getNode(nodeId);
		if (node) {
			node.fx = null;
			node.fy = null;
		}
		return this;
	}

	// -----------------------------------------------------------------
	//  Simulation loop
	// -----------------------------------------------------------------
	start() {
		if (this._running) return this;
		this._running = true;
		this._ended = false;
		this.emit("start");

		if (typeof requestAnimationFrame === "function") {
			const loop = () => {
				if (!this._running) return;
				this.tick();
				if (this._running) this._raf = requestAnimationFrame(loop);
			};
			this._raf = requestAnimationFrame(loop);
		} else {
			// Headless (Node/Bun): run synchronously to convergence.
			let guard = 0;
			while (this._running && this.alpha >= this.options.alphaMin && guard < 100000) {
				this.tick();
				guard++;
			}
		}
		return this;
	}

	stop() {
		this._running = false;
		if (this._raf != null && typeof cancelAnimationFrame === "function") {
			cancelAnimationFrame(this._raf);
		}
		this._raf = null;
		return this;
	}

	// Warm restart: re-heat the simulation without resetting positions.
	restart(alpha = 1) {
		this.alpha = alpha;
		this._ended = false;
		if (!this._running) this.start();
		return this;
	}

	// One cooling step of the simulation. Safe to call manually (tests,
	// step-through) as well as from the animation loop.
	tick() {
		this._step(true);
		this.alpha *= 1 - this.options.alphaDecay;
		this.emit("tick", this.graph.getNodes(), this.graph.linkList || []);
		if (this.alpha < this.options.alphaMin && !this._ended) {
			this._ended = true;
			this._running = false;
			if (this._raf != null && typeof cancelAnimationFrame === "function") {
				cancelAnimationFrame(this._raf);
			}
			this._raf = null;
			this.emit("end");
		}
		return this;
	}

	// Legacy single-step API used by the standalone canvas harness. Runs a
	// physics step at full strength (no cooling, no events).
	applyForces() {
		this._step(false);
	}
	// Legacy alias.
	run() {
		return this.start();
	}

	// -----------------------------------------------------------------
	//  Repulsion
	// -----------------------------------------------------------------
	_applyRepulsion(nodes) {
		if (this.options.repulsion === 0 || nodes.length < 2) return;
		// Exact for small graphs (tree overhead isn't worth it, and it keeps the
		// result deterministic) or when the caller opts out with theta <= 0.
		if (this.options.theta <= 0 || nodes.length <= 16) this._repulsionExact(nodes);
		else this._repulsionBarnesHut(nodes);
	}

	// Exact all-pairs inverse-square repulsion — O(n²).
	_repulsionExact(nodes) {
		const repulsion = this.options.repulsion;
		for (let i = 0; i < nodes.length; i++) {
			for (let j = i + 1; j < nodes.length; j++) {
				const a = nodes[i];
				const b = nodes[j];
				let dx = b.x - a.x;
				let dy = b.y - a.y;
				let d2 = dx * dx + dy * dy;
				if (d2 === 0) {
					dx = (i - j) || 1; // deterministic nudge for coincident nodes
					dy = 1;
					d2 = dx * dx + dy * dy;
				}
				const dist = Math.sqrt(d2);
				const force = repulsion / d2;
				a._fx -= (dx / dist) * force;
				a._fy -= (dy / dist) * force;
				b._fx += (dx / dist) * force;
				b._fy += (dy / dist) * force;
			}
		}
	}

	// Barnes-Hut approximate repulsion — O(n log n). Build a quadtree, then for
	// each node treat any cell whose size/distance ratio is below `theta` as a
	// single body at its centre of mass.
	_repulsionBarnesHut(nodes) {
		let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		for (const n of nodes) {
			if (n.x < minX) minX = n.x;
			if (n.y < minY) minY = n.y;
			if (n.x > maxX) maxX = n.x;
			if (n.y > maxY) maxY = n.y;
		}
		const size = Math.max(maxX - minX, maxY - minY) || 1;
		const root = { x: minX, y: minY, size, mass: 0, cx: 0, cy: 0, body: null, children: null };
		for (const n of nodes) this._bhInsert(root, n, 0);

		const theta2 = this.options.theta * this.options.theta;
		const repulsion = this.options.repulsion;
		for (const n of nodes) this._bhForce(n, root, theta2, repulsion);
	}

	_bhInsert(cell, node, depth) {
		// Running centre of mass for the cell.
		const m = cell.mass;
		cell.cx = (cell.cx * m + node.x) / (m + 1);
		cell.cy = (cell.cy * m + node.y) / (m + 1);
		cell.mass = m + 1;

		if (cell.mass === 1) {
			cell.body = node; // first body: cell is a leaf
			return;
		}
		// Stop subdividing coincident/near-coincident points (avoid infinite depth);
		// such a cell keeps accumulating mass and is treated as a super-body.
		if (cell.size < 1e-3 || depth > 48) {
			cell.body = null;
			return;
		}
		if (!cell.children) {
			cell.children = [null, null, null, null];
			if (cell.body) {
				this._bhPlace(cell, cell.body, depth); // push the existing body down
				cell.body = null;
			}
		}
		this._bhPlace(cell, node, depth);
	}

	_bhPlace(cell, node, depth) {
		const half = cell.size / 2;
		const right = node.x >= cell.x + half ? 1 : 0;
		const bottom = node.y >= cell.y + half ? 1 : 0;
		const q = bottom * 2 + right;
		let child = cell.children[q];
		if (!child) {
			child = { x: cell.x + right * half, y: cell.y + bottom * half, size: half, mass: 0, cx: 0, cy: 0, body: null, children: null };
			cell.children[q] = child;
		}
		this._bhInsert(child, node, depth + 1);
	}

	_bhForce(node, cell, theta2, repulsion) {
		if (cell.mass === 0) return;
		let dx = cell.cx - node.x;
		let dy = cell.cy - node.y;
		let d2 = dx * dx + dy * dy;

		if (!cell.children) {
			// Leaf (single body, or a coincident super-body).
			if (cell.body === node && cell.mass === 1) return; // skip self
			if (d2 === 0) { dx = 1; dy = 1; d2 = 2; } // deterministic nudge
			const dist = Math.sqrt(d2);
			const force = (repulsion * cell.mass) / d2;
			node._fx -= (dx / dist) * force;
			node._fy -= (dy / dist) * force;
			return;
		}
		// Internal cell far enough away → approximate as one body at its COM.
		if (cell.size * cell.size < theta2 * d2) {
			if (d2 === 0) return;
			const dist = Math.sqrt(d2);
			const force = (repulsion * cell.mass) / d2;
			node._fx -= (dx / dist) * force;
			node._fy -= (dy / dist) * force;
			return;
		}
		// Too close to approximate → recurse into the occupied quadrants.
		for (const child of cell.children) if (child) this._bhForce(node, child, theta2, repulsion);
	}

	// -----------------------------------------------------------------
	//  Physics — one integration step.
	//  `cool` scales displacement by the current alpha so the system settles.
	// -----------------------------------------------------------------
	_step(cool) {
		const nodes = this.graph.getNodes();
		const links = this.graph.linkList || [];
		const { linkStrength, gravity, damping } = this.options;

		for (const node of nodes) {
			node._fx = 0;
			node._fy = 0;
		}

		// Node-node repulsion (inverse-square). Barnes-Hut O(n log n) for larger
		// graphs, exact O(n²) for small ones / when theta <= 0.
		this._applyRepulsion(nodes);

		// Link springs pull endpoints toward the rest length.
		for (const link of links) {
			const s = link.source;
			const t = link.target;
			if (!s || !t) continue;
			const dx = t.x - s.x;
			const dy = t.y - s.y;
			const dist = Math.sqrt(dx * dx + dy * dy) || 1e-6;
			const desired = this._resolveLinkDistance(link);
			const k = ((dist - desired) / dist) * linkStrength;
			const fx = dx * k * 0.5;
			const fy = dy * k * 0.5;
			s._fx += fx;
			s._fy += fy;
			t._fx -= fx;
			t._fy -= fy;
		}

		// Gravity toward the configured center.
		for (const node of nodes) {
			node._fx += (this.center.x - node.x) * gravity;
			node._fy += (this.center.y - node.y) * gravity;
		}

		// Integrate.
		const scale = cool ? this.alpha : 1;
		for (const node of nodes) {
			if (node.fx != null && node.fy != null) {
				node.x = node.fx;
				node.y = node.fy;
				node.vx = 0;
				node.vy = 0;
			} else {
				node.vx = (node.vx + node._fx) * damping;
				node.vy = (node.vy + node._fy) * damping;
				node.x += node.vx * scale;
				node.y += node.vy * scale;
			}
			this._syncPos(node);
		}

		// Collision: separate overlapping nodes (position-based, respects pins).
		if (this.options.collisionRadius != null) {
			const strength = this.options.collisionStrength;
			for (let i = 0; i < nodes.length; i++) {
				for (let j = i + 1; j < nodes.length; j++) {
					const a = nodes[i];
					const b = nodes[j];
					const minDist = this._resolveCollisionRadius(a) + this._resolveCollisionRadius(b);
					if (minDist <= 0) continue;
					let dx = b.x - a.x;
					let dy = b.y - a.y;
					let d2 = dx * dx + dy * dy;
					if (d2 === 0) {
						dx = (i - j) || 1;
						dy = 1;
						d2 = dx * dx + dy * dy;
					}
					const dist = Math.sqrt(d2);
					if (dist >= minDist) continue;

					const aPinned = a.fx != null && a.fy != null;
					const bPinned = b.fx != null && b.fy != null;
					if (aPinned && bPinned) continue;

					const overlap = (minDist - dist) * strength;
					const ux = dx / dist;
					const uy = dy / dist;
					// A pinned node stays put; its partner absorbs the whole push.
					const aShare = aPinned ? 0 : bPinned ? 1 : 0.5;
					const bShare = bPinned ? 0 : aPinned ? 1 : 0.5;
					a.x -= ux * overlap * aShare;
					a.y -= uy * overlap * aShare;
					b.x += ux * overlap * bShare;
					b.y += uy * overlap * bShare;
					this._syncPos(a);
					this._syncPos(b);
				}
			}
		}

		// Bounding-box constraint: keep every node within the configured box.
		const bounds = this.options.bounds;
		if (bounds) {
			for (const node of nodes) {
				if (node.x < bounds.minX) { node.x = bounds.minX; if (node.vx < 0) node.vx = 0; }
				else if (node.x > bounds.maxX) { node.x = bounds.maxX; if (node.vx > 0) node.vx = 0; }
				if (node.y < bounds.minY) { node.y = bounds.minY; if (node.vy < 0) node.vy = 0; }
				else if (node.y > bounds.maxY) { node.y = bounds.maxY; if (node.vy > 0) node.vy = 0; }
				this._syncPos(node);
			}
		}
	}
}
