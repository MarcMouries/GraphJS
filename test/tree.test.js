import { test, expect, describe } from "bun:test";
import { Tree, TreeLayout } from "../src/index.js";

// Build a flat org where subtrees have DIFFERENT depths — the case a naive
// Walker's-algorithm port gets wrong (deep cousins in adjacent subtrees collide).
const UNEQUAL = [
  { id: "ceo", parentId: null, data: { name: "ceo" } },
  { id: "eng", parentId: "ceo", data: { name: "eng" } },
  { id: "mkt", parentId: "ceo", data: { name: "mkt" } },
  { id: "sales", parentId: "ceo", data: { name: "sales" } },
  { id: "engL", parentId: "eng", data: { name: "engL" } }, // eng goes one level deeper
  { id: "qaL", parentId: "eng", data: { name: "qaL" } },
  { id: "e1", parentId: "engL", data: { name: "e1" } },
  { id: "e2", parentId: "engL", data: { name: "e2" } },
  { id: "brand", parentId: "mkt", data: { name: "brand" } },
  { id: "growth", parentId: "mkt", data: { name: "growth" } },
  { id: "ae1", parentId: "sales", data: { name: "ae1" } },
  { id: "ae2", parentId: "sales", data: { name: "ae2" } },
];

const NW = 168, NH = 54;
function layout(flat, opts = {}) {
  const tree = new Tree(flat);
  const l = new TreeLayout(tree, {
    levelSeparation: 116, siblingSpacing: 34, subtreeSeparation: 34,
    nodeWidth: NW, stackedLeaves: false, maximumDepth: 20, ...opts,
  });
  l.calculate_Positions(tree.getRoot(), { x: 0, y: 0 });
  return tree;
}

describe("TreeLayout — no overlaps (Buchheim tidy tree)", () => {
  test("no two nodes overlap, even across subtrees of different depth", () => {
    const nodes = layout(UNEQUAL).getNodes();
    const overlaps = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        if (Math.abs(a.x - b.x) < NW && Math.abs(a.y - b.y) < NH) {
          overlaps.push(`${a.id} <> ${b.id}`);
        }
      }
    }
    expect(overlaps).toEqual([]);
  });

  test("nodes on the same level keep at least nodeWidth center-to-center", () => {
    const nodes = layout(UNEQUAL).getNodes();
    const byLevel = new Map();
    for (const n of nodes) (byLevel.get(n.y) || byLevel.set(n.y, []).get(n.y)).push(n);
    for (const row of byLevel.values()) {
      row.sort((a, b) => a.x - b.x);
      for (let i = 1; i < row.length; i++) {
        expect(row[i].x - row[i - 1].x).toBeGreaterThanOrEqual(NW);
      }
    }
  });

  test("y increases strictly with depth; parents sit above their children", () => {
    const tree = layout(UNEQUAL);
    const ceo = tree.getNode("ceo"), eng = tree.getNode("eng"), e1 = tree.getNode("e1");
    expect(ceo.y).toBeLessThan(eng.y);
    expect(eng.y).toBeLessThan(e1.y);
  });

  test("a parent is centered over its children", () => {
    const tree = layout(UNEQUAL);
    const mkt = tree.getNode("mkt");
    const brand = tree.getNode("brand"), growth = tree.getNode("growth");
    expect(mkt.x).toBeCloseTo((brand.x + growth.x) / 2, 1);
  });

  test("a wide fan-out (5 siblings) stays tidy and non-overlapping", () => {
    const flat = [{ id: "r", parentId: null, data: {} }];
    for (let i = 0; i < 5; i++) flat.push({ id: "c" + i, parentId: "r", data: {} });
    const nodes = layout(flat).getNodes().filter((n) => n.id !== "r");
    nodes.sort((a, b) => a.x - b.x);
    for (let i = 1; i < nodes.length; i++) expect(nodes[i].x - nodes[i - 1].x).toBeGreaterThanOrEqual(NW);
  });
});
