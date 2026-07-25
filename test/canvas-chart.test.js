import { test, expect, describe, beforeEach } from "bun:test";
import { Graph, CanvasChart, GraphChart, createChart } from "../src/index.js";

// ---- Fake canvas + recording 2D context (test-only).
function fakeCtx() {
	const ops = [];
	const rec = (name) => (...a) => ops.push(name);
	return {
		ops,
		setTransform: rec("setTransform"), clearRect: rec("clearRect"), save: rec("save"), restore: rec("restore"),
		translate: rec("translate"), scale: rec("scale"), beginPath: rec("beginPath"), closePath: rec("closePath"),
		moveTo: rec("moveTo"), lineTo: rec("lineTo"), quadraticCurveTo: rec("quadraticCurveTo"),
		arc: rec("arc"), arcTo: rec("arcTo"), stroke: rec("stroke"), fill: rec("fill"),
		fillText: rec("fillText"), setLineDash: rec("setLineDash"),
		measureText: (t) => ({ width: (t || "").length * 6 }),
	};
}
function makeDoc() {
	return {
		createElement(tag) {
			if (tag === "canvas") { const ctx = fakeCtx(); return { tag, ctx, style: {}, width: 0, height: 0, getContext: () => ctx, parentNode: null }; }
			return { tag, style: {}, setAttribute() {}, innerHTML: "", parentNode: null };
		},
	};
}
const makeContainer = () => ({ children: [], appendChild(c) { c.parentNode = this; this.children.push(c); }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); } });
function twoNodeGraph() {
	const g = new Graph();
	g.loadJSON({ nodes: [{ id: "a", name: "Ana" }, { id: "b", name: "Ben" }], edges: [{ source: "a", target: "b" }] });
	return g;
}

describe("createChart (backend factory)", () => {
	const c = makeContainer();
	test("defaults to the SVG GraphChart", () => {
		expect(createChart(c, { document: null }) instanceof GraphChart).toBe(true);
	});
	test("renderer:'canvas' → CanvasChart", () => {
		expect(createChart(c, { document: null, renderer: "canvas" }) instanceof CanvasChart).toBe(true);
	});
	test("renderer:'auto' picks by node count vs threshold", () => {
		expect(createChart(c, { document: null, renderer: "auto", nodeCount: 5000 }) instanceof CanvasChart).toBe(true);
		expect(createChart(c, { document: null, renderer: "auto", nodeCount: 50 }) instanceof GraphChart).toBe(true);
		expect(createChart(c, { document: null, renderer: "auto", nodeCount: 50, threshold: 10 }) instanceof CanvasChart).toBe(true);
	});
});

describe("CanvasChart — drawing", () => {
	let container, doc, graph, chart;
	beforeEach(() => {
		container = makeContainer();
		doc = makeDoc();
		graph = twoNodeGraph();
		chart = new CanvasChart(container, { document: doc, width: 400, height: 300 });
	});

	test("mounts a <canvas> and gets a 2D context", () => {
		expect(container.children[0].tag).toBe("canvas");
		expect(chart.ctx).toBeTruthy();
	});

	test("default render draws a circle per node and a stroked link", () => {
		chart.render(graph);
		const ops = chart.ctx.ops;
		expect(ops.filter((o) => o === "arc")).toHaveLength(2); // two default circles
		expect(ops).toContain("moveTo"); // the link path
		expect(ops).toContain("lineTo");
		expect(ops.filter((o) => o === "stroke").length).toBeGreaterThanOrEqual(3); // 1 link + 2 node strokes
	});

	test("hexagon template draws polygons (no circles)", () => {
		chart.setNodeTemplate(() => ({ shape: "hexagon", width: 30, height: 30 })).render(graph);
		const ops = chart.ctx.ops;
		expect(ops.filter((o) => o === "arc")).toHaveLength(0);
		expect(ops.filter((o) => o === "lineTo").length).toBeGreaterThanOrEqual(10); // 5 sides × 2 nodes
	});

	test("re-draws on every layout tick", () => {
		const ForceDirected = require("../src/layout/ForceDirected.js").default;
		const layout = new ForceDirected(graph, { center: { x: 200, y: 150 } });
		chart.render(graph, layout);
		const n0 = chart.ctx.ops.length;
		layout.tick();
		expect(chart.ctx.ops.length).toBeGreaterThan(n0);
	});

	test("headless-safe with no document", () => {
		const headless = new CanvasChart(null, { document: null });
		expect(() => headless.render(graph)).not.toThrow();
	});
});

describe("CanvasChart — viewport (shared model)", () => {
	let chart, graph;
	const screenOf = (c, n) => ({ x: n.x * c._scale + c._tx, y: n.y * c._scale + c._ty });
	beforeEach(() => {
		graph = twoNodeGraph();
		chart = new CanvasChart(makeContainer(), { document: makeDoc(), width: 400, height: 300 });
	});
	test("fitToView brings every node into the viewport", () => {
		graph.getNode("a").x = -40; graph.getNode("a").y = -40;
		graph.getNode("b").x = 240; graph.getNode("b").y = 320;
		chart.render(graph);
		chart.fitToView(20);
		for (const n of graph.getNodes()) {
			const s = screenOf(chart, n);
			expect(s.x).toBeGreaterThanOrEqual(0); expect(s.x).toBeLessThanOrEqual(400);
			expect(s.y).toBeGreaterThanOrEqual(0); expect(s.y).toBeLessThanOrEqual(300);
		}
	});
	test("setZoom keeps the anchor point fixed and clamps", () => {
		const before = chart.screenToWorld(120, 90);
		chart.setZoom(3, 120, 90);
		const after = chart.screenToWorld(120, 90);
		expect(after.x).toBeCloseTo(before.x, 6);
		expect(chart.setZoom(999)._scale).toBe(chart.maxZoom);
	});
	test("hitTestNode picks the node under a screen point", () => {
		graph.getNode("a").x = 60; graph.getNode("a").y = 60;
		graph.getNode("b").x = 300; graph.getNode("b").y = 250;
		chart.render(graph);
		expect(chart.hitTestNode(60, 60).id).toBe("a");
		expect(chart.hitTestNode(5, 5)).toBeNull();
	});
});
