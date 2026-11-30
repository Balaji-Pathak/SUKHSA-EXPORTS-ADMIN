import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type User } from "@/lib/schema";

/**
 * Supervisors. There are no fixed teams: any supervisor can allot work to any worker
 * (see work.ts), and supervisors see every active worker.
 */
export async function listSupervisors() {
  const db = await getDb();
  const sups = await db
    .collection<User>(COLLECTIONS.users)
    .find({ role: "supervisor" }, { projection: { email: 1, displayName: 1, active: 1 } })
    .sort({ email: 1 })
    .toArray();
  return sups.map((s) => ({ id: s._id, email: s.email ?? "", name: s.displayName || s.email || s._id, active: s.active }));
}
