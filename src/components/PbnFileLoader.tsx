"use client";

import { useRef, useState } from "react";
import XMLParser from "@nodable/flexible-xml-parser";
import type { BaseOutputBuilderFactory } from "@nodable/base-output-builder";
import { CompactBuilderFactory } from "@nodable/compact-builder";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PbnColor {
  name: string;
  value: string; // CSS hex color, e.g. "#000" or "#ffffff"
}

export interface PbnCount {
  value: number;
  color: string; // resolved color name (never undefined)
}

export interface NonogramData {
  author: string;
  copyright: string;
  colors: PbnColor[];
  backgroundColor: string;
  clues: {
    rows: PbnCount[][];
    columns: PbnCount[][];
  };
}

interface Props {
  onPuzzle: (data: NonogramData) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function asArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function textOf(node: unknown): string {
  if (node === undefined || node === null) return "";
  if (typeof node === "string") return node.trim();
  if (typeof node === "number" || typeof node === "boolean")
    return String(node);
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if ("#text" in obj) return String(obj["#text"]).trim();
  }
  return "";
}

function attrsOf(node: unknown): Record<string, string> {
  if (!node || typeof node !== "object") return {};
  const obj = node as Record<string, unknown>;
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("@_")) {
      attrs[k.slice(2)] = String(v);
    }
  }
  return attrs;
}

// ─── Hex normalisation ────────────────────────────────────────────────────────

// Expands a 3-digit shorthand "abc" → "aabbcc" then prepends "#".
function toHex(raw: string): string {
  const v = raw.trim();
  return "#" + (v.length === 3
    ? v[0] + v[0] + v[1] + v[1] + v[2] + v[2]
    : v);
}

// ─── Predefined colors ────────────────────────────────────────────────────────

// PBN files may use these without defining them.
const PREDEFINED_COLORS: PbnColor[] = [
  { name: "black", value: "#000000" },
  { name: "white", value: "#ffffff" },
];

// ─── Parser ───────────────────────────────────────────────────────────────────

