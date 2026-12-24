package net.runelite.cache;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.runelite.cache.definitions.FrameDefinition;
import net.runelite.cache.definitions.FramemapDefinition;
import net.runelite.cache.definitions.ItemDefinition;
import net.runelite.cache.definitions.KitDefinition;
import net.runelite.cache.definitions.NpcDefinition;
import net.runelite.cache.definitions.ObjectDefinition;
import net.runelite.cache.definitions.SequenceDefinition;
import net.runelite.cache.definitions.SpotAnimDefinition;
import net.runelite.cache.definitions.loaders.FrameLoader;
import net.runelite.cache.definitions.loaders.FramemapLoader;
import net.runelite.cache.definitions.loaders.ItemLoader;
import net.runelite.cache.definitions.loaders.KitLoader;
import net.runelite.cache.definitions.loaders.NpcLoader;
import net.runelite.cache.definitions.loaders.ObjectLoader;
import net.runelite.cache.definitions.loaders.SequenceLoader;
import net.runelite.cache.definitions.loaders.SpotAnimLoader;
import net.runelite.cache.definitions.loaders.TextureLoader;
import net.runelite.cache.fs.Archive;
import net.runelite.cache.fs.FSFile;
import net.runelite.cache.fs.Index;
import net.runelite.cache.io.InputStream;

import java.io.IOException;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

final class LiveDefinitionDumper {
  private final LiveAssetDumper output;

  private LiveDefinitionDumper(LiveAssetDumper output) {
    this.output = output;
  }

  static void dump(LiveAssetDumper output) throws IOException {
    LiveDefinitionDumper dumper = new LiveDefinitionDumper(output);
    dumper.appearance();
    dumper.palette();
    dumper.animations();
    dumper.frames();
  }

  private Collection<FSFile> files(Archive archive) throws IOException {
    return archive.getFiles(output.store.getStorage().loadArchive(archive)).getFiles();
  }

  private JsonObject asset(String format, FSFile file, Object definition) {
    JsonObject json = output.gson.toJsonTree(definition).getAsJsonObject();
    json.addProperty("format", "runelite-" + format + "-v1");
    json.addProperty("raw", Base64.getEncoder().encodeToString(file.getContents()));
    return json;
  }

  private void references(String kind, int id, String dependency, int... ids) {
    if (ids != null) {
      for (int target : ids) {
        if (target >= 0 && target != 65535) {
          output.require(kind, id, dependency, target);
        }
      }
    }
  }

  private void materials(String kind, int id, short[] replacements) {
    if (replacements != null) {
      for (short material : replacements) {
        if (material != -1) {
          output.require(kind, id, "materials", Short.toUnsignedInt(material));
        }
      }
    }
  }

