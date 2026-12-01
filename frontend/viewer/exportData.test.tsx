import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { mjdToIsoDate } from "./cube";
import { Export, ExportView } from "./Export";
import {
  CSV_COLUMNS,
  csvCell,
  csvFileName,
  csvUnavailableReason,
  isEmbedded,
  measureCsv,
  readKeepingNumbers,
  type RawJson,
} from "./exportData";

const cubesDir =
  process.env.OSU_CUBES_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/cubes");
const PAGE = "https://osu-spherex.vercel.app/?object=barnard&band=D1";

/** One CSV line into cells (quotes as RFC 4180). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** The data rows of one table: the lines after its column header, up to the next blank line. */
function table(csv: string, columns: readonly string[]): string[][] {
  const lines = csv.split("\r\n");
  const start = lines.indexOf(columns.join(","));
  if (start < 0) return [];
  const rows: string[][] = [];
  for (let i = start + 1; i < lines.length && lines[i] !== ""; i++) rows.push(cells(lines[i]));
  return rows;
}

/** The text of the objects in the file's "photometry" array, cut from the raw file (not parsed). */
function rawPhotometryObjects(text: string): string[] {
  const start = text.indexOf("[", text.indexOf('"photometry"'));
  let depth = 0;
  let end = start;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "[") depth++;
    else if (text[i] === "]" && --depth === 0) {
      end = i;
      break;
    }
  }
  return text.slice(start + 1, end).match(/\{[^{}]*\}/g) ?? [];
}

/** A field's value as written in the raw object text. */
const token = (objText: string, key: string) => objText.match(new RegExp(`"${key}":\\s*([^,}\\s]+)`))?.[1];

const measureFiles = existsSync(cubesDir)
  ? readdirSync(cubesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) =>
        readdirSync(path.join(cubesDir, d.name), { withFileTypes: true })
          .filter((b) => b.isDirectory() && existsSync(path.join(cubesDir, d.name, b.name, "measure.json")))
          .map((b) => path.join(d.name, b.name, "measure.json")),
      )
  : [];

describe("readKeepingNumbers", () => {
  it("keeps every number as its text and leaves strings alone", () => {
    const v = readKeepingNumbers(
      '{"a": "x\\"1.0, 2", "b": 1.0, "c": -2.50e-3, "d": [NaN, -Infinity, 0], "e": true, "f": null, "g": {"h": 9.10}}',
    );
    expect(v).toEqual({ a: 'x"1.0, 2', b: "1.0", c: "-2.50e-3", d: ["NaN", "-Infinity", "0"], e: true, f: null, g: { h: "9.10" } });
  });

  it.skipIf(measureFiles.length === 0)("gives the same values as JSON.parse on every measure.json", () => {
    const asNumbers = (v: RawJson): unknown =>
      typeof v === "string" && /^-?\d/.test(v)
        ? Number(v)
        : Array.isArray(v)
          ? v.map(asNumbers)
          : v && typeof v === "object"
            ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, asNumbers(x)]))
            : v;
    for (const f of measureFiles) {
      const text = readFileSync(path.join(cubesDir, f), "utf8");
      expect(asNumbers(readKeepingNumbers(text)), f).toEqual(JSON.parse(text));
    }
  });
});

describe("measureCsv on Barnard's Star D1 (real measure.json)", () => {
  const file = path.join(cubesDir, "barnard", "D1", "measure.json");
  const run = existsSync(file);
  const text = run ? readFileSync(file, "utf8") : "{}";
  const parsed = JSON.parse(text);
  const csv = run ? measureCsv(readKeepingNumbers(text), { band: "D1", pageUrl: PAGE }) : "";

  it.skipIf(!run)("starts with the title line: detector, position, source, page", () => {
    const first = csv.split("\r\n")[0];
    expect(first).toBe(
      `# Watch the Sky Change · SPHEREx D1 · RA ${token(text, "ra")} Dec ${token(text, "dec")} (degrees) · source: NASA/IPAC IRSA · ${PAGE}`,
    );
  });

  it.skipIf(!run)("one row per input point in each table", () => {
    expect(table(csv, CSV_COLUMNS.brightness)).toHaveLength(parsed.photometry.length);
    expect(table(csv, CSV_COLUMNS.positions)).toHaveLength(parsed.epochs.length);
    const valid = parsed.photometry.filter(
      (p: { ok: boolean; flux: number | null; lam_um: number }) => p.ok && Number.isFinite(p.flux) && Number.isFinite(p.lam_um),
    );
    expect(table(csv, CSV_COLUMNS.spectrum)).toHaveLength(valid.length);
    const points = parsed.light_curves.reduce((s: number, c: { points: unknown[] }) => s + c.points.length, 0);
    expect(table(csv, CSV_COLUMNS.lightCurves)).toHaveLength(points);
    expect(parsed.photometry.length).toBe(60);
  });

  it.skipIf(!run)("first and last brightness rows match the file character for character", () => {
    const objects = rawPhotometryObjects(text);
    expect(objects).toHaveLength(parsed.photometry.length);
    const rows = table(csv, CSV_COLUMNS.brightness);
    for (const [obj, r] of [
      [objects[0], rows[0]],
      [objects[objects.length - 1], rows[rows.length - 1]],
    ] as const) {
      expect(r[0]).toBe(token(obj, "mjd"));
      expect(r[1]).toBe(mjdToIsoDate(Number(token(obj, "mjd"))));
      expect(r[2]).toBe(token(obj, "lam_um"));
      expect(r[3]).toBe(token(obj, "flux") === "null" ? "" : token(obj, "flux"));
      expect(r[4]).toBe(token(obj, "err") === "null" ? "" : token(obj, "err"));
      expect(r[5]).toBe(parsed.photometry_unit);
      expect(r[6]).toBe(token(obj, "ok"));
    }
  });

  it.skipIf(!run)("positions per visit are the file's epochs, unchanged", () => {
    const rows = table(csv, CSV_COLUMNS.positions);
    rows.forEach((r, i) => {
      const e = parsed.epochs[i];
      expect(r[0]).toBe(String(e.epoch + 1));
      expect(Number(r[1])).toBe(e.mjd);
      expect(Number(r[3])).toBe(e.dra_arcsec);
      expect(Number(r[4])).toBe(e.ddec_arcsec);
      expect(Number(r[5])).toBe(e.err_ra);
      expect(Number(r[6])).toBe(e.err_dec);
      expect(Number(r[7])).toBe(e.n);
    });
  });

  it.skipIf(!run)("file name", () => {
    expect(csvFileName(readKeepingNumbers(text), "D1")).toBe("sky-barnard-D1.csv");
  });
});

