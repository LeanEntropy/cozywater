// Enforce the package boundary before vendoring. Inspect imports, re-exports,
// type imports and lazy dependencies, including paths via symlinks.
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import ts from "typescript";

const root = realpathSync("packages/water/src");
function inside(file) {
  const path = relative(root, realpathSync(file));
  return !path.startsWith("..") && !isAbsolute(path);
}

for (const name of readdirSync(root, { recursive: true })) {
  if (!/\.[cm]?[jt]sx?$/.test(name)) continue;
  const file = join(root, name);
  if (!inside(file)) throw Error(name);
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
  function check(node) {
    if (node && ts.isStringLiteralLike(node)) {
      if (["three","three/webgpu","three/tsl"].includes(node.text)) return;
      if (/^\.{1,2}\//.test(node.text.split("?")[0])) {
        const path = resolve(dirname(file), node.text.split("?")[0]);
        const target = ts.resolveModuleName(
          path,
          file,
          { moduleResolution: ts.ModuleResolutionKind.Bundler },
          ts.sys,
        ).resolvedModule;
        if (target && !target.isExternalLibraryImport && inside(target.resolvedFileName)) return;
      }
    }
    throw Error(
      name +
        " imports outside the water engine or uses a computed dependency: " +
        node?.getText(source),
    );
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier))
      check(node.moduleSpecifier);
    if (ts.isImportTypeNode(node)) check(node.argument.literal);
    if (ts.isExternalModuleReference(node)) check(node.expression);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.text === "require")
    )
      check(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  visit(source);
}
console.log("Water dependencies stay inside the engine or import three");
