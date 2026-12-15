import fs from "node:fs";

const required = ["public/data/manifest.json", "public/emojis/manifest.json", "public/emojis/entities/manifest.json"];
const missing = required.filter(file => !fs.existsSync(file));

if (missing.length > 0) {
  throw new Error(
    `Missing generated assets: ${missing.join(", ")}. Run "bun run data build" and "bun run emojis" first.`,
  );
}

console.log("Data and emoji manifests found.");
