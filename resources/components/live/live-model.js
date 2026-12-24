// Convert packed HSL before the decoder applies the viewer's brightness.
export function rgb(hsl) {
  const hue = (((hsl >> 10) & 63) + 0.5) / 64;
  const saturation = (((hsl >> 7) & 7) + 0.5) / 8;
  const lightness = (hsl & 127) / 128;
  const chroma = saturation * Math.min(lightness, 1 - lightness);

  function channel(offset) {
    const k = (offset + hue * 12) % 12;
    const slope = Math.max(-1, Math.min(1, k - 3, 9 - k));

    return Math.round((lightness - chroma * slope) * 255);
  }

  return (channel(0) << 16) | (channel(8) << 8) | channel(4);
}

function signedShort(value) {
  return (value << 16) >> 16;
}

function vertices(model, definition, turns, mirror, decor, diagonal) {
  const { modelSizeX = 128, modelSizeY = 128, modelSizeHeight = 128 } = definition;
  const dx = signedShort(definition.offsetX);
  const dy = signedShort(definition.offsetY);
  const dz = signedShort(definition.offsetHeight);
  const v = [];

  for (let i = 0; i < model.vertexCount; i++) {
    let x = model.vertexX[i];
    let y = mirror ? -model.vertexZ[i] : model.vertexZ[i];
    const z = model.vertexY[i];

    // Diagonal wall decorations turn around the wall edge before the object's own rotation.
    if (decor) {
      [x, y] = [Math.floor((x + y) * Math.SQRT1_2) + 45, Math.floor((y - x) * Math.SQRT1_2) - 45];
    }

    if (turns & 1) {
      [x, y] = [y, -x];
    }

    if (turns & 2) {
      x = -x;
      y = -y;
    }

    x = Math.trunc((x * modelSizeX) / 128) + dx;
    y = Math.trunc((y * modelSizeY) / 128) + dy;

    if (diagonal) {
      [x, y] = [Math.round((x + y) * Math.SQRT1_2), Math.round((y - x) * Math.SQRT1_2)];
    }

    v.push(x, y, Math.trunc((z * modelSizeHeight) / 128) + dz);
  }

  return v;
}

function lighting(definition, turns, mirror, decor) {
  const scenery = definition.format === "runelite-object-v1";
  const npc = definition.format === "runelite-npc-v1";
  const ambient = 64 + (definition.ambient ?? 0);
  const contrast = (scenery ? 768 : 850) + (definition.contrast ?? 0) * (npc ? 5 : 1);
  const horizontal = scenery ? -50 : -30;
  const down = scenery ? -10 : -50;
  const strength = (Math.trunc(Math.hypot(horizontal, down, horizontal)) * contrast) >> 8;
  // Rotate the light back into model space so the pack's normals can be reused.
  const angle = (turns + (decor ? 0.5 : 0)) * (Math.PI / 2);
  const east = horizontal * (Math.cos(angle) - Math.sin(angle));
  const north = horizontal * (Math.cos(angle) + Math.sin(angle)) * (mirror ? -1 : 1);

  return ({ x, y, z, magnitude }) => {
    // Vertices used only for flat faces or for UV mapping have no smooth normal.
    if (magnitude === 0) {
      return ambient;
    }

    const divisor = magnitude == null ? strength + (strength >> 1) : strength * magnitude;

    return ambient + Math.trunc((east * x + down * y + north * z) / divisor);
  };
}

function shade(hsl, light) {
  const value = hsl === null ? light : ((hsl & 127) * light) >> 7;
  const level = Math.max(2, Math.min(126, value));

  return hsl === null ? level : rgb((hsl & 0xff80) | level);
}

function appendUvs(corners, model, face, mirror) {
  const u = model.faceTextureUCoordinates[face];
  const v = model.faceTextureVCoordinates[face];

  if (!u || !v || u.includes(null) || v.includes(null)) {
    corners.push(0, 0, 1, 0, 0, 1);

    return;
  }

  const reverse = mirror && (model.textureCoords?.[face] ?? -1) !== -1;

  for (let i = 0; i < 3; i++) {
    const index = reverse ? 2 - i : i;
    corners.push(u[index], v[index]);
  }
}

export function nativeModel(model, definition = {}, rotation = 0, type = 10, materials = {}) {
  const reverse = rotation > 3;
  const mirror = Boolean(definition.isRotated) !== reverse;
  const decor = type === 4 && reverse;
  const turns = rotation & 3;
  const v = vertices(model, definition, turns, mirror, decor, type === 11);
  const f = [];
  const mesh = { v, f };
  const light = lighting(definition, turns, mirror, decor);
  const lights = model.vertexNormals.map(light);
  const colors = definition.recolorToFind ?? definition.colorFind;
  const replacements = definition.recolorToReplace ?? definition.colorReplace;
  const textures = definition.retextureToFind ?? definition.textureToFind ?? definition.textureFind;
  const materialsToUse = definition.retextureToReplace ?? definition.textureToReplace ?? definition.textureReplace;

  if (model.vertexGroups) {
    mesh.groups = [];
    model.vertexGroups.forEach((vertices, group) => {
      for (const index of vertices) {
        mesh.groups[index] = group;
      }
    });
  }

  if (model.animayaGroups) {
    mesh.animayaGroups = model.animayaGroups;
    mesh.animayaScales = model.animayaScales;
  }

  if (model.packedTransparencyVertexGroups) {
    mesh.faceGroups = [];
  }

  for (let i = 0; i < model.faceCount; i++) {
    const alpha = model.faceTransparencies?.[i] & 255;
    const renderType = alpha === 254 ? 3 : (model.faceRenderTypes?.[i] ?? 0);
    let texture = model.faceTextures?.[i] ?? -1;

    if (alpha === 255 || renderType === 2 || (renderType === 3 && texture !== -1)) {
      continue;
    }

    const a = mirror ? model.faceIndices3[i] : model.faceIndices1[i];
    const b = model.faceIndices2[i];
    const c = mirror ? model.faceIndices1[i] : model.faceIndices3[i];
    const bias = (model.faceZOffsets?.[i] ?? model.faceRenderPriorities?.[i] ?? model.priority) & 255;

    if (alpha || bias) {
      mesh.layers ??= [];
      mesh.layers.push(f.length / 4, alpha, bias);
    }

    if (mesh.faceGroups) {
      mesh.faceGroups.push(model.packedTransparencyVertexGroups[i]);
    }

    if (renderType === 3) {
      f.push(a, b, c, rgb(128));

      continue;
    }

    const color = model.faceColors[i];
    const hsl = texture === -1 ? (replacements?.[colors.indexOf(color)] ?? color) : null;
    const flat = renderType === 1;
    const first = shade(hsl, flat ? light(model.faceNormals[i]) : lights[a]);
    const second = flat ? first : shade(hsl, lights[b]);
    const third = flat ? first : shade(hsl, lights[c]);

    if (texture === -1) {
      f.push(a, b, c, first === second && first === third ? first : [first, second, third]);
    } else {
      texture = materialsToUse?.[textures.indexOf(texture)] ?? texture;
      const corners = [first, second, third, rgb(materials[texture]?.missingColor ?? color), texture];
      appendUvs(corners, model, i, mirror);
      f.push(a, b, c, corners);
    }
  }

  return mesh;
}
