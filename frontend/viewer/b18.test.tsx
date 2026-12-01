import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MeasureView } from "./Measure";
import { brightnessFirst, type Measure } from "./measureData";
import { VISIT_TEXT } from "./words";

const here = path.dirname(fileURLToPath(import.meta.url));
const cubesDir = process.env.OSU_CUBES_DIR ?? path.resolve(here, "../../data/cubes");
const has = (...p: string[]) => existsSync(path.join(cubesDir, ...p));
const read = (...p: string[]) => JSON.parse(readFileSync(path.join(cubesDir, ...p), "utf8")) as Measure;

/** Position of the two section headings in the rendered Measure tab. */
function order(m: Measure): { brightness: number; motion: number } {
  const html = renderToStaticMarkup(<MeasureView m={m} />);
  const brightness = html.indexOf('id="measure-lc"');
  const motion = html.indexOf('id="measure-motion"');
  expect(brightness).toBeGreaterThan(-1);
  expect(motion).toBeGreaterThan(-1);
  return { brightness, motion };
}

// ---------------------------------------------------------------------------------------------
// (2) Measure tab starts with the brightness for the brightness examples and unconfirmed motions.
// ---------------------------------------------------------------------------------------------
describe("Measure tab order (B-18 (2))", () => {
  const motion = { pm_ra: 1, pm_dec: 1, err_ra: 0.1, err_dec: 0.1, n_epochs: 3 };
  it("brightnessFirst", () => {
    expect(brightnessFirst({ object: "rwaur", motion: null })).toBe(true);
    expect(brightnessFirst({ object: "rdra", motion: { ...motion, status: "ok" } })).toBe(true);
    expect(brightnessFirst({ object: "barnard", motion: { ...motion, status: "ok" } })).toBe(false);
    expect(brightnessFirst({ object: "barnard", motion })).toBe(false);
    expect(brightnessFirst({ object: undefined, motion: { ...motion, status: "unverified" } })).toBe(true);
    expect(brightnessFirst({ object: undefined, motion: null })).toBe(false);
  });

  const real = ["rwaur/D1", "rdra/D1", "barnard/D1", "epsindb/D2", "wise0855/D6"].every((p) =>
    has(...p.split("/"), "measure.json"),
  );
  it.skipIf(!real)("real files: RW Aurigae, R Draconis, WISE 0855 brightness first; Barnard, Epsilon Indi B motion first", () => {
    for (const [obj, band] of [["rwaur", "D1"], ["rdra", "D1"], ["wise0855", "D6"]]) {
      const o = order(read(obj, band, "measure.json"));
      expect(o.brightness, obj).toBeLessThan(o.motion);
    }
    for (const [obj, band] of [["barnard", "D1"], ["epsindb", "D2"]]) {
      const o = order(read(obj, band, "measure.json"));
      expect(o.motion, obj).toBeLessThan(o.brightness);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// (1) "visit" explained in the line under the Compare visits tab, once.
// ---------------------------------------------------------------------------------------------
describe("visit explained under the Compare visits tab (B-18 (1))", () => {
  it("tab line uses VISIT_TEXT; the image legend no longer repeats it", () => {
    const viewer = readFileSync(path.join(here, "Viewer.tsx"), "utf8");
    expect(viewer).toMatch(/compare: `Later visit minus earlier\.[^`]*\$\{VISIT_TEXT\}`/);
    const diff = readFileSync(path.join(here, "Difference.tsx"), "utf8");
    expect(diff).not.toContain("VISIT_TEXT");
    expect(VISIT_TEXT).toMatch(/months apart\.$/);
  });
});
