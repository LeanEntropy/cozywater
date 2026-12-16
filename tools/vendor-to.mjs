import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.argv.length !== 3) throw Error("Usage: node tools/vendor-to.mjs <prototype>");
const host = realpathSync(process.argv[2]);
const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
read(join(host, "package.json"));
const vendor = join(host, "vendor");
mkdirSync(vendor, { recursive: true });

function npm(cwd, ...args) {
  const win = process.platform === "win32";
  // Only fixed arguments and a validated package filename go through cmd.
  const command = win ? "cmd.exe" : "npm";
  const argv = win ? ["/d", "/c", ["npm", ...args].join(" ")] : args;
  const run = spawnSync(command, argv, {
    cwd,
    stdio: "inherit",
    timeout: 240000,
  });
  if (run.status !== 0) throw run.error ?? Error("npm failed: " + args[0]);
}
npm(root, "run", "build");
const pkg = join(root, "packages/water");
const name = "cozywater-" + read(join(pkg, "package.json")).version + ".tgz";
if (!/^cozywater-[0-9a-zA-Z.+-]+\.tgz$/.test(name)) throw Error("Invalid version");
npm(pkg, "pack", "--silent");
copyFileSync(join(pkg, name), join(vendor, name));
const bytes = readFileSync(join(vendor, name));
const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
const spec = "file:vendor/" + name;
npm(host, "install", "--ignore-scripts", "--no-audit", "--no-fund", "--save-exact", spec);
const installed = read(join(host, "package-lock.json")).packages["node_modules/cozywater"];
if (installed.resolved !== spec || installed.integrity !== integrity)
  throw Error("Tarball integrity mismatch");
writeFileSync(
  join(vendor, "cozywater.sha256"),
  createHash("sha256").update(bytes).digest("hex") + "  " + name + "\n",
);