  private void appearance() throws IOException {
    Index configs = output.store.getIndex(IndexType.CONFIGS);
    Archive objects = configs.getArchive(ConfigType.OBJECT.getId());
    ObjectLoader objectLoader = new ObjectLoader().configureForRevision(objects.getRevision());
    for (FSFile file : files(objects)) {
      int id = file.getFileId();
      ObjectDefinition object = objectLoader.load(id, file.getContents());
      JsonObject json = asset("object", file, object);
      json.entrySet().removeIf(entry -> entry.getKey().startsWith("ambientSound")
          || entry.getKey().startsWith("sound") || entry.getKey().equals("actions") || entry.getKey().equals("params"));
      output.write("objects", id, json);
      references("objects", id, "models", object.getObjectModels());
      references("objects", id, "objects", object.getConfigChangeDest());
      references("objects", id, "animations", object.getAnimationID());
      materials("objects", id, object.getTextureToReplace());
    }

    Archive npcs = configs.getArchive(ConfigType.NPC.getId());
    NpcLoader npcLoader = new NpcLoader().configureForRevision(npcs.getRevision());
    for (FSFile file : files(npcs)) {
      int id = file.getFileId();
      NpcDefinition npc = npcLoader.load(id, file.getContents());
      JsonObject json = asset("npc", file, npc);
      json.keySet().removeAll(Set.of("actions", "params", "stats"));
      output.write("npcs", id, json);
      references("npcs", id, "models", npc.models);
      references("npcs", id, "models", npc.chatheadModels);
      references("npcs", id, "npcs", npc.configs);
      references("npcs", id, "animations", npc.standingAnimation, npc.idleRotateLeftAnimation,
          npc.idleRotateRightAnimation, npc.walkingAnimation, npc.rotate180Animation, npc.rotateLeftAnimation,
          npc.rotateRightAnimation, npc.runAnimation, npc.runRotate180Animation, npc.runRotateLeftAnimation,
          npc.runRotateRightAnimation, npc.crawlAnimation, npc.crawlRotate180Animation,
          npc.crawlRotateLeftAnimation, npc.crawlRotateRightAnimation);
      materials("npcs", id, npc.retextureToReplace);
    }

    KitLoader kitLoader = new KitLoader();
    for (FSFile file : files(configs.getArchive(ConfigType.IDENTKIT.getId()))) {
      int id = file.getFileId();
      KitDefinition kit = kitLoader.load(id, file.getContents());
      output.write("kits", id, asset("kit", file, kit));
      references("kits", id, "models", kit.models);
      references("kits", id, "models", kit.chatheadModels);
      references("kits", id, "palettes", 0);
      materials("kits", id, kit.retextureToReplace);
    }

    ItemLoader itemLoader = new ItemLoader();
    for (FSFile file : files(configs.getArchive(ConfigType.ITEM.getId()))) {
      int id = file.getFileId();
      ItemDefinition item = itemLoader.load(id, file.getContents());
      JsonObject json = asset("item", file, item);
      json.keySet().removeAll(Set.of("options", "interfaceOptions", "subops", "params", "examine", "cost"));
      output.write("items", id, json);
      references("items", id, "models", item.inventoryModel, item.maleModel0, item.maleModel1, item.maleModel2,
          item.femaleModel0, item.femaleModel1, item.femaleModel2, item.maleHeadModel, item.maleHeadModel2,
          item.femaleHeadModel, item.femaleHeadModel2);
      if (item.notedTemplate >= 0) {
        references("items", id, "items", item.notedTemplate, item.notedID);
      }
      if (item.boughtTemplateId >= 0) {
        references("items", id, "items", item.boughtTemplateId, item.boughtId);
      }
      if (item.placeholderTemplateId >= 0) {
        references("items", id, "items", item.placeholderTemplateId, item.placeholderId);
      }
      if (item.countObj != null) {
        for (int i = 0; i < item.countObj.length; i++) {
          if (item.countCo[i] > 0) {
            references("items", id, "items", item.countObj[i]);
          }
        }
      }
      materials("items", id, item.textureReplace);
    }

    SpotAnimLoader effectLoader = new SpotAnimLoader();
    for (FSFile file : files(configs.getArchive(ConfigType.SPOTANIM.getId()))) {
      int id = file.getFileId();
      SpotAnimDefinition effect = effectLoader.load(id, file.getContents());
      JsonObject json = asset("effect", file, effect);
      json.add("rotation", json.remove("rotaton"));
      output.write("effects", id, json);
      references("effects", id, "models", effect.modelId);
      references("effects", id, "animations", effect.animationId);
      materials("effects", id, effect.textureToReplace);
    }

    TextureLoader textureLoader = new TextureLoader();
    for (FSFile file : files(output.store.getIndex(IndexType.TEXTURES).getArchive(0))) {
      int id = file.getFileId();
      JsonObject json = asset("material", file, textureLoader.load(id, file.getContents()));
      json.addProperty("image", id + ".png");
      output.write("materials", id, json);
      output.require("materials", id, "textures", id);
    }
  }

