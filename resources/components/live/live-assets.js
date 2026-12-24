import reference from "../../assets/data/live-scenes.json";

let manifest;
let textures;
const archives = new Map();
const pending = new Map();
const modelArchives = new Map();

async function readManifest() {
  const digest = btoa(String.fromCharCode(...reference.hash.match(/../g).map((pair) => parseInt(pair, 16))));
  const response = await fetch(reference.manifest, { integrity: "sha256-" + digest });

  if (!response.ok) {
    throw new Error("Unable to load the live scene manifest");
  }

  // The full inventory is several megabytes. Retain only the lookup tables.
  const { scenes, files, textures: images, bundleSize } = await response.json();
  textures = images;

  return { scenes, files, bundleSize };
}

export function loadManifest() {
  return (manifest ??= readManifest().catch((error) => {
    manifest = undefined;

    throw error;
  }));
}

export function textureUrl(id) {
  return textures?.[id] && new URL(textures[id], reference.manifest).href;
}

async function unpack(path) {
  const response = await fetch(new URL(path, reference.manifest), { cache: "force-cache" });

  if (!response.ok) {
    throw new Error("Unable to load live asset " + path);
  }

  return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json();
}

export async function loadRegion(id) {
  const path = (await loadManifest()).scenes[id];

  return path ? unpack(path) : null;
}

export async function loadAsset(kind, id) {
  if (!Number.isSafeInteger(id) || id < 0) {
    return null;
  }

  const { files, bundleSize } = await loadManifest();
  const path = files[kind]?.[Math.floor(id / bundleSize)];

  if (!path) {
    return null;
  }

  // Large model bundles must not evict the small, frequently reused animation tables.
  const cache = kind === "models" ? modelArchives : archives;

  if (cache.has(path)) {
    const group = cache.get(path);
    cache.delete(path);
    cache.set(path, group);

    return group[id] ?? null;
  }

  if (!pending.has(path)) {
    pending.set(
      path,
      unpack(path)
        .then((group) => {
          if (cache.size >= (kind === "models" ? 2 : 32)) {
            cache.delete(cache.keys().next().value);
          }

          cache.set(path, group);

          return group;
        })
        .finally(() => pending.delete(path)),
    );
  }

  return (await pending.get(path))[id] ?? null;
}
