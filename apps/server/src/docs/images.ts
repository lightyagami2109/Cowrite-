import { and, count, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { images } from "../db/schema.js";
import { badRequest, HttpError } from "../lib/errors.js";

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/**
 * Checks the file's first bytes, not just the header the browser sent.
 * SVG is deliberately not allowed: it can contain scripts.
 */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export class ImagesService {
  constructor(
    private readonly db: Db,
    private readonly maxPerDoc: number,
  ) {}

  async save(docId: string, bytes: Uint8Array, createdBy: string): Promise<string> {
    const mime = sniffImageType(bytes);
    if (!mime) throw badRequest("Only PNG, JPEG, GIF and WebP images can be uploaded");
    const [row] = await this.db.select({ n: count() }).from(images).where(eq(images.docId, docId));
    if ((row?.n ?? 0) >= this.maxPerDoc) {
      throw new HttpError(409, "too_many_images", `A document can hold up to ${this.maxPerDoc} images`);
    }
    const [created] = await this.db
      .insert(images)
      .values({ docId, mime, size: bytes.byteLength, bytes, createdBy })
      .returning({ id: images.id });
    return created!.id;
  }

  async get(id: string) {
    const [row] = await this.db
      .select({ mime: images.mime, bytes: images.bytes })
      .from(images)
      .where(and(eq(images.id, id)))
      .limit(1);
    return row ?? null;
  }
}
