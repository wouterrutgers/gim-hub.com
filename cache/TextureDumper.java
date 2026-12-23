package net.runelite.cache;

import net.runelite.cache.definitions.TextureDefinition;
import net.runelite.cache.definitions.SpriteDefinition;
import net.runelite.cache.fs.Store;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

public class TextureDumper {
  public static void main(String[] args) throws IOException {
    File output = new File(args[1]);
    Files.createDirectories(output.toPath());

    try (Store store = new Store(new File(args[0]))) {
      store.load();
      SpriteManager sprites = new SpriteManager(store);
      sprites.load();
      TextureManager textures = new TextureManager(store);
      textures.load();

      for (TextureDefinition texture : textures.getTextures()) {
        texture.method2680(1.0, 128, (spriteId, frameId) -> {
          SpriteDefinition source = sprites.provide(spriteId, frameId);
          source.normalize();
          SpriteDefinition copy = new SpriteDefinition();
          copy.setWidth(source.getMaxWidth());
          copy.setHeight(source.getMaxHeight());
          copy.setMaxWidth(source.getMaxWidth());
          copy.setMaxHeight(source.getMaxHeight());
          copy.pixelIdx = source.pixelIdx;
          copy.palette = source.palette.clone();
          return copy;
        });
        int[] pixels = texture.pixels.clone();
        for (int i = 0; i < pixels.length; i++) {
          if (texture.field1778 || pixels[i] != 0) {
            pixels[i] |= 0xff000000;
          }
        }

        BufferedImage image = new BufferedImage(128, 128, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0, 0, 128, 128, pixels, 0, 128);
        if (!ImageIO.write(image, "png", new File(output, texture.getId() + ".png"))) {
          throw new IOException("PNG encoder unavailable");
        }
      }

      System.out.println("Exported " + textures.getTextures().size() + " textures.");
    }
  }
}
