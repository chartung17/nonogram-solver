"use client";

import { useEffect, useMemo, useState } from "react";
import { NonogramData, PbnColor, PbnCount } from "./PbnFileLoader";
import { BeatLoader } from "react-spinners";

type Props = {
    puzzle: NonogramData;
}

export default function Nonogram({ puzzle }: Props) {
    const { author, copyright, colors, backgroundColor, clues } = puzzle;
    const { rows, columns } = clues;

    const [grid, setGrid] = useState<(PbnColor | null)[][]>([]);
    const [displayGrid, setDisplayGrid] = useState<(PbnColor | null)[][]>([]);
    const [selectedColor, setSelectedColor] = useState<PbnColor | null>(null);
    const [rowsPossible, setRowsPossible] = useState<boolean[]>([]);
    const [columnsPossible, setColumnsPossible] = useState<boolean[]>([]);
    const [rowsSolved, setRowsSolved] = useState<boolean[]>([]);
    const [columnsSolved, setColumnsSolved] = useState<boolean[]>([]);
    const [solved, setSolved] = useState(false);
    const [solving, setSolving] = useState(false);

    const background = useMemo(() => colors.find(color => color.name === backgroundColor)!, [colors, backgroundColor]);

    useEffect(() => {
        const blankGrid = Array.from(
            { length: rows.length },
            () => Array(columns.length).fill(null),
        );
        setSolved(false);
        setGrid(blankGrid);
        setRowsPossible(Array(rows.length).fill(true));
        setColumnsPossible(Array(columns.length).fill(true));
    }, [rows, columns]);

    useEffect(() => {
        setSelectedColor(colors.find(color => color?.name !== backgroundColor) ?? null);
    }, [colors]);

    useEffect(() => {
        const newDisplayGrid = grid.map((row, y) => row.map((square, x) => square ?? ((columnsSolved[x] || rowsSolved[y]) ? background : null)));
        setDisplayGrid(newDisplayGrid);
    }, [grid, columnsSolved.join(","), rowsSolved.join(",")]);

    function updateCell(row: number, col: number, value: PbnColor | null) {
        setGrid(prev => {
            const next = [...prev];
            next[row] = [...next[row]];
            next[row][col] = value;
            return next;
        });
    }

    const isRowOrColumnSolved = (clues: PbnCount[], squares: (PbnColor | null)[]) => {
        let currentClueIndex = 0;
        let currentSquareIndex = 0;
        let currentCount = 0;
        let nullsEncountered = false;
        while (currentSquareIndex < squares.length) {
            const currentSquare = squares[currentSquareIndex];
            const currentClue = clues[currentClueIndex];
            nullsEncountered ||= currentSquare === null;
            if (!currentClue && currentSquare !== null && currentSquare.name !== backgroundColor) {
                // all clues have been matched, but there's an additional colored square - not possible
                return { solved: false, possible: false };
            } else if (!currentClue) {
                // all clues have been matched, and the current square is either empty or the background color
                currentSquareIndex++;
            } else if (currentSquare?.name === currentClue.color) {
                // the current square matches the color of the current clue
                currentCount++;
                if (currentCount > currentClue.value) {
                    return { solved: false, possible: nullsEncountered ? undefined : false };
                }
                currentSquareIndex++;
            } else if (currentCount === currentClue.value) {
                // the current clue has been matched and we need to check the current square against the next clue
                currentClueIndex++;
                currentCount = 0;
            } else if (currentCount > 0 || (currentSquare !== null && currentSquare.name !== backgroundColor)) {
                // the current clue does not 
                return { solved: false, possible: nullsEncountered ? undefined : false };
            } else {
                // the current square is either blank or the background color and does not interrupt the current clue
                currentSquareIndex++;
            }
        }

        const currentClue = clues[currentClueIndex];
        if (!currentClue || (currentClueIndex === clues.length - 1 && currentCount === currentClue.value)) {
            return { solved: true, possible: true };
        } else {
            return { solved: false };
        }
    }

    function isRowOrColumnPossible(
        clues: PbnCount[],
        squares: (PbnColor | null)[],
    ): boolean {
        const maxRun = clues.reduce((m, c) => Math.max(m, c.value), 0);
        const stride = maxRun + 1;
        const encode = (ci: number, run: number) => ci * stride + run;

        let reachable = new Set<number>([encode(0, 0)]);

        for (const square of squares) {
            const next = new Set<number>();

            for (const state of reachable) {
                const ci = Math.floor(state / stride);
                const run = state % stride;
                const clue = clues[ci];

                // --- Place background ---
                if (square === null || square.name === backgroundColor) {
                    if (run === 0) {
                        next.add(encode(ci, 0));
                    } else if (clue && run === clue.value) {
                        next.add(encode(ci + 1, 0));
                    }
                }

                // --- Place clue color (extend current run) ---
                if (clue && run < clue.value) {
                    const colorMatches = square === null || square.name === clue.color;
                    if (colorMatches) {
                        next.add(encode(ci, run + 1));
                    }
                }

                // --- Transition directly to next clue (no gap needed if colors differ) ---
                if (clue && run === clue.value) {
                    const nextClue = clues[ci + 1];
                    if (nextClue && nextClue.color !== clue.color) {
                        // The next cell can immediately start the next run
                        const colorMatches = square === null || square.name === nextClue.color;
                        if (colorMatches) {
                            next.add(encode(ci + 1, 1));
                        }
                    }
                }
            }

            reachable = next;
            if (reachable.size === 0) return false;
        }

        for (const state of reachable) {
            const ci = Math.floor(state / stride);
            const run = state % stride;
            if (ci === clues.length && run === 0) return true;
            if (ci === clues.length - 1 && clues[ci] && run === clues[ci].value) return true;
        }
        return false;
    }

    const verifyRowOrColumn = (clues: PbnCount[], squares: (PbnColor | null)[]) => {
        let { solved, possible } = isRowOrColumnSolved(clues, squares);
        if (possible === undefined) {
            possible = isRowOrColumnPossible(clues, squares);
        }
        return { solved, possible };
    }

    const verifyPuzzle = (grid: (PbnColor | null)[][]) => {
        let newSolved = true;
        let newPossible = true;
        let newRowsPossible: boolean[] = [];
        let newColumnsPossible: boolean[] = [];
        let newRowsSolved: boolean[] = [];
        let newColumnsSolved: boolean[] = [];
        for (let y = 0; y < rows.length; y++) {
            const row = displayGrid[y];
            const clues = rows[y];
            const { solved, possible } = verifyRowOrColumn(clues, row);
            newSolved &&= solved;
            newPossible &&= possible;
            newRowsPossible.push(possible);
            newRowsSolved.push(solved);
        }
        for (let x = 0; x < columns.length; x++) {
            const column = displayGrid.map(row => row[x]);
            const clues = columns[x];
            const { solved, possible } = verifyRowOrColumn(clues, column);
            newSolved &&= solved;
            newPossible &&= possible;
            newColumnsPossible.push(possible);
            newColumnsSolved.push(solved);
        }
        setSolved(newSolved);
        setRowsPossible(newRowsPossible);
        setColumnsPossible(newColumnsPossible);
        setRowsSolved(newRowsSolved);
        setColumnsSolved(newColumnsSolved);

        return { solved: newSolved, possible: newPossible };
    }

    useEffect(() => {
        if (displayGrid.length > 0) {
            verifyPuzzle(displayGrid);
        }
    }, [displayGrid]);

    const solve = () => {
        const grid: (PbnColor | null)[][] = Array.from(
            { length: rows.length },
            () => Array(columns.length).fill(null),
        );

        const checkLine = (clues: PbnCount[], squares: (PbnColor | null)[]) => {
            let { solved, possible } = isRowOrColumnSolved(clues, squares);
            possible ??= isRowOrColumnPossible(clues, squares);
            return { solved, possible };
        };

        const checkCell = (row: number, col: number) => {
            const rowResult = checkLine(rows[row], grid[row]);
            if (!rowResult.possible) return false;
            const colResult = checkLine(columns[col], grid.map(r => r[col]));
            return colResult.possible;
        };

        const stack: { row: number; column: number; colorIndex: number }[] = [
            { row: 0, column: 0, colorIndex: 0 },
        ];

        while (stack.length > 0) {
            const frame = stack[stack.length - 1];
            const { row, column } = frame;

            if (frame.colorIndex >= colors.length) {
                grid[row][column] = null;
                stack.pop();
                if (stack.length > 0) stack[stack.length - 1].colorIndex++;
                continue;
            }

            grid[row][column] = colors[frame.colorIndex];

            if (!checkCell(row, column)) {
                frame.colorIndex++;
                continue;
            }

            // Check if the whole grid is solved when we reach the last cell
            const nextCol = (column + 1) % columns.length;
            const nextRow = nextCol === 0 ? row + 1 : row;

            if (nextRow >= rows.length) {
                // All cells filled and no contradiction found — verify fully
                const allSolved = rows.every((r, y) =>
                    checkLine(r, grid[y]).solved
                );
                if (allSolved) return grid;
                frame.colorIndex++;
            } else {
                stack.push({ row: nextRow, column: nextCol, colorIndex: 0 });
            }
        }

        return undefined;
    };

    if (grid.length !== rows.length || grid[0].length !== columns.length || rowsPossible.length !== rows.length || columnsPossible.length !== columns.length) {
        return null;
    }

    return (
        <>
            {solved && <p className="text-black">Congratulations!</p>}
            <div
                className="grid border-2 border-neutral-500"
                style={{
                    gridTemplateColumns: `max-content repeat(${columns.length}, 25px)`,
                    gridTemplateRows: `max-content repeat(${rows.length}, 25px)`,
                }}
            >
                <div className="border border-neutral-500" />
                {columns.map((column, x) => (
                    <div 
                        className={`flex flex-col justify-end items-center border border-neutral-500 ${columnsPossible[x] ? "" : "bg-red-300"}`} 
                        key={x}
                    >
                        {column.map(({ color, value }, index) => (
                            <div className="w-6 h-6 flex items-center justify-center" style={{ color }} key={index}>{value}</div>
                        ))}
                    </div>
                ))}
                {rows.map((row, y) => (
                    <div className="contents" key={y}>
                        <div className={`flex flex-row justify-end items-center border border-neutral-500 ${rowsPossible[y] ? "" : "bg-red-300"}`}>
                            {row.map(({ color, value }, index) => (
                                <div className="w-6 h-6 flex items-center justify-center" style={{ color }} key={index}>{value}</div>
                            ))}
                        </div>
                        {columns.map((_, x) => (
                            <button 
                                className="w-full h-full border border-neutral-500  enabled:cursor-pointer"
                                style={{ backgroundColor: displayGrid[y]?.[x]?.value }}
                                onClick={() => updateCell(y, x, grid[y][x]?.name === selectedColor?.name ? null : selectedColor)}
                                key={x}
                                disabled={solved}
                            />
                        ))}
                    </div>
                ))}
            </div>
            <p>{copyright}</p>
            {!solved && (
                <>
                    <button 
                        className="bg-white border border-black text-black px-4 py-1 rounded-full cursor-pointer flex justify-center items-center w-24"
                        onClick={() => {
                            setSolving(true);
                            setTimeout(() => {
                                const solution = solve();
                                if (solution) {
                                    setGrid(solution);
                                }
                                setSolving(false);
                            }, 0);
                        }}
                    >
                        {solving ? <BeatLoader color="black" size={16} className="h-6 py-0.5" /> : "Solve"}
                    </button>
                    <div className="fixed bottom-4 right-4 border border-neutral-500 p-2 flex flex-row gap-2 bg-neutral-300 rounded-xl">
                        {[...colors, null].map((color) => (
                            <button 
                                className={`w-8 h-8 rounded-lg border border-neutral-500 ${selectedColor?.name === color?.name ? "outline-2 outline-sky-500" : ""}`}
                                style={{ backgroundColor: color?.value }}
                                onClick={() => setSelectedColor(color)}
                                key={color?.name}
                            />
                        ))}
                    </div>
                </>
            )}
        </>
    );
}