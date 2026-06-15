"use client";

import Nonogram from "@/components/Nonogram";
import PbnFileLoader, { NonogramData } from "@/components/PbnFileLoader";
import { useEffect, useState } from "react";

export default function Home() {
  const [puzzle, setPuzzle] = useState<NonogramData | null>(null);

  return (
    <div className="w-full min-w-fit min-h-screen p-20 flex flex-col items-center justify-center bg-neutral-300 gap-8">
      <PbnFileLoader onPuzzle={setPuzzle} />
      {puzzle && (
        <Nonogram puzzle={puzzle} />
      )}
    </div>
  );
}