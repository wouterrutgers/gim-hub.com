export const wrappedColors = {
  field: "#111e2c",
  panel: "#1a2e40",
  line: "#56616a",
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

export function playerColor(player) {
  return `hsl(${player.hue} 65% 76%)`;
}

export async function makeWrappedCard({ groupName, year, recap, collectionAvailable, isDemo, helmSource }) {
  const helm = new Image();
  helm.src = helmSource;
  await helm.decode();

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
  write(isDemo ? "GIM Hub Wrapped / Demo" : "GIM Hub Wrapped", 94, 129, "32px system-ui", gold);
  write(String(year), 94, 179, "29px system-ui", muted);
  write(groupName, 94, 337, "bold 83px Georgia", text, 892);
  write(compact(recap.experience), 88, 540, "160px Georgia", gold, 892);
  write("XP gained", 94, 592, "33px system-ui", muted);

  write(number(recap.levels), 94, 694, "58px Georgia", text);
  write("Levels gained", 94, 737, "30px system-ui", muted);
  write(number(recap.ninetynines), 398, 694, "58px Georgia", text);
  write("New 99s", 398, 737, "30px system-ui", muted);

  if (collectionAvailable) {
    write(number(recap.collection.unique), 657, 694, "58px Georgia", text);
    write("Lifetime log items", 657, 737, "30px system-ui", muted);
  }

  for (const [index, player] of recap.members.entries()) {
    const position = 846 + index * 65;
    context.fillStyle = playerColor(player);
    context.fillRect(94, position - 19, 14, 14);
    write(player.name, 130, position, "32px system-ui", text, 580);
    context.textAlign = "right";
    write(`${compact(player.experience)} XP`, 986, position, "bold 32px system-ui", text);
    context.textAlign = "left";
  }

  write("gim-hub.com", 94, 1248, "32px system-ui", gold);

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
