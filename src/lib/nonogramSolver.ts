import type { PbnCount } from "@/components/PbnFileLoader";

// ─── DP helpers ───────────────────────────────────────────────────────────────
// State: (clueIndex, runLength)
// runLength === 0  → between clues (in a gap)
// runLength > 0   → mid-run on clues[clueIndex]
//
// null in the squares array means "unassigned" — the cell could be any color,
// including the background color. It does NOT represent the background color itself.

function makeStride(clues: PbnCount[]): number {
  return clues.reduce((m, c) => Math.max(m, c.value), 0) + 1;
}

function terminalStates(clues: PbnCount[], stride: number): Set<number> {
  const s = new Set<number>();
  s.add(clues.length * stride); // all clues done, in a gap (run === 0)
  if (clues.length > 0) {
    const last = clues[clues.length - 1];
    s.add((clues.length - 1) * stride + last.value); // last run just finished
  }
  return s;
}

// Forward pass: fwd[i] is the set of states reachable after consuming squares[0..i-1].
// sq === null means the cell is unassigned and any transition is allowed.
function forwardPass(
  clues: PbnCount[],
  squares: (string | null)[],
  backgroundColor: string,
  stride: number,
): Set<number>[] {
  const fwd: Set<number>[] = [new Set([0])]; // initial state: ci=0, run=0

  for (const sq of squares) {
    const prev = fwd[fwd.length - 1];
    const next = new Set<number>();

    for (const state of prev) {
      const ci = Math.floor(state / stride);
      const run = state % stride;
      const clue = clues[ci];

      // --- Place background color ---
      if (sq === null || sq === backgroundColor) {
        if (run === 0) {
          next.add(ci * stride); // stay in gap
        } else if (clue && run === clue.value) {
          next.add((ci + 1) * stride); // close completed run, enter gap
        }
      }

      // --- Extend current clue run ---
      if (clue && run < clue.value && (sq === null || sq === clue.color)) {
        next.add(ci * stride + run + 1);
      }

      // --- Direct transition to next clue (no gap needed when colors differ) ---
      if (clue && run === clue.value) {
        const nextClue = clues[ci + 1];
        if (nextClue && nextClue.color !== clue.color && (sq === null || sq === nextClue.color)) {
          next.add((ci + 1) * stride + 1);
        }
      }
    }

    fwd.push(next);
  }

  return fwd;
}

