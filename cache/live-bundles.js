const fs = require("node:fs");
const path = require("node:path");
const { hash } = require("node:crypto");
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

  function writeAsset(kind, id, extension, data) {
    const digest = hash("sha256", data).slice(0, 16);
    const file = `${kind}/${id}.${digest}.${extension}`;
    fs.mkdirSync(path.join(staging, kind), { recursive: true });
    fs.writeFileSync(path.join(staging, file), data);

    return file;
  }

  function writeBundle(kind, id, value) {
    const json = typeof value === "string" ? value : JSON.stringify(value);
    const compressed = gzipSync(json);
    // Gzip's OS header differs between macOS and Linux. Use the unspecified OS value.
    compressed[9] = 255;
    count++;

    return writeAsset(kind, id, "json.gz", compressed);
  }

  try {
    for (const [kind, ids] of Object.entries(manifest.available)) {
      if (kind === "textures") {
        continue;
      }

      const sortedIds = [...ids].sort((a, b) => a - b);
      const groups = Map.groupBy(sortedIds, (id) => Math.floor(id / bundleSize));

      files[kind] = {};
      for (const [group, members] of groups) {
        const assets = members.map((id) => {
          const json = fs.readFileSync(path.join(source, kind, `${id}.json`), "utf8");
          JSON.parse(json);

          return `${JSON.stringify(String(id))}:${json}`;
        });
        files[kind][group] = writeBundle(kind, group, `{${assets.join(",")}}`);
      }
    }

    for (const id of manifest.available.textures ?? []) {
      const image = fs.readFileSync(path.resolve(source, "../live-textures", `${id}.png`));
      textures[id] = writeAsset("textures", id, "png", image);
    }

    const scenes = prepareLiveRegions(source, manifest, writeBundle);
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
