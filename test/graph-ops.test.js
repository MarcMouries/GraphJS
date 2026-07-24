import { test, expect, describe, beforeEach } from "bun:test";
import { Graph } from "../src/index.js";

//   a — b — c — d        (c–d is a heavy edge, weight 5)
//       |       |
//       └── e ──┘        (b–e, e–d)
//   f is isolated
function build() {
  const g = new Graph();
  g.loadJSON({
    nodes: [
      { id: "a", name: "Alice", group: "x" },
      { id: "b", name: "Bob", group: "x" },
      { id: "c", name: "Carol", group: "y" },
      { id: "d", name: "Dan", group: "y" },
      { id: "e", name: "Eve", group: "x" },
      { id: "f", name: "Frank", group: "z" },
    ],
    edges: [
      { source: "a", target: "b" },
      { source: "b", target: "c" },
      { source: "c", target: "d", weight: 5 },
      { source: "b", target: "e" },
      { source: "e", target: "d" },
    ],
  });
  return g;
}

describe("getShortestPath", () => {
  let g;
  beforeEach(() => { g = build(); });

  test("returns a valid hop-minimal path, source→target inclusive", () => {
    const path = g.getShortestPath("a", "d");
    expect(path[0]).toBe("a");
    expect(path[path.length - 1]).toBe("d");
    expect(path.length).toBe(4); // a-b-{c|e}-d — 3 hops either way
    // every consecutive pair is actually linked
    for (let i = 1; i < path.length; i++) {
      const linked = g.linkList.some(
        (l) => (l.source.id === path[i - 1] && l.target.id === path[i]) ||
               (l.target.id === path[i - 1] && l.source.id === path[i]),
      );
      expect(linked).toBe(true);
    }
  });

  test("weighted path avoids the heavy c–d edge (goes a-b-e-d)", () => {
    expect(g.getShortestPath("a", "d", { weighted: true })).toEqual(["a", "b", "e", "d"]);
  });

  test("same source and target returns a single-node path", () => {
    expect(g.getShortestPath("b", "b")).toEqual(["b"]);
  });

  test("no path to an isolated node → null", () => {
    expect(g.getShortestPath("a", "f")).toBeNull();
  });

  test("unknown node id → null", () => {
    expect(g.getShortestPath("a", "zzz")).toBeNull();
    expect(g.getShortestPath("nope", "d")).toBeNull();
  });
});

describe("filterNodes", () => {
  test("returns nodes whose data matches the predicate", () => {
    const g = build();
    const xs = g.filterNodes((n) => n.data.group === "x").map((n) => n.id).sort();
    expect(xs).toEqual(["a", "b", "e"]);
  });
});

describe("search", () => {
  let g;
  beforeEach(() => { g = build(); });

  test("case-insensitive substring on id + data values", () => {
    expect(g.search("car").map((n) => n.id)).toEqual(["c"]); // Carol
    expect(g.search("o").map((n) => n.id).sort()).toEqual(["b", "c"]); // Bob, Carol
  });

  test("RegExp query is tested against id + data values", () => {
    expect(g.search(/^A/).map((n) => n.id)).toEqual(["a"]); // Alice
  });

  test("function query is used as a predicate", () => {
    expect(g.search((n) => n.data.group === "z").map((n) => n.id)).toEqual(["f"]);
  });

  test("fields restricts matching; limit caps results", () => {
    // 'x' appears as a group value but not in any name — restrict to name → no hits
    expect(g.search("x", { fields: ["name"] })).toEqual([]);
    expect(g.search("a", { fields: ["name"] }).length).toBeGreaterThan(1); // Alice, Carol, Dan, Frank
    expect(g.search("a", { fields: ["name"], limit: 2 }).length).toBe(2);
  });
});
