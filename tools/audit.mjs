import { execFileSync } from "node:child_process";

// Check paths only. No reference footage, local configs or binary assets.
const paths = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean);
for (const path of paths) {
  if (/(^|\/)\.env|\.(key|pem|pfx|p12)$/i.test(path)) throw Error("Private file: " + path);
  if (/^(examples|docs)\/.+\.(png|webp|jpg|gif|webm|mp4)$/.test(path)) continue;
  if (
    !/\.(ts|mjs|js|json|md|html|css|ya?ml)$|^(LICENSE|NOTICE|\.gitignore|\.gitattributes)$/.test(
      path,
    )
  )
    throw Error("Check file type: " + path);
}
