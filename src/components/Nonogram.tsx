"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { NonogramData, PbnColor, PbnCount } from "@/components/PbnFileLoader";
import { isRowOrColumnSolved, isRowOrColumnPossible } from "@/lib/nonogramSolver";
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
    const [solveProgress, setSolveProgress] = useState<{ filled: number; total: number } | null>(null);
    const [solveError, setSolveError] = useState<string | null>(null);
    const workerRef = useRef<Worker | null>(null);

    const background = useMemo(() => colors.find(color => color.name === backgroundColor)!, [colors, backgroundColor]);

    useEffect(() => {
        const blankGrid = Array.from(
            { length: rows.length },
            () => Array(columns.length).fill(null),
        );
        setSolved(false);
        setSolveError(null);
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

    // Cancel any in-flight worker when the puzzle changes or component unmounts
    useEffect(() => {
        return () => {
            workerRef.current?.terminate();
            workerRef.current = null;
        };
    }, [puzzle]);

    function updateCell(row: number, col: number, value: PbnColor | null) {
        setGrid(prev => {
            const next = [...prev];
            next[row] = [...next[row]];
            next[row][col] = value;
            return next;
        });
    }



    const toNames = (squares: (PbnColor | null)[]): (string | null)[] =>
        squares.map(s => s?.name ?? null);

    const verifyRowOrColumn = (clues: PbnCount[], squares: (PbnColor | null)[]) => {
        const named = toNames(squares);
        let { solved, possible } = isRowOrColumnSolved(clues, named, backgroundColor);
        if (possible === undefined) {
            possible = isRowOrColumnPossible(clues, named, backgroundColor);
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
        // Cancel any previous worker
        workerRef.current?.terminate();

        setSolving(true);
        setSolveError(null);
        setSolveProgress({ filled: 0, total: rows.length * columns.length });

        const worker = new Worker(new URL("../workers/nonogramSolver.worker.ts", import.meta.url));
        workerRef.current = worker;

        worker.onmessage = (e) => {
            const msg = e.data;
            if (msg.status === "progress") {
                setSolveProgress({ filled: msg.filled, total: msg.total });
            } else if (msg.status === "solved") {
                // Map color names back to PbnColor objects
                const colorMap = new Map(colors.map(c => [c.name, c]));
                const solution: (PbnColor | null)[][] = msg.grid.map((row: (string | null)[]) =>
                    row.map((name: string | null) => (name ? colorMap.get(name) ?? null : null))
                );
                setGrid(solution);
                setSolving(false);
                setSolveProgress(null);
                worker.terminate();
                workerRef.current = null;
            } else {
                // impossible
                setSolveError("This puzzle has no solution.");
                setSolving(false);
                setSolveProgress(null);
                worker.terminate();
                workerRef.current = null;
            }
        };

        worker.onerror = () => {
            setSolveError("The solver stopped unexpectedly. Please try again.");
            setSolving(false);
            setSolveProgress(null);
            worker.terminate();
            workerRef.current = null;
        };

        worker.postMessage({ colors, rows, columns, backgroundColor });
    };

    const cancelSolve = () => {
        workerRef.current?.terminate();
        workerRef.current = null;
        setSolving(false);
        setSolveProgress(null);
    };

    if (grid.length !== rows.length || grid[0]?.length !== columns.length || rowsPossible.length !== rows.length || columnsPossible.length !== columns.length) {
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
                {/* Top-left corner — sticky on both axes */}
                <div className="sticky top-0 left-0 z-30 border border-neutral-500 bg-neutral-300" />

                {/* Column clues — sticky to the top */}
                {columns.map((column, x) => (
                    <div
                        className={`sticky top-0 z-20 flex flex-col justify-end items-center border border-neutral-500 bg-neutral-300 ${columnsPossible[x] ? "" : "bg-red-300"}`}
                        key={x}
                    >
                        {column.map(({ color, value }, index) => (
                            <div className="w-6 h-6 flex items-center justify-center" style={{ color }} key={index}>{value}</div>
                        ))}
                    </div>
                ))}

                {rows.map((row, y) => (
                    <div className="contents" key={y}>
                        {/* Row clues — sticky to the left */}
                        <div className={`sticky left-0 z-10 flex flex-row justify-end items-center border border-neutral-500 bg-neutral-300 ${rowsPossible[y] ? "" : "bg-red-300"}`}>
                            {row.map(({ color, value }, index) => (
                                <div className="w-6 h-6 flex items-center justify-center" style={{ color }} key={index}>{value}</div>
                            ))}
                        </div>
                        {columns.map((_, x) => (
                            <button
                                className="w-full h-full border border-neutral-500 enabled:cursor-pointer"
                                style={{ backgroundColor: displayGrid[y]?.[x]?.value }}
                                onClick={() => updateCell(y, x, grid[y][x]?.name === selectedColor?.name ? null : selectedColor)}
                                key={x}
                                disabled={solved}
                            />
                        ))}
                    </div>
                ))}
            </div>
            <p className="text-black">{copyright}</p>
            {!solved && (
                <>
                    {solveError && <p role="alert" className="text-red-700">{solveError}</p>}
                    {solving ? (
                        <div className="flex items-center gap-3">
                            <div className="bg-white border border-black text-black px-4 py-1 rounded-full flex justify-center items-center w-24">
                                <BeatLoader color="black" size={16} className="h-6 py-0.5" />
                            </div>
                            <button
                                className="bg-white border border-black text-black px-4 py-1 rounded-full cursor-pointer"
                                onClick={cancelSolve}
                            >
                                Cancel
                            </button>
                            {solveProgress && (
                                <span className="text-sm text-black">
                                    {Math.round(solveProgress.filled / solveProgress.total * 100)}%
                                </span>
                            )}
                        </div>
                    ) : (
                        <button
                            className="bg-white border border-black text-black px-4 py-1 rounded-full cursor-pointer flex justify-center items-center w-24"
                            onClick={solve}
                        >
                            Solve
                        </button>
                    )}
                    <div className="fixed bottom-4 right-4 border border-neutral-500 p-2 flex flex-row gap-2 bg-neutral-300 rounded-xl">
                        {[...colors, null].map((color) => (
                            <button
                                className={`w-8 h-8 rounded-lg border border-neutral-500 ${selectedColor?.name === color?.name ? "outline-2 outline-sky-500" : ""}`}
                                style={{ backgroundColor: color?.value }}
                                onClick={() => setSelectedColor(color)}
                                key={color?.name ?? "null"}
                            />
                        ))}
                    </div>
                </>
            )}
        </>
    );
}