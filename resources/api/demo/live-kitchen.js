import { watch } from "vue";
import { loadRegion } from "../../components/live/live-assets";
import { heightAt } from "../../components/live/live-ground";
import { HOSIDIUS_KITCHEN_ROUTE } from "./fixtures";

const player = {
  kind: "player",
  gender: 0,
  colors: [0, 3, 2, 0, 0],
  equipment: [0, 0, 0, 0, 274, 0, 282, 292, 256, 289, 298, 266],
};

export async function kitchenStream(getMember) {
  const [ovenX, ovenY] = HOSIDIUS_KITCHEN_ROUTE[0];
  const region = ((ovenX >> 6) << 8) | (ovenY >> 6);
  const scene = await loadRegion(region);
  const terrain = [];
  const height = (x, y) => Math.round(heightAt(scene, 0, x / 128, y / 128));

  // Ground floor chunks in view between the clay oven and the bank chest.
  for (let cx = 0; cx <= 3; cx++) {
    for (let cy = 2; cy <= 6; cy++) {
      const objects = [];

      for (const [id, plane, tx, ty, type, rotation] of scene.region.placements) {
        if (plane || tx >> 3 !== cx || ty >> 3 !== cy) {
          continue;
        }

        const { sizeX = 1, sizeY = 1 } = scene.objects[id];
        const x = tx * 128 + (rotation & 1 ? sizeY : sizeX) * 64;
        const y = ty * 128 + (rotation & 1 ? sizeX : sizeY) * 64;
        objects.push([id, x, y, height(x, y), 0, 0, type, rotation]);
      }

      terrain.push({
        id: terrain.length + 1,
        source: { kind: "terrain", id: region * 256 + cx * 8 + cy, x: cx * 1024, y: cy * 1024, z: 0, yaw: 0, objects },
      });
    }
  }

  return {
    subscribe(receive, fail) {
      let seq = 0;
      let previousMovement;

      return watch(
        getMember,
        function update({ id, coordinates: { coords }, stats, inventory }, previous) {
          const x = (coords.x & 63) * 128 + 64;
          const y = (coords.y & 63) * 128 + 64;
          const z = height(x, y);
          const cooking = coords.x === ovenX && coords.y === ovenY;
          const banking = coords.y === HOSIDIUS_KITCHEN_ROUTE.at(-1)[1];
          const returning = coords.y > previous?.coordinates.coords.y;
          const movement = cooking ? 896 : banking ? 808 : 819;
          const items = Array(56).fill(0);

          for (const [slot, item] of inventory) {
            items[slot * 2] = item.itemID;
            items[slot * 2 + 1] = item.quantity;
          }

          const frame = {
            version: 3,
            seq: ++seq,
            t: performance.now(),
            reset: seq === 1,
            terrain: seq === 1 ? terrain : undefined,
            camera: [x + 290, y - 1300, z - 1550, 0.22, 0.83, 1230, 1066, 694],
            hud: {
              health: [stats.health.current, stats.health.max],
              prayer: [stats.prayer.current, stats.prayer.max],
              inventory: items,
            },
            actors: [
              {
                id: "self",
                member: id,
                x,
                y,
                z,
                yaw: cooking ? 768 : banking ? 512 : returning ? 1024 : 0,
                source: previousMovement === movement ? undefined : { ...player, movement, movementFrame: 0 },
              },
            ],
          };
          previousMovement = movement;
          const compressed = new Blob([JSON.stringify(frame)]).stream().pipeThrough(new CompressionStream("gzip"));
          new Response(compressed)
            .blob()
            .then((body) => new Blob([Uint8Array.of(frame.reset ? 1 : 0), body]).arrayBuffer())
            .then((data) => receive({ data }))
            .catch(fail);
        },
        { immediate: true },
      );
    },
  };
}
