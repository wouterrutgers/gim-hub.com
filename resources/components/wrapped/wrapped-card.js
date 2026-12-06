const wrappedColors = {
  field: "#172136",
  panel: "#222e45",
  line: "#3f5073",
  gold: "#f2c77e",
  text: "#f5eee0",
  muted: "#b6c3cb",
};

const numberFormat = new Intl.NumberFormat("en-GB");
const compactFormat = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function number(value) {
  return numberFormat.format(value);
}

export function compact(value) {
  return compactFormat.format(value);
}

export function date(value) {
  return dateFormat.format(value);
}

async function loadImage(source) {
  const image = new Image();
  image.src = source;
  await image.decode();

  return image;
}

function tintPlayerIcon(icon, hue) {
  const sprite = document.createElement("canvas");
  sprite.width = icon.naturalWidth;
  sprite.height = icon.naturalHeight;
  const context = sprite.getContext("2d");
  context.drawImage(icon, 0, 0);
  const pixels = context.getImageData(0, 0, sprite.width, sprite.height);
  const angle = (hue * Math.PI) / 180;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);

  for (let index = 0; index < pixels.data.length; index += 4) {
    const red = pixels.data[index];
    const green = pixels.data[index + 1];
    const blue = pixels.data[index + 2];
    const luminance = 0.213 * red + 0.715 * green + 0.072 * blue;
    pixels.data[index] = luminance + (red - luminance) * cosine + (blue - luminance) * sine;
    pixels.data[index + 1] =
      luminance + (green - luminance) * cosine + (0.143 * red + 0.14 * green - 0.283 * blue) * sine;
    pixels.data[index + 2] = luminance + (blue - luminance) * cosine + (luminance - red) * sine;
  }

  context.putImageData(pixels, 0, 0);

  return sprite;
}

export async function makeWrappedCard({
  groupName,
  period,
  recap,
  collectionAvailable,
  isDemo,
  helmSource,
  playerIconSource,
}) {
  const [helm, playerIcon] = await Promise.all([loadImage(helmSource), loadImage(playerIconSource)]);

  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext("2d");
  const { field, panel, line, gold, text, muted } = wrappedColors;

  function write(value, x, y, font, color, maxWidth) {
    context.font = font;
    context.fillStyle = color;
    context.fillText(value, x, y, maxWidth);
  }

  function writeAtBottom(value, x, bottom, font, color, maxWidth) {
    context.font = font;
    write(value, x, bottom - context.measureText(value).actualBoundingBoxDescent, font, color, maxWidth);
  }

  context.fillStyle = field;
  context.fillRect(0, 0, 1080, 1350);
  context.fillStyle = panel;
  context.fillRect(42, 42, 996, 1266);
  context.strokeStyle = line;
  context.lineWidth = 2;
  context.strokeRect(42, 42, 996, 1266);
  context.strokeRect(54, 54, 972, 1242);
  context.fillStyle = line;
  context.fillRect(94, 216, 892, 2);
  context.fillRect(94, 768, 892, 2);
  context.fillRect(94, 1173, 892, 2);

  context.imageSmoothingEnabled = false;
  context.drawImage(helm, 861, 82, 126, 112);
  write(isDemo ? "GIM Hub Wrapped / Demo" : "GIM Hub Wrapped", 94, 129, "32px Arial", gold);
  write(period, 94, 179, "29px Arial", muted);
  write(groupName, 94, 337, "bold 83px Georgia", text, 892);
  writeAtBottom(compact(recap.experience), 88, 528, "160px Georgia", gold, 892);
  write("XP gained", 94, 572, "33px Arial", muted);

  writeAtBottom(number(recap.levels), 94, 694, "58px Georgia", text);
  write("Levels gained", 94, 737, "30px Arial", muted);
  writeAtBottom(number(recap.ninetynines), 398, 694, "58px Georgia", text);
  write("New 99s", 398, 737, "30px Arial", muted);

  if (collectionAvailable) {
    writeAtBottom(number(recap.collection.unique), 657, 694, "58px Georgia", text);
    write("Lifetime log items", 657, 737, "30px Arial", muted);
  }

  for (const [index, player] of recap.members.entries()) {
    const position = 846 + index * 65;
    context.drawImage(tintPlayerIcon(playerIcon, player.hue), 94, position - 34, 36, 45);
    write(player.name, 146, position, "32px Arial", text, 564);
    context.textAlign = "right";
    write(`${compact(player.experience)} XP`, 986, position, "bold 32px Arial", text);
    context.textAlign = "left";
  }

  write("gim-hub.com", 94, 1248, "32px Arial", gold);

  return new Promise(function encodeImage(resolve, reject) {
    canvas.toBlob(function getImage(blob) {
      if (blob) {
        resolve(blob);

        return;
      }

      reject(new Error("Could not encode Wrapped image."));
    }, "image/png");
  });
}
