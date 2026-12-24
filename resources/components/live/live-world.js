import { combine } from "./live-appearance";
import { loadAsset, loadRegion } from "./live-assets";
import { heightAt, nativeGround } from "./live-ground";
import { nativeModel } from "./live-model";

async function assets(kind, ids) {
  return Object.fromEntries(await Promise.all(Array.from(ids, async (id) => [id, await loadAsset(kind, id)])));
}

async function regionScene(regionId) {
  const scene = await loadRegion(regionId).catch((error) => {
    console.warn("Unable to load live region package", regionId, error);

    return null;
  });

  if (scene) {
    return scene;
  }

  // The terrain archive can exist even when the location archive is unavailable.
  const chunks = Array.from({ length: 64 }, (_, i) => regionId * 64 + i);
  const terrain = await assets("terrain", chunks);

  if (chunks.some((id) => !terrain[id])) {
    return null;
  }

  const floors = (kind) => {
    const ids = new Set(chunks.flatMap((id) => terrain[id][kind].map((value) => (value & 0x7fff) - 1)));
    ids.delete(-1);

    return assets(kind, ids);
  };
  const [underlays, overlays] = await Promise.all([floors("underlays"), floors("overlays")]);
  const textures = new Set(
    Object.values(overlays)
      .map((overlay) => overlay?.texture)
      .filter((id) => id >= 0),
  );
  const materials = await assets("materials", textures);

  return { region: { regionId, chunks }, terrain, underlays, overlays, materials, objects: {}, models: {} };
}

function place(local, { x, y, z, yaw }) {
  const angle = (yaw * Math.PI) / 1024;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const v = new Array(local.v.length);

  for (let i = 0; i < v.length; i += 3) {
    const east = local.v[i];
    const north = local.v[i + 1];
    v[i] = x + Math.round(east * cos + north * sin);
    v[i + 1] = y + Math.round(north * cos - east * sin);
    v[i + 2] = z + local.v[i + 2];
  }

  return { ...local, v };
}

async function objectDefinition(scene, id) {
  const read = (key) => scene?.objects[key] ?? loadAsset("objects", key);
  const definition = await read(id);

  if (definition?.objectModels || !definition?.configChangeDest) {
    return definition;
  }

  // Some POH objects have a variant per destination but share one appearance.
  // Never pick a destination when the variants would draw different objects.
  const ids = new Set(definition.configChangeDest.filter((key) => key >= 0 && key !== 65535));
  const [first, ...others] = await Promise.all(Array.from(ids, read));

  if (!first?.objectModels) {
    return null;
  }

  const appearance = ({ id: _id, raw: _raw, ...fields }) => JSON.stringify(fields);
  const expected = appearance(first);

  return others.every((variant) => variant && appearance(variant) === expected) ? first : null;
}

async function objectMesh(scene, { id, type, part, rotation }) {
  const definition = await objectDefinition(scene, id);

  if (!definition?.objectModels) {
    return null;
  }

  if (type === 2) {
    rotation = part ? (rotation + 1) & 3 : rotation + 4;
  } else if (type >= 4 && type <= 8) {
    if (type === 7 || part) {
      rotation = (rotation + 2) & 3;
    }

    if (type >= 6) {
      rotation += 4;
    }

    type = 4;
  } else if (type === 11) {
    // The streamer supplies the diagonal turn as model orientation.
    type = 10;
  }

  const index = definition.objectTypes?.indexOf(type);
  const ids = index === undefined ? definition.objectModels : [definition.objectModels[index]];
  const models = await Promise.all(ids.map((model) => scene?.models[model] ?? loadAsset("models", model)));

  if (!models.length || models.includes(null)) {
    return null;
  }

  const materials = scene?.materials ?? {};

  if (!scene?.objects[id]) {
    const textures = new Set(
      models.flatMap((model) => model.faceTextures ?? []).concat(definition.textureToReplace ?? []),
    );
    const missing = [...textures].filter((texture) => texture >= 0 && !materials[texture]);
    Object.assign(materials, await assets("materials", missing));
  }

  const mesh = combine(models.map((model) => nativeModel(model, definition, rotation, type, materials)));

  return { ...mesh, contouredGround: definition.contouredGround };
}

