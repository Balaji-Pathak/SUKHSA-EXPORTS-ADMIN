import "server-only";
import { Binary, ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Order, type OrderPhoto } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";

/**
 * Photos of faulty parts on an order's replacement lines. The browser shrinks each photo (about 1600 px, JPEG) before
 * sending it, so one photo is a few hundred KB; it is kept in its own collection and the order keeps only its id.
 * Only staff (signed in) can add or see them.
 */
export const PHOTO_MAX_BYTES = 2_000_000;

const photos = async () => (await getDb()).collection<OrderPhoto>(COLLECTIONS.orderPhotos);
const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{24}$/.test(id);

/** The real type from the file's first bytes (never trust the name or the browser's type). */
function imageType(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function savePhoto(buf: Buffer, actor: Actor) {
  if (!buf.length) throw new ApiError(400, "Choose a photo");
  if (buf.length > PHOTO_MAX_BYTES) throw new ApiError(413, "The photo is too big. Please choose a smaller one.");
  const type = imageType(buf);
  if (!type) throw new ApiError(400, "Use a JPG, PNG or WebP photo");
  const doc: OrderPhoto = { _id: new ObjectId(), data: new Binary(buf), type, size: buf.length, createdBy: { id: actor.id, email: actor.email }, createdAt: new Date() };
  await (await photos()).insertOne(doc);
  return { id: doc._id.toHexString(), size: doc.size };
}

export async function getPhoto(id: string) {
  if (!isId(id)) throw notFound("Photo");
  const p = await (await photos()).findOne({ _id: new ObjectId(id) });
  if (!p) throw notFound("Photo");
  return { type: p.type, bytes: Buffer.from(p.data.buffer) };
}

/** Every photo id given must be a saved photo (so an order never points at nothing). */
export async function checkPhotos(ids: string[]) {
  const want = [...new Set(ids)];
  if (!want.length) return;
  if (!want.every(isId)) throw new ApiError(400, "A replacement photo is missing. Please add it again.");
  const n = await (await photos()).countDocuments({ _id: { $in: want.map((x) => new ObjectId(x)) } });
  if (n !== want.length) throw new ApiError(400, "A replacement photo is missing. Please add it again.");
}

/** The photo ids on an order's replacement lines. */
export const photoIdsOf = (items: Pick<Order["items"][number], "replacements">[]) => items.flatMap((it) => (it.replacements ?? []).map((r) => r.photoId).filter(isId));

/** Remove photos no order points at any more (a replacement or its photo was removed, or the order was deleted). */
export async function dropUnusedPhotos(ids: string[]) {
  const list = [...new Set(ids.filter(isId))];
  if (!list.length) return;
  const db = await getDb();
  const used = await db.collection<Order>(COLLECTIONS.orders).distinct("items.replacements.photoId", { "items.replacements.photoId": { $in: list } });
  const unused = list.filter((x) => !used.includes(x));
  if (unused.length) await (await photos()).deleteMany({ _id: { $in: unused.map((x) => new ObjectId(x)) } });
}
