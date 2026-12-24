const { execFileSync } = require("node:child_process");
const { hash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseArgs } = require("node:util");

const { values } = parseArgs({ options: { "dry-run": { type: "boolean" } } });
const dryRun = values["dry-run"];
const baseUrl = URL.parse(process.env.LIVE_ASSETS_URL);
if (!dryRun && (baseUrl?.protocol !== "https:" || baseUrl.href !== `${baseUrl.origin}/`)) {
  throw new Error("Set LIVE_ASSETS_URL to the HTTPS origin serving live assets.");
}

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "gim-hub-live-"));
try {
  const env = { ...process.env };
  delete env.CLOUDFLARE_API_TOKEN;
  execFileSync(process.execPath, ["update.js", "--live-assets", workspace], { cwd: __dirname, stdio: "inherit", env });
  fs.copyFileSync(path.join(__dirname, "cloudflare.config.ts"), path.join(workspace, "cloudflare.config.ts"));
  const directory = path.join(workspace, "live-packs");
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

  const file = path.join(__dirname, "../resources/assets/data/live-scenes.json");
  const manifestHash = hash("sha256", manifest);
  if (!dryRun && fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8")).hash === manifestHash) {
    console.log("Live asset manifest unchanged. Skipping publish.");
    return;
  }

  const headers = "/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=31536000, immutable\n";
  fs.writeFileSync(path.join(directory, "_headers"), headers);

  // Keep the deployed origin intact for existing clients. Each version serves its own complete collection.
  const output = path.join(workspace, "version.jsonl");
  execFileSync("cf", ["workers", "versions", "create", "./live-packs", ...(dryRun ? ["--dry-run"] : [])], {
    cwd: workspace,
    stdio: "inherit",
    env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: output },
  });

  if (!dryRun) {
    const version = JSON.parse(fs.readFileSync(output, "utf8").trim());
    if (!version.version_id || version.preview_url !== `https://${version.version_id.slice(0, 8)}-${baseUrl.host}`) {
      throw new Error("Cloudflare did not return a Version URL for the configured live assets Worker.");
    }

    const reference = { manifest: `${version.preview_url}/manifest.json`, hash: manifestHash };
    const temporary = `${file}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(reference));
      fs.renameSync(temporary, file);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
} finally {
  fs.rmSync(workspace, { recursive: true, force: true });
}
