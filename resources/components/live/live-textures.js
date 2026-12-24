import { textureUrl } from "./live-assets";

const size = 128;
const layers = new Map();
const pending = [];

export const layerCount = 256;

export function textureLayer(id) {
  const url = textureUrl(id);

  if (!url) {
    return 0;
  }

  if (!layers.has(id)) {
    if (layers.size >= layerCount) {
      return 0;
    }

    const slot = layers.size;
    layers.set(id, slot + 1);
    pending.push({ slot, url });
  }

  return layers.get(id);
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
    pending.splice(0).map(async ({ slot, url }) => {
      const bitmap = await image(url);
      const context = new OffscreenCanvas(size, size).getContext("2d");
      context.drawImage(bitmap, 0, 0, size, size);
      bitmap.close();

      const { data } = context.getImageData(0, 0, size, size);
      transfers.push(data.buffer);

      return { slot, data };
    }),
  );
}
