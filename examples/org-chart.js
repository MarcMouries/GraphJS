// Org-chart / employee-tree example (Walker's algorithm via TreeLayout),
// rendered as name + title cards.
//   bun run examples/org-chart.js > examples/img/org-chart.svg
import { Tree } from "../src/graph/Tree.js";
import TreeLayout from "../src/layout/TreeLayout.js";
import { renderGraphSVG } from "./render.js";

// TreeLayout logs its walk verbosely; keep stdout to pure SVG.
console.log = () => {};

// A compact company org (3 divisions, one report each) that reads cleanly at
// thumbnail size. A Tree is built from flat data where the root has
// parentId: null; each node carries { name, title } shown on the card.
const org = [
	{ id: "ceo", parentId: null, data: { name: "Olivia Pine", title: "CEO" } },
	{ id: "eng", parentId: "ceo", data: { name: "Noah Flood", title: "VP Engineering" } },
	{ id: "mkt", parentId: "ceo", data: { name: "Emma Warm", title: "VP Marketing" } },
	{ id: "sales", parentId: "ceo", data: { name: "Frank Hoffa", title: "VP Sales" } },
	{ id: "eng1", parentId: "eng", data: { name: "Grace Kim", title: "Eng Lead" } },
	{ id: "mkt1", parentId: "mkt", data: { name: "Ava Stone", title: "Brand Lead" } },
	{ id: "sales1", parentId: "sales", data: { name: "Liam Park", title: "Account Exec" } },
];

const tree = new Tree(org);

const layout = new TreeLayout(tree, {
	levelSeparation: 90,
	siblingSpacing: 150,
	subtreeSeparation: 150,
	nodeWidth: 130,
	stackedLeaves: false,
	maximumDepth: 5,
});
layout.calculate_Positions(tree.getRoot(), { x: 0, y: 0 });

const svg = renderGraphSVG(tree, {
	fit: { width: 460, height: 360 },
	preserveAspect: false, // stretch rows/columns to fill the box evenly
	maxScale: 1.6,
	padding: 18,
	shape: "card",
	cardWidth: 128,
	cardHeight: 50,
	accent: "#8957e5",
	linkColor: "#c3b3e6",
	cardTitle: (n) => (n.data && n.data.name) || n.id,
	cardSubtitle: (n) => (n.data && n.data.title) || "",
});
process.stdout.write(svg + "\n");
