import AbstractGraphLayout from "./AbstractGraphLayout";

const DEFAULTS = {
  rootOrientation: "NORTH",
  maximumDepth: 3,
  levelSeparation: 100 /* distance between levels = vertical spread */,
  marginTop: 0,
  marginLeft: 10,
  siblingSpacing: 50 /* gap between leaf siblings */,
  subtreeSeparation: 50 /* gap between adjacent subtrees */,
  stackedLeaves: true,
  stackedIndentation: 40,
  nodeWidth: 0,
  nodeHeight: 0
}

/**
 * Tidy hierarchical tree layout.
 *
 * Positions are produced with the Buchheim–Jünger–Leipert algorithm ("Improving
 * Walker's Algorithm to Run in Linear Time", 2002) — a corrected, O(n) version
 * of Walker's algorithm. Unlike a naive Walker port it threads the left/right
 * *contours* of adjacent subtrees and shifts whole subtrees apart, so nodes in
 * neighbouring subtrees never overlap, even when the subtrees have different
 * depths.
 *
 * Horizontal spacing between any two adjacent nodes at a level is at least
 * `nodeWidth + max(siblingSpacing, subtreeSeparation)`; vertical spacing between
 * levels is `levelSeparation`.
 */
export default class TreeLayout extends AbstractGraphLayout {
  constructor(tree, options) {
    super(tree);

    this.options = Object.assign({}, DEFAULTS, options);
    options || (options = {});
    for (let i in DEFAULTS) {
      this[i] = i in options ? options[i] : DEFAULTS[i];
    }

    // Sensible minimums so nodes can't collide when the caller under-specifies.
    if (this.levelSeparation < this.nodeHeight * 1.5) this.levelSeparation = this.nodeHeight * 1.2;
    if (this.siblingSpacing < this.nodeWidth * 0.5) this.siblingSpacing = this.nodeWidth * 0.5;
    if (this.subtreeSeparation < this.nodeWidth * 0.3) this.subtreeSeparation = this.nodeWidth * 0.3;

    // Minimum centre-to-centre distance between adjacent nodes on a level.
    const distance = () => this.nodeWidth + Math.max(this.siblingSpacing, this.subtreeSeparation);

    // Contour threading helpers: the next node along a subtree's left / right
    // contour is its first / last child, or — for a leaf — its threaded node.
    const nextLeft = (v) => (v.children && v.children.length ? v.children[0] : v._thread);
    const nextRight = (v) => (v.children && v.children.length ? v.children[v.children.length - 1] : v._thread);
    const indexOf = (v) => (v.parent ? v.parent.children.indexOf(v) : 0);

    // The ancestor of the left contour node, if it is a sibling of the subtree
    // being placed; otherwise the running default ancestor.
    const ancestorOf = (vil, v, defaultAncestor) => {
      const a = vil._ancestor;
      return a && v.parent && a.parent === v.parent ? a : defaultAncestor;
    };

    // Shift subtree wp (and distribute the slack across the interior subtrees
    // between wm and wp) so its left contour clears wm's right contour.
    const moveSubtree = (wm, wp, shift) => {
      const subtrees = indexOf(wp) - indexOf(wm);
      if (subtrees === 0) return;
      wp._change -= shift / subtrees;
      wp._shift += shift;
      wm._change += shift / subtrees;
      wp._prelim += shift;
      wp._mod += shift;
    };

    // Apply the accumulated per-subtree shifts to a node's children (right→left).
    const executeShifts = (v) => {
      let shift = 0, change = 0;
      const children = v.children || [];
      for (let i = children.length - 1; i >= 0; i--) {
        const w = children[i];
        w._prelim += shift;
        w._mod += shift;
        change += w._change;
        shift += w._shift + change;
      }
    };

    // Separate the subtree rooted at v from its left sibling's subtree by walking
    // both inner contours down and shifting v right wherever they would collide.
    const apportion = (v, defaultAncestor) => {
      const w = v.getLeftSibling();
      if (!w) return defaultAncestor;

      let vir = v, vor = v, vil = w, vol = v.parent.children[0];
      let sir = vir._mod, sor = vor._mod, sil = vil._mod, sol = vol._mod;

      while (nextRight(vil) && nextLeft(vir)) {
        vil = nextRight(vil);
        vir = nextLeft(vir);
        vol = nextLeft(vol);
        vor = nextRight(vor);
        vor._ancestor = v;
        const shift = (vil._prelim + sil) - (vir._prelim + sir) + distance();
        if (shift > 0) {
          moveSubtree(ancestorOf(vil, v, defaultAncestor), v, shift);
          sir += shift;
          sor += shift;
        }
        sil += vil._mod;
        sir += vir._mod;
        sol += vol._mod;
        sor += vor._mod;
      }
      if (nextRight(vil) && !nextRight(vor)) {
        vor._thread = nextRight(vil);
        vor._mod += sil - sor;
      }
      if (nextLeft(vir) && !nextLeft(vol)) {
        vol._thread = nextLeft(vir);
        vol._mod += sir - sol;
        defaultAncestor = v;
      }
      return defaultAncestor;
    };

    // First pass (post-order): assign preliminary x + modifiers.
    const firstWalk = (v, depth) => {
      v._prelim = 0; v._mod = 0; v._shift = 0; v._change = 0; v._ancestor = v; v._thread = null;

      const children = depth >= this.maximumDepth ? [] : (v.children || []);
      if (children.length === 0) {
        const w = v.getLeftSibling();
        v._prelim = w ? w._prelim + distance() : 0;
      } else {
        let defaultAncestor = children[0];
        for (const child of children) {
          firstWalk(child, depth + 1);
          defaultAncestor = apportion(child, defaultAncestor);
        }
        executeShifts(v);
        const midpoint = (children[0]._prelim + children[children.length - 1]._prelim) / 2;
        const w = v.getLeftSibling();
        if (w) {
          v._prelim = w._prelim + distance();
          v._mod = v._prelim - midpoint;
        } else {
          v._prelim = midpoint;
        }
      }
    };

    // Second pass (pre-order): final x = prelim + summed ancestor modifiers.
    const secondWalk = (v, m, depth, bounds) => {
      if (depth > this.maximumDepth) return;
      v.x = this.marginLeft + v._prelim + m;
      v.y = this.marginTop + depth * this.levelSeparation;

      if (this.stackedLeaves && v.isLeaf() && v.parent) {
        v.x = v.parent.x + this.stackedIndentation;
        v.y += v.getIndex() * this.levelSeparation;
      }

      bounds.minX = Math.min(bounds.minX, v.x);
      bounds.maxX = Math.max(bounds.maxX, v.x);
      bounds.minY = Math.min(bounds.minY, v.y);
      bounds.maxY = Math.max(bounds.maxY, v.y);

      for (const child of v.children || []) secondWalk(child, m + v._mod, depth + 1, bounds);
    };

    // PUBLIC FUNCTIONS
    this.calculate_Positions = (root, center) => {
      if (!root) return;
      const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
      firstWalk(root, 0);
      secondWalk(root, 0, 0, bounds);
      this._bounds = bounds;
      return this;
    };

    this.getTreeDimension = () => {
      const b = this._bounds;
      if (!b || b.minX === Infinity) return { width: 0, height: 0 };
      return {
        width: b.maxX - b.minX + this.nodeWidth,
        height: b.maxY - b.minY + (this.nodeHeight || this.levelSeparation),
      };
    };
  }
}
