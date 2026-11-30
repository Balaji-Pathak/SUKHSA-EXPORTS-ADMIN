import { withAuth } from "@/lib/api/http";
import { GATE_ROLES } from "@/lib/access";
import { gateBoard } from "@/lib/services/gate";

/** GET /api/v1/gate  -> active employees with today's In / Pause / Out state */
export const GET = withAuth(GATE_ROLES, async () => gateBoard());
