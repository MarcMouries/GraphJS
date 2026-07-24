import { test, expect, describe, beforeEach } from "bun:test";
import { Graph } from "../src/index.js";

//   a → b → c → d
//   a ────────↑ (a→c)
function build() {
  const g = new Graph();
  g.loadJSON({
    nodes: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
    edges: [
      { source: "a", target: "b" },
      { source: "b", target: "c" },
      { source: "a", target: "c" },
      { source: "c", target: "d" },
    ],
  });
  return g;
}

describe("removeNode", () => {
  let g;
  beforeEach(() => { g = build(); });

  test("removes the node and every incident link", () => {
    expect(g.removeNode("c")).toBe(true);
    expect(g.getNode("c")).toBeUndefined();
    expect(g.getNodeCount()).toBe(3);
    // only a→b survives; b→c, a→c, c→d are gone
    expect(g.linkList.map((l) => `${l.source.id}${l.target.id}`).sort()).toEqual(["ab"]);
    // no link references the removed node
    expect(g.linkList.some((l) => l.source.id === "c" || l.target.id === "c")).toBe(false);
  });

  test("cleans adjacency (as source and as target)", () => {
    g.removeNode("c");
    expect(g.adjacency["c"]).toBeUndefined(); // as a source
    expect(g.adjacency["a"] && g.adjacency["a"]["c"]).toBeUndefined(); // as a target
    expect(g.adjacency["b"] && g.adjacency["b"]["c"]).toBeUndefined();
  });

  test("severs parent/child references", () => {
    g.removeNode("c");
    for (const n of g.getNodes()) {
      expect((n.children || []).some((ch) => ch.id === "c")).toBe(false);
      expect(n.parent && n.parent.id).not.toBe("c");
    }
  });

  test("downstream algorithms stay consistent after removal", () => {
    g.removeNode("c"); // this disconnects d
    expect(g.getShortestPath("a", "d")).toBeNull();
    expect(g.getNeighbors("a").nodes.map((n) => n.id).sort()).toEqual(["a", "b"]);
  });

  test("removing an unknown node is a no-op returning false", () => {
    expect(g.removeNode("zzz")).toBe(false);
    expect(g.getNodeCount()).toBe(4);
  });
});

describe("removeLink", () => {
  test("removes the directed link and its adjacency / child ref", () => {
    const g = build();
    expect(g.removeLink("a", "c")).toBe(1);
    expect(g.linkList.some((l) => l.source.id === "a" && l.target.id === "c")).toBe(false);
    expect(g.adjacency["a"]["c"]).toBeUndefined();
    expect(g.getNode("a").children.some((c) => c.id === "c")).toBe(false);
    // the other a-edge (a→b) is untouched
    expect(g.linkList.some((l) => l.source.id === "a" && l.target.id === "b")).toBe(true);
  });

  test("returns 0 when the link does not exist", () => {
    const g = build();
    expect(g.removeLink("d", "a")).toBe(0);
  });
});

describe("bulk operations", () => {
  test("addNodes / addLinks grow the graph", () => {
    const g = new Graph();
    const created = g.addNodes([{ id: "x" }, { id: "y" }, { id: "z" }]);
    expect(created).toHaveLength(3);
    g.addLinks([{ source: "x", target: "y" }, { source: "y", target: "z", weight: 2 }]);
    expect(g.getNodeCount()).toBe(3);
    expect(g.getLinkCount()).toBe(2);
    expect(g.getShortestPath("x", "z")).toEqual(["x", "y", "z"]);
  });

  test("removeNodes / removeLinks return how many were removed", () => {
    const g = build();
    expect(g.removeLinks([["a", "b"], ["b", "c"], ["nope", "x"]])).toBe(2);
    expect(g.removeNodes(["c", "d", "ghost"])).toBe(2);
    expect(g.getNodeCount()).toBe(2); // a, b remain
  });
});
