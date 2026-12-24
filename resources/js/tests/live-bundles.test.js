import { afterEach, expect, it } from "vite-plus/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const { prepareLiveBundles } = createRequire(import.meta.url)("../../../cache/live-bundles.js");
const directories = [];

afterEach(function cleanup() {
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function collection() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "live-bundles-"));
  directories.push(root);
  const source = path.join(root, "source");
  const destination = path.join(root, "bundles");
  fs.mkdirSync(path.join(source, "models"), { recursive: true });
  fs.writeFileSync(path.join(source, "models", "1.json"), '{"vertices":[-0.0,128,256]}');
  fs.writeFileSync(path.join(source, "models", "256.json"), '{"raw":"AQID"}');
  fs.mkdirSync(path.join(root, "live-textures"));
  fs.writeFileSync(path.join(root, "live-textures", "8.png"), Buffer.from([137, 80, 78, 71]));

  return {
    source,
    destination,
    manifest: {
      revision: 236,
      available: { models: [256, 1], textures: [8] },
      verified: { models: [1], textures: [8] },
      unsupported: { models: { 256: "Preserved source" } },
    },
  };
}

it("preserves supported and unsupported assets in reproducible bundles", function bundleAssets() {
  const { source, destination, manifest } = collection();
  prepareLiveBundles(source, destination, manifest);
  const index = JSON.parse(fs.readFileSync(path.join(destination, "manifest.json"), "utf8"));
  const first = fs.readFileSync(path.join(destination, index.files.models[0]));
  const second = fs.readFileSync(path.join(destination, index.files.models[1]));
  const model = JSON.parse(gunzipSync(first).toString())["1"];

  expect(Object.is(model.vertices[0], -0)).toBe(true);
  expect(model.vertices.slice(1)).toEqual([128, 256]);
  expect(JSON.parse(gunzipSync(second).toString())).toEqual({ 256: { raw: "AQID" } });
  expect(index).toMatchObject(manifest);
  expect(fs.readFileSync(path.join(destination, index.textures[8]))).toEqual(Buffer.from([137, 80, 78, 71]));
  fs.writeFileSync(path.join(destination, "obsolete.json.gz"), "old asset");

  prepareLiveBundles(source, destination, manifest);

  expect(fs.readFileSync(path.join(destination, index.files.models[0]))).toEqual(first);
  expect(fs.readFileSync(path.join(destination, index.files.models[1]))).toEqual(second);
  expect(fs.existsSync(path.join(destination, "obsolete.json.gz"))).toBe(false);
});

it("preserves the working collection when preparation fails", function preserveCollection() {
  const { source, destination, manifest } = collection();
  prepareLiveBundles(source, destination, manifest);
  const index = JSON.parse(fs.readFileSync(path.join(destination, "manifest.json"), "utf8"));
  const previous = fs.readFileSync(path.join(destination, index.files.models[1]));
  fs.writeFileSync(path.join(source, "models", "256.json"), "invalid JSON");

  expect(() => prepareLiveBundles(source, destination, manifest)).toThrow();

  expect(fs.readFileSync(path.join(destination, index.files.models[1]))).toEqual(previous);
  expect(fs.readdirSync(path.dirname(destination)).sort()).toEqual(["bundles", "live-textures", "source"]);
});
