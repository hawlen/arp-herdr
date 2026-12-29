// Loads the City 3D viewer's classic scripts (home/mods/story/viewer/*.js: no modules, they run from file://) into one
// vm context, as the page does, and hands back what they set on window.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

export const VIEWER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../home/mods/story/viewer");

export function loadViewer(...files) {
  const ctx = {};
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ["logic.js", ...files]) vm.runInContext(fs.readFileSync(path.join(VIEWER, f), "utf8"), ctx, { filename: f });
  return ctx;
}
export const b64 = (s) => new Uint8Array(Buffer.from(s, "base64"));
