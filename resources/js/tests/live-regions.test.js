import { afterEach, expect, it } from "vite-plus/test";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const { prepareLiveRegions } = createRequire(import.meta.url)("../../../cache/live-regions.js");
const directories = [];

afterEach(function cleanup() {
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it("packs the terrain and all reachable object variants with their models and materials", function packRegion() {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), "live-regions-"));
  directories.push(source);
  const region = { regionId: 1, chunks: [64], placements: [[5, 0, 3, 7, 10, 2]] };
  const assets = {
    regions: { 1: region },
    terrain: { 64: { underlays: [0, 0x8001], overlays: [0x8000, 0x8003] } },
    underlays: { 0: { color: 123 } },
    overlays: { 2: { texture: 7 } },
    objects: {
      5: { configChangeDest: [6, -1], objectModels: [10], animationID: 8 },
      6: { configChangeDest: [5, 0, 65535], textureToReplace: [3] },
      0: { objectModels: [11, -1, 65535] },
    },
    models: {
      10: { faceTextures: [-1, 0], raw: "AQID" },
      11: { vertexGroups: [[1, 2]] },
      12: { faceTextures: [4] },
    },
    materials: { 0: { image: "0.png" }, 3: { image: "3.png" }, 7: { image: "7.png" } },
  };

  for (const [kind, entries] of Object.entries(assets)) {
    fs.mkdirSync(path.join(source, kind));

    for (const [id, value] of Object.entries(entries)) {
      fs.writeFileSync(path.join(source, kind, `${id}.json`), JSON.stringify(value));
    }
  }

  const scenes = {};
  const paths = prepareLiveRegions(source, { available: { regions: [1] } }, (kind, id, value) => {
    const file = `${kind}/${id}.json`;
    scenes[file] = value;

    return file;
  });

  expect(paths).toEqual({ 1: "scenes/1.json" });
  expect(scenes[paths[1]]).toEqual({
    format: "region-v1",
    region,
    terrain: assets.terrain,
    underlays: assets.underlays,
    overlays: assets.overlays,
    objects: assets.objects,
    models: { 10: { faceTextures: [-1, 0] }, 11: assets.models[11] },
    materials: assets.materials,
  });
});