function terrainHeight(scene, source, getRegion) {
  const east = ((source.id >> 3) & 7) * 8;
  const north = (source.id & 7) * 8;
  const level = (source.id >> 6) & 3;
  const angle = (source.yaw * Math.PI) / 1024;
  const sin = Math.round(Math.sin(angle));
  const cos = Math.round(Math.cos(angle));

  return (x, y) => {
    const dx = (x - source.x) / 128;
    const dy = (y - source.y) / 128;
    const a = east + dx * cos - dy * sin;
    const b = north + dx * sin + dy * cos;

    return heightAt(scene, level, a, b, getRegion);
  };
}

function scenery(model, placement) {
  const mesh = place(model, placement);
  const { contouredGround } = model;
  const { x, y, height } = placement;

  if (contouredGround >= 0 && height) {
    const base = Math.floor(height(x, y));
    let size = 1;

    for (let i = 2; i < model.v.length; i += 3) {
      size = Math.max(size, -model.v[i]);
    }

    for (let i = 0; i < mesh.v.length; i += 3) {
      const weight = contouredGround === 0 ? 1 : 1 + (model.v[i + 2] * 65536) / (size * contouredGround);

      if (weight > 0) {
        mesh.v[i + 2] += Math.trunc((height(mesh.v[i], mesh.v[i + 1]) - base) * weight);
      }
    }
  }

  return mesh;
}

function view([x, y, z, yaw, pitch, scale, width, height]) {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const p = Math.sin(pitch);
  const q = Math.cos(pitch);

  return (object) => {
    const east = object.x - x;
    const north = object.y - y;
    const down = object.z - z;
    const forward = north * c - east * s;
    const depth = forward * q + down * p;
    // Keep a two tile margin for large models whose centres are just outside the viewport.
    const visible =
      depth > 0 &&
      Math.abs(east * c + north * s) <= (depth * width) / (2 * scale) + 256 &&
      Math.abs(forward * p - down * q) <= (depth * height) / (2 * scale) + 256;

    return { visible, distance: east * east + north * north + down * down, object };
  };
}

function cameraChanged(camera, previous) {
  return (
    Math.cos(camera[3] - previous[3]) < Math.cos(Math.PI / 8) ||
    Math.abs(camera[4] - previous[4]) > Math.PI / 16 ||
    Math.hypot(camera[0] - previous[0], camera[1] - previous[1], camera[2] - previous[2]) >= 512 ||
    camera.slice(5).some((value, i) => value !== previous[5 + i])
  );
}

