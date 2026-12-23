const files = import.meta.glob("../../assets/live-scenes/*/*/*.json", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});
const revisions = new Set(Object.keys(files).map((path) => Number(path.split("/").at(-3))));
export const supportedRevision = revisions.size === 1 ? [...revisions][0] : null;
const loaded = new Map();

async function fetchAsset(url) {
  const response = await fetch(url, { mode: "same-origin", cache: "force-cache" });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Unable to load live asset: ${url}`);
  }

  return response.json();
}

export async function loadAsset(kind, id, revision) {
  if (supportedRevision === null || revision !== supportedRevision || !Number.isSafeInteger(id) || id < 0) {
    return null;
  }

  const url = files[`../../assets/live-scenes/${revision}/${kind}/${id}.json`];

  if (!url) {
    return null;
  }

  if (!loaded.has(url)) {
    // Keep only recent decoded assets during long streams. Older files remain in the browser cache.
    if (loaded.size >= 512) {
      loaded.delete(loaded.keys().next().value);
    }

    loaded.set(
      url,
      fetchAsset(url).catch((error) => {
        loaded.delete(url);

        throw error;
      }),
    );
  }

  return loaded.get(url);
}
