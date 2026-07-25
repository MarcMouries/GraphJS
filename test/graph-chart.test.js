import { test, expect, describe, beforeEach } from "bun:test";
import { Graph, ForceDirected, GraphChart } from "../src/index.js";

// ---- Minimal fake SVG DOM (test-only; the real renderer uses the browser DOM).
function makeElement(tag) {
	return {
		tag,
		attrs: {},
		children: [],
		parentNode: null,
		_html: "",
		_text: "",
		setAttribute(k, v) { this.attrs[k] = String(v); },
		getAttribute(k) { return this.attrs[k]; },
		appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
		removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; },
		querySelectorAll(t) { return descendants(this).filter((e) => e.tag === t); },
		set textContent(v) { if (v === "") this.children = []; this._text = v; },
		get textContent() { return this._text; },
		set innerHTML(v) { this._html = v; },
		get innerHTML() { return this._html; },
	};
}
function descendants(el, out = []) {
	for (const c of el.children) { out.push(c); descendants(c, out); }
	return out;
}
const fakeDoc = { createElementNS: (_ns, tag) => makeElement(tag) };

function twoNode() {
	const g = new Graph();
	g.loadJSON({
		nodes: [{ id: "a", name: "Ana" }, { id: "b", name: "Ben" }],
		edges: [{ source: "a", target: "b", type: "family" }],
	});
	return g;
}

