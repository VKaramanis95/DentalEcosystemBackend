import ts from "typescript";
import path from "node:path";
import fs from "node:fs";

const allowed = new Map([
  ["notifications", []], ["identity", ["notifications"]], ["profiles", ["identity"]],
  ["verification", ["identity", "notifications"]], ["practices", ["identity", "notifications"]],
  ["rent-a-chair", ["identity", "practices", "notifications"]],
  ["directory", ["identity", "practices", "profiles", "rent-a-chair"]],
  ["appointments", ["identity", "notifications", "practices", "rent-a-chair", "directory"]],
]);
const options = ts.parseJsonConfigFileContent(
  ts.readConfigFile("tsconfig.json", ts.sys.readFile).config, ts.sys, process.cwd(),
).options;
const graph = new Map();
const errors = new Set();
const relative = f => path.relative(process.cwd(), f).split(path.sep).join("/");
const domain = file => file.match(/^src\/modules\/([^/]+)\//)?.[1];
const roots = ["src", "pages", "scripts", "tests/integration", "prisma"];
const files = roots.flatMap(dir => fs.readdirSync(dir, { recursive: true })
  // readdirSync returns "\\" on Windows; the rules below expect "/" everywhere.
  .map(name => (dir + "/" + name).split(/[\\/]/).join("/"))
  .filter(name => /\.[cm]?[jt]sx?$/.test(name) && !name.startsWith("src/generated/")));
for (const file of [...files, "proxy.ts"]) {
  const edges = new Set();
  graph.set(file, edges);
  const from = domain(file);
  const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  function visit(node) {
    const spec = node.moduleSpecifier ??
      (ts.isCallExpression(node) && ["import", "require"].includes(node.expression.getText(source))
        ? node.arguments[0] : ts.isImportTypeNode(node) ? node.argument.literal :
        ts.isExternalModuleReference(node) ? node.expression : undefined);
    if (spec && ts.isStringLiteralLike(spec)) {
      const resolved = ts.resolveModuleName(spec.text, path.resolve(file), options, ts.sys).resolvedModule;
      if (resolved && !resolved.isExternalLibraryImport) {
        const target = relative(resolved.resolvedFileName);
        edges.add(target);
        const to = domain(target);
        const fail = why => errors.add(file + " -> " + target + " (" + why + ")");
        if (to && from !== to && target !== "src/modules/" + to + "/index.ts") fail("private import");
        if (to && from === to && target === "src/modules/" + to + "/index.ts") fail("self import");
        if (from && to && from !== to && !allowed.get(from)?.includes(to)) fail("forbidden direction");
        if (file.startsWith("src/platform/") && (to || target.startsWith("src/composition/"))) fail("platform dependency");
        if (from && target.startsWith("src/composition/")) fail("composition dependency");
        if (from && target.startsWith("src/generated/")) fail("use platform database");
        if (from && target === "src/platform/database/db.ts" && !file.includes("/repositories/") &&
            file !== "src/modules/identity/config/auth.ts") fail("direct database access");
      } else if (!resolved && /^(?:@\/|\.)/.test(spec.text)) errors.add(file + " unresolved " + spec.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
const visited = new Set();
const stack = [];
function walk(file) {
  if (stack.includes(file)) {
    errors.add("cycle " + [...stack.slice(stack.indexOf(file)), file].join(" -> "));
    return;
  }
  if (visited.has(file)) return;
  visited.add(file);
  stack.push(file);
  for (const target of graph.get(file) ?? []) walk(target);
  stack.pop();
}
for (const file of graph.keys()) walk(file);
if (errors.size) {
  console.error([...errors].join("\n"));
  process.exitCode = 1;
} else console.log("Architecture OK (" + graph.size + " files)");
