// =============================================================
//                          Graph
// =============================================================
import Link from "./Link";
import Node from "./Node";

export default class Graph {
  constructor() {
    this.graph = {};
    this.nodeList = new Map();
    this.linkList = [];
    this.adjacency = {};
    this.changed = false;
    this.root;
  }

  /**
   * Add a node
   * @param {*} node
   * @returns
   */
  addNode(node) {
    if (!(node.id in this.graph)) {
      this.nodeList.set(node.id, node); //	this.nodeList.push(node);
      this.graph[node.id] = node;
    } else {
      console.error("Node already exists: " + node.id);
    }
    return node;
  }
  getNode(nodeId) {
    //var node = this.graph[nodeId];
    return this.nodeList.get(nodeId);
  }
  /**
   *  Remove a node and everything that references it: incident links, adjacency
   *  entries (as source and as target), and parent/child pointers. Returns true
   *  if a node was removed.
   */
  removeNode(nodeId) {
    const node = this.nodeList.get(nodeId);
    if (!node) return false;

    // Drop every link incident to this node.
    this.linkList = this.linkList.filter((l) => l.source.id !== nodeId && l.target.id !== nodeId);
    // Clean adjacency — as a source, and as a target of any other node.
    delete this.adjacency[nodeId];
    for (const src in this.adjacency) delete this.adjacency[src][nodeId];
    // Sever parent/child references pointing at this node.
    for (const other of this.nodeList.values()) {
      if (other.children && other.children.length) {
        other.children = other.children.filter((c) => c.id !== nodeId);
      }
      if (other.parent && other.parent.id === nodeId) other.parent = null;
    }

    delete this.graph[nodeId];
    this.nodeList.delete(nodeId);
    if (this.root && this.root.id === nodeId) this.root = null;
    this.changed = true;
    return true;
  }

  /** Remove several nodes. Returns the number actually removed. */
  removeNodes(nodeIds) {
    let removed = 0;
    for (const id of nodeIds || []) if (this.removeNode(id)) removed++;
    return removed;
  }

  /**
   *  Remove the directed link(s) source → target (mirrors `addLink`). Cleans the
   *  link list, adjacency, and the source's child reference. Returns the number
   *  of links removed.
   */
  removeLink(sourceId, targetId) {
    const before = this.linkList.length;
    this.linkList = this.linkList.filter((l) => !(l.source.id === sourceId && l.target.id === targetId));
    if (this.adjacency[sourceId]) delete this.adjacency[sourceId][targetId];
    const src = this.nodeList.get(sourceId);
    if (src && src.children) src.children = src.children.filter((c) => c.id !== targetId);
    const removed = before - this.linkList.length;
    if (removed) this.changed = true;
    return removed;
  }

  /** Remove several links, given `[sourceId, targetId]` pairs or `{source, target}` objects. */
  removeLinks(pairs) {
    let removed = 0;
    for (const p of pairs || []) {
      removed += Array.isArray(p) ? this.removeLink(p[0], p[1]) : this.removeLink(p.source, p.target);
    }
    return removed;
  }

  /**
   *  Add an object. Create a node from the specified object
   * @param {*} object
   * @returns
   */
  addObject(object) {
    var node = new Node(object.id, object);

    if (object.parentId) {
      node.parent = this.getNode(object.parentId);
      if (!node.parent) {
        console.error("Parent node not found for parentId: " + object.parentId);
      } else {
        node.level = node.parent.level + 1;
        node.parent.children.push(node);
      }
    } else {
      this.root = node;
    }
    this.addNode(node);
    this.changed = true;
    return node;
  }

  getLinkCount() {
    return this.linkList.length;
  }
  getNodeCount() {
    return this.nodeList.size;
  }
  getNodes() {
    return Array.from(this.nodeList.values());
  }

