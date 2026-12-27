import assert from "node:assert/strict";
import { createWriteStream, mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

const TURN_PAIRS = 50;
const TURN_CAPTURES = 2;

/** Vite plugin: the page PUTs files here, and they land in the --out directory only. */
export function saver(out) {
  return {
    name: "save-seam-fields",
    configurePreviewServer(server) {
      server.middlewares.use("/save", async (req, res) => {
        const file = resolve(out, `.${decodeURIComponent(req.url)}`);
        if (req.method !== "PUT" || relative(out, file).startsWith("..")) {
          res.writeHead(400).end();
          return;
        }
        mkdirSync(dirname(file), { recursive: true });
        await pipeline(req, createWriteStream(file));
        res.writeHead(204).end();
      });
    },
  };
}

/** Measure wake seams in the real renderers. The harness must prove itself: straight wakes stay
 * clean and a torn one is caught. Seams in turns are reported against the gate, not asserted. */
export async function measureSeams(page, { backends, out, gpu }) {
  const reports = [];
  for (const backend of backends) {
    const started = Date.now();
    const report = await page.evaluate(
      ([backend, folder]) => window.seams(backend, folder),
      [backend, out ? `fields-${backend}` : null],
    );
    report.gate = gate(report);
    reports.push(report);
    console.log(`\nWake seams, ${backend}, ${report.adapter}, ${Date.now() - started} ms`);
    console.log("Harness", JSON.stringify(report.checks));
    console.table(report.scenes.filter((s) => s.kind !== "random").map(row));
    console.log("Random paths", randomSummary(report));
    console.log("Gate", report.gate);
    if (out) writeFileSync(resolve(out, `seams-${backend}.json`), JSON.stringify(report, null, 1));
    if (gpu) assert.match(report.adapter, new RegExp(gpu, "i"));
    const { threshold, injected } = report.checks;
    assert.equal(threshold.over, threshold.rows, "Missed a step over the limit");
    assert.equal(threshold.under, 0, "Counted a step under the limit");
    assert.equal(injected.before, 0, "Expected a clean straight wake");
    assert(injected.after >= TURN_PAIRS && injected.stray === 0, "Missed the injected tear");
    assert(report.gate.straightClean, "Straight wakes must be free of tears");
    for (const { name, captures } of report.scenes)
      assert(
        captures.every((c) => c.finite),
        `Invalid number in ${name}`,
      );
  }
  return reports;
}

function gate({ scenes }) {
  const torn = scenes.filter(
    (s) =>
      s.kind === "turn" && s.captures.filter((c) => c.pairs >= TURN_PAIRS).length >= TURN_CAPTURES,
  );
  const straight = scenes.filter((s) => s.kind === "control");
  return {
    turnsTorn: torn.map((s) => s.name),
    straightClean:
      straight.length > 0 && straight.every((s) => s.captures.every((c) => c.pairs === 0)),
  };
}

const max = (captures, key) => Math.max(...captures.map((c) => c[key] ?? 0));
function row({ name, change, captures }) {
  return {
    name,
    tears: captures.map((c) => c.pairs).join(" "),
    slope: +max(captures, "maxSlope").toFixed(3),
    foam: +max(captures, "maxFoam").toFixed(3),
    zoomed: +max(captures, "zoomed").toFixed(4),
    peak: +max(captures, "peakSlope").toFixed(3),
    "per frame": +change.toFixed(3),
    trail: captures.map((c) => c.trail).join(" "),
  };
}
function randomSummary({ scenes }) {
  const paths = scenes.filter((s) => s.kind === "random");
  const worst = paths.map((s) => max(s.captures, "pairs"));
  return {
    paths: paths.length,
    torn: worst.filter(Boolean).length,
    tornOverGate: worst.filter((n) => n >= TURN_PAIRS).length,
    worst: Math.max(...worst),
    slope: +Math.max(...paths.map((s) => max(s.captures, "maxSlope"))).toFixed(3),
  };
}
