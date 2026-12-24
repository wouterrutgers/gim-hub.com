package net.runelite.cache;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.io.Reader;
import java.io.Writer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.stream.Stream;
import net.runelite.cache.definitions.ModelDefinition;
import net.runelite.cache.definitions.loaders.ModelLoader;
import net.runelite.cache.fs.Archive;
import net.runelite.cache.fs.Store;

public final class LiveAssetDumper {
  final Store store;
  final int revision;
  final Gson gson = new GsonBuilder().disableHtmlEscaping().serializeNulls().create();
  private final Path directory;
  private final Map<String, Set<Long>> available = new TreeMap<>();
  private final Map<String, Map<Long, String>> missing = new TreeMap<>();
  private final Map<String, Map<Long, String>> unsupported = new TreeMap<>();
  private final Map<String, Set<String>> dependents = new HashMap<>();

  LiveAssetDumper(Store store, Path directory, int revision) {
    this.store = store;
    this.directory = directory;
    this.revision = revision;
  }

  public static void main(String[] args) throws IOException {
    Path destination = Path.of(args[1]).toAbsolutePath();
    Path metadataPath = Path.of(args[3]);
    Gson gson = new Gson();
    JsonObject metadata;
    try (Reader reader = Files.newBufferedReader(metadataPath)) {
      metadata = gson.fromJson(reader, JsonObject.class);
    }
    int revision = metadata.getAsJsonArray("builds").get(0).getAsJsonObject().get("major").getAsInt();
    Files.createDirectories(destination.getParent());
    Path staging = Files.createTempDirectory(destination.getParent(), ".live-assets-");
    try {
      try (Store store = new Store(Path.of(args[0]).toFile())) {
        store.load();
        LiveAssetDumper output = new LiveAssetDumper(store, staging, revision);
        output.registerTextures(Path.of(args[4]));
        output.dumpModels();
        LiveDefinitionDumper.dump(output);
        LiveTerrainDumper.dump(output, Path.of(args[2]));
        output.writeManifest(metadata);
      }
      replace(staging, destination);
    } finally {
      remove(staging);
    }
  }

  void write(String kind, long id, Object value) throws IOException {
    Path target = directory.resolve(kind).resolve(id + ".json");
    Files.createDirectories(target.getParent());
    try (Writer writer = Files.newBufferedWriter(target)) {
      gson.toJson(ordered(gson.toJsonTree(value)), writer);
    }
    available.computeIfAbsent(kind, key -> new TreeSet<>()).add(id);
  }

  void require(String kind, long id, String dependencyKind, long dependencyId) {
    if (dependencyId < 0) {
      return;
    }
    String dependency = dependencyKind + "/" + dependencyId;
    dependents.computeIfAbsent(dependency, key -> new HashSet<>()).add(kind + "/" + id);
  }

  void requireMaterials(String kind, int id, short[] textures) {
    if (textures == null) {
      return;
    }
    for (short texture : textures) {
      if (texture != -1) {
        require(kind, id, "materials", Short.toUnsignedInt(texture));
      }
    }
  }

  void missing(String kind, long id, String reason) {
    missing.computeIfAbsent(kind, key -> new TreeMap<>()).put(id, reason);
  }

  void unsupported(String kind, long id, String reason) {
    unsupported.computeIfAbsent(kind, key -> new TreeMap<>()).put(id, reason);
  }

  private void registerTextures(Path textures) throws IOException {
    try (Stream<Path> files = Files.list(textures)) {
      files.map(path -> path.getFileName().toString()).filter(name -> name.matches("[0-9]+\\.png"))
        .forEach(name -> available.computeIfAbsent("textures", key -> new TreeSet<>())
          .add(Long.parseLong(name.substring(0, name.length() - 4))));
    }
  }

  private void dumpModels() throws IOException {
    ModelLoader loader = new ModelLoader();
    for (Archive archive : store.getIndex(IndexType.MODELS).getArchives()) {
      int id = archive.getArchiveId();
      byte[] data = archive.decompress(store.getStorage().loadArchive(archive));
      ModelDefinition model = loader.load(id, data);
      JsonObject asset = gson.toJsonTree(model).getAsJsonObject();
      asset.addProperty("format", "runelite-model-v1");
      asset.addProperty("raw", Base64.getEncoder().encodeToString(data));
      asset.add("vertexGroups", gson.toJsonTree(model.getVertexGroups()));
      asset.add("vertexNormals", gson.toJsonTree(model.vertexNormals));
      asset.add("faceNormals", gson.toJsonTree(model.faceNormals));
      asset.add("faceTextureUCoordinates", textureCoordinates(model.faceTextureUCoordinates));
      asset.add("faceTextureVCoordinates", textureCoordinates(model.faceTextureVCoordinates));
      if (model.vertexCount > 0) {
        asset.add("bounds", gson.toJsonTree(new int[]{
          Arrays.stream(model.vertexX).min().getAsInt(), Arrays.stream(model.vertexY).min().getAsInt(), Arrays.stream(model.vertexZ).min().getAsInt(),
          Arrays.stream(model.vertexX).max().getAsInt(), Arrays.stream(model.vertexY).max().getAsInt(), Arrays.stream(model.vertexZ).max().getAsInt()
        }));
      }
      requireMaterials("models", id, model.faceTextures);
      write("models", id, asset);
    }
    System.out.println("Exported " + available.get("models").size() + " source models.");
  }