describe("GraphChart — SVG rendering", () => {
	let container, graph, chart;
	beforeEach(() => {
		container = makeElement("div");
		graph = twoNode();
		chart = new GraphChart(container, { document: fakeDoc, width: 400, height: 300 });
	});

	test("mounts an <svg> with a link layer and a node layer", () => {
		expect(container.children).toHaveLength(1);
		const svg = container.children[0];
		expect(svg.tag).toBe("svg");
		expect(svg.getAttribute("viewBox")).toBe("0 0 400 300");
		expect(svg.querySelectorAll("g").some((g) => g.getAttribute("class") === "gjs-links")).toBe(true);
		expect(svg.querySelectorAll("g").some((g) => g.getAttribute("class") === "gjs-nodes")).toBe(true);
	});

	const linksLayer = (svg) => svg.querySelectorAll("g").find((g) => g.getAttribute("class") === "gjs-links");

	test("draws one <g> per node and one <path> per link (defaults)", () => {
		chart.render(graph);
		const svg = container.children[0];
		expect(svg.querySelectorAll("g").filter((g) => g.getAttribute("class") === "gjs-node")).toHaveLength(2);
		expect(linksLayer(svg).querySelectorAll("path")).toHaveLength(1);
		// default node = circle + label
		expect(svg.querySelectorAll("circle")).toHaveLength(2);
		const labels = svg.querySelectorAll("text").map((t) => t.textContent).sort();
		expect(labels).toEqual(["Ana", "Ben"]);
	});

	test("positions nodes (transform) and the link path from layout coords", () => {
		graph.getNode("a").x = 10; graph.getNode("a").y = 20;
		graph.getNode("b").x = 110; graph.getNode("b").y = 120;
		chart.render(graph);
		expect(chart.nodeElement("a").getAttribute("transform")).toBe("translate(10, 20)");
		expect(linksLayer(container.children[0]).children[0].getAttribute("d")).toBe("M 10 20 L 110 120");
	});

	test("re-positions on every layout tick", () => {
		const layout = new ForceDirected(graph, { center: { x: 200, y: 150 } });
		chart.render(graph, layout);
		const before = chart.nodeElement("a").getAttribute("transform");
		layout.start(); // headless → runs ticks to convergence
		const after = chart.nodeElement("a").getAttribute("transform");
		expect(after).not.toBe(before); // the node moved as the sim ran
		// final transform matches the settled coords
		const a = graph.getNode("a");
		expect(after).toBe(`translate(${a.x}, ${a.y})`);
	});

	test("setNodeRenderer / setLinkRenderer customise the output", () => {
		let linkStyled = 0;
		chart
			.setNodeRenderer((node, g) => `<rect width="40" height="20" data-name="${node.data.name}"/>`)
			.setLinkRenderer((link, el) => { el.setAttribute("stroke", "#e00"); linkStyled++; })
			.render(graph);
		const svg = container.children[0];
		// custom renderer returned a string → set as innerHTML; no default circles
		expect(svg.querySelectorAll("circle")).toHaveLength(0);
		expect(chart.nodeElement("a").innerHTML).toContain('data-name="Ana"');
		expect(linksLayer(svg).children[0].getAttribute("stroke")).toBe("#e00");
		expect(linkStyled).toBe(1);
	});

	test("setLinkLabelRenderer draws a pill + text at the link midpoint", () => {
		graph.getNode("a").x = 0; graph.getNode("a").y = 0;
		graph.getNode("b").x = 100; graph.getNode("b").y = 0;
		chart.setLinkLabelRenderer((link) => link.type).render(graph);
		const svg = container.children[0];
		const labelLayer = svg.querySelectorAll("g").find((g) => g.getAttribute("class") === "gjs-link-labels");
		expect(labelLayer.children).toHaveLength(1);
		const labelG = labelLayer.children[0];
		expect(labelG.querySelectorAll("rect")).toHaveLength(1); // background pill
		expect(labelG.querySelectorAll("text")[0].textContent).toBe("family");
		expect(labelG.getAttribute("transform")).toBe("translate(50, 0)"); // midpoint
	});

	test("parallel edges (same node pair) curve apart", () => {
		const g = new Graph();
		g.loadJSON({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ source: "a", target: "b" }, { source: "b", target: "a" }] });
		expect(g.linkList).toHaveLength(2);
		g.getNode("a").x = 0; g.getNode("a").y = 0; g.getNode("b").x = 100; g.getNode("b").y = 0;
		const cont = makeElement("div");
		new GraphChart(cont, { document: fakeDoc }).render(g);
		const ds = linksLayer(cont.children[0]).children.map((p) => p.getAttribute("d"));
		expect(ds.every((d) => d.includes("Q"))).toBe(true); // both curved
		expect(ds[0]).not.toBe(ds[1]); // opposite offsets
	});

	test("arrows option adds a marker in <defs> and marker-end on links", () => {
		const cont = makeElement("div");
		const c = new GraphChart(cont, { document: fakeDoc, arrows: true });
		c.render(graph);
		const svg = cont.children[0];
		expect(svg.querySelectorAll("marker").some((m) => m.getAttribute("id") === "gjs-arrow")).toBe(true);
		expect(linksLayer(svg).children[0].getAttribute("marker-end")).toBe("url(#gjs-arrow)");
	});

	test("setNodeTemplate builds a rect shape from a spec (no default circle)", () => {
		chart.setNodeTemplate((node) => ({
			shape: "rect", width: 160, height: 48, cornerRadius: 8,
			fill: "#131920", stroke: "#58a6ff", cssClass: `type-${node.data.group || "x"}`,
		})).render(graph);
		const svg = container.children[0];
		expect(svg.querySelectorAll("circle")).toHaveLength(0);
		const rects = svg.querySelectorAll("rect");
		expect(rects).toHaveLength(2);
		expect(rects[0].getAttribute("width")).toBe("160");
		expect(rects[0].getAttribute("rx")).toBe("8");
		expect(rects[0].getAttribute("x")).toBe("-80"); // centred on the origin
		expect(chart.nodeElement("a").getAttribute("class")).toContain("type-");
	});

	test("hexagon template emits a 6-point polygon", () => {
		chart.setNodeTemplate(() => ({ shape: "hexagon", width: 40, height: 40 })).render(graph);
		const poly = container.children[0].querySelectorAll("polygon")[0];
		expect(poly.getAttribute("points").trim().split(/\s+/)).toHaveLength(6);
	});

	test("html template renders a foreignObject card", () => {
		chart.setNodeTemplate((node) => ({
			html: `<div class="card">${node.data.name}</div>`, htmlWidth: 140, htmlHeight: 52,
		})).render(graph);
		const svg = container.children[0];
		const fo = svg.querySelectorAll("foreignObject");
		expect(fo).toHaveLength(2);
		expect(fo[0].getAttribute("width")).toBe("140");
		const div = fo[0].children[0];
		expect(div.getAttribute("class")).toBe("gjs-card");
		expect(div.innerHTML).toContain("Ana");
		// html-only spec → no shape drawn
		expect(svg.querySelectorAll("circle")).toHaveLength(0);
	});

	test("imperative renderer takes precedence over a template", () => {
		chart
			.setNodeTemplate(() => ({ shape: "rect", width: 100, height: 40 }))
			.setNodeRenderer((node, g) => `<circle r="9"/>`)
			.render(graph);
		const svg = container.children[0];
		expect(svg.querySelectorAll("rect")).toHaveLength(0); // template ignored
		expect(chart.nodeElement("a").innerHTML).toContain("circle");
	});

	test("render is safe with no document (headless import) — no throw", () => {
		const headless = new GraphChart(null, { document: null });
		expect(() => headless.render(graph)).not.toThrow();
	});

	test("destroy unsubscribes from the layout and removes the svg", () => {
		const layout = new ForceDirected(graph);
		chart.render(graph, layout);
		chart.destroy();
		expect(container.children).toHaveLength(0);
		// ticking after destroy must not throw (handler removed)
		expect(() => layout.tick()).not.toThrow();
	});
});

