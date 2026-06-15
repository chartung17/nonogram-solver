import type { PbnColor, PbnCount } from "@/components/PbnFileLoader";
import { isRowOrColumnSolved, isRowOrColumnPossible, analyzeRow } from "@/lib/nonogramSolver";

// ─── Types ────────────────────────────────────────────────────────────────────

interface SolveRequest {
  colors: PbnColor[];
  rows: PbnCount[][];
  columns: PbnCount[][];
  backgroundColor: string;
}

type SolveResponse =
  | { status: "solved"; grid: (string | null)[][] }
  | { status: "impossible" }
  | { status: "progress"; filled: number; total: number };

// ─── Constraint propagation ───────────────────────────────────────────────────

// Fills all forced cells to fixpoint. Returns false if a contradiction is found.
function propagate(
  grid: (string | null)[][],
  rows: PbnCount[][],
  columns: PbnCount[][],
  backgroundColor: string,
  colorNames: string[],
  dirtyRows: Set<number>,
  dirtyColumns: Set<number>,
): boolean {
  while (dirtyRows.size > 0 || dirtyColumns.size > 0) {
    for (const y of dirtyRows) {
      dirtyRows.delete(y);
      const { possible, forced } = analyzeRow(rows[y], grid[y], backgroundColor, colorNames);
      if (!possible) return false;
      for (let x = 0; x < forced.length; x++) {
        if (forced[x] !== undefined && grid[y][x] === null) {
          grid[y][x] = forced[x] as string;
          dirtyColumns.add(x);
        }
      }
    }

    for (const x of dirtyColumns) {
      dirtyColumns.delete(x);
      const col = grid.map(r => r[x]);
      const { possible, forced } = analyzeRow(columns[x], col, backgroundColor, colorNames);
      if (!possible) return false;
      for (let y = 0; y < forced.length; y++) {
        if (forced[y] !== undefined && grid[y][x] === null) {
          grid[y][x] = forced[y] as string;
          dirtyRows.add(y);
        }
      }
    }
  }
  return true;
}

// ─── Solver ───────────────────────────────────────────────────────────────────

function solve(
  colors: PbnColor[],
  rows: PbnCount[][],
  columns: PbnCount[][],
  backgroundColor: string,
): (string | null)[][] | null {
  const colorNames = colors.map(c => c.name);
  const totalCells = rows.length * columns.length;

  const grid: (string | null)[][] = Array.from(
    { length: rows.length },
    () => Array(columns.length).fill(null),
  );

  // Initial propagation over all rows and columns
  const allRows = new Set(rows.map((_, i) => i));
  const allCols = new Set(columns.map((_, i) => i));
  if (!propagate(grid, rows, columns, backgroundColor, colorNames, allRows, allCols)) {
    return null;
  }
  if (grid.flat().every(c => c !== null)) return grid;

  // Collect null cells after initial propagation (order is fixed for the stack)
  const nullCells: [number, number][] = [];
  for (let y = 0; y < rows.length; y++)
    for (let x = 0; x < columns.length; x++)
      if (grid[y][x] === null) nullCells.push([y, x]);

  const checkCell = (row: number, col: number): boolean =>
    isRowOrColumnPossible(rows[row], grid[row], backgroundColor) &&
    isRowOrColumnPossible(columns[col], grid.map(r => r[col]), backgroundColor);

  type Frame = { row: number; col: number; colorIndex: number; snapshot: (string | null)[][] };
  const snapshot = () => grid.map(r => [...r]);
  const restore = (s: (string | null)[][]) => { for (let y = 0; y < grid.length; y++) grid[y] = [...s[y]]; };

  const stack: Frame[] = [{ row: nullCells[0][0], col: nullCells[0][1], colorIndex: 0, snapshot: snapshot() }];
  let cellIdx = 0;
  let maxFilled = grid.flat().filter(c => c !== null).length;

  self.postMessage({ status: "progress", filled: maxFilled, total: totalCells } satisfies SolveResponse);

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    const { row, col } = frame;

    if (frame.colorIndex >= colors.length) {
      restore(frame.snapshot);
      stack.pop();
      cellIdx--;
      if (stack.length > 0) stack[stack.length - 1].colorIndex++;
      continue;
    }

    restore(frame.snapshot);
    grid[row][col] = colors[frame.colorIndex].name;

    const propagated = propagate(
      grid, rows, columns, backgroundColor, colorNames,
      new Set([row]), new Set([col]),
    );

    if (!propagated || !checkCell(row, col)) {
      frame.colorIndex++;
      continue;
    }

    const filled = grid.flat().filter(c => c !== null).length;
    if (filled > maxFilled) {
      maxFilled = filled;
      self.postMessage({ status: "progress", filled: maxFilled, total: totalCells } satisfies SolveResponse);
    }

    if (grid.flat().every(c => c !== null)) {
      if (rows.every((r, y) => isRowOrColumnSolved(r, grid[y], backgroundColor).solved)) return grid;
      frame.colorIndex++;
      continue;
    }

    // Advance to the next still-null cell (propagation may have filled some)
    cellIdx++;
    while (cellIdx < nullCells.length && grid[nullCells[cellIdx][0]][nullCells[cellIdx][1]] !== null) cellIdx++;

    if (cellIdx >= nullCells.length) {
      if (rows.every((r, y) => isRowOrColumnSolved(r, grid[y], backgroundColor).solved)) return grid;
      frame.colorIndex++;
      cellIdx = stack.length - 1;
      continue;
    }

    const [nextRow, nextCol] = nullCells[cellIdx];
    stack.push({ row: nextRow, col: nextCol, colorIndex: 0, snapshot: snapshot() });
  }

  return null;
}

// ─── Worker message handler ───────────────────────────────────────────────────

self.onmessage = (e: MessageEvent<SolveRequest>) => {
  const { colors, rows, columns, backgroundColor } = e.data;
  const result = solve(colors, rows, columns, backgroundColor);
  self.postMessage(
    result
      ? ({ status: "solved", grid: result } satisfies SolveResponse)
      : ({ status: "impossible" } satisfies SolveResponse),
  );
};