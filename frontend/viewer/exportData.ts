// "Download CSV" (task P-11): the measurements of one object and detector, as a file to take away.
//
// Input is measure.json (static file or /api/measure, role A, A-07; fields in measureData.ts).
// Every value is written exactly as it is in that file: not rounded, not recomputed. To keep that
// promise to the character, numbers are read as their source text (readKeepingNumbers below):
// JSON.parse would turn the file's "9.0" into 9. The only things derived here are labels: the
// calendar date of an MJD and the visit number shown on the site (epoch + 1).

import { mjdToIsoDate } from "./cube";

/** A number as written in the file, a string, or null when the field is empty or missing. */
type Raw = string | null;

/** One value of a measure.json read with readKeepingNumbers: numbers stay as their text. */
export type RawJson = string | boolean | null | RawJson[] | { [key: string]: RawJson };

const NUMBER_START = /[-0-9]/;
const NUMBER_TOKEN = /-?(?:\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|Infinity)|NaN/y;

/**
 * JSON.parse, but every number comes back as its source text ("9.0" stays "9.0"). Python's json
 * module may also write NaN / Infinity; those come back as text too and are written as empty cells.
 */
export function readKeepingNumbers(text: string): RawJson {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') {
      // copy a whole string, escapes included, so digits inside it are never touched
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (NUMBER_START.test(ch) || ch === "N" || ch === "I") {
      NUMBER_TOKEN.lastIndex = i;
      const m = NUMBER_TOKEN.exec(text);
      if (!m) throw new SyntaxError(`not a number at position ${i}`);
      out += JSON.stringify(m[0]);
      i += m[0].length;
    } else {
      out += ch;
      i += 1;
    }
  }
  return JSON.parse(out) as RawJson;
}

const obj = (v: RawJson | undefined): Record<string, RawJson> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v : {};
const arr = (v: RawJson | undefined): RawJson[] => (Array.isArray(v) ? v : []);
/** A field as text; booleans as "true"/"false"; missing, null, NaN and ±Infinity as null. */
function raw(v: RawJson | undefined): Raw {
  if (v === undefined || v === null || typeof v === "object") return null;
  if (typeof v === "boolean") return String(v);
  return /^-?(Infinity|NaN)$|^NaN$/.test(v) ? null : v;
}
const finite = (v: Raw) => v !== null && Number.isFinite(Number(v));
const dateOf = (mjd: Raw) => (finite(mjd) ? mjdToIsoDate(Number(mjd)) : null);
const visitOf = (epoch: Raw) => (finite(epoch) ? String(Number(epoch) + 1) : null);