  private void animations() throws IOException {
    Archive archive = output.store.getIndex(IndexType.CONFIGS).getArchive(ConfigType.SEQUENCE.getId());
    SequenceLoader loader = new SequenceLoader().configureForRevision(archive.getRevision());
    for (FSFile file : files(archive)) {
      int id = file.getFileId();
      SequenceDefinition animation = loader.load(id, file.getContents());
      animation.frameSounds = null;
      JsonObject json = asset("animation", file, animation);
      json.remove("frameSounds");
      json.remove("soundsCrossWorldView");
      references("animations", id, "items", animation.leftHandItem - 512, animation.rightHandItem - 512);
      if (animation.frameIDs != null) {
        long[] frames = Arrays.stream(animation.frameIDs).mapToLong(Integer::toUnsignedLong).toArray();
        json.add("frames", output.gson.toJsonTree(frames));
        json.add("durationsMs", output.gson.toJsonTree(Arrays.stream(animation.frameLengths).map(ticks -> ticks * 20).toArray()));
        for (long frame : frames) {
          output.require("animations", id, "frames", frame);
        }
      }
      if (animation.chatFrameIds != null) {
        for (int frame : animation.chatFrameIds) {
          if ((frame & 65535) != 65535) {
            output.require("animations", id, "frames", Integer.toUnsignedLong(frame));
          }
        }
      }
      if (animation.animMayaID != -1) {
        long skeletal = Integer.toUnsignedLong(animation.animMayaID);
        json.addProperty("skeletalAnimation", skeletal);
        output.require("animations", id, "skeletal-animations", skeletal);
      }
      output.write("animations", id, json);
    }
  }

  private void frames() throws IOException {
    Map<Integer, FramemapDefinition> skeletons = new HashMap<>();
    FramemapLoader skeletonLoader = new FramemapLoader();
    for (Archive archive : output.store.getIndex(IndexType.SKELETONS).getArchives()) {
      int id = archive.getArchiveId();
      for (FSFile file : files(archive)) {
        FramemapDefinition skeleton = skeletonLoader.load(id, file.getContents());
        JsonObject json = asset("skeleton", file, skeleton);
        bindPoses(skeleton, file.getContents(), json);
        if (skeleton.length > 0) {
          skeletons.put(id, skeleton);
        }
        output.write("skeletons", id, json);
      }
    }

    FrameLoader loader = new FrameLoader();
    for (Archive archive : output.store.getIndex(IndexType.ANIMATIONS).getArchives()) {
      for (FSFile file : files(archive)) {
        long id = ((long) archive.getArchiveId() << 16) | file.getFileId();
        int skeleton = new InputStream(file.getContents()).readUnsignedShort();
        output.require("frames", id, "skeletons", skeleton);
        FramemapDefinition map = skeletons.get(skeleton);
        JsonObject json;
        if (map == null) {
          json = asset("frame", file, new JsonObject());
        } else {
          FrameDefinition frame = loader.load(map, file.getFileId(), file.getContents());
          frame.framemap = null;
          json = asset("frame", file, frame);
          json.remove("framemap");
        }
        json.addProperty("id", id);
        json.addProperty("skeleton", skeleton);
        output.write("frames", id, json);
      }
    }

    for (Archive archive : output.store.getIndex(IndexType.ANIMAYAS).getArchives()) {
      for (FSFile file : files(archive)) {
        long id = ((long) archive.getArchiveId() << 16) | file.getFileId();
        InputStream data = new InputStream(file.getContents());
        int version = data.readUnsignedByte();
        int skeleton = data.readUnsignedShort();
        JsonObject json = asset("skeletal-animation", file, new JsonObject());
        json.addProperty("id", id);
        json.addProperty("version", version);
        json.addProperty("skeleton", skeleton);
        json.addProperty("start", data.readUnsignedShort());
        json.addProperty("end", data.readUnsignedShort());
        json.addProperty("bindPose", data.readUnsignedByte());
        int count = data.readUnsignedShort();
        JsonArray curves = new JsonArray();
        for (int i = 0; i < count; i++) {
          curves.add(curve(data));
        }
        json.add("curves", curves);
        if (data.remaining() != 0) {
          output.unsupported("skeletal-animations", id, "Unparsed animation data");
        }
        output.write("skeletal-animations", id, json);
        output.require("skeletal-animations", id, "skeletons", skeleton);
      }
    }
  }