describe.skipIf(measureFiles.length === 0)("measureCsv on every measure.json in data/cubes", () => {
  it("row counts equal the input and every number is written as in the file", () => {
    for (const f of measureFiles) {
      const text = readFileSync(path.join(cubesDir, f), "utf8");
      const parsed = JSON.parse(text);
      const csv = measureCsv(readKeepingNumbers(text), { pageUrl: PAGE });
      expect(table(csv, CSV_COLUMNS.brightness), f).toHaveLength(parsed.photometry.length);
      expect(table(csv, CSV_COLUMNS.positions), f).toHaveLength(parsed.epochs.length);
      // Every number cell of the brightness table is a token of the raw file text.
      const objects = rawPhotometryObjects(text);
      table(csv, CSV_COLUMNS.brightness).forEach((r, i) => {
        expect(r[0], f).toBe(token(objects[i], "mjd"));
        expect(r[2], f).toBe(token(objects[i], "lam_um"));
        if (r[3] !== "") expect(r[3], f).toBe(token(objects[i], "flux"));
      });
      // Same number of columns on every row of a table, so a spreadsheet splits them right.
      for (const cols of Object.values(CSV_COLUMNS)) {
        for (const r of table(csv, cols)) expect(r, f).toHaveLength(cols.length);
      }
    }
  });
});

describe("small pieces", () => {
  it("csvCell quotes only what needs it", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell("1.0")).toBe("1.0");
    expect(csvCell("a, b")).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it("missing fields stay empty, never invented", () => {
    const csv = measureCsv(
      readKeepingNumbers('{"epochs": [{"epoch": 0, "mjd": 61000.5}], "photometry": [{"mjd": 61000.5, "lam_um": 1.2, "flux": null, "err": null, "ok": false, "why": "edge, flagged"}]}'),
      { band: "D2", pageUrl: PAGE },
    );
    expect(csv.split("\r\n")[0]).toContain("SPHEREx D2 · RA ? Dec ?");
    expect(table(csv, CSV_COLUMNS.brightness)).toEqual([["61000.5", mjdToIsoDate(61000.5), "1.2", "", "", "", "false", "edge, flagged"]]);
    expect(table(csv, CSV_COLUMNS.positions)).toEqual([["1", "61000.5", mjdToIsoDate(61000.5), "", "", "", "", ""]]);
    expect(table(csv, CSV_COLUMNS.spectrum)).toEqual([]);
    expect(csv).not.toContain("wavelength_min_um");
  });

  it("file name for a typed position without an object name", () => {
    expect(csvFileName(readKeepingNumbers('{"ra": 133.79513, "dec": -7.24518, "epochs": []}'), "D6")).toBe(
      "sky-133.7951_-7.2452-D6.csv",
    );
  });

  it("embed=1 is recognised", () => {
    expect(isEmbedded("?object=barnard&band=D2&embed=1")).toBe(true);
    expect(isEmbedded("?object=barnard&embed=0")).toBe(false);
    expect(isEmbedded("")).toBe(false);
  });
});

describe("Export buttons", () => {
  it("disabled with a reason when there is no measure.json (typed position, measurement not finished)", () => {
    for (const [state, words] of [
      [undefined, "no measurements for this position"],
      ["pending", "once the images are ready"],
      ["measuring", "still running"],
      ["failed", "no measurements could be made"],
    ] as const) {
      const html = renderToStaticMarkup(<ExportView measureUrl={null} measureState={state} status={null} />);
      expect(html).toMatch(/<button[^>]*disabled=""/);
      expect(html).toContain(words);
      expect(csvUnavailableReason(null, state)).toContain(words);
    }
  });

  it("enabled with no note when measure.json exists", () => {
    const html = renderToStaticMarkup(<ExportView measureUrl="/cubes/barnard/D1/measure.json" status={null} />);
    expect(html).toContain("Download CSV");
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("export-note");
  });

  it("a 404 found on click disables it with the reason", () => {
    const html = renderToStaticMarkup(
      <ExportView
        measureUrl="/cubes/x/D1/measure.json"
        status={{ url: "/cubes/x/D1/measure.json", kind: "missing", text: "CSV: no measurements for this position." }}
      />,
    );
    expect(html).toMatch(/<button[^>]*disabled=""/);
    expect(html).toContain("no measurements for this position");
  });

  it("draws nothing before the page address is known (server render, iframe)", () => {
    expect(renderToStaticMarkup(<Export measureUrl="/cubes/barnard/D1/measure.json" />)).toBe("");
  });
});
