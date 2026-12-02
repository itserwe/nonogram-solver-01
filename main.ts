// Nonogram solver: exact line solving to a fixed point, probing, and depth-first
// search under a deterministic work budget (line solves counted, never the clock).
// Node 22, stdlib only. Reads /input/<id>/puzzle.txt, writes
// /output/<id>/solution.txt ('#' filled, '.' empty, one line a row).
// Any grid that satisfies every clue counts; a puzzle left unsolved is answered
// with its partial grid (unknown cells '.'), a valid answer worth no points.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0, FILLED = 1, EMPTY = 2;

// Work budget, shared across the whole set, in line solves. A puzzle's cap
// depends on its tier (max side): small puzzles need a few hundred solves,
// medium ones up to ~80k, big ones burn their cap in a handful of probe
// passes. The global cap bounds the run well inside the 60 s wall.
const GLOBAL_BUDGET = 700000;
const CAP_SMALL = 20000, CAP_MEDIUM = 200000, CAP_BIG = 120000;

// ---- line solving (exact, DP forward/backward), scratch reused, zeroed ----
// Scratch is reused across calls whose line length and clue count vary, so
// the used rectangles are zeroed on entry: stale boundary entries
// (fwd[j*W1], bwd[j*W2+L]) would otherwise leak into the next call.
function makeScratch(maxL, maxK) {
  return {
    eb: new Int32Array(maxL + 1), fb: new Int32Array(maxL + 1),
    fwd: new Uint8Array((maxK + 1) * (maxL + 1)),
    bwd: new Uint8Array((maxK + 1) * (maxL + 2)),
    ce: new Uint8Array(maxL), fm: new Int32Array(maxL + 1),
  };
}

