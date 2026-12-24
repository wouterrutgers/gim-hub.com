import {
  BufferAttribute,
  BufferGeometry,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  PerspectiveCamera,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";

export function createLiveScene(canvas, onLabels, layerCount) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 50, 32000);
  // Three's camera decomposition discards the reflection between RuneLite and WebGL.
  camera.matrixWorldAutoUpdate = false;
  const pixels = new Uint8Array(128 * 128 * 4 * layerCount);
  const textures = new DataArrayTexture(pixels, 128, 128, layerCount);
  textures.wrapS = RepeatWrapping;
  textures.wrapT = RepeatWrapping;
  textures.magFilter = LinearFilter;
  textures.minFilter = LinearMipmapLinearFilter;
  textures.generateMipmaps = true;
  textures.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  textures.needsUpdate = true;
  const material = new ShaderMaterial({
    vertexColors: true,
    vertexShader: `
      attribute vec3 surface;
      attribute vec3 mapping;
      varying vec3 mapped;
      varying float opacity;
      varying vec3 tint;
      varying vec3 local;
      varying float pattern;
      void main() {
        tint = color;
        mapped = mapping;
        local = position;
        pattern = surface.x;
        opacity = 1. - surface.y / 255.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_Position.z -= surface.z / 128.;
      }
    `,
    fragmentShader: `
      uniform highp sampler2DArray materials;
      uniform float brightness;
      varying vec3 mapped;
      varying float opacity;
      varying vec3 tint;
      varying vec3 local;
      varying float pattern;

      float noiseAt(vec2 cell) {
        vec3 p = fract(vec3(cell.xyx) * .1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      float detail() {
        vec3 n = abs(cross(dFdx(local), dFdy(local)));
        vec2 uv = n.z >= max(n.x, n.y) ? local.xy : (n.x > n.y ? local.yz : local.xz);
        vec2 footprint = fwidth(uv);
        float distanceFade = 1. - smoothstep(3., 12., max(footprint.x, footprint.y));
        float grain = noiseAt(floor(uv / 3.)) - .5;
        float value = .14 * grain;
        if (pattern < 1.5) {
          // Stagger the joints of adjacent courses of stone.
          vec2 brick = uv / vec2(50., 26.);
          brick.x += .5 * mod(floor(brick.y), 2.);
          vec2 edge = min(fract(brick), 1. - fract(brick)) * vec2(50., 26.);
          float seam = 1. - smoothstep(0., 2.5, min(edge.x, edge.y) + grain);
          value += .18 * (noiseAt(floor(brick)) - .5) - .42 * seam;
        } else if (pattern < 2.5) {
          float line = uv.y + sin(uv.x * .07) * .75;
          value += .32 * (noiseAt(floor(vec2(uv.x / 28., line / 2.))) - .5);
          value -= .45 * (1. - smoothstep(0., 2., mod(uv.y, 22.)));
        }
        return 1. + distanceFade * value;
      }

      void main() {
        vec3 rgb = tint;
        if (abs(mapped.z) > .5) {
          vec4 texel = texture(materials, vec3(mapped.xy, abs(mapped.z) - 1.));
          if (texel.a < .5) discard;
          if (mapped.z < 0.) {
            rgb *= pow(texel.g / .4, 2.);
          } else {
            rgb = sRGBTransferEOTF(vec4(pow(texel.rgb, vec3(brightness)) * tint, 1.)).rgb;
          }
        } else if (pattern > .5) {
          rgb *= detail();
        }
        gl_FragColor = vec4(rgb, opacity);
        #include <colorspace_fragment>
      }
    `,
  });
  const translucent = material.clone();
  translucent.transparent = true;
  translucent.depthWrite = false;
  const materials = [material, translucent];

  for (const pass of materials) {
    pass.defaultAttributeValues.mapping = [0, 0, 0];
    pass.uniforms = { materials: { value: textures }, brightness: { value: 1 } };
  }

  const actors = new Map();
  let terrain;
  let previous;
  let current;
  let start;
  let duration;
  let animation;

  function addMesh({ positions, colors, surfaces, mapping, opaqueVertices }) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    geometry.setAttribute("surface", new BufferAttribute(surfaces, 3));

    if (mapping) {
      geometry.setAttribute("mapping", new BufferAttribute(mapping, 3));
    }

    const vertexCount = positions.length / 3;

    if (opaqueVertices > 0) {
      geometry.addGroup(0, opaqueVertices, 0);
    }

    if (opaqueVertices < vertexCount) {
      geometry.addGroup(opaqueVertices, vertexCount - opaqueVertices, 1);
    }

    const mesh = new Mesh(geometry, materials);
    scene.add(mesh);

    return mesh;
  }

  function remove(mesh) {
    if (mesh) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
  }

  function clear() {
    remove(terrain);
    terrain = undefined;

    for (const actor of actors.values()) {
      remove(actor.mesh);
    }

    actors.clear();
    current = undefined;
    onLabels([]);
  }

  function draw() {
    if (!current) {
      return;
    }

    const progress = MathUtils.clamp((performance.now() - start) / duration, 0, 1);
    const [x, y, z, yaw, pitch, scale, width, height] = current.map((value, i) => {
      const diff = value - previous[i];

      return previous[i] + progress * (i === 3 ? Math.atan2(Math.sin(diff), Math.cos(diff)) : diff);
    });
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
    const h = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));

    if (canvas.width !== w || canvas.height !== h) {
      renderer.setSize(w, h, false);
    }

    const fit = Math.min(w / width, h / height);
    const left = (w - width * fit) / 2;
    const top = (h - height * fit) / 2;
    renderer.setViewport(left, top, width * fit, height * fit);
    camera.aspect = width / height;
    camera.fov = MathUtils.radToDeg(2 * Math.atan(height / (2 * scale)));
    camera.updateProjectionMatrix();

    // RuneLite uses east, north and down. The camera looks along its negative Z axis in Three.js.
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const p = Math.sin(pitch);
    const q = Math.cos(pitch);
    camera.matrixWorld.set(c, -s * p, s * q, x, s, c * p, -c * q, y, 0, -q, -p, z, 0, 0, 0, 1);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const labels = [];

    for (const { mesh, from, to, yaw, previousYaw, member, hits } of actors.values()) {
      const position = new Vector3().lerpVectors(from, to, progress);

      if (mesh) {
        mesh.position.copy(position);
        const turn = MathUtils.euclideanModulo(yaw - previousYaw + 1024, 2048) - 1024;
        mesh.rotation.z = (-(previousYaw + turn * progress) * Math.PI) / 1024;
      }

      if (member || hits?.length) {
        position.z -= 240;
        position.project(camera);

        if (Math.abs(position.x) <= 1 && Math.abs(position.y) <= 1 && Math.abs(position.z) <= 1) {
          labels.push({
            member,
            hits: hits ?? [],
            x: 50 + (50 * position.x * width * fit) / w,
            y: 50 - (50 * position.y * height * fit) / h,
          });
        }
      }
    }

    renderer.render(scene, camera);
    onLabels(labels);

    if (progress < 1) {
      animation = requestAnimationFrame(draw);
    }
  }

  function render(frame) {
    if (frame.reset) {
      clear();

      for (const pass of materials) {
        pass.uniforms.brightness.value = frame.brightness;
      }
    }

    for (const { slot, data } of frame.textures) {
      pixels.set(data, slot * data.length);
      textures.addLayerUpdate(slot);
      textures.needsUpdate = true;
    }

    if (frame.animation) {
      for (const { id, mesh } of frame.actors) {
        const actor = actors.get(id);

        if (actor) {
          remove(actor.mesh);
          actor.mesh = mesh ? addMesh(mesh) : undefined;
        }
      }

      cancelAnimationFrame(animation);
      draw();

      return;
    }

    if (frame.terrain) {
      remove(terrain);
      terrain = addMesh(frame.terrain);
    }

    const visible = new Set(frame.actors.map(({ id }) => id));

    for (const [id, actor] of actors) {
      if (!visible.has(id)) {
        remove(actor.mesh);
        actors.delete(id);
      }
    }

    for (const { id, member, hits, mesh, x, y, z, yaw } of frame.actors) {
      const old = actors.get(id);

      if (mesh !== undefined) {
        remove(old?.mesh);
      }

      const to = new Vector3(x, y, z);
      actors.set(id, {
        from: old?.to ?? to,
        to,
        yaw,
        previousYaw: old?.yaw ?? yaw,
        member,
        hits,
        mesh: mesh === undefined ? old?.mesh : mesh && addMesh(mesh),
      });
    }

    previous = current ?? frame.camera;
    current = frame.camera;
    const now = performance.now();
    duration = start ? MathUtils.clamp(frame.duration ?? now - start, 16, 100) : 1;
    start = now;
    cancelAnimationFrame(animation);
    draw();
  }

  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(animation);
    draw();
  });
  observer.observe(canvas);

  function dispose() {
    observer.disconnect();
    cancelAnimationFrame(animation);
    clear();
    material.dispose();
    translucent.dispose();
    textures.dispose();
    renderer.dispose();
  }

  return { render, dispose };
}
