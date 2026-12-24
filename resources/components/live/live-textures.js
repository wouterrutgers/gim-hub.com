import { textureUrl } from "./live-assets";

const files = import.meta.glob("../../assets/live-textures/*.png", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});
const supplied = new Map();

for (const [path, url] of Object.entries(files)) {
  const match = path.match(/\/(\d+)\.png$/);

  if (match) {
    supplied.set(Number(match[1]), url);
  }
}

const foliage = new Set([8, 29, 30, 33, 41, 58, 60, 89, 90, 123, 124, 127, 128]);
const tiled = new Set([60, 89, 128, 191, 193, 195, 197, 199, 201, 203, 205, 210, 212, 214]);
const size = 128;
const layers = new Map();
const pending = [];

export const layerCount = 256;

// Related foliage can reuse a leaf mask with the tint from the scene.
export function textureLayer(id) {
  const leaves = foliage.has(id) || (id >= 190 && id <= 205) || (id >= 209 && id <= 214);
  const own = textureUrl(id) ?? supplied.get(id);
  const key = own ? id : tiled.has(id) ? 60 : 8;
  const url = own ?? (leaves ? supplied.get(key) : undefined);

  if (!url) {
    return 0;
  }

  if (!layers.has(key)) {
    if (layers.size >= layerCount) {
      return 0;
    }

    const slot = layers.size;
    layers.set(key, slot + 1);
    pending.push({ slot, url, key });
  }

  return layers.get(key) * (own ? 1 : -1);
}

async function image(url) {
  const response = await fetch(url, { cache: "force-cache" });

  if (!response.ok) {
    throw new Error("Unable to load live texture " + url);
  }

  return createImageBitmap(await response.blob());
}

export function takeTextures(transfers) {
  return Promise.all(
    pending.splice(0).map(async ({ slot, url, key }) => {
      const bitmap = await image(url).catch((error) => {
        const local = supplied.get(key);

        if (!local || local === url) {
          throw error;
        }

        return image(local);
      });
      const context = new OffscreenCanvas(size, size).getContext("2d");
      context.drawImage(bitmap, 0, 0, size, size);
      bitmap.close();

      const { data } = context.getImageData(0, 0, size, size);
      transfers.push(data.buffer);

      return { slot, data };
    }),
  );
}
