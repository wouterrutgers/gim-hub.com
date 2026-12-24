import { loadManifest } from "./live-assets";
import { layerCount, takeTextures, textureLayer } from "./live-textures";
import { createLiveState, ResyncRequired } from "./live-state";

const expand = createLiveState();
const maxDecodedSize = 32 * 1024 * 1024;
const brightnessTable = new Uint8Array(256);
const linear = Float32Array.from({ length: 256 }, (_, value) => {
  const channel = value / 255;

  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
});

async function decode(buffer) {
  const stream = new Blob([new Uint8Array(buffer, 1)]).stream().pipeThrough(new DecompressionStream("gzip"));
  const parts = [];
  let size = 0;

  for await (const chunk of stream) {
    size += chunk.byteLength;

    if (size > maxDecodedSize) {
      throw new Error("Live frame exceeds size limit");
    }

    parts.push(chunk);
  }

  return JSON.parse(await new Blob(parts).text());
}

function check(condition) {
  if (!condition) {
    throw new Error("Invalid live frame");
  }
}

function numbers(value, length) {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
}

function surfaceFor(color) {
  const red = (color >> 16) & 255;
  const green = (color >> 8) & 255;
  const blue = color & 255;

  if (red > green * 1.24 && green > blue * 1.2) {
    return 2;
  }

  return red >= green && green >= blue && red < green * 1.24 ? 1 : 3;
}

function prepare(meshes, transfers, scenery = false) {
  let triangles = 0;
  let translucent = 0;

  for (const { v, f, layers = [] } of meshes) {
    check(v.length % 3 === 0 && numbers(v, v.length) && Array.isArray(f) && f.length % 4 === 0);
    triangles += f.length / 4;
    check(Array.isArray(layers) && layers.length % 3 === 0);

    for (let i = 0; i < layers.length; i += 3) {
      const face = layers[i];
      check(Number.isInteger(face) && face >= 0 && face < f.length / 4 && (i === 0 || face > layers[i - 3]));
      check(layers[i + 1] >= 0 && layers[i + 1] <= 255 && layers[i + 2] >= 0 && layers[i + 2] <= 255);

      if (layers[i + 1]) {
        translucent++;
      }
    }
  }

  check(triangles <= (scenery ? 262144 : 65536));
  const positions = new Float32Array(triangles * 9);
  const colors = new Float32Array(triangles * 9);
  const surfaces = new Uint8Array(triangles * 9);
  let mapping;
  const opaqueVertices = (triangles - translucent) * 3;
  let solidOffset = 0;
  let blendOffset = opaqueVertices * 3;

  for (const { v, f, layers = [] } of meshes) {
    let layer = 0;

    for (let i = 0; i < f.length; i += 4) {
      const layered = layers[layer] === i / 4;
      const transparency = layered ? layers[layer + 1] : 0;
      const bias = layered ? layers[layer + 2] : 0;

      if (layered) {
        layer += 3;
      }

      let offset = transparency ? blendOffset : solidOffset;
      const shades = f[i + 3];
      const flat = Number.isInteger(shades);
      const mapped = !flat && shades.length === 11;
      const textured = mapped || (!flat && shades.length === 4);
      check(flat || numbers(shades, mapped ? 11 : textured ? 4 : 3));
      const layerId = mapped ? textureLayer(shades[4]) : 0;
      const surface = textured && scenery ? surfaceFor(shades[3]) : 0;

      for (let j = 0; j < 3; j++) {
        const index = f[i + j] * 3;
        check(Number.isInteger(index) && index >= 0 && index + 2 < v.length);
        const color = flat ? shades : textured ? shades[3] : shades[j];
        const light = textured ? shades[j] / 127 : 1;

        if (layerId) {
          mapping ??= new Float32Array(positions.length);
          mapping[offset] = shades[5 + 2 * j];
          mapping[offset + 1] = shades[6 + 2 * j];
          mapping[offset + 2] = layerId;
        }

        surfaces[offset] = surface;
        surfaces[offset + 1] = transparency;
        surfaces[offset + 2] = bias;
        positions[offset] = v[index];
        colors[offset++] = layerId > 0 ? light : linear[Math.round(brightnessTable[(color >> 16) & 255] * light)];
        positions[offset] = v[index + 1];
        colors[offset++] = layerId > 0 ? light : linear[Math.round(brightnessTable[(color >> 8) & 255] * light)];
        positions[offset] = v[index + 2];
        colors[offset++] = layerId > 0 ? light : linear[Math.round(brightnessTable[color & 255] * light)];
      }

      if (transparency) {
        blendOffset = offset;
      } else {
        solidOffset = offset;
      }
    }
  }

  transfers.push(positions.buffer, colors.buffer, surfaces.buffer);

  if (mapping) {
    transfers.push(mapping.buffer);
  }

  return { positions, colors, surfaces, mapping, opaqueVertices };
}

function prepareActor({ id, x, y, z, yaw, hits, member, mesh }, transfers) {
  check(typeof id === "string" && numbers([x, y, z, yaw], 4));
  check(!hits || numbers(hits, hits.length));
  check(member == null || Number.isInteger(member));

  return { id, x, y, z, yaw, hits, member, mesh: mesh && prepare([mesh], transfers, id.startsWith("scenery:")) };
}

let timer;
let animation;
let received;

async function animate() {
  const actors = await expand.animate(performance.now() - received);

  if (!actors.length) {
    return;
  }

  const transfers = [];
  const frame = {
    animation: true,
    actors: actors.map((actor) => prepareActor(actor, transfers)),
    textures: await takeTextures(transfers),
  };
  self.postMessage(frame, transfers);
}

function schedule() {
  timer = setTimeout(() => {
    animation = animate()
      .then(schedule)
      .catch(() => self.postMessage(null));
  }, 50);
}

self.onmessage = async function readFrame({ data }) {
  try {
    await animation;
    clearTimeout(timer);
    received = performance.now();
    const raw = await decode(data);
    const snapshot = raw.reset || new Uint8Array(data)[0] === 1;

    if (snapshot) {
      await loadManifest();
    }

    if (raw.terrain?.length) {
      self.postMessage({ loadingTerrain: true });
    }

    const { camera, hud, actors, terrain, duration, brightness = 0.8 } = await expand(raw, snapshot);

    if (snapshot) {
      check(Number.isFinite(brightness) && brightness > 0);

      for (let i = 0; i < brightnessTable.length; i++) {
        brightnessTable[i] = Math.round(255 * (i / 255) ** brightness);
      }
    }

    check(numbers(camera, 8) && camera.slice(5).every((value) => value > 0));
    check(Array.isArray(actors) && actors.length <= 2048);

    if (hud) {
      check(numbers(hud.health, 2) && numbers(hud.prayer, 2) && numbers(hud.inventory, 56));
    }

    const transfers = [];
    const frame = {
      camera,
      duration,
      layerCount,
      brightness: snapshot ? brightness : undefined,
      reset: snapshot,
      terrain: terrain && prepare(terrain, transfers, true),
      hud,
      actors: actors.map((actor) => prepareActor(actor, transfers)),
    };
    frame.textures = await takeTextures(transfers);
    self.postMessage(frame, transfers);
    schedule();
  } catch (error) {
    self.postMessage(error instanceof ResyncRequired ? { resync: true } : null);
  }
};