function parsePbn(xmlText: string): NonogramData {
  const parser = new XMLParser({
    skip: { attributes: false },
    attributes: { prefix: "@_", booleanType: true },
    nameFor: { text: "#text" },
    // Cast needed: @nodable/compact-builder's .d.ts is missing resetValueParsers()
    // which BaseOutputBuilderFactory requires. The method exists at runtime.
    OutputBuilder: new CompactBuilderFactory({
      alwaysArray: ["puzzle", "color", "clues", "line", "count"],
      tags: { valueParsers: ["entity", "trim"] },
      attributes: { valueParsers: ["entity", "trim"] },
    }) as unknown as BaseOutputBuilderFactory,
  });

  let root: Record<string, unknown>;
  try {
    root = parser.parse(xmlText) as Record<string, unknown>;
  } catch {
    throw new Error("The file could not be parsed as XML.");
  }

  const puzzleset = root["puzzleset"] as Record<string, unknown> | undefined;
  if (!puzzleset) {
    throw new Error(
      "Invalid format: the root element must be <puzzleset>. This does not appear to be a PBN file."
    );
  }

  const setAuthor = textOf(puzzleset["author"]);
  const setCopyright = textOf(puzzleset["copyright"]);

  const rawPuzzles = asArray(puzzleset["puzzle"] as unknown);
  if (rawPuzzles.length === 0) {
    throw new Error("No <puzzle> elements found inside <puzzleset>.");
  }

  // Only parse the first puzzle.
  const p = rawPuzzles[0] as Record<string, unknown>;
  const pAttrs = attrsOf(p);

  const puzzleType = (pAttrs["type"] ?? "grid").toLowerCase();
  if (puzzleType === "triddler") {
    throw new Error("This is a Triddler puzzle, which is not supported.");
  }
  if (puzzleType !== "grid") {
    throw new Error(`Puzzle has unknown type "${pAttrs["type"]}".`);
  }

  const defaultColor = pAttrs["defaultcolor"] ?? "black";

  // Colors — name + normalized hex value only.
  const colors: PbnColor[] = asArray(p["color"] as unknown).map((c) => {
    const attrs = attrsOf(c);
    return {
      name: attrs["name"] ?? "",
      value: toHex(textOf(c)),
    };
  });

  // Clues — resolve defaultcolor for each count.
  const parseClueLines = (cl: unknown): PbnCount[][] => {
    const clObj = cl as Record<string, unknown>;
    return asArray(clObj["line"] as unknown).map((ln) => {
      const lnObj = ln as Record<string, unknown>;
      return asArray(lnObj["count"] as unknown).map((ct) => {
        const ctAttrs = attrsOf(ct);
        return {
          value: parseInt(textOf(ct), 10) || 0,
          color: ctAttrs["color"] ?? defaultColor,
        };
      });
    });
  };

  const rawClues = asArray(p["clues"] as unknown);
  const clueTypes = new Set(
    rawClues.map((cl) => attrsOf(cl as unknown)["type"])
  );
  const puzzleLabel = textOf(p["title"]) || "#1";
  if (!clueTypes.has("columns")) {
    throw new Error(
      `Puzzle "${puzzleLabel}" is missing column clues (<clues type="columns">).`
    );
  }
  if (!clueTypes.has("rows")) {
    throw new Error(
      `Puzzle "${puzzleLabel}" is missing row clues (<clues type="rows">).`
    );
  }

  const findClue = (type: string) =>
    rawClues.find((cl) => attrsOf(cl as unknown)["type"] === type)!;

  const backgroundColor =
    pAttrs["backgroundcolor"] || textOf(p["backgroundcolor"]) || "white";
  const rows = parseClueLines(findClue("rows"));
  const columns = parseClueLines(findClue("columns"));

  // Every color the puzzle uses must be in the palette, or it can't be solved.
  const usedColors = new Set([
    backgroundColor,
    ...[...rows, ...columns].flat().map((count) => count.color),
  ]);
  for (const name of usedColors) {
    if (colors.some((color) => color.name === name)) continue;
    const predefined = PREDEFINED_COLORS.find((color) => color.name === name);
    if (!predefined) {
      throw new Error(`Puzzle "${puzzleLabel}" uses the color "${name}" without defining it.`);
    }
    colors.push(predefined);
  }

  return {
    author: textOf(p["author"]) || setAuthor,
    copyright: textOf(p["copyright"]) || setCopyright,
    colors,
    backgroundColor,
    clues: { rows, columns },
  };
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function PbnFileLoader({ onPuzzle }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  async function handleFile(file: File) {
    setError(null);
    setSuccess(false);
    setFileName(file.name);

    if (!file.name.toLowerCase().endsWith(".xml")) {
      setError("Please select an XML file (.xml).");
      return;
    }

    let text: string;
    try {
      text = await file.text();
    } catch {
      setError("Failed to read the file.");
      return;
    }

    try {
      const result = parsePbn(text);
      setSuccess(true);
      onPuzzle(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "An unknown error occurred.");
    }
  }

  function onInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = "";
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  function onDragOver(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(true);
  }

  function onDragLeave() {
    setIsDragging(false);
  }

  const dropZoneClasses = [
    "flex flex-col items-center justify-center gap-1.5 px-6 py-9",
    "rounded-xl border-2 border-dashed cursor-pointer select-none outline-none",
    "transition-colors duration-150",
    error
      ? "border-red-400 bg-red-50"
      : success
        ? "border-emerald-400 bg-emerald-50"
        : isDragging
          ? "border-indigo-500 bg-indigo-50"
          : "border-slate-300 bg-slate-50 hover:border-indigo-500 hover:bg-indigo-50 focus-visible:border-indigo-500 focus-visible:bg-indigo-50",
  ].join(" ");

  const iconClasses = [
    "text-4xl leading-none",
    error
      ? "text-red-400"
      : success
        ? "text-emerald-400"
        : isDragging
          ? "text-indigo-500"
          : "text-slate-400",
  ].join(" ");

  return (
    <div className="flex max-w-md flex-col gap-3 font-sans">
      {/* Drop zone */}
      <div
        className={dropZoneClasses}
        onClick={() => inputRef.current?.click()}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
        aria-label="Select or drop a PBN XML file"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xml"
          onChange={onInputChange}
          className="hidden"
          aria-hidden="true"
        />

        <span className={iconClasses} aria-hidden="true">
          {success ? "✓" : error ? "✕" : "⬆"}
        </span>

        <p className="m-0 break-all text-center text-sm font-medium text-slate-700">
          {fileName ?? "Drop a PBN puzzle file here, or click to browse"}
        </p>

        <p className="m-0 text-xs text-slate-400">Accepts .xml files in PBN format</p>
      </div>

      {/* Error message */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm leading-snug text-red-700"
        >
          <span className="shrink-0" aria-hidden="true">⚠</span>
          <span>{error}</span>
        </div>
      )}

      {/* Success message */}
      {success && !error && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-sm leading-snug text-emerald-700"
        >
          <span className="shrink-0" aria-hidden="true">✓</span>
          <span>Puzzle file loaded successfully.</span>
        </div>
      )}
    </div>
  );
}