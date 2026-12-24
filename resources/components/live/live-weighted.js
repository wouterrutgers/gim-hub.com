import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { adjustAlpha } from "./live-classic";

const bindings = new WeakMap();

function cubic(a, b, c, d, t) {
  const u = 1 - t;

  return u * u * u * a + 3 * u * t * (u * b + t * c) + t * t * t * d;
}

function sample({ keys, bezier }, frame) {
  let low = 0;
  let high = keys.length - 1;

  if (frame <= keys[low][0]) {
    return keys[low][1];
  }

  if (frame >= keys[high][0]) {
    return keys[high][1];
  }

  while (low + 1 < high) {
    const mid = (low + high) >> 1;

    if (keys[mid][0] <= frame) {
      low = mid;
    } else {
      high = mid;
    }
  }

  // Keys contain time, value, incoming tangent and outgoing tangent.
  const [start, a, , , dx, dy] = keys[low];
  const [end, b, inX, inY] = keys[high];

  if (frame === start || (dx === 0 && dy === 0) || (a === b && dy === 0 && inY === 0)) {
    return a;
  }

  // A maximum float tangent jumps immediately after the key.
  if (dx === 3.4028235e38 && dy === 3.4028235e38) {
    return b;
  }

  const duration = end - start;
  const t = (frame - start) / duration;

  if (!bezier || (dx === duration && inX === duration)) {
    const outSlope = dx ? dy / dx : 0;
    const inSlope = inX ? inY / inX : 0;

    return cubic(a, a + (outSlope * duration) / 3, b - (inSlope * duration) / 3, b, t);
  }

  // Weighted tangents also bend the time axis. Solve for time before sampling the value.
  let left = 0;
  let right = 1;

  for (let i = 0; i < 20; i++) {
    const mid = (left + right) / 2;

    if (cubic(start, start + dx / 3, end - inX / 3, end, mid) < frame) {
      left = mid;
    } else {
      right = mid;
    }
  }

  return cubic(a, a + dy / 3, b - inY / 3, b, (left + right) / 2);
}

function bind(skeleton, pose) {
  const cached = bindings.get(skeleton);

  if (cached?.pose === pose) {
    return cached;
  }

  const order = [];
  const inverse = [];
  const defaults = [];
  const position = new Vector3();
  const rotation = new Quaternion();
  const angles = new Euler();
  const scale = new Vector3();

  // A parent can appear after its children in the archive.
  function visit(index) {
    if (inverse[index]) {
      return;
    }

    const { parent, bindPoses } = skeleton.bones[index];
    const matrix = new Matrix4().fromArray(bindPoses[pose].matrix);
    matrix.decompose(position, rotation, scale);
    angles.setFromQuaternion(rotation, "YXZ");
    defaults[index] = [angles.x, angles.y, angles.z, position.x, position.y, position.z, scale.x, scale.y, scale.z];
    inverse[index] = matrix.invert();

    if (parent >= 0) {
      visit(parent);
      inverse[index].multiply(inverse[parent]);
    }

    order.push(index);
  }

  for (let i = 0; i < skeleton.bones.length; i++) {
    visit(i);
  }

  const binding = { pose, order, inverse, defaults };
  bindings.set(skeleton, binding);

  return binding;
}

function matrices(primary, secondary, mask) {
  const { skeleton, curves } = primary;
  const { order, inverse, defaults } = bind(skeleton, curves.bindPose);
  const values = defaults.map((channels) => channels.slice());

  function applyChannels({ curves: animation, frame }, movement) {
    for (const curve of animation.curves) {
      if (curve.type === 1 && Boolean(mask?.[curve.target]) === movement) {
        values[curve.target][curve.channel - 1] = sample(curve, frame);
      }
    }
  }

  applyChannels(primary, false);

  if (mask) {
    applyChannels(secondary, true);
  }

  const angles = new Euler();
  const scale = new Vector3();
  const world = [];

  for (const i of order) {
    const [rx, ry, rz, tx, ty, tz, sx, sy, sz] = values[i];
    const matrix = new Matrix4().makeRotationFromEuler(angles.set(rx, ry, rz, "YXZ"));
    matrix.scale(scale.set(sx, sy, sz)).setPosition(tx, ty, tz);
    const { parent } = skeleton.bones[i];
    world[i] = parent < 0 ? matrix : matrix.premultiply(world[parent]);
  }

  return world.map((matrix, i) => matrix.multiply(inverse[i]).elements);
}

export function applyWeighted(mesh, primary, secondary = null) {
  const { skeleton, curves, frame } = primary;
  const mask = secondary && primary.sequence.animMayaMasks;

  if (!skeleton.bones.length || (mask && secondary.curves?.skeleton !== curves.skeleton)) {
    return false;
  }

  const { v, animayaGroups, animayaScales } = mesh;
  const transforms = matrices(primary, secondary, mask);

  for (let i = 0; i < v.length; i += 3) {
    const groups = animayaGroups?.[i / 3];

    if (!groups?.length) {
      continue;
    }

    // Skin in bone coordinates (X, -Y, -Z), then restore the viewer's east, north, down order.
    const x = v[i];
    const y = -v[i + 2];
    const z = -v[i + 1];
    let east = 0;
    let north = 0;
    let down = 0;

    for (let j = 0; j < groups.length; j++) {
      const m = transforms[groups[j]];

      if (!m) {
        return false;
      }

      const weight = animayaScales[i / 3][j] / 255;
      east += weight * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      down -= weight * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      north -= weight * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }

    v[i] = Math.trunc(east);
    v[i + 1] = Math.trunc(north);
    v[i + 2] = Math.trunc(down);
  }

  for (const curve of curves.curves) {
    if (curve.type === 4 && skeleton.types[curve.target] === 5) {
      adjustAlpha(mesh, skeleton.frameMaps[curve.target], sample(curve, frame) * 255);
    }
  }

  return true;
}
