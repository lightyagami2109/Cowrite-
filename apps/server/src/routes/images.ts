import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { ImagesService } from "../docs/images.js";
import { notFound, parse } from "../lib/errors.js";

/**
 * Serves uploaded images. No login needed: an <img> tag cannot send the
 * access token, so the random 122-bit id in the URL is what protects it
 * (the same approach Google Docs and Notion use for embedded images).
 */
export async function imageRoutes(app: FastifyInstance, { images }: { images: ImagesService }) {
  app.get("/api/images/:imageId", async (req, reply) => {
    const { imageId } = parse(z.object({ imageId: z.uuid() }), req.params);
    const image = await images.get(imageId);
    if (!image) throw notFound("Image not found");
    reply
      .type(image.mime)
      .header("cache-control", "public, max-age=31536000, immutable")
      // Even if a file were crafted to look like HTML, the browser will not run it.
      .header("content-security-policy", "default-src 'none'; sandbox")
      .header("content-disposition", "inline");
    return Buffer.from(image.bytes);
  });
}