export function createWorld() {
  const regions = new Map();
  const chunks = new Map();
  const models = new Map();
  let limited = false;
  let lastCamera;

  async function object(source) {
    const key = [source.id, source.type, source.rotation, source.part].join();

    if (!models.has(key)) {
      if (models.size >= 1024) {
        models.delete(models.keys().next().value);
      }

      async function load() {
        return objectMesh(await regions.get(source.region)?.loading, source);
      }

      models.set(
        key,
        load().catch((error) => {
          models.delete(key);
          console.warn("Unable to load live object", source.id, error);

          return null;
        }),
      );
    }

    return models.get(key);
  }

  async function select(entries, snapshot) {
    // At most four levels of 13 by 13 local chunks can be removed or replaced at once.
    if (!Array.isArray(entries) || entries.length > 2 * 676) {
      throw new Error("Invalid live terrain delta");
    }

    if (snapshot) {
      chunks.clear();
    }

    for (const entry of entries) {
      if (Number.isSafeInteger(entry) && entry < 0) {
        chunks.delete(-entry);

        continue;
      }

      const { id, source } = entry;

      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        source?.kind !== "terrain" ||
        !Number.isInteger(source.id) ||
        source.id < 0 ||
        source.id >= 2 ** 24 ||
        ![source.x, source.y, source.z, source.yaw, source.height ?? 0].every(Number.isFinite) ||
        !Number.isSafeInteger(source.floor ?? 0) ||
        (source.objects && (!Array.isArray(source.objects) || source.objects.length > 3200))
      ) {
        throw new Error("Invalid live terrain");
      }

      // Scenery deltas reuse the floor until the template changes or leaves view.
      const previous = chunks.get(id)?.source;
      const paint =
        source.paint ?? (previous?.id === source.id && previous.yaw === source.yaw ? previous.paint : undefined);
      chunks.set(id, { source: { ...source, paint } });
    }

    const active = new Set();
    let count = 0;

    for (const { source } of chunks.values()) {
      active.add(source.id >> 8);
      count += source.objects?.length ?? 0;
    }

    if (chunks.size > 676 || count > 65536) {
      throw new Error("Too much live terrain");
    }

    const loading = [];

    for (const id of regions.keys()) {
      if (!active.has(id)) {
        regions.delete(id);
      }
    }

    for (const id of active) {
      if (regions.has(id) || regions.size >= 16) {
        continue;
      }

      const region = {};
      regions.set(id, region);
      region.loading = regionScene(id).catch((error) => {
        console.warn("Unable to load live region", id, error);

        return null;
      });
      loading.push(
        region.loading.then((scene) => {
          region.scene = scene;
        }),
      );
    }

    await Promise.all(loading);
    await Promise.all(
      entries.map(async ({ source }) => {
        if (!source?.floor) {
          return;
        }

        const scene = regions.get(source.id >> 8)?.scene;

        if (!scene) {
          return;
        }

        // Positive IDs are overlays and negative IDs are underlays. Room themes
        // can reference a material that did not occur in the template region.
        const kind = source.floor > 0 ? "overlays" : "underlays";
        const id = Math.abs(source.floor) - 1;
        const floor = (scene[kind][id] ??= await loadAsset(kind, id));

        if (floor?.texture >= 0) {
          scene.materials[floor.texture] ??= await loadAsset("materials", floor.texture);
        }
      }),
    );
  }

  function build(chunk) {
    const { source } = chunk;
    const region = source.id >> 8;
    const getRegion = (id) => regions.get(id)?.scene;
    const scene = getRegion(region);

    if (scene || (source.paint && source.height !== undefined)) {
      const level = (source.id >> 6) & 3;
      const x = (source.id >> 3) & 7;
      const y = source.id & 7;
      const floor = nativeGround(scene, level, x, y, getRegion, source);
      const z =
        source.height === undefined
          ? source.z
          : source.height - (scene ? heightAt(scene, level, x * 8 + 4, y * 8 + 4, getRegion) : 0);
      chunk.floor = place(floor, { ...source, z });
    }

    // Only the stream knows which objects are still present after spawns, transformations and removals.
    const height = scene && terrainHeight(scene, source, getRegion);
    chunk.objects = (source.objects ?? []).map((tuple) => {
      if (!Array.isArray(tuple) || tuple.length !== 8 || !tuple.every(Number.isSafeInteger)) {
        throw new Error("Invalid live object");
      }

      const [id, x, y, z, yaw, part, type, rotation] = tuple;

      return { id, x, y, z, yaw, part, type, rotation, region, height };
    });
  }

  async function update(entries, snapshot, camera) {
    if (!snapshot && !entries.length && (!limited || !cameraChanged(camera, lastCamera))) {
      return;
    }

    await select(entries, snapshot);
    const meshes = [];
    const placements = [];
    const rank = view(camera);
    let remaining = 262144;
    limited = false;
    lastCamera = camera;

    for (const chunk of chunks.values()) {
      if (!chunk.objects || (!chunk.floor && regions.get(chunk.source.id >> 8)?.scene)) {
        build(chunk);
      }

      if (chunk.floor?.f.length && chunk.floor.f.length <= remaining * 4) {
        meshes.push(chunk.floor);
        remaining -= chunk.floor.f.length / 4;
      }

      placements.push(...chunk.objects.map(rank));
    }

    placements.sort((a, b) => b.visible - a.visible || a.distance - b.distance);

    // Load shared model archives in small batches and stop before allocating distant geometry.
    for (let i = 0; i < placements.length; i += 32) {
      const batch = placements.slice(i, i + 32).map((entry) => entry.object);
      const local = await Promise.all(batch.map((placement) => placement.mesh ?? object(placement)));

      for (const [j, placement] of batch.entries()) {
        const mesh = local[j];

        if (!mesh?.f.length) {
          continue;
        }

        if (mesh.f.length > remaining * 4) {
          limited = true;

          return meshes;
        }

        placement.mesh ??= scenery(mesh, placement);
        meshes.push(placement.mesh);
        remaining -= mesh.f.length / 4;
      }
    }

    return meshes;
  }

  return {
    update,
    object,
    get limited() {
      return limited;
    },
  };
}