// Solve one line exactly: every arrangement of the clue consistent with the
// partial line is weighed; `out` gets the cells they all agree on.
// Returns false on contradiction.
function solveLine(line, clue, out, S) {
  const L = line.length, k = clue.length;
  const { eb, fb, fwd, bwd, ce, fm } = S;
  fwd.fill(0, 0, (k + 1) * (L + 1));
  bwd.fill(0, 0, (k + 1) * (L + 2));
  for (let i = 0; i < L; i++) {
    eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
    fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => eb[b] - eb[a] === 0;
  const noFilled = (a, b) => fb[b] - fb[a] === 0;
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1], base = j * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j], base = j * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  for (let c = 0; c < L; c++) ce[c] = 0;
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { ce[c] = 1; break; }
    }
  }
  for (let c = 0; c <= L; c++) fm[c] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fm[s]++; fm[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fm[c];
    const f = run > 0, e = ce[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ---- puzzle ----

function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) {
    if (!same(lineClue(Array.from({ length: H }, (_, y) => grid[y * W + x])), cols[x])) return false;
  }
  return true;
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ---- solver: propagation + probing + DFS, all under a work budget ----

function makeSolver(puzzle, budget) {
  const { width: W, height: H, rows, cols } = puzzle;
  let maxK = 0;
  for (const c of [...rows, ...cols]) if (c.length > maxK) maxK = c.length;
  const S = makeScratch(Math.max(W, H), maxK);
  const rowBuf = new Int8Array(W), rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H), colOut = new Int8Array(H);
  let work = 0;
  const spent = () => work;

  // Line solving to a fixed point on `grid` (in place), from the dirty lines.
  // 'solved' | 'stuck' | 'contradiction'. Stops counting at the budget.
  function propagate(grid, rowDirty, colDirty) {
    for (let more = true; more;) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rowDirty[y]) continue;
        rowDirty[y] = 0;
        let unk = 0;
        for (let x = 0; x < W; x++) { rowBuf[x] = grid[y * W + x]; if (rowBuf[x] === UNKNOWN) unk++; }
        if (!unk) continue;
        if (++work > budget) return 'stuck';
        if (!solveLine(rowBuf, rows[y], rowOut, S)) return 'contradiction';
        for (let x = 0; x < W; x++) {
          if (rowOut[x] !== rowBuf[x]) { grid[y * W + x] = rowOut[x]; colDirty[x] = 1; more = true; }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!colDirty[x]) continue;
        colDirty[x] = 0;
        let unk = 0;
        for (let y = 0; y < H; y++) { colBuf[y] = grid[y * W + x]; if (colBuf[y] === UNKNOWN) unk++; }
        if (!unk) continue;
        if (++work > budget) return 'stuck';
        if (!solveLine(colBuf, cols[x], colOut, S)) return 'contradiction';
        for (let y = 0; y < H; y++) {
          if (colOut[y] !== colBuf[y]) { grid[y * W + x] = colOut[y]; rowDirty[y] = 1; more = true; }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return verify(puzzle, grid) ? 'solved' : 'contradiction';
  }

  function allDirty() {
    return [new Uint8Array(H).fill(1), new Uint8Array(W).fill(1)];
  }

  // One cell tried both ways, on a copy: the copy and its status.
  function trial(grid, cell, value) {
    const g = grid.slice();
    g[cell] = value;
    const rd = new Uint8Array(H), cd = new Uint8Array(W);
    rd[(cell / W) | 0] = 1;
    cd[cell % W] = 1;
    return { grid: g, status: propagate(g, rd, cd) };
  }

  // Probing: line solving, then each unknown cell tried filled and empty; a
  // value that contradicts is ruled out, the cells both trials agree on are
  // set, until a full pass moves nothing. Mutates `grid`.
  function probe(grid) {
    const [rd, cd] = allDirty();
    let r = propagate(grid, rd, cd);
    if (r !== 'stuck' || work > budget) return r;
    for (let moved = true; moved;) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        const a = trial(grid, cell, FILLED);
        if (work > budget) return 'stuck';
        if (a.status === 'solved') { grid.set(a.grid); return 'solved'; }
        const b = trial(grid, cell, EMPTY);
        if (work > budget) return 'stuck';
        if (b.status === 'solved' && a.status === 'contradiction') { grid.set(b.grid); return 'solved'; }
        if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
        let changed = false;
        if (a.status === 'contradiction') { grid.set(b.grid); changed = true; }
        else if (b.status === 'contradiction') { grid.set(a.grid); changed = true; }
        else {
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
              grid[i] = a.grid[i]; changed = true;
            }
          }
          if (changed) {
            const [rd2, cd2] = allDirty();
            const rr = propagate(grid, rd2, cd2);
            if (rr !== 'stuck') return rr;
          }
        }
        if (changed) moved = true;
      }
    }
    return 'stuck';
  }

  // Branch on the first unknown cell of the line with the fewest unknowns.
  function branchCell(grid) {
    let best = -1, bestN = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0, f = -1;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { n++; if (f < 0) f = y * W + x; }
      if (n && n < bestN) { bestN = n; best = f; }
    }
    for (let x = 0; x < W; x++) {
      let n = 0, f = -1;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) { n++; if (f < 0) f = y * W + x; }
      if (n && n < bestN) { bestN = n; best = f; }
    }
    return best;
  }

  // Depth-first search: probe at every node, then branch (filled first: the
  // planted density is ~0.5). Returns a solved grid, or null. The budget
  // bounds the work; an exhausted budget answers with the partial grid.
  function solve() {
    let out = false;
    const grid0 = new Int8Array(W * H);
    function dfs(grid) {
      if (out) return null;
      const st = probe(grid);
      if (work > budget) { out = true; return null; }
      if (st === 'contradiction') return null;
      if (st === 'solved') return grid;
      const cell = branchCell(grid);
      if (cell < 0) return null;
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        const s = dfs(g);
        if (s) return s;
        if (out) return null;
      }
      return null;
    }
    const sol = dfs(grid0);
    return { grid: sol ?? grid0, solved: sol !== null, work };
  }
  return { solve, spent };
}

// ---- main: one run over the whole set, budget shared in id order ----

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
let spent = 0;
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const side = Math.max(puzzle.width, puzzle.height);
  const tierCap = side <= 30 ? CAP_SMALL : side <= 50 ? CAP_MEDIUM : CAP_BIG;
  const cap = Math.max(0, Math.min(tierCap, GLOBAL_BUDGET - spent));
  let grid;
  try {
    const { solve } = makeSolver(puzzle, cap);
    const r = solve();
    spent += r.work;
    grid = r.grid;
  } catch {
    // Never leave an instance unanswered: a line-solved partial grid.
    grid = new Int8Array(puzzle.width * puzzle.height);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
