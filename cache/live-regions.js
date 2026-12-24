const fs = require("node:fs");
const path = require("node:path");

function prepareLiveRegions(source, manifest, write) {
  const scenes = {};
  const cache = new Map();

  function read(kind, id) {
    const file = path.join(source, kind, `${id}.json`);
    if (cache.has(file)) {
      return cache.get(file);
    }

    const asset = JSON.parse(fs.readFileSync(file, "utf8"));
    delete asset.raw;

    // Neighbouring regions share definitions and models, but never terrain chunks.
    if (kind !== "terrain" && kind !== "regions") {
      if (cache.size === 2048) {
        cache.delete(cache.keys().next().value);
      }
      cache.set(file, asset);
    }

    return asset;
  }

  for (const id of manifest.available.regions ?? []) {
    const region = read("regions", id);
    const terrain = {};
    const objects = {};
    const models = {};
    const underlays = {};
    const overlays = {};
    const materials = {};

    function addMaterial(texture) {
      const materialId = texture & 0xffff;
      if (materialId !== 65535) {
        materials[materialId] ??= read("materials", materialId);
      }
    }

    for (const chunkId of region.chunks) {
      const chunk = read("terrain", chunkId);
      terrain[chunkId] = chunk;
      for (const floor of chunk.underlays) {
        const floorId = (floor & 0x7fff) - 1;
        if (floorId >= 0) {
          underlays[floorId] ??= read("underlays", floorId);
        }
      }
      for (const floor of chunk.overlays) {
        const floorId = (floor & 0x7fff) - 1;
        if (floorId >= 0 && !overlays[floorId]) {
          const overlay = read("overlays", floorId);
          overlays[floorId] = overlay;
          addMaterial(overlay.texture);
        }
      }
    }

    // Follow every transform once, including cycles. Animation IDs refer to the shared archives.
    const objectIds = new Set(region.placements.map(([objectId]) => objectId));
    for (const objectId of objectIds) {
      const object = read("objects", objectId);
      objects[objectId] = object;
      for (const variant of object.configChangeDest ?? []) {
        if (variant >= 0 && variant !== 65535) {
          objectIds.add(variant);
        }
      }
      for (const texture of object.textureToReplace ?? []) {
        addMaterial(texture);
      }
      for (const modelId of object.objectModels ?? []) {
        if (modelId >= 0 && modelId !== 65535 && !models[modelId]) {
          const model = read("models", modelId);
          models[modelId] = model;
          for (const texture of model.faceTextures ?? []) {
            addMaterial(texture);
          }
        }
      }
    }

    scenes[id] = write("scenes", id, {
      format: "region-v1",
      region,
      terrain,
      objects,
      models,
      underlays,
      overlays,
      materials,
    });
  }

  return scenes;
}

module.exports = { prepareLiveRegions };
