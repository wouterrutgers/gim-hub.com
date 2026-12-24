import { rgb } from "./live-model";

// Tile points in quarter tiles. The last two columns select corners for height and colour interpolation.
const points = [
  [0, 0, 0, 0],
  [4, 0, 1, 1],
  [4, 4, 2, 2],
  [0, 4, 3, 3],
  [2, 0, 0, 1],
  [2, 4, 2, 3],
  [0, 2, 3, 0],
  [2, 3, 2, 3],
  [1, 2, 3, 0],
  [1, 1, 0, 0],
  [3, 1, 1, 1],
];

// Each overlay path splits a square into underlay and overlay triangles. Extra points follow the four corners.
const square = [2, 3, 1, 0, 1, 3];
const paths = [
  [[], [], square],
  [[], [1, 2, 3], [0, 1, 3]],
  [[5], [0, 1, 2, 0, 2, 4], [0, 4, 3]],
  [[5], [0, 1, 4, 0, 4, 3], [1, 2, 4]],
  [[5], [0, 4, 3], [0, 1, 2, 0, 2, 4]],
  [[5], [1, 2, 4], [0, 1, 4, 0, 4, 3]],
  [
    [4, 5],
    [4, 1, 2, 4, 2, 5],
    [0, 4, 5, 0, 5, 3],
  ],
  [
    [4, 6],
    [4, 1, 2, 4, 2, 3, 4, 3, 5],
    [0, 4, 5],
  ],
  [
    [4, 6],
    [0, 4, 5],
    [4, 1, 2, 4, 2, 3, 4, 3, 5],
  ],
  [
    [7, 8],
    [0, 1, 5, 1, 4, 5, 1, 2, 4],
    [0, 5, 3, 5, 4, 3, 4, 2, 3],
  ],
  [
    [7, 8],
    [0, 5, 3, 5, 4, 3, 4, 2, 3],
    [0, 1, 5, 1, 4, 5, 1, 2, 4],
  ],
  [
    [9, 10],
    [0, 4, 3, 4, 5, 3, 5, 2, 3, 1, 2, 5],
    [0, 5, 4, 0, 1, 5],
  ],
];
const plain = [[], square, []];

function chunkAt(region, x, y) {
  return region.terrain[region.region.chunks[x * 8 + y]];
}

function neighbour(region, x, y, getRegion) {
  return getRegion(region.region.regionId + (x >> 6) * 256 + (y >> 6));
}

function corner(region, plane, x, y, getRegion) {
  if (x < 0 || y < 0 || x > 64 || y > 64) {
    const adjacent = neighbour(region, x, y, getRegion);

    if (adjacent) {
      return corner(adjacent, plane, x & 63, y & 63, getRegion);
    }

    x = Math.max(0, Math.min(64, x));
    y = Math.max(0, Math.min(64, y));
  }

  // The ninth row and column already include the neighbouring region's edge, where available.
  const cx = Math.min(7, x >> 3);
  const cy = Math.min(7, y >> 3);
  const heights = chunkAt(region, cx, cy).heights;
  const offset = plane * 81;

  return (
    heights[offset + (x - cx * 8) * 9 + y - cy * 8] ??
    heights[offset + Math.min(x - cx * 8, 7) * 9 + Math.min(y - cy * 8, 7)]
  );
}

export function heightAt(region, plane, x, y, getRegion) {
  const west = Math.floor(x);
  const south = Math.floor(y);
  const dx = x - west;
  const dy = y - south;
  const row = (tileY) => {
    const first = corner(region, plane, west, tileY, getRegion);

    return dx ? first + dx * (corner(region, plane, west + 1, tileY, getRegion) - first) : first;
  };
  const lower = row(south);

  return dy ? lower + dy * (row(south + 1) - lower) : lower;
}

function pack(hue, saturation, lightness) {
  for (const threshold of [179, 192, 217, 243]) {
    if (lightness > threshold) {
      saturation >>= 1;
    }
  }

  return ((Math.trunc(hue / 4) & 63) << 10) | ((saturation >> 5) << 7) | (lightness >> 1);
}

function underlayAt(region, plane, x, y, getRegion) {
  if (x < 0 || y < 0 || x >= 64 || y >= 64) {
    region = neighbour(region, x, y, getRegion);

    if (!region) {
      return;
    }

    x &= 63;
    y &= 63;
  }

  const chunk = chunkAt(region, x >> 3, y >> 3);
  const id = chunk.underlays[plane * 64 + (x & 7) * 8 + (y & 7)] & 0x7fff;

  return region.underlays[id - 1];
}