  private static JsonElement textureCoordinates(float[][] coordinates) {
    JsonArray faces = new JsonArray();
    if (coordinates != null) {
      for (float[] face : coordinates) {
        JsonArray values = new JsonArray();
        if (face == null) {
          faces.add((JsonElement) null);
          continue;
        }
        for (float value : face) {
          if (Float.isFinite(value)) {
            values.add(value);
          } else {
            values.add((JsonElement) null);
          }
        }
        faces.add(values);
      }
    }
    return faces;
  }

  private void writeManifest(JsonObject source) throws IOException {
    Set<String> invalid = new HashSet<>();
    for (String reference : dependents.keySet()) {
      int separator = reference.indexOf('/');
      String kind = reference.substring(0, separator);
      long id = Long.parseLong(reference.substring(separator + 1));
      if (!available.getOrDefault(kind, Set.of()).contains(id)) {
        missing.computeIfAbsent(kind, key -> new TreeMap<>()).putIfAbsent(id, "Referenced asset is unavailable");
      }
    }
    for (Map.Entry<String, Map<Long, String>> entry : missing.entrySet()) {
      entry.getValue().keySet().forEach(id -> invalid.add(entry.getKey() + "/" + id));
    }
    for (Map.Entry<String, Map<Long, String>> entry : unsupported.entrySet()) {
      entry.getValue().keySet().forEach(id -> invalid.add(entry.getKey() + "/" + id));
    }
    ArrayDeque<String> pending = new ArrayDeque<>(new TreeSet<>(invalid));
    Map<String, String> blocked = new TreeMap<>();
    while (!pending.isEmpty()) {
      String dependency = pending.remove();
      for (String dependent : new TreeSet<>(dependents.getOrDefault(dependency, Set.of()))) {
        if (invalid.add(dependent)) {
          blocked.put(dependent, dependency);
          pending.add(dependent);
        }
      }
    }
    Map<String, Set<Long>> verified = new TreeMap<>();
    Map<String, Integer> counts = new TreeMap<>();
    for (Map.Entry<String, Set<Long>> entry : available.entrySet()) {
      Set<Long> ids = new TreeSet<>(entry.getValue());
      ids.removeIf(id -> invalid.contains(entry.getKey() + "/" + id));
      verified.put(entry.getKey(), ids);
      counts.put(entry.getKey(), entry.getValue().size());
    }
    JsonObject manifest = new JsonObject();
    manifest.addProperty("formatVersion", 1);
    manifest.addProperty("revision", revision);
    manifest.addProperty("rendererCompatible", false);
    manifest.add("archiveId", source.get("id"));
    manifest.add("sourceTimestamp", source.get("timestamp"));
    manifest.add("available", gson.toJsonTree(available));
    manifest.add("verified", gson.toJsonTree(verified));
    manifest.add("counts", gson.toJsonTree(counts));
    manifest.add("missing", gson.toJsonTree(missing));
    manifest.add("unsupported", gson.toJsonTree(unsupported));
    manifest.add("blocked", gson.toJsonTree(blocked));
    try (Writer writer = Files.newBufferedWriter(directory.resolve("manifest.json"))) {
      gson.toJson(ordered(manifest), writer);
    }
    System.out.println("Exported source asset collection for game revision " + revision + ": " + counts);
  }

  private static JsonElement ordered(JsonElement value) {
    if (value.isJsonObject()) {
      JsonObject result = new JsonObject();
      Map<String, JsonElement> fields = new TreeMap<>();
      value.getAsJsonObject().entrySet().forEach(entry -> fields.put(entry.getKey(), entry.getValue()));
      fields.forEach((name, field) -> result.add(name, ordered(field)));
      return result;
    }
    if (value.isJsonArray()) {
      JsonArray result = new JsonArray();
      value.getAsJsonArray().forEach(element -> result.add(ordered(element)));
      return result;
    }
    return value;
  }

  private static void replace(Path staging, Path destination) throws IOException {
    Path backup = Files.createTempDirectory(destination.getParent(), ".live-assets-backup-");
    Path previous = backup.resolve("previous");
    try {
      if (Files.exists(destination)) {
        Files.move(destination, previous, StandardCopyOption.ATOMIC_MOVE);
      }
      try {
        Files.move(staging, destination, StandardCopyOption.ATOMIC_MOVE);
      } catch (IOException failure) {
        if (Files.exists(previous)) {
          Files.move(previous, destination, StandardCopyOption.ATOMIC_MOVE);
        }
        throw failure;
      }
    } finally {
      if (Files.exists(destination)) {
        remove(backup);
      }
    }
  }

  private static void remove(Path directory) throws IOException {
    if (Files.exists(directory)) {
      try (Stream<Path> paths = Files.walk(directory)) {
        for (Path path : (Iterable<Path>) paths.sorted(Comparator.reverseOrder())::iterator) {
          Files.delete(path);
        }
      }
    }
  }
}