  addLink(sourceNode_id, targetNode_id, attributes = {}) {
    var sourceNode = this.getNode(sourceNode_id);
    if (sourceNode == undefined) {
      throw new TypeError("Trying to add a link to the non-existent node with id: " + sourceNode_id);
    }
    var targetNode = this.getNode(targetNode_id);
    if (targetNode == undefined) {
      throw new TypeError("Trying to add a link to the non-existent node with id: " + targetNode_id);
    }

    var link = new Link(sourceNode, targetNode, attributes);
    var exists = false;

    this.linkList.forEach(function (item) {
      if (link.id === item.id) {
        exists = true;
      }
    });

    if (!exists) {
      this.linkList.push(link);
      sourceNode.addChild(targetNode);
    } else {
      console.log("LINK EXIST: " + " source: " + link.source.id + " => " + link.target.id);
    }

    if (!(link.source.id in this.adjacency)) {
      this.adjacency[link.source.id] = {};
    }
    if (!(link.target.id in this.adjacency[link.source.id])) {
      this.adjacency[link.source.id][link.target.id] = [];
    }
    this.adjacency[link.source.id][link.target.id].push(link);
  }

  /**
   *  Bulk-add nodes from plain data objects (same shape as `loadJSON` nodes).
   *  Returns the created Node instances.
   */
  addNodes(items) {
    return (items || []).map((item) => this.addObject(item));
  }

  /**
   *  Bulk-add links from `{ source, target, ...attributes }` objects (same shape
   *  as `loadJSON` links). Returns the graph.
   */
  addLinks(items) {
    for (const l of items || []) this.addLink(l.source, l.target, l);
    return this;
  }

  /**
   *  JSON input can be either a JSON String or a JSON object
   * @param {*} json_input
   */
  loadJSON(json_input) {
    var json_object = typeof json_input === "string" ? JSON.parse(json_input) : json_input;

    var nodes = json_object["nodes"] || [];
    for (let index = 0; index < nodes.length; index++) {
      this.addObject(nodes[index]);
    }

    // Accept both `links` and `edges` as the edge collection.
    var links = json_object["links"] || json_object["edges"] || [];
    for (let index = 0; index < links.length; index++) {
      var link = links[index];
      // Pass the whole edge object so its metadata (label, type, color, ...)
      // is stored on the Link.
      this.addLink(link.source, link.target, link);
    }
    return this;
  }

  /**
   *  All nodes and links within `depth` hops of `nodeId` (undirected),
   *  including the start node.
   * @returns {{ nodes: Node[], links: Link[] }}
   */
  getNeighbors(nodeId, depth = 1) {
    const start = this.getNode(nodeId);
    if (!start) return { nodes: [], links: [] };

    // Build an undirected adjacency map from the link list.
    const neighbours = new Map();
    const link = (a, b) => {
      if (!neighbours.has(a)) neighbours.set(a, new Set());
      neighbours.get(a).add(b);
    };
    for (const l of this.linkList) {
      link(l.source.id, l.target.id);
      link(l.target.id, l.source.id);
    }

    const visited = new Set([nodeId]);
    let frontier = [nodeId];
    for (let d = 0; d < depth; d++) {
      const next = [];
      for (const id of frontier) {
        for (const nid of neighbours.get(id) || []) {
          if (!visited.has(nid)) {
            visited.add(nid);
            next.push(nid);
          }
        }
      }
      frontier = next;
    }

    const nodes = Array.from(visited).map((id) => this.getNode(id));
    const links = this.linkList.filter((l) => visited.has(l.source.id) && visited.has(l.target.id));
    return { nodes, links };
  }

  /**
   *  Degree centrality of a node: incident edges / (nodeCount - 1).
   */
  getCentrality(nodeId) {
    const total = this.getNodeCount();
    if (total <= 1) return 0;
    let degree = 0;
    for (const l of this.linkList) {
      if (l.source.id === nodeId || l.target.id === nodeId) degree++;
    }
    return degree / (total - 1);
  }

