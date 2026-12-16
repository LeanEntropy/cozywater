import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const read = (file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const report = read("docs/demo-performance.md");
const start = "<!-- benchmark:start -->";
const end = "<!-- benchmark:end -->";
const readme = read("README.md");
const block = report.slice(report.indexOf("## NVIDIA")).trim().replace(/^##/gm, "###");
if (!block.startsWith("### NVIDIA"))
  throw Error("Missing benchmark heading in docs/demo-performance.md");
// The README carries a hand-written summary. Sync the full tables only if markers are present.
if (readme.includes(start) && readme.includes(end)) {
  const result =
    readme.slice(0, readme.indexOf(start)) +
    start +
    "\n" +
    block +
    "\n" +
    readme.slice(readme.indexOf(end));
  if (result !== readme) writeFileSync("README.md", result);
}

const pages = readdirSync("docs", { recursive: true })
  .filter((path) => path.endsWith(".md"))
  .map((path) => join("docs", path));
for (const page of ["README.md", ...pages]) {
  for (const [, href] of read(page).matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:https?:|#)/.test(href)) continue;
    const target = join(dirname(page), decodeURIComponent(href.split("#")[0]));
    if (!existsSync(target)) throw Error(`${page} links to missing file ${target}`);
  }
}