function blendUnderlays(floors, x, y) {
  let hue = 0;
  let weight = 0;
  let saturation = 0;
  let lightness = 0;
  let count = 0;

  for (let i = x; i < x + 10; i++) {
    for (let j = y; j < y + 10; j++) {
      const floor = floors[i * 17 + j];

      if (floor) {
        hue += floor.hue;
        weight += floor.hueMultiplier;
        saturation += floor.saturation;
        lightness += floor.lightness;
        count++;
      }
    }
  }

  return pack((hue * 256) / weight, Math.trunc(saturation / count), Math.trunc(lightness / count));
}

function lighting(region, plane, x, y, getRegion) {
  const dx = corner(region, plane, x + 1, y, getRegion) - corner(region, plane, x - 1, y, getRegion);
  const dy = corner(region, plane, x, y + 1, getRegion) - corner(region, plane, x, y - 1, getRegion);
  const length = Math.floor(Math.sqrt(dx * dx + dy * dy + 65536));
  const horizontal = Math.trunc((dx * 256) / length) + Math.trunc((dy * 256) / length);

  return 96 + Math.trunc((-50 * horizontal - 10 * Math.trunc(65536 / length)) / 213);
}

function shade(hsl, light) {
  const value = hsl === null ? light : ((hsl & 127) * light) >> 7;

  return (hsl & 0xff80) | Math.min(126, Math.max(2, value));
}

function drawTile(mesh, x, y, corners, path, rotation, base, top, material) {
  const [extra, bottom, surface] = path;
  const start = mesh.v.length / 3;
  // Keep the four corners in capture order. Only the extra points move as the overlay turns.
  function rotate(index) {
    return index < 4 ? (index - rotation) & 3 : index;
  }

  const vertices = [0, 1, 2, 3, ...extra].map((point) => {
    let [u, v, a, b] = points[point];
    const turns = point < 4 ? 0 : rotation;

    for (let i = 0; i < turns; i++) {
      [u, v] = [v, 4 - u];
    }

    const first = corners[(a - turns) & 3];
    const second = corners[(b - turns) & 3];
    mesh.v.push(x * 128 + u * 32, y * 128 + v * 32, (first.height + second.height) >> 1);

    return { u: u / 4, v: v / 4, first: first.light, second: second.light };
  });

  function draw(faces, hsl, texture) {
    if (hsl === undefined || !faces.length) {
      return;
    }

    const shades = Array.isArray(hsl)
      ? hsl
      : vertices.map(({ first, second }) => {
          const value = (shade(hsl, first) + shade(hsl, second)) >> 1;

          return texture ? value : rgb(value);
        });

    for (let i = 0; i < faces.length; i += 3) {
      const a = rotate(faces[i]);
      const b = rotate(faces[i + 1]);
      const c = rotate(faces[i + 2]);
      const color = [shades[a], shades[b], shades[c]];

      if (texture) {
        color.push(rgb(texture.missingColor), texture.id);

        for (const index of [a, b, c]) {
          color.push(vertices[index].u, vertices[index].v);
        }
      }

      mesh.f.push(
        start + a,
        start + b,
        start + c,
        !texture && color[0] === color[1] && color[1] === color[2] ? color[0] : color,
      );
    }
  }

  draw(bottom, base);
  draw(surface, top, material);
}

function livePaint({ paint, yaw = 0 }) {
  if (!paint) {
    return;
  }

  if (!Array.isArray(paint) || paint.length > 128 || paint.length % 2 !== 0) {
    throw new Error("Invalid live floor colours");
  }

  const colors = Array(64).fill(-1);

  function validColor(color) {
    return Number.isInteger(color) && color >= 0 && color <= 65535;
  }

  for (let i = 0; i < paint.length; i += 2) {
    const start = paint[i];
    const end = paint[i + 2] ?? 64;
    const value = paint[i + 1];

    if (
      !Number.isInteger(start) ||
      start < 0 ||
      start >= end ||
      end > 64 ||
      !(value === -1 || validColor(value) || (Array.isArray(value) && value.length === 4 && value.every(validColor)))
    ) {
      throw new Error("Invalid live floor colour run");
    }

    colors.fill(value, start, end);
  }

  // Paint is in scene order. Look up each template tile after the instance rotation.
  function tile(x, y) {
    switch (yaw) {
      case 512:
        return colors[y * 8 + 7 - x];
      case 1024:
        return colors[63 - x * 8 - y];
      case 1536:
        return colors[(7 - y) * 8 + x];
      default:
        return colors[x * 8 + y];
    }
  }

  return (x, y, corner = 0) => {
    const value = tile(x, y);

    return Array.isArray(value) ? value[(corner - (yaw >> 9)) & 3] : value;
  };
}

