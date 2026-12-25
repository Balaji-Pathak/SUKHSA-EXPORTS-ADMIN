import "server-only";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Notification, type User } from "@/lib/schema";
import type { Actor } from "@/lib/api/errors";
import type { PanelRole } from "@/lib/access";

/**
 * In-app notifications (the bell). One document per recipient, so each person has their own
 * read / unread state. The bell polls GET /api/v1/notifications every few seconds.
 *
 * Sending never breaks the action that triggered it: failures are logged and ignored.
 */
export interface NewNotification {
  kind: string;
  title: string;
  body?: string | null;
  link: string;
}

async function insertFor(userIds: string[], n: NewNotification, actor?: Actor | null) {
  if (!userIds.length) return 0;
  const db = await getDb();
  const now = new Date();
  await db.collection<Notification>(COLLECTIONS.notifications).insertMany(
    userIds.map((userId) => ({ userId, ...n, body: n.body ?? null, actor: actor?.email ?? null, createdAt: now, readAt: null })),
  );
  return userIds.length;
}

/** Everyone active with one of these roles, except the person who caused it. */
export async function notifyRoles(roles: PanelRole[], n: NewNotification, actor?: Actor | null) {
  try {
    const db = await getDb();
    const users = await db
      .collection<User>(COLLECTIONS.users)
      .find({ role: { $in: roles }, active: true, _id: { $ne: actor?.id ?? "" } }, { projection: { _id: 1 } })
      .toArray();
    return await insertFor(users.map((u) => u._id), n, actor);
  } catch (err) {
    console.error("[notify] failed:", err);
    return 0;
  }
}

/** One specific person (e.g. a supervisor). */
export async function notifyUser(userId: string, n: NewNotification, actor?: Actor | null) {
  try {
    if (actor && actor.id === userId) return 0;
    return await insertFor([userId], n, actor);
  } catch (err) {
    console.error("[notify] failed:", err);
    return 0;
  }
}

/**
 * Which notifications a role may see. Payroll talk is between Accounts (admin) and the CEO; supervisors only
 * hear about work (over time, worker went home, taken over). Filtering on read also hides anything sent while
 * the person had another role.
 */
export function kindsFilter(role: string | undefined): Record<string, unknown> {
  if (role === "supervisor") return { kind: { $regex: "^((team|work|order)\\.|leave\\.decided$)" } };
  if (role === "admin" || role === "super_admin") return { kind: { $not: { $regex: "^(team|work)\\." } } };
  return { kind: "__none__" };
}

export async function listNotifications(userId: string, role: string | undefined, limit = 20) {
  const db = await getDb();
  const col = db.collection<Notification>(COLLECTIONS.notifications);
  const mine = { userId, ...kindsFilter(role) };
  const [items, unread] = await Promise.all([
    col.find(mine).sort({ createdAt: -1 }).limit(Math.min(limit, 50)).toArray(),
    col.countDocuments({ ...mine, readAt: null }),
  ]);
  return {
    unread,
    items: items.map((n) => ({ id: String(n._id), kind: n.kind, title: n.title, body: n.body ?? null, link: n.link, actor: n.actor ?? null, createdAt: n.createdAt, read: !!n.readAt })),
  };
}

/** Clear a person's bell: removes all of their own notifications (never anyone else's). */
export async function clearAll(userId: string) {
  const db = await getDb();
  const res = await db.collection<Notification>(COLLECTIONS.notifications).deleteMany({ userId });
  return { cleared: res.deletedCount };
}

/** Mark some (ids) or all of a person's notifications as read. Only ever touches their own. */
export async function markRead(userId: string, ids?: string[]) {
  const db = await getDb();
  const filter: Record<string, unknown> = { userId, readAt: null };
  if (ids?.length) filter._id = { $in: ids.filter((i) => ObjectId.isValid(i)).map((i) => new ObjectId(i)) };
  const res = await db.collection<Notification>(COLLECTIONS.notifications).updateMany(filter, { $set: { readAt: new Date() } });
  return { marked: res.modifiedCount };
}