/** One CSV cell: empty for null; quoted when it holds a comma, a quote or a line break. */
export function csvCell(v: Raw): string {
  if (v === null) return "";
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const row = (cells: Raw[]) => cells.map(csvCell).join(",");
/** Comment lines: one cell each in a spreadsheet, so commas become semicolons. */
const comment = (text: string) => `# ${text.replace(/[\r\n]+/g, " ").replace(/,/g, ";")}`;

/** Column names of each table (also used by the tests). */
export const CSV_COLUMNS = {
  brightness: ["mjd", "date", "wavelength_um", "flux", "flux_err", "unit", "ok", "note"],
  positions: ["visit", "mjd", "date", "east_arcsec", "north_arcsec", "east_err_arcsec", "north_err_arcsec", "images"],
  spectrum: ["wavelength_um", "flux", "flux_err", "unit", "visit"],
  lightCurves: ["wavelength_min_um", "wavelength_max_um", "mjd", "date", "flux", "flux_err", "images", "unit"],
} as const;

export interface CsvContext {
  /** Detector shown ("D1"…"D6"); measure.json's own `band` wins when present. */
  band?: string;
  /** Full URL of the page the file was downloaded from. */
  pageUrl: string;
}

/**
 * The CSV: a few "# " lines (title, position, source, page, method), then four tables, each after
 * its own "# " heading: brightness of every image, position per visit, spectrum (the valid
 * brightness points by wavelength) and the narrow-wavelength light curves the Measure tab draws.
 */
export function measureCsv(m: RawJson, ctx: CsvContext): string {
  const f = obj(m);
  const band = raw(f.band) ?? ctx.band ?? "";
  const unit = raw(f.photometry_unit);
  const ra = raw(f.ra);
  const dec = raw(f.dec);
  const lines: string[] = [];

  lines.push(
    comment(
      `Watch the Sky Change · SPHEREx ${band} · RA ${ra ?? "?"} Dec ${dec ?? "?"} (degrees) · source: NASA/IPAC IRSA · ${ctx.pageUrl}`,
    ),
  );
  const object = raw(f.object);
  if (object) lines.push(comment(`object: ${object}`));
  lines.push(comment("values as in the site's measure.json: not rounded and not recomputed; empty = not measured"));
  const method = raw(f.photometry_method);
  const note = raw(f.photometry_note);
  if (method || note) lines.push(comment(`brightness method: ${[method, note].filter(Boolean).join(" · ")}`));
  const motion = obj(f.motion);
  if (raw(motion.pm_ra) !== null && raw(motion.pm_dec) !== null) {
    const status = raw(motion.status);
    const why = raw(motion.note);
    lines.push(
      comment(
        `measured motion (arcsec/yr; east includes cos Dec): east ${raw(motion.pm_ra)} ± ${raw(motion.err_ra) ?? "?"}` +
          ` · north ${raw(motion.pm_dec)} ± ${raw(motion.err_dec) ?? "?"}` +
          ` · from ${raw(motion.n_epochs) ?? "?"} visits` +
          (status ? ` · status ${status}` : "") +
          (why ? ` · ${why}` : ""),
      ),
    );
  }

  const photometry = arr(f.photometry).map(obj);
  lines.push("", comment(`brightness of every image (${photometry.length} images)`), CSV_COLUMNS.brightness.join(","));
  for (const p of photometry) {
    lines.push(row([raw(p.mjd), dateOf(raw(p.mjd)), raw(p.lam_um), raw(p.flux), raw(p.err), unit, raw(p.ok), raw(p.why) || null]));
  }

  const epochs = arr(f.epochs).map(obj);
  lines.push(
    "",
    comment(`position per visit (${epochs.length} visits; arcsec from the image centre; east = +RA)`),
    CSV_COLUMNS.positions.join(","),
  );
  for (const e of epochs) {
    lines.push(
      row([
        visitOf(raw(e.epoch)),
        raw(e.mjd),
        dateOf(raw(e.mjd)),
        raw(e.dra_arcsec),
        raw(e.ddec_arcsec),
        raw(e.err_ra),
        raw(e.err_dec),
        raw(e.n),
      ]),
    );
  }

  const spectrum = spectrumRows(photometry);
  lines.push("", comment(`spectrum (${spectrum.length} valid points, by wavelength)`), CSV_COLUMNS.spectrum.join(","));
  for (const p of spectrum) lines.push(row([raw(p.lam_um), raw(p.flux), raw(p.err), unit, visitOf(raw(p.epoch))]));

  const curves = arr(f.light_curves).map(obj);
  if (curves.length > 0) {
    const n = curves.reduce((s, c) => s + arr(c.points).length, 0);
    lines.push(
      "",
      comment(`brightness over time in narrow wavelength ranges, as on the Measure tab (${curves.length} ranges, ${n} points)`),
      CSV_COLUMNS.lightCurves.join(","),
    );
    for (const c of curves) {
      for (const p of arr(c.points).map(obj)) {
        lines.push(
          row([raw(c.lam_min), raw(c.lam_max), raw(p.mjd), dateOf(raw(p.mjd)), raw(p.flux), raw(p.err), raw(p.n), unit]),
        );
      }
    }
  }

  return lines.join("\r\n") + "\r\n";
}

/** The points the spectrum shows: ok, with a finite flux and wavelength, sorted by wavelength. */
export function spectrumRows(photometry: Record<string, RawJson>[]): Record<string, RawJson>[] {
  return photometry
    .filter((p) => raw(p.ok) === "true" && finite(raw(p.flux)) && finite(raw(p.lam_um)))
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(raw(a.p.lam_um)) - Number(raw(b.p.lam_um)) || a.i - b.i)
    .map(({ p }) => p);
}

/** "sky-barnard-D1.csv"; a typed position: "sky-269.4463_+4.7681-D1.csv". */
export function csvFileName(m: RawJson, band?: string): string {
  const f = obj(m);
  const b = raw(f.band) ?? band ?? "";
  const object = raw(f.object);
  const ra = raw(f.ra);
  const dec = raw(f.dec);
  let name: string;
  if (object && /^[A-Za-z0-9_-]+$/.test(object)) name = object;
  else if (finite(ra) && finite(dec)) {
    const d = Number(dec);
    name = `${Number(ra).toFixed(4)}_${d < 0 ? "-" : "+"}${Math.abs(d).toFixed(4)}`;
  } else name = "position";
  return `sky-${name}${b ? `-${b}` : ""}.csv`;
}

/** True for a page opened with ?embed=1 (an <iframe> on another site): no download buttons there. */
export function isEmbedded(search: string): boolean {
  return new URLSearchParams(search).get("embed") === "1";
}

/** Why the CSV cannot be made yet, in plain words; "" when it can. */
export function csvUnavailableReason(
  measureUrl: string | null | undefined,
  measureState?: "pending" | "measuring" | "failed",
): string {
  if (measureUrl) return "";
  if (measureState === "pending") return "CSV: measurements start once the images are ready.";
  if (measureState === "measuring") return "CSV: the measurements for this position are still running.";
  if (measureState === "failed") return "CSV: no measurements could be made for this position.";
  return "CSV: no measurements for this position.";
}
