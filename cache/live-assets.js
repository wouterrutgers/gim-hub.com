const fs = require("node:fs");
const path = require("node:path");
const { prepareLiveBundles } = require("./live-bundles");

const kinds = ["models", "terrain", "objects", "npcs", "kits", "items", "skeletons", "animations", "effects", "poses"];

// Only stage assets explicitly verified against this client revision.
function prepareLiveAssets() {
  const source = path.resolve(__dirname, "live-assets");
  const destination = path.resolve(__dirname, "../resources/assets/live-scenes");
  if (!fs.existsSync(source)) {
    console.info("No live scene pack supplied.");
    return;
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(source, "manifest.json"), "utf8"));
  const { revision, verified, rendererCompatible } = manifest;
  if (rendererCompatible === false) {
    prepareLiveBundles(source, path.resolve(__dirname, "live-packs"), manifest);
    return;
  }
  if (
    !Number.isSafeInteger(revision) ||
    revision <= 0 ||
    !verified ||
    typeof verified !== "object" ||
    Array.isArray(verified)
  ) {
    throw new Error("Invalid live scene manifest.");
  }

  const staging = fs.mkdtempSync(path.join(path.dirname(destination), ".live-scenes-"));
  let count = 0;
  try {
    for (const [kind, ids] of Object.entries(verified)) {
      if (!kinds.includes(kind) || !Array.isArray(ids) || ids.some((id) => !Number.isSafeInteger(id) || id < 0)) {
        throw new Error(`Invalid live scene manifest entry: ${kind}`);
      }

      const directory = path.join(staging, String(revision), kind);
      fs.mkdirSync(directory, { recursive: true });
      for (const id of new Set(ids)) {
        const file = `${id}.json`;
        const asset = JSON.parse(fs.readFileSync(path.join(source, kind, file), "utf8"));
        fs.writeFileSync(path.join(directory, file), JSON.stringify(asset));
        count++;
      }
    }

    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(staging, destination);
    console.info(`Prepared ${count} live scene assets for revision ${revision}.`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

module.exports = { prepareLiveAssets };
