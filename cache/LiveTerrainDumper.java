package net.runelite.cache;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import net.runelite.cache.definitions.LocationsDefinition;
import net.runelite.cache.definitions.MapDefinition;
import net.runelite.cache.definitions.OverlayDefinition;
import net.runelite.cache.definitions.UnderlayDefinition;
import net.runelite.cache.definitions.loaders.LocationsLoader;
import net.runelite.cache.definitions.loaders.MapLoader;
import net.runelite.cache.fs.Archive;
import net.runelite.cache.fs.ArchiveFiles;
import net.runelite.cache.fs.Index;
import net.runelite.cache.fs.Storage;
import net.runelite.cache.region.Location;
import net.runelite.cache.region.Position;
import net.runelite.cache.region.Region;
import net.runelite.cache.util.XteaKeyManager;

final class LiveTerrainDumper {
  static void dump(LiveAssetDumper output, Path keysPath) throws IOException {
    XteaKeyManager keys = new XteaKeyManager();
    try (InputStream input = Files.newInputStream(keysPath)) {
      keys.loadKeys(input);
    }

    dumpFloors(output);
    Index maps = output.store.getIndex(IndexType.MAPS);
    Storage storage = output.store.getStorage();

    // Visit the sources of north and east corner heights first. Keep only two columns in memory.
    Region[] east = new Region[257];
    for (int x = 255; x >= 0; x--) {
      Region[] column = new Region[257];
      for (int y = 255; y >= 0; y--) {
        int id = (x << 8) | y;
        // Newer caches put terrain and locations together in a numbered region archive.
        Archive map = maps.isNamed() ? maps.findArchiveByName("m" + x + "_" + y) : maps.getArchive(id);
        Archive land = maps.isNamed() ? maps.findArchiveByName("l" + x + "_" + y) : map;
        if (map == null && land == null) {
          continue;
        }

        ArchiveFiles files = maps.isNamed() ? null : map.getFiles(storage.loadArchive(map));
        dumpPlacements(output, land, files, keys.getKey(id), id);
        if (map == null) {
          missingTerrain(output, id, "Missing map archive");
          continue;
        }
        MapDefinition definition;
        try {
          byte[] data = files == null ? map.decompress(storage.loadArchive(map)) : files.findFile(0).getContents();
          definition = new MapLoader().load(x, y, data);
        } catch (IOException | RuntimeException e) {
          missingTerrain(output, id, "Cannot decode map archive: " + e.getClass().getSimpleName());
          continue;
        }
        Region region = new Region(id);
        region.loadTerrain(definition);
        column[y] = region;
        Region[][] sources = {{region, column[y + 1]}, {east[y], east[y + 1]}};
        for (int cx = 0; cx < 8; cx++) {
          for (int cy = 0; cy < 8; cy++) {
            dumpChunk(output, definition, sources, cx, cy);
          }
        }
      }
      east = column;
    }
  }

  private static void missingTerrain(LiveAssetDumper output, int regionId, String reason) {
    for (int i = 0; i < 64; i++) {
      output.missing("terrain", (regionId << 6) | i, reason);
    }
  }

  private static void dumpPlacements(LiveAssetDumper output, Archive land, ArchiveFiles files, int[] keys, int id) throws IOException {
    if (land == null) {
      output.missing("regions", id, "Missing location archive");
      return;
    }
    LocationsDefinition locations;
    try {
      byte[] data = files == null
        ? land.decompress(output.store.getStorage().loadArchive(land), keys)
        : files.findFile(1).getContents();
      locations = new LocationsLoader().load(id >> 8, id & 255, data);
    } catch (IOException | RuntimeException e) {
      output.missing("regions", id, files == null && keys == null
        ? "Cannot decode location archive without an XTEA key"
        : "Cannot decode location archive: " + e.getClass().getSimpleName());
      return;
    }
    List<int[]> placements = new ArrayList<>();
    Set<Integer> objects = new HashSet<>();
    for (Location location : locations.getLocations()) {
      Position position = location.getPosition();
      placements.add(new int[]{location.getId(), position.getZ(), position.getX(), position.getY(),
        location.getType(), location.getOrientation()});
      if (objects.add(location.getId())) {
        output.require("regions", id, "objects", location.getId());
      }
    }
    int[] chunks = new int[64];
    for (int i = 0; i < chunks.length; i++) {
      chunks[i] = (id << 6) | i;
      output.require("regions", id, "terrain", chunks[i]);
    }
    output.write("regions", id, Map.of("format", "region-v1", "regionId", id, "chunks", chunks, "placements", placements));
  }

