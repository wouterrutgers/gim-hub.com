// Classic angles use 256 steps per turn and round down after each axis rotation.
const sine = Int32Array.from({ length: 256 }, (_, i) => Math.sin((i * Math.PI) / 128) * 65536);

export function adjustAlpha(mesh, labels, amount) {
  if (!mesh.faceGroups || !amount) {
    return;
  }

  const { layers = [] } = mesh;
  const updated = [];
  let layer = 0;

  for (let face = 0; face < mesh.f.length / 4; face++) {
    const layered = layers[layer] === face;
    let alpha = layered ? layers[layer + 1] : 0;
    const bias = layered ? layers[layer + 2] : 0;

    if (layered) {
      layer += 3;
    }

    if (labels.includes(mesh.faceGroups[face])) {
      alpha = Math.trunc(Math.max(0, Math.min(255, alpha + amount)));
    }

    if (alpha || bias) {
      updated.push(face, alpha, bias);
    }
  }

  mesh.layers = updated;
}

function transform(mesh, groups, { frame, skeleton }, mask, movement) {
  const { v } = mesh;
  let originX = 0;
  let originY = 0;
  let originZ = 0;

  for (let i = 0; i < frame.indexFrameIds.length; i++) {
    const index = frame.indexFrameIds[i];
    const type = skeleton.types[index];

    // Both passes need their own pivots, including pivots outside the movement mask.
    if (type !== 0 && mask && mask.has(index) !== movement) {
      continue;
    }

    const labels = skeleton.frameMaps[index];
    const x = frame.translator_x[i];
    const y = frame.translator_y[i];
    const z = frame.translator_z[i];

    if (type === 5) {
      adjustAlpha(mesh, labels, x * 8);

      continue;
    }

    if (type === 0) {
      let count = 0;
      let sumX = 0;
      let sumY = 0;
      let sumZ = 0;

      for (const label of labels) {
        for (const j of groups[label] ?? []) {
          sumX += v[j];
          sumY += v[j + 2];
          sumZ += v[j + 1];
          count++;
        }
      }

      originX = x + (count ? Math.trunc(sumX / count) : 0);
      originY = y + (count ? Math.trunc(sumY / count) : 0);
      originZ = z + (count ? Math.trunc(sumZ / count) : 0);

      continue;
    }

    for (const label of labels) {
      for (const j of groups[label] ?? []) {
        // Model axes are X, Y, Z. The viewer stores east, north, down.
        if (type === 1) {
          v[j] += x;
          v[j + 2] += y;
          v[j + 1] += z;

          continue;
        }

        let a = v[j] - originX;
        let b = v[j + 2] - originY;
        let c = v[j + 1] - originZ;

        if (type === 3) {
          a = Math.trunc((a * x) / 128);
          b = Math.trunc((b * y) / 128);
          c = Math.trunc((c * z) / 128);
        } else {
          if (z & 255) {
            const sin = sine[z & 255];
            const cos = sine[(z + 64) & 255];
            [a, b] = [(a * cos + b * sin) >> 16, (b * cos - a * sin) >> 16];
          }

          if (x & 255) {
            const sin = sine[x & 255];
            const cos = sine[(x + 64) & 255];
            [b, c] = [(b * cos - c * sin) >> 16, (c * cos + b * sin) >> 16];
          }

          if (y & 255) {
            const sin = sine[y & 255];
            const cos = sine[(y + 64) & 255];
            [a, c] = [(a * cos + c * sin) >> 16, (c * cos - a * sin) >> 16];
          }
        }

        v[j] = a + originX;
        v[j + 2] = b + originY;
        v[j + 1] = c + originZ;
      }
    }
  }
}

function supported({ frame, skeleton }) {
  return frame?.indexFrameIds?.every((index) => [0, 1, 2, 3, 5].includes(skeleton.types[index]));
}

export function applyClassic(mesh, primary, secondary = null) {
  const mask = secondary && primary.sequence.interleaveLeave && new Set(primary.sequence.interleaveLeave);

  if (!supported(primary) || (mask && (primary.skeleton.id !== secondary.skeleton.id || !supported(secondary)))) {
    return false;
  }

  const groups = [];
  mesh.groups?.forEach((label, vertex) => {
    (groups[label] ??= []).push(vertex * 3);
  });

  transform(mesh, groups, primary, mask, false);

  if (mask) {
    transform(mesh, groups, secondary, mask, true);
  }

  return true;
}
