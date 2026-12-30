import { withAuth } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { exitSettlement } from "@/lib/services/hr";

/** GET -> full & final summary of an exit (nothing is paid by it). */
export const GET = withAuth<{ id: string }>(ADMIN_ROLES, async (_req, { params }) => exitSettlement(params.id));