  private static void dumpChunk(LiveAssetDumper output, MapDefinition map, Region[][] sources, int cx, int cy) throws IOException {
    Region region = sources[0][0];
    int id = (region.getRegionID() << 6) | (cx << 3) | cy;
    Chunk chunk = new Chunk(region, cx, cy);
    Set<Integer> overlays = new HashSet<>();
    Set<Integer> underlays = new HashSet<>();
    for (int plane = 0; plane < Region.Z; plane++) {
      for (int x = 0; x <= 8; x++) {
        for (int y = 0; y <= 8; y++) {
          int rx = cx * 8 + x;
          int ry = cy * 8 + y;
          Region source = sources[rx / 64][ry / 64];
          if (source != null) {
            chunk.heights[(plane * 9 + x) * 9 + y] = source.getTileHeight(plane, rx % 64, ry % 64);
          }
          if (x == 8 || y == 8) {
            continue;
          }
          int index = (plane * 8 + x) * 8 + y;
          MapDefinition.Tile tile = map.getTiles()[plane][rx][ry];
          chunk.rawHeights[index] = tile.height;
          chunk.flags[index] = tile.settings;
          chunk.overlays[index] = Short.toUnsignedInt(tile.overlayId);
          chunk.underlays[index] = Short.toUnsignedInt(tile.underlayId);
          chunk.overlayPaths[index] = tile.overlayPath;
          chunk.overlayRotations[index] = tile.overlayRotation;
          int overlay = region.getOverlayId(plane, rx, ry);
          int underlay = region.getUnderlayId(plane, rx, ry);
          if (overlay > 0 && overlays.add(overlay)) {
            output.require("terrain", id, "overlays", overlay - 1);
          }
          if (underlay > 0 && underlays.add(underlay)) {
            output.require("terrain", id, "underlays", underlay - 1);
          }
        }
      }
    }
    output.write("terrain", id, chunk);
  }

  private static final class Chunk {
    final String format = "terrain-v1";
    final int regionId;
    final int baseX;
    final int baseY;
    final Integer[] heights = new Integer[Region.Z * 81];
    final Integer[] rawHeights = new Integer[Region.Z * 64];
    final byte[] flags = new byte[Region.Z * 64];
    final int[] overlays = new int[Region.Z * 64];
    final int[] underlays = new int[Region.Z * 64];
    final byte[] overlayPaths = new byte[Region.Z * 64];
    final byte[] overlayRotations = new byte[Region.Z * 64];
    final Map<String, int[]> heightSources = new LinkedHashMap<>();

    Chunk(Region region, int cx, int cy) {
      regionId = region.getRegionID();
      baseX = region.getBaseX() + cx * 8;
      baseY = region.getBaseY() + cy * 8;
      int x = region.getRegionX();
      int y = region.getRegionY();
      if (cx == 7) {
        heightSources.put("east", new int[]{x + 1, y});
      }
      if (cy == 7) {
        heightSources.put("north", new int[]{x, y + 1});
      }
      if (cx == 7 && cy == 7) {
        heightSources.put("northEast", new int[]{x + 1, y + 1});
      }
    }
  }

  private static void dumpFloors(LiveAssetDumper output) throws IOException {
    UnderlayManager underlays = new UnderlayManager(output.store);
    underlays.load();
    for (UnderlayDefinition floor : underlays.getUnderlays()) {
      output.write("underlays", floor.getId(), Map.of(
        "format", "underlay-v1", "color", floor.getColor(), "hue", floor.getHue(),
        "saturation", floor.getSaturation(), "lightness", floor.getLightness(), "hueMultiplier", floor.getHueMultiplier()));
    }
    OverlayManager overlays = new OverlayManager(output.store);
    overlays.load();
    for (OverlayDefinition floor : overlays.getOverlays()) {
      if (floor.getTexture() >= 0) {
        output.require("overlays", floor.getId(), "materials", floor.getTexture());
      }
      output.write("overlays", floor.getId(), Map.of(
        "format", "overlay-v1", "rgbColor", floor.getRgbColor(), "secondaryRgbColor", floor.getSecondaryRgbColor(),
        "texture", floor.getTexture(), "hideUnderlay", floor.isHideUnderlay(),
        "hsl", new int[]{floor.getHue(), floor.getSaturation(), floor.getLightness()},
        "secondaryHsl", new int[]{floor.getOtherHue(), floor.getOtherSaturation(), floor.getOtherLightness()}));
    }
  }
}
