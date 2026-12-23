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

export const layerCount = Math.max(1, Math.min(256, supplied.size));

// Related foliage can reuse a leaf mask with the tint from the scene.
export function textureLayer(id) {
  const leaves = foliage.has(id) || (id >= 190 && id <= 205) || (id >= 209 && id <= 214);
  const own = supplied.get(id);
  const url = own ?? (leaves ? supplied.get(tiled.has(id) ? 60 : 8) : undefined);

  if (!url) {
    return 0;
  }

  if (!layers.has(url)) {
    if (layers.size >= layerCount) {
      return 0;
    }

    const slot = layers.size;
    layers.set(url, slot + 1);
    pending.push({ slot, url });
  }

  return layers.get(url) * (own ? 1 : -1);
}

export function takeTextures(transfers) {
  return Promise.all(
    pending.splice(0).map(async ({ slot, url }) => {
      const response = await fetch(url);
      const bitmap = await createImageBitmap(await response.blob());
      const context = new OffscreenCanvas(size, size).getContext("2d");
      context.drawImage(bitmap, 0, 0, size, size);
      bitmap.close();

      const { data } = context.getImageData(0, 0, size, size);
      transfers.push(data.buffer);

      return { slot, data };
    }),
  );
}
