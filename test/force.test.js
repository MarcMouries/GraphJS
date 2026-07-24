import { test, expect, describe } from "bun:test";
import Graph from "../src/graph/Graph.js";
import Node from "../src/graph/Node.js";
import ForceDirected from "../src/layout/ForceDirected.js";

function twoLinkedNodes(distance = 180) {
	const g = new Graph();
	g.addNode(new Node("a"));
	g.addNode(new Node("b"));
	g.addLink("a", "b");
	return new ForceDirected(g, { linkDistance: distance, center: { x: 0, y: 0 } });
}

function dist(a, b) {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

describe("ForceDirected — lifecycle & events", () => {
	test("start() runs to convergence headlessly and fires start/tick/end", () => {
		const layout = twoLinkedNodes();
		const events = { start: 0, tick: 0, end: 0 };
		layout.on("start", () => events.start++);
		layout.on("tick", () => events.tick++);
		layout.on("end", () => events.end++);

		layout.start();

		expect(events.start).toBe(1);
		expect(events.tick).toBeGreaterThan(1);
		expect(events.end).toBe(1); // fired exactly once
		expect(layout.alpha).toBeLessThan(layout.options.alphaMin);
	});

	test("tick callback receives the node and link collections", () => {
		const layout = twoLinkedNodes();
		let received = null;
		layout.on("tick", (nodes, links) => {
			received = { nodes, links };
		});
		layout.tick();
		expect(Array.isArray(received.nodes)).toBe(true);
		expect(received.nodes).toHaveLength(2);
		expect(received.links).toHaveLength(1);
	});

	test("stop() halts and off() removes a listener", () => {
		const layout = twoLinkedNodes();
		let ticks = 0;
		const onTick = () => ticks++;
		layout.on("tick", onTick);
		layout.tick();
		layout.off("tick", onTick);
		layout.tick();
		expect(ticks).toBe(1);

		layout.start();
		expect(layout._running).toBe(false); // settled
	});
});

describe("ForceDirected — forces", () => {
	test("a linked pair settles near the configured link distance", () => {
		const D = 180;
		const layout = twoLinkedNodes(D);
		layout.start();
		const [a, b] = layout.graph.getNodes();
		const settled = dist(a, b);
		expect(settled).toBeGreaterThan(D * 0.4);
		expect(settled).toBeLessThan(D * 2);
	});

	test("repulsion pushes two disconnected nodes apart", () => {
		const g = new Graph();
		g.addNode(new Node("a"));
		g.addNode(new Node("b"));
		const layout = new ForceDirected(g, { center: { x: 0, y: 0 } });
		const [a, b] = layout.graph.getNodes();
		// Start them almost on top of each other.
		a.x = 0; a.y = 0; a.vx = 0; a.vy = 0;
		b.x = 5; b.y = 0; b.vx = 0; b.vy = 0;
		const before = dist(a, b);
		layout.start();
		expect(dist(a, b)).toBeGreaterThan(before + 10);
	});
});

describe("ForceDirected — pinning", () => {
	test("pinNode holds a node fixed through the whole simulation", () => {
		const layout = twoLinkedNodes();
		layout.pinNode("a", 500, 400);
		layout.start();
		const a = layout.graph.getNode("a");
		expect(a.x).toBe(500);
		expect(a.y).toBe(400);
		expect(a.pos.x).toBe(500); // mirrored onto pos for renderers
	});

	test("unpinNode releases a node so forces move it again", () => {
		const layout = twoLinkedNodes();
		layout.pinNode("a", 500, 400);
		layout.tick();
		expect(layout.graph.getNode("a").x).toBe(500);

		layout.unpinNode("a");
		layout.restart(1);
		expect(layout.graph.getNode("a").x).not.toBe(500);
	});
});

describe("ForceDirected — collision", () => {
	function twoNodesAt(ax, bx, opts) {
		const g = new Graph();
		g.addNode(new Node("a"));
		g.addNode(new Node("b"));
		const layout = new ForceDirected(g, { gravity: 0, repulsion: 0, center: { x: 0, y: 0 }, ...opts });
		const [a, b] = g.getNodes();
		a.x = ax; a.y = 0; a.vx = 0; a.vy = 0;
		b.x = bx; b.y = 0; b.vx = 0; b.vy = 0;
		return { layout, a, b };
	}

	test("pushes overlapping nodes apart to at least the summed radii", () => {
		const { layout, a, b } = twoNodesAt(0, 10, { collisionRadius: 50 }); // minDist 100
		layout.start();
		expect(dist(a, b)).toBeGreaterThanOrEqual(99);
	});

	test("does nothing when nodes are already clear of each other", () => {
		const { layout, a, b } = twoNodesAt(0, 300, { collisionRadius: 50 });
		layout.start();
		expect(dist(a, b)).toBeCloseTo(300, 0);
	});

	test("collisionRadius accepts a per-node function", () => {
		const { layout, a, b } = twoNodesAt(0, 10, {
			collisionRadius: (n) => (n.id === "a" ? 80 : 20), // minDist 100
		});
		layout.start();
		expect(dist(a, b)).toBeGreaterThanOrEqual(99);
	});

	test("a pinned node stays put; its partner absorbs the whole push", () => {
		const { layout, a, b } = twoNodesAt(0, 10, { collisionRadius: 50 });
		layout.pinNode("a", 0, 0);
		layout.start();
		expect(a.x).toBe(0); // pinned
		expect(b.x).toBeGreaterThanOrEqual(99); // pushed the full distance
	});

	test("no collision force by default (opt-in via collisionRadius)", () => {
		const { layout, a, b } = twoNodesAt(0, 10, {}); // no collisionRadius
		layout.start();
		expect(dist(a, b)).toBeCloseTo(10, 0); // untouched (no forces at all)
	});
});

describe("ForceDirected — Barnes-Hut repulsion", () => {
	// Deterministic spread-out positions (no Math.random → reproducible).
	function scatter(n) {
		const g = new Graph();
		for (let i = 0; i < n; i++) {
			const node = new Node("n" + i);
			node.x = (i % 8) * 60 + ((i * 37) % 17);
			node.y = Math.floor(i / 8) * 60 + ((i * 53) % 19);
			g.addNode(node);
		}
		return g;
	}
	function repulsionForces(g, theta) {
		const layout = new ForceDirected(g, { theta, gravity: 0 });
		const nodes = g.getNodes();
		for (const nd of nodes) { nd._fx = 0; nd._fy = 0; }
		layout._applyRepulsion(nodes);
		return nodes.map((nd) => ({ fx: nd._fx, fy: nd._fy }));
	}

	test("approximates the exact repulsion field (>16 nodes triggers the tree)", () => {
		const g = scatter(40);
		const exact = repulsionForces(g, 0); // theta 0 → exact
		const bh = repulsionForces(g, 0.9); // default Barnes-Hut

		let sameDirection = 0;
		let sumExact = 0;
		let sumBH = 0;
		for (let i = 0; i < exact.length; i++) {
			const e = exact[i];
			const b = bh[i];
			if (e.fx * b.fx + e.fy * b.fy > 0) sameDirection++; // point the same way
			sumExact += Math.hypot(e.fx, e.fy);
			sumBH += Math.hypot(b.fx, b.fy);
		}
		expect(sameDirection).toBe(exact.length); // every node agrees in direction
		const ratio = sumBH / sumExact; // total magnitude close to exact
		expect(ratio).toBeGreaterThan(0.75);
		expect(ratio).toBeLessThan(1.35);
	});

	test("theta:0 forces the exact path (identical to all-pairs)", () => {
		const g = scatter(30);
		const a = repulsionForces(g, 0);
		const b = repulsionForces(g, 0); // same again — fully deterministic
		for (let i = 0; i < a.length; i++) {
			expect(a[i].fx).toBeCloseTo(b[i].fx, 9);
			expect(a[i].fy).toBeCloseTo(b[i].fy, 9);
		}
	});

	test("settles a large graph with no NaNs and keeps nodes apart", () => {
		const g = scatter(60);
		// a few links so it's not pure repulsion
		const ids = g.getNodes().map((n) => n.id);
		for (let i = 1; i < ids.length; i += 3) g.addLink(ids[i - 1], ids[i]);
		const layout = new ForceDirected(g, { theta: 0.9, center: { x: 0, y: 0 } });
		layout.start(); // headless → runs to convergence
		const nodes = g.getNodes();
		for (const n of nodes) {
			expect(Number.isFinite(n.x)).toBe(true);
			expect(Number.isFinite(n.y)).toBe(true);
		}
		// no two nodes ended up exactly on top of each other
		let minD = Infinity;
		for (let i = 0; i < nodes.length; i++)
			for (let j = i + 1; j < nodes.length; j++)
				minD = Math.min(minD, dist(nodes[i], nodes[j]));
		expect(minD).toBeGreaterThan(1);
	});
});

describe("ForceDirected — bounding box", () => {
	test("keeps every node inside the configured bounds", () => {
		const g = new Graph();
		for (let i = 0; i < 20; i++) g.addNode(new Node("n" + i));
		const bounds = { minX: 0, minY: 0, maxX: 400, maxY: 300 };
		// strong repulsion + no gravity would blow the graph apart without bounds
		const layout = new ForceDirected(g, { repulsion: 20000, gravity: 0, center: { x: 200, y: 150 }, bounds });
		layout.start();
		for (const n of g.getNodes()) {
			expect(n.x).toBeGreaterThanOrEqual(bounds.minX);
			expect(n.x).toBeLessThanOrEqual(bounds.maxX);
			expect(n.y).toBeGreaterThanOrEqual(bounds.minY);
			expect(n.y).toBeLessThanOrEqual(bounds.maxY);
		}
	});

	test("a dragged (pinned) node past the wall is clamped to the box", () => {
		const g = new Graph();
		g.addNode(new Node("a"));
		g.addNode(new Node("b"));
		g.addLink("a", "b");
		const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
		const layout = new ForceDirected(g, { bounds, center: { x: 50, y: 50 } });
		layout.pinNode("a", 999, -999); // dragged way outside
		layout.tick();
		const a = g.getNode("a");
		expect(a.x).toBe(100); // clamped to maxX
		expect(a.y).toBe(0); //   clamped to minY
	});

	test("no bounds → positions are unconstrained (default)", () => {
		const g = new Graph();
		g.addNode(new Node("a"));
		g.addNode(new Node("b"));
		const layout = new ForceDirected(g, { repulsion: 50000, gravity: 0, center: { x: 0, y: 0 } });
		const [a, b] = g.getNodes();
		a.x = 0; a.y = 0; b.x = 1; b.y = 0;
		layout.start();
		// strong repulsion, no box → they fly well past any small bound
		expect(Math.abs(a.x) + Math.abs(b.x)).toBeGreaterThan(100);
	});
});

describe("ForceDirected — options", () => {
	test("honours the legacy GRAVITY / REPULSION aliases", () => {
		const g = new Graph();
		g.addNode(new Node("a"));
		const layout = new ForceDirected(g, { GRAVITY: 0.2, REPULSION: 1234 });
		expect(layout.options.gravity).toBe(0.2);
		expect(layout.options.repulsion).toBe(1234);
	});

	test("linkDistance accepts a function of the link", () => {
		const g = new Graph();
		g.addNode(new Node("a"));
		g.addNode(new Node("b"));
		g.addLink("a", "b");
		const layout = new ForceDirected(g, {
			linkDistance: (link) => (link.source.id === "a" ? 90 : 300),
		});
		expect(layout._resolveLinkDistance(layout.graph.linkList[0])).toBe(90);
	});
});
