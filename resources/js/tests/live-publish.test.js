import { afterEach, expect, it } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

const directories = [];

afterEach(function cleanup() {
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function collection() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "live-publish-"));
  directories.push(root);
  const cache = path.join(root, "cache");
  const packs = path.join(cache, "live-packs");
  const reference = path.join(root, "resources/assets/data/live-scenes.json");
  fs.mkdirSync(path.join(packs, "models"), { recursive: true });
  fs.mkdirSync(path.dirname(reference), { recursive: true });
  const previous = JSON.stringify({ manifest: "https://assets.example.com/manifest.json", hash: "previous" });
  fs.writeFileSync(reference, previous);
  fs.copyFileSync("cache/live-publish.js", path.join(cache, "live-publish.js"));
  const model = gzipSync('{"1":{"vertices":[1,2,3]}}');
  const file = `models/0.${hash("sha256", model).slice(0, 16)}.json.gz`;
  fs.writeFileSync(path.join(packs, file), model);
  const manifest = JSON.stringify({ files: { models: { 0: file } }, scenes: {}, textures: {} });
  fs.writeFileSync(path.join(packs, "manifest.json"), manifest);
  fs.writeFileSync(path.join(cache, "cloudflare.config.ts"), "module.exports = {};");
  fs.writeFileSync(
    path.join(cache, "update.js"),
    `
    const fs = require("node:fs");
    const path = require("node:path");
    fs.cpSync("live-packs", path.join(process.argv[3], "live-packs"), { recursive: true });
  `,
  );
  fs.writeFileSync(
    path.join(cache, "cf"),
    `#!/bin/sh
echo "$@" > "$PATH/deployed"
echo '{"version_id":"1234abcd-0000-0000-0000-000000000000","preview_url":"https://1234abcd-assets.example.com"}' > "$WRANGLER_OUTPUT_FILE_PATH"
exit "$STATUS"
`,
    { mode: 0o755 },
  );

  return {
    previous,
    reference,
    manifest,
    model: path.join(packs, file),
    deployed: path.join(cache, "deployed"),
    publish(status) {
      const result = spawnSync(process.execPath, ["live-publish.js"], {
        cwd: cache,
        env: { PATH: cache, TMPDIR: root, STATUS: String(status), LIVE_ASSETS_URL: "https://assets.example.com" },
      });
      expect(fs.readdirSync(root).sort()).toEqual(["cache", "resources"]);

      return result;
    },
  };
}

it("blocks an incomplete collection before it can replace the active assets", function incompleteCollection() {
  const { model, publish, reference, deployed, previous } = collection();
  fs.unlinkSync(model);

  expect(publish(0).status).not.toBe(0);

  expect(fs.existsSync(deployed)).toBe(false);
  expect(fs.readFileSync(reference, "utf8")).toBe(previous);
});

it("skips publishing and keeps the existing URL when the manifest is unchanged", function unchangedManifest() {
  const { publish, manifest, reference, deployed } = collection();
  const current = JSON.stringify({
    manifest: "https://assets.example.com/manifest.json",
    hash: hash("sha256", manifest),
  });
  fs.writeFileSync(reference, current);

  expect(publish(0).status).toBe(0);

  expect(fs.existsSync(deployed)).toBe(false);
  expect(fs.readFileSync(reference, "utf8")).toBe(current);
});

it("updates the manifest reference only after a successful deployment", function deploymentRetry() {
  const { publish, manifest, reference, deployed, previous } = collection();

  expect(publish(1).status).not.toBe(0);
  expect(fs.existsSync(deployed)).toBe(true);
  expect(fs.readFileSync(reference, "utf8")).toBe(previous);

  expect(publish(0).status).toBe(0);
  expect(fs.readFileSync(deployed, "utf8").trim()).toBe("workers versions create ./live-packs");
  expect(JSON.parse(fs.readFileSync(reference, "utf8"))).toEqual({
    manifest: "https://1234abcd-assets.example.com/manifest.json",
    hash: hash("sha256", manifest),
  });
});
