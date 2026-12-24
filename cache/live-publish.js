const { execFileSync } = require("node:child_process");
const { hash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { parseArgs } = require("node:util");

const { values } = parseArgs({ options: { "dry-run": { type: "boolean" } } });
const baseUrl = URL.parse(process.env.LIVE_ASSETS_URL);
if (baseUrl?.protocol !== "https:" || baseUrl.href !== `${baseUrl.origin}/`) {
  throw new Error("Set LIVE_ASSETS_URL to the HTTPS origin serving live assets.");
}

const directory = path.join(__dirname, "live-packs");
const manifest = fs.readFileSync(path.join(directory, "manifest.json"));
const { files, scenes, textures } = JSON.parse(manifest);
const groups = { ...files, scenes, textures };
const expected = new Set(Object.values(groups).flatMap(Object.values));

// Reserve a file each for the manifest and the header rules.
if (!expected.size || expected.size + 2 > 20_000) {
  throw new Error(`Invalid file count for Workers Free: ${expected.size + 2}.`);
}

for (const entry of fs.readdirSync(directory, { recursive: true, withFileTypes: true })) {
  if (entry.isDirectory()) {
    continue;
  }

  const file = path.join(entry.parentPath, entry.name);
  const name = path.relative(directory, file);
  if (!entry.isFile() || fs.statSync(file).size > 25 * 1024 * 1024) {
    throw new Error(`Invalid static asset or file larger than 25 MiB: ${name}`);
  }

  if (name === "manifest.json" || name === "_headers") {
    continue;
  }

  if (!expected.delete(name) || hash("sha256", fs.readFileSync(file)).slice(0, 16) !== entry.name.split(".")[1]) {
    throw new Error(`Unexpected or damaged live asset: ${name}`);
  }
}

if (expected.size) {
  throw new Error(`Missing live asset: ${expected.values().next().value}`);
}

const headers = [
  "/*\n  Access-Control-Allow-Origin: *",
  "/manifest.json\n  Cache-Control: no-cache",
  ...Object.keys(groups).map((kind) => `/${kind}/*\n  Cache-Control: public, max-age=31536000, immutable`),
];
fs.writeFileSync(path.join(directory, "_headers"), `${headers.join("\n")}\n`);

const dryRun = values["dry-run"];
execFileSync("cf", ["deploy", "./live-packs", ...(dryRun ? ["--dry-run"] : [])], { cwd: __dirname, stdio: "inherit" });

if (!dryRun) {
  const reference = { manifest: `${baseUrl.origin}/manifest.json`, hash: hash("sha256", manifest) };
  const file = path.join(__dirname, "../resources/assets/data/live-scenes.json");
  const temporary = `${file}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(reference));
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