  // FramemapLoader stops after the transform labels. The optional tail holds the bone hierarchy.
  private void bindPoses(FramemapDefinition skeleton, byte[] bytes, JsonObject json) {
    InputStream data = new InputStream(bytes);
    data.skip(1 + 2 * skeleton.length + Arrays.stream(skeleton.frameMaps).mapToInt(labels -> labels.length).sum());
    if (data.remaining() == 0) {
      return;
    }
    int count = data.readUnsignedShort();
    int poses = count == 0 ? 0 : data.readUnsignedByte();
    if (data.remaining() != count * (2 + poses * 76)) {
      output.unsupported("skeletons", skeleton.id, "Invalid bind pose data length");
      return;
    }
    JsonArray bones = new JsonArray();
    for (int i = 0; i < count; i++) {
      JsonObject bone = new JsonObject();
      bone.addProperty("parent", data.readShort());
      JsonArray transforms = new JsonArray();
      for (int pose = 0; pose < poses; pose++) {
        JsonObject transform = new JsonObject();
        transform.add("matrix", floats(data, 16));
        transform.add("offset", floats(data, 3));
        transforms.add(transform);
      }
      bone.add("bindPoses", transforms);
      bones.add(bone);
    }
    json.add("bones", bones);
  }

  private static JsonObject curve(InputStream data) {
    JsonObject curve = new JsonObject();
    curve.addProperty("type", data.readUnsignedByte());
    curve.addProperty("target", data.readShortSmart());
    curve.addProperty("channel", data.readUnsignedByte());
    int count = data.readUnsignedShort();
    curve.addProperty("interpolation", data.readUnsignedByte());
    curve.addProperty("before", data.readUnsignedByte());
    curve.addProperty("after", data.readUnsignedByte());
    curve.addProperty("bezier", data.readUnsignedByte() != 0);
    JsonArray keys = new JsonArray();
    for (int i = 0; i < count; i++) {
      JsonArray key = new JsonArray();
      key.add(data.readShort());
      key.addAll(floats(data, 5));
      keys.add(key);
    }
    curve.add("keys", keys);
    return curve;
  }

  private static JsonArray floats(InputStream data, int count) {
    JsonArray values = new JsonArray();
    for (int i = 0; i < count; i++) {
      values.add(Float.intBitsToFloat(data.readInt()));
    }
    return values;
  }

  private void palette() throws IOException {
    // Player composition colors come from the client and are absent from cache definitions.
    int[][] colors = {
        {6798, 107, 10283, 16, 4797, 7744, 5799, 4634, -31839, 22433, 2983, -11343, 8, 5281, 10438,
            3650, -27322, -21845, 200, 571, 908, 21830, 28946, -15701, -14010, -22122, 937, 8130, -13422, 30385},
        {8741, 12, -1506, -22374, 7735, 8404, 1701, -27106, 24094, 10153, -8915, 4783, 1341, 16578, -30533, 25239,
            8, 5281, 10438, 3650, -27322, -21845, 200, 571, 908, 21830, 28946, -15701, -14010},
        {25238, 8742, 12, -1506, -22374, 7735, 8404, 1701, -27106, 24094, 10153, -8915, 4783, 1341, 16578, -30533,
            8, 5281, 10438, 3650, -27322, -21845, 200, 571, 908, 21830, 28946, -15701, -14010},
        {4626, 11146, 6439, 12, 4758, 10270},
        {4550, 4537, 5681, 5673, 5790, 6806, 8076, 4574, 17050, 0, 127, -31821, -17991, 918}
    };
    int[][] secondary = {
        {6554, 115, 10304, 28, 5702, 7756, 5681, 4510, -31835, 22437, 2859, -11339, 16, 5157, 10446, 3658,
            -27314, -21965, 472, 580, 784, 21966, 28950, -15697, -14002, -22116, 945, 8144, -13414, 30389},
        {9104, 10275, 7595, 3610, 7975, 8526, 918, -26734, 24466, 10145, -6882, 5027, 1457, 16565, -30545,
            25486, 24, 5392, 10429, 3673, -27335, -21957, 192, 687, 412, 21821, 28835, -15460, -14019},
        {}, {}, {}
    };
    output.write("palettes", 0, Map.of(
        "format", "runelite-player-palette-v1",
        "source", "RuneLite injected-client 1.13.10",
        "sourceRevision", 243,
        "base", new int[]{6798, 8741, 25238, 4626, 4550},
        "colors", colors,
        "secondaryBase", new int[]{-10304, 9104, -1, -1, -1},
        "secondaryColors", secondary));
  }
}
