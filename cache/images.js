const fs = require("node:fs");
const path = require("node:path");
const async = require("async");
const sharp = require("sharp");

sharp.cache(false);

const concurrency = 8;
const tileSize = 256;

async function convertPngImages(directory) {
  const images = fs.readdirSync(directory).filter(function isPng(file) {
    return file.endsWith(".png");
  });
  console.info(`Converting ${images.length} PNG images in ${directory} to WebP.`);

  await async.eachLimit(images, concurrency, async function convertImage(file) {
    const source = path.join(directory, file);
    await sharp(source)
      .webp({ lossless: true, effort: 6 })
      .toFile(source.replace(/\.png$/, ".webp"));
    fs.unlinkSync(source);
  });
}

async function generateMapTiles(directory) {
  const tilesDirectory = path.join(directory, "tiles");
  const rawDirectory = path.join(directory, "raw-tiles");
  const tiles = [];
  fs.rmSync(tilesDirectory, { recursive: true, force: true });
  fs.mkdirSync(tilesDirectory);

  for (let plane = 0; plane < 4; plane++) {
    const planeDirectory = path.join(rawDirectory, String(plane));

    for (const file of fs.readdirSync(planeDirectory)) {
      const [x, y] = path.basename(file, ".rgb").split("_").map(Number);
      tiles.push({
        source: path.join(planeDirectory, file),
        name: `${plane}_${x + 4608 / tileSize}_${y + 4864 / tileSize}`,
      });
    }
  }

  console.info(`Encoding ${tiles.length} map tiles.`);
  await async.eachLimit(tiles, concurrency, async function encodeTile({ source, name }) {
    await sharp(await fs.promises.readFile(source), { raw: { width: tileSize, height: tileSize, channels: 3 } })
      .webp({ lossless: true, effort: 6 })
      .toFile(path.join(tilesDirectory, `${name}.webp`));
  });
  await fs.promises.rm(rawDirectory, { recursive: true });
}

async function prepareLiveTextures(directory) {
  const source = path.resolve("./live-textures");
  fs.mkdirSync(directory, { recursive: true });

  if (fs.existsSync(source)) {
    for (const file of fs.readdirSync(source).filter((name) => /^\d+\.png$/.test(name))) {
      fs.copyFileSync(path.join(source, file), path.join(directory, file));
    }
  }

  for (const id of [8, 60]) {
    const target = path.join(directory, `${id}.png`);

    if (!fs.existsSync(target)) {
      await generateFoliage(target, id === 60);
    }
  }

  console.info(
    "Live textures:",
    fs
      .readdirSync(directory)
      .filter((name) => /^\d+\.png$/.test(name))
      .join(", "),
  );
}

async function generateFoliage(target, canopy) {
  let seed = canopy ? 83 : 117;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // The canopy tiles in both directions. Side leaves trail off at the bottom.
  const leaves = [];
  for (let i = 0; i < 145; i++) {
    const x = random() * 128;
    const y = random() * (canopy ? 128 : 114);
    const shade = 32 + random() * 58;
    const angle = random() * 180;
    for (let j = 0; j < 19; j++) {
      const px = Math.floor(x + (random() - 0.5) * 21);
      const py = Math.floor(y + (random() - 0.5) * 24);
      const light = Math.floor(shade + random() * 76);
      const fill = `rgb(${Math.round(light * 0.84)},${light},${Math.round(light * 0.38)})`;
      leaves.push(
        `<path fill="${fill}" transform="translate(${px} ${py}) rotate(${Math.floor(angle + random() * 60)})" d="M0 -5 Q4 0 0 5 Q-4 0 0 -5"/>`,
      );
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><g id="leaves">${leaves.join("")}</g></defs>
    ${(canopy ? [-128, 0, 128] : [0]).flatMap((y) => [-128, 0, 128].map((x) => `<use href="#leaves" x="${x}" y="${y}"/>`)).join("")}
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(target);
}

module.exports = { convertPngImages, generateMapTiles, prepareLiveTextures };
