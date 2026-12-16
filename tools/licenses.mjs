import { readFileSync, writeFileSync } from "node:fs";

// The original license may have been checked out with Windows line endings.
for (const name of ["LICENSE", "NOTICE"]) {
  const text = readFileSync("../../" + name, "utf8");
  writeFileSync(name, text.replaceAll("\r\n", "\n"));
}