describe("GraphChart — interactivity", () => {
	let container, graph, chart;
	const screenOf = (c, n) => ({ x: n.x * c._scale + c._tx, y: n.y * c._scale + c._ty });
	beforeEach(() => {
		container = makeElement("div");
		graph = twoNode();
		chart = new GraphChart(container, { document: fakeDoc, width: 400, height: 300 });
	});

	test("screenToWorld inverts the viewport transform", () => {
		chart.setZoom(2, 100, 60); // zoom about a point
		const w = chart.screenToWorld(180, 140);
		const back = { x: w.x * chart._scale + chart._tx, y: w.y * chart._scale + chart._ty };
		expect(back.x).toBeCloseTo(180, 6);
		expect(back.y).toBeCloseTo(140, 6);
	});

	test("setZoom keeps the anchor screen point fixed", () => {
		const before = chart.screenToWorld(120, 90);
		chart.setZoom(3, 120, 90);
		const after = chart.screenToWorld(120, 90);
		expect(after.x).toBeCloseTo(before.x, 6);
		expect(after.y).toBeCloseTo(before.y, 6);
		expect(chart._scale).toBe(3);
	});

	test("setZoom is clamped to [minZoom, maxZoom]", () => {
		chart.setZoom(999);
		expect(chart._scale).toBe(chart.maxZoom);
		chart.setZoom(0.0001);
		expect(chart._scale).toBe(chart.minZoom);
	});

	test("fitToView brings every node inside the viewport", () => {
		graph.getNode("a").x = -50; graph.getNode("a").y = -50;
		graph.getNode("b").x = 250; graph.getNode("b").y = 350;
		chart.render(graph);
		chart.fitToView(20);
		for (const n of graph.getNodes()) {
			const s = screenOf(chart, n);
			expect(s.x).toBeGreaterThanOrEqual(0);
			expect(s.x).toBeLessThanOrEqual(400);
			expect(s.y).toBeGreaterThanOrEqual(0);
			expect(s.y).toBeLessThanOrEqual(300);
		}
		// the scene actually carries the transform
		expect(chart.scene.getAttribute("transform")).toContain("scale(");
	});

	test("centerOnNode puts the node at the viewport centre", () => {
		graph.getNode("a").x = 33; graph.getNode("a").y = 77;
		chart.render(graph);
		chart.centerOnNode("a", 1);
		const s = screenOf(chart, graph.getNode("a"));
		expect(s.x).toBeCloseTo(200, 6); // width/2
		expect(s.y).toBeCloseTo(150, 6); // height/2
	});

	test("hitTestNode finds the node under a screen point (and null when far)", () => {
		graph.getNode("a").x = 50; graph.getNode("a").y = 50;
		graph.getNode("b").x = 300; graph.getNode("b").y = 200;
		chart.render(graph);
		expect(chart.hitTestNode(50, 50).id).toBe("a"); // identity transform
		expect(chart.hitTestNode(5, 5)).toBeNull();
	});

	test("setHighlight lits a node + neighbours, dims the rest, and clears", () => {
		const g = new Graph();
		g.loadJSON({ nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], edges: [{ source: "a", target: "b" }] });
		chart.render(g);
		chart.setHighlight("a");
		expect(chart.nodeElement("a").getAttribute("opacity")).toBe("1"); // hovered
		expect(chart.nodeElement("b").getAttribute("opacity")).toBe("1"); // neighbour
		expect(chart.nodeElement("c").getAttribute("opacity")).toBe("0.25"); // unrelated → dim
		chart.setHighlight(null);
		expect(chart.nodeElement("c").getAttribute("opacity")).toBe("1"); // restored
	});
});