// Backward pass: bwd[i] is the set of states from which squares[i..n-1] can be
// completed to reach a terminal state. Uses actual color names only (no null).
function backwardPass(
  clues: PbnCount[],
  squares: (string | null)[],
  backgroundColor: string,
  stride: number,
  colorNames: string[], // all color names including background
): Set<number>[] {
  const n = squares.length;
  const bwd: Set<number>[] = new Array(n + 1);
  bwd[n] = terminalStates(clues, stride);
  const maxState = (clues.length + 1) * stride;

  for (let i = n - 1; i >= 0; i--) {
    const sq = squares[i];
    const next = new Set<number>();

    for (let state = 0; state < maxState; state++) {
      const ci = Math.floor(state / stride);
      const run = state % stride;
      const clue = clues[ci];

      // Try each actual color (no null — null is only for unassigned squares in fwd)
      for (const color of colorNames) {
        if (sq !== null && sq !== color) continue; // fixed cell must match

        // Place background
        if (color === backgroundColor) {
          if (run === 0 && bwd[i + 1].has(ci * stride)) {
            next.add(state); break;
          }
          if (clue && run === clue.value && bwd[i + 1].has((ci + 1) * stride)) {
            next.add(state); break;
          }
        }

        // Extend current clue run
        if (clue && run < clue.value && color === clue.color
          && bwd[i + 1].has(ci * stride + run + 1)) {
          next.add(state); break;
        }

        // Direct transition to next clue
        if (clue && run === clue.value) {
          const nextClue = clues[ci + 1];
          if (nextClue && nextClue.color !== clue.color && color === nextClue.color
            && bwd[i + 1].has((ci + 1) * stride + 1)) {
            next.add(state); break;
          }
        }
      }
    }

    bwd[i] = next;
  }

  return bwd;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function isRowOrColumnSolved(
  clues: PbnCount[],
  squares: (string | null)[],
  backgroundColor: string,
): { solved: boolean; possible?: boolean } {
  let ci = 0;
  let count = 0;
  let nullsSeen = false;

  for (const sq of squares) {
    const clue = clues[ci];
    nullsSeen ||= sq === null;

    if (!clue) {
      if (sq !== null && sq !== backgroundColor) return { solved: false, possible: false };
    } else if (sq === clue.color) {
      count++;
      if (count > clue.value) return { solved: false, possible: nullsSeen ? undefined : false };
    } else if (count === clue.value) {
      ci++;
      count = 0;
      const nextClue = clues[ci];
      if (nextClue && sq === nextClue.color) {
        count++;
      } else if (sq !== null && sq !== backgroundColor) {
        return { solved: false, possible: nullsSeen ? undefined : false };
      }
    } else if (sq !== null && sq !== backgroundColor) {
      return { solved: false, possible: nullsSeen ? undefined : false };
    }
  }

  const clue = clues[ci];
  if (!clue || (ci === clues.length - 1 && count === clue.value)) {
    return { solved: true, possible: true };
  }
  return { solved: false };
}

export function isRowOrColumnPossible(
  clues: PbnCount[],
  squares: (string | null)[],
  backgroundColor: string,
): boolean {
  const stride = makeStride(clues);
  const fwd = forwardPass(clues, squares, backgroundColor, stride);
  const terminal = terminalStates(clues, stride);
  for (const s of fwd[squares.length]) {
    if (terminal.has(s)) return true;
  }
  return false;
}

// Runs forward+backward passes once and returns both possibility and forced cells.
// For each null cell, forced[i] is the color name that must go there, or undefined
// if the cell is not forced. Use this in the solver instead of calling
// isRowOrColumnPossible and a separate forced-cell function separately.
export function analyzeRow(
  clues: PbnCount[],
  squares: (string | null)[],
  backgroundColor: string,
  colorNames: string[], // all color names including background
): { possible: boolean; forced: (string | undefined)[] } {
  const stride = makeStride(clues);

  const fwd = forwardPass(clues, squares, backgroundColor, stride);
  const terminal = terminalStates(clues, stride);

  let possible = false;
  for (const s of fwd[squares.length]) {
    if (terminal.has(s)) { possible = true; break; }
  }
  if (!possible) return { possible: false, forced: [] };

  const bwd = backwardPass(clues, squares, backgroundColor, stride, colorNames);

  const n = squares.length;
  const forced: (string | undefined)[] = new Array(n).fill(undefined);

  for (let i = 0; i < n; i++) {
    if (squares[i] !== null) continue;

    let forcedColor: string | undefined = undefined;
    let contradicted = false;

    outer:
    for (const state of fwd[i]) {
      if (!bwd[i].has(state)) continue;

      const ci = Math.floor(state / stride);
      const run = state % stride;
      const clue = clues[ci];

      for (const color of colorNames) {
        // Check if this color produces a valid transition into bwd[i+1]
        let valid = false;

        if (color === backgroundColor) {
          if (run === 0 && bwd[i + 1].has(ci * stride)) valid = true;
          else if (clue && run === clue.value && bwd[i + 1].has((ci + 1) * stride)) valid = true;
        }
        if (!valid && clue && run < clue.value && color === clue.color
          && bwd[i + 1].has(ci * stride + run + 1)) valid = true;
        if (!valid && clue && run === clue.value) {
          const nextClue = clues[ci + 1];
          if (nextClue && nextClue.color !== clue.color && color === nextClue.color
            && bwd[i + 1].has((ci + 1) * stride + 1)) valid = true;
        }

        if (valid) {
          if (forcedColor === undefined) {
            forcedColor = color;
          } else if (forcedColor !== color) {
            contradicted = true;
            break outer;
          }
        }
      }
    }

    if (!contradicted) forced[i] = forcedColor;
  }

  return { possible: true, forced };
}