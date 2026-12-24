const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { gzipSync } = require("node:zlib");
const { prepareLiveRegions } = require("./live-regions");

const bundleSize = 256;

function prepareLiveBundles(source, destination, manifest) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(destination), ".live-scene-packs-"));
  const previous = `${staging}.previous`;
  const files = {};
  const textures = {};
  let count = 0;

  function write(kind, id, value) {
    const json = typeof value === "string" ? value : JSON.stringify(value);
    const compressed = gzipSync(json);
    // Gzip's OS header differs between macOS and Linux. Use the unspecified OS value.
    compressed[9] = 255;
    const hash = createHash("sha256").update(compressed).digest("hex").slice(0, 16);
    const file = `${kind}/${id}.${hash}.json.gz`;
    fs.mkdirSync(path.join(staging, kind), { recursive: true });
    fs.writeFileSync(path.join(staging, file), compressed);
    count++;

    return file;
  }

  try {
    for (const [kind, ids] of Object.entries(manifest.available)) {
      if (kind === "textures") {
        continue;
      }

      const groups = new Map();
      for (const id of [...ids].sort((a, b) => a - b)) {
        const group = Math.floor(id / bundleSize);
        if (!groups.has(group)) {
          groups.set(group, []);
        }

        groups.get(group).push(id);
      }

      files[kind] = {};
      for (const [group, members] of groups) {
        const assets = members.map((id) => {
          const json = fs.readFileSync(path.join(source, kind, `${id}.json`), "utf8");
          JSON.parse(json);

          return `${JSON.stringify(String(id))}:${json}`;
        });
        files[kind][group] = write(kind, group, `{${assets.join(",")}}`);
      }
    }

    for (const id of manifest.available.textures ?? []) {
      const image = fs.readFileSync(path.resolve(source, "../live-textures", `${id}.png`));
      const hash = createHash("sha256").update(image).digest("hex").slice(0, 16);
      const file = `textures/${id}.${hash}.png`;
      fs.mkdirSync(path.join(staging, "textures"), { recursive: true });
      fs.writeFileSync(path.join(staging, file), image);
      textures[id] = file;
    }

    const scenes = prepareLiveRegions(source, manifest, write);
    fs.writeFileSync(
      path.join(staging, "manifest.json"),
      JSON.stringify({ ...manifest, bundleSize, bundleCompression: "gzip", files, scenes, textures }),
    );
    fs.chmodSync(staging, 0o755);

    if (fs.existsSync(destination)) {
      fs.renameSync(destination, previous);
    }

    try {
      fs.renameSync(staging, destination);
    } catch (error) {
      if (fs.existsSync(previous)) {
        fs.renameSync(previous, destination);
      }

      throw error;
    }

    fs.rmSync(previous, { recursive: true, force: true });
    console.info(`Prepared ${count} live asset bundles.`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

module.exports = { prepareLiveBundles };