export function nativeGround(region, plane, chunkX, chunkY, getRegion, source = {}) {
  const instance = source.height !== undefined;
  const paint = livePaint(source);
  const roomOverlay = source.floor > 0 ? region?.overlays[source.floor - 1] : null;
  const roomUnderlay = source.floor < 0 ? region?.underlays[-source.floor - 1] : null;
  const chunk = region && chunkAt(region, chunkX, chunkY);
  const mesh = { v: [], f: [] };
  const planes = [];

  function tile(level, index) {
    const x = index >> 3;
    const y = index & 7;
    const color = level === plane && paint ? paint(x, y) : -1;

    if (color >= 0) {
      // The client sample already includes lighting. A new room template
      // can still show its painted floor at the supplied instance height.
      const corners = [];
      const shades = [];

      for (let i = 0; i < 4; i++) {
        const a = x + (i === 1 || i === 2 ? 1 : 0);
        const b = y + (i >= 2 ? 1 : 0);
        const height = region ? corner(region, level, chunkX * 8 + a, chunkY * 8 + b, getRegion) : 0;
        corners.push({ height });
        shades.push(rgb(paint(x, y, i)));
      }

      // Keep the triangle diagonal in scene space when the template rotates.
      drawTile(mesh, x, y, corners, plain, -(source.yaw >> 9) & 3, shades);

      return;
    }

    if (!chunk) {
      return;
    }

    const offset = level * 64 + index;
    const overlay = roomUnderlay ? null : (roomOverlay ?? region.overlays[(chunk.overlays[offset] & 0x7fff) - 1]);
    const path = overlay && !roomOverlay ? chunk.overlayPaths[offset] : 0;
    const underlay = (!overlay || path) && chunk.underlays[offset] & 0x7fff;
    const material = overlay?.texture >= 0 ? region.materials[overlay.texture] : undefined;

    if (!roomUnderlay && !underlay && !material && (!overlay || overlay.rgbColor === 0xff00ff)) {
      return;
    }

    const data = (planes[level] ??= { corners: [] });

    function vertex(i, j) {
      const rx = chunkX * 8 + i;
      const ry = chunkY * 8 + j;

      return (data.corners[i * 9 + j] ??= {
        height: corner(region, level, rx, ry, getRegion),
        light: lighting(region, level, rx, ry, getRegion),
      });
    }

    const corners = [vertex(x, y), vertex(x + 1, y), vertex(x + 1, y + 1), vertex(x, y + 1)];

    let base;
    let top;

    if (roomUnderlay) {
      base = pack(
        (256 * roomUnderlay.hue) / roomUnderlay.hueMultiplier,
        roomUnderlay.saturation,
        roomUnderlay.lightness,
      );
    } else if (underlay) {
      // A ten tile blending window around each of the eight tiles needs seventeen source rows.
      data.floors ??= Array.from({ length: 17 * 17 }, (_, i) =>
        underlayAt(region, level, chunkX * 8 + Math.floor(i / 17) - 4, chunkY * 8 + (i % 17) - 4, getRegion),
      );
      base = blendUnderlays(data.floors, x, y);

      // At path edges the client paints only part of the tile with the
      // seasonal ground. Use the closest plain sample of the same underlay.
      if (paint && path && level === plane) {
        let nearest = Infinity;

        for (let i = 0; i < 64; i++) {
          const other = level * 64 + i;

          if (chunk.overlays[other] || chunk.underlays[other] !== chunk.underlays[offset]) {
            continue;
          }

          const a = i >> 3;
          const b = i & 7;
          const distance = (x - a) ** 2 + (y - b) ** 2;
          const sample = paint(a, b);

          if (sample >= 0 && distance < nearest) {
            nearest = distance;
            const light = Math.max(1, vertex(a, b).light);
            base = (sample & 0xff80) | Math.min(127, Math.round(((sample & 127) * 128) / light));
          }
        }
      }
    }

    if (material) {
      top = null;
    } else if (overlay && overlay.rgbColor !== 0xff00ff) {
      top = pack(...overlay.hsl);
    }

    drawTile(
      mesh,
      x,
      y,
      corners,
      overlay ? paths[path] : plain,
      path ? chunk.overlayRotations[offset] : 0,
      base,
      top,
      material,
    );
  }

  for (let index = 0; index < 64; index++) {
    // An instance selects individual template planes. The other layers can be unrelated rooms.
    if (instance) {
      tile(plane, index);

      continue;
    }

    const bridge = (chunk.flags[64 + index] & 2) !== 0;

    for (let level = plane; level < 4; level++) {
      // Some hills split a tile across floors. VIS_BELOW makes the upper part visible from ground level.
      const visibleBelow = chunk.flags[level * 64 + index] & 8;
      const renderLevel = visibleBelow || level === 0 ? 0 : bridge ? level - 1 : level;

      if (renderLevel === plane) {
        tile(level, index);
      }
    }
  }

  return mesh;
}
