import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REL = "tools/story-art/kit/cottage/kit.json";
// tests/story/fixtures lives at <root>/tests/story/fixtures, or at <root>/.stage/tree/tests/story/fixtures
const CANDIDATES = [path.resolve(HERE, "../../..", REL), path.resolve(HERE, "../../../../..", REL)];

export function loadKit() {
  for (const p of CANDIDATES) if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  throw new Error("kit.json not found in " + CANDIDATES.join(", "));
}

export const EXAMPLE = `[ ] store    | data   | 200 | home/mods/story/store.js
[~] house    | core   | 450 | home/mods/story/house.js, home/mods/story/slots.js
[ ] director | core   | 300 | home/mods/story/director.js
[ ] view     | ui     | 500 | home/mods/story/main.js
[ ] hook     | api    | 150 | home/mods/story/bin/story-hook.mjs
[ ] kit      | config | 600 | tools/story-art/
[ ] tests    | test   | 700 | tests/story/
[ ] guide    | docs   |  80 | docs/story/
`;

export const GARBAGE = Array.from({ length: 5000 }, (_, i) => String.fromCharCode(32 + ((i * 7919) % 95))).join("");
