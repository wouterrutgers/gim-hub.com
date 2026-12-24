import { loadRegion } from "../../components/live/live-assets";
import { heightAt } from "../../components/live/live-ground";
import { DEMO_TICK_MS, kitchenTile } from "./group-simulation";

const player = {
  kind: "player",
  gender: 0,
  colors: [0, 3, 2, 0, 0],
  equipment: [0, 0, 0, 0, 274, 0, 282, 292, 256, 289, 298, 266],
};

export async function kitchenStream(getMember, startMS) {
  const [ovenX, ovenY] = kitchenTile(0);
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
      let previousInventory;
      let timer;
      let stopped = false;

      async function update() {
        const now = performance.now();
        const elapsed = now - startMS;
        const tick = Math.floor(elapsed / DEMO_TICK_MS);
        const progress = elapsed / DEMO_TICK_MS - tick;
        const [tx, ty] = kitchenTile(tick);
        const [nextX, nextY] = kitchenTile(tick + 1);
        const dx = nextX - tx;
        const dy = nextY - ty;
        const walking = dx !== 0 || dy !== 0;
        const x = (tx & 63) * 128 + 64 + Math.round(dx * progress * 128);
        const y = (ty & 63) * 128 + 64 + Math.round(dy * progress * 128);
        const z = height(x, y);
        const cooking = tx === ovenX && ty === ovenY;
        const movement = walking ? 819 : cooking ? 896 : 808;
        const yaw = walking ? ((Math.atan2(-dx, -dy) * 1024) / Math.PI + 2048) % 2048 : cooking ? 1024 : 512;
        const { id, stats, inventory } = getMember();
        let hud;

        if (inventory !== previousInventory) {
          const items = Array(56).fill(0);

          for (const [slot, item] of inventory) {
            items[slot * 2] = item.itemID;
            items[slot * 2 + 1] = item.quantity;
          }

          hud = {
            health: [stats.health.current, stats.health.max],
            prayer: [stats.prayer.current, stats.prayer.max],
            inventory: items,
          };
          previousInventory = inventory;
        }

        const frame = {
          version: 3,
          seq: ++seq,
          t: now,
          reset: seq === 1,
          terrain: seq === 1 ? terrain : undefined,
          camera: [x + 290, y - 1300, z - 1550, 0.22, 0.83, 1230, 1066, 694],
          hud,
          actors: [
            {
              id: "self",
              member: id,
              x,
              y,
              z,
              yaw,
              source: previousMovement === movement ? undefined : { ...player, movement, movementFrame: 0 },
            },
          ],
        };
        previousMovement = movement;
        const compressed = new Blob([JSON.stringify(frame)]).stream().pipeThrough(new CompressionStream("gzip"));
        const body = await new Response(compressed).blob();
        const data = await new Blob([Uint8Array.of(frame.reset ? 1 : 0), body]).arrayBuffer();

        if (!stopped) {
          receive({ data });
          // Keep moving frames inside the viewer's 100 ms interpolation window.
          const interval = walking ? 50 : DEMO_TICK_MS;
          const next = now + interval - (elapsed % interval);
          timer = setTimeout(() => update().catch(fail), Math.ceil(next - performance.now()));
        }
      }

      update().catch(fail);

      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
  };
}