  /**
   *  Shortest path between two nodes (undirected). Returns an array of node ids
   *  from `sourceId` to `targetId` inclusive, or `null` if there is no path (or
   *  either id is unknown). By default minimises hop count (BFS); pass
   *  `{ weighted: true }` to minimise the summed link `weight` (default 1 per
   *  link) with Dijkstra.
   * @returns {string[] | null}
   */
  getShortestPath(sourceId, targetId, options = {}) {
    if (!this.getNode(sourceId) || !this.getNode(targetId)) return null;
    if (sourceId === targetId) return [sourceId];

    // Undirected adjacency with a per-edge weight.
    const adj = new Map();
    const add = (a, b, w) => {
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push({ to: b, w });
    };
    for (const l of this.linkList) {
      const w = typeof l.weight === "number" ? l.weight : 1;
      add(l.source.id, l.target.id, w);
      add(l.target.id, l.source.id, w);
    }

    const prev = new Map();
    if (options.weighted) {
      // Dijkstra (linear scan for the min — fine for typical graph sizes).
      const dist = new Map([[sourceId, 0]]);
      const done = new Set();
      while (true) {
        let u = null;
        let best = Infinity;
        for (const [id, d] of dist) if (!done.has(id) && d < best) { best = d; u = id; }
        if (u == null || u === targetId) break;
        done.add(u);
        for (const { to, w } of adj.get(u) || []) {
          if (done.has(to)) continue;
          const nd = best + w;
          if (nd < (dist.has(to) ? dist.get(to) : Infinity)) { dist.set(to, nd); prev.set(to, u); }
        }
      }
      if (!prev.has(targetId)) return null;
    } else {
      // BFS (fewest hops).
      const queue = [sourceId];
      const visited = new Set([sourceId]);
      let found = false;
      while (queue.length) {
        const u = queue.shift();
        if (u === targetId) { found = true; break; }
        for (const { to } of adj.get(u) || []) {
          if (!visited.has(to)) { visited.add(to); prev.set(to, u); queue.push(to); }
        }
      }
      if (!found) return null;
    }

    // Reconstruct source → target.
    const path = [targetId];
    let cur = targetId;
    while (cur !== sourceId) {
      cur = prev.get(cur);
      if (cur == null) return null;
      path.push(cur);
    }
    return path.reverse();
  }

  /**
   *  Nodes matching a predicate `(node) => boolean`.
   * @returns {Node[]}
   */
  filterNodes(predicate) {
    return this.getNodes().filter((node) => predicate(node));
  }

  /**
   *  Find nodes by a query:
   *   - function → used directly as a predicate `(node) => boolean`
   *   - RegExp   → tested against the node id and its (scalar) data values
   *   - string   → case-insensitive substring match on the id and data values
   *  `options.fields` restricts string/RegExp matching to those data keys;
   *  `options.limit` caps the number of results.
   * @returns {Node[]}
   */
  search(query, options = {}) {
    let match;
    if (typeof query === "function") {
      match = query;
    } else {
      const valuesOf = (node) => {
        const data = node.data || {};
        const keys = options.fields || Object.keys(data);
        const parts = [String(node.id)];
        for (const k of keys) {
          const v = data[k];
          if (v != null && typeof v !== "object") parts.push(String(v));
        }
        return parts;
      };
      if (query instanceof RegExp) {
        match = (node) => valuesOf(node).some((v) => query.test(v));
      } else {
        const q = String(query).toLowerCase();
        match = (node) => valuesOf(node).some((v) => v.toLowerCase().includes(q));
      }
    }
    const out = this.filterNodes(match);
    return typeof options.limit === "number" ? out.slice(0, options.limit) : out;
  }

  toString() {
    //return this.nodeList.map(printNode);
    return Array.from(this.nodeList.values()).map(printNode);
  }
}

function printNode(node) {
  var adjacentsRepresentation = "";
  if (node.getAdjacents() == 0) {
    adjacentsRepresentation = "no children";
  } else {
    adjacentsRepresentation = node
      .getAdjacents()
      .map(function (item) {
        return item.id;
      })
      .join(", ");
  }
  return node.id + " => " + adjacentsRepresentation;
}
