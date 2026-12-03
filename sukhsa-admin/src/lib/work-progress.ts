/**
 * Work completion rules, shared by the server (validation) and the browser (live warnings), so both agree.
 *   Not started   -> 0 pieces done
 *   Partially done -> some pieces done, fewer than allotted (needs the allotted total)
 *   Done          -> all allotted pieces done
 * Completed pieces can never be more than the allotted total. Reaching the total makes the work Done.
 */

export type WorkProgress = "not_started" | "partial" | "done";

export const PROGRESS_LABEL: Record<WorkProgress, string> = {
  not_started: "Not started",
  partial: "Partially done",
  done: "Done",
};

export const MAX_PIECES = 1_000_000;

/** "Manufacturing chakki 20 pieces" -> 20 ("pc", "pcs", "piece(s)", "nos" count); null if no such number. */
export function piecesFromDescription(description: string): number | null {
  const m = description.match(/(\d[\d,]*)\s*(?:pcs?\b|pieces?\b|piece\b|nos?\b|nag\b)/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isInteger(n) && n > 0 && n <= MAX_PIECES ? n : null;
}

/** Completion of a record; older records (before tracking) are worked out from their status. */
export function progressOf(t: { status: "planned" | "done"; progress?: WorkProgress; completedPieces?: number }): WorkProgress {
  if (t.status === "done") return "done";
  if (t.progress === "partial" || (t.completedPieces ?? 0) > 0) return "partial";
  return "not_started";
}

export type ProgressResult = { ok: true; progress: WorkProgress; completedPieces: number; autoDone: boolean } | { ok: false; error: string };

/**
 * Check a completion update and return what to save.
 * total: allotted pieces (null = not given). completed: pieces done (only used for "partial").
 */
export function resolveProgress(progress: WorkProgress, completed: number | null | undefined, total: number | null | undefined): ProgressResult {
  const t = total ?? null;
  if (t !== null && (!Number.isInteger(t) || t < 1 || t > MAX_PIECES)) return { ok: false, error: "Total pieces must be a whole number of 1 or more" };
  if (progress === "not_started") return { ok: true, progress, completedPieces: 0, autoDone: false };
  if (progress === "done") return { ok: true, progress, completedPieces: t ?? Math.max(0, completed ?? 0), autoDone: false };
  // partially done
  if (t === null) return { ok: false, error: "Enter the total pieces allotted, so the pieces done can be compared with it" };
  const c = completed ?? null;
  if (c === null || !Number.isInteger(c) || c < 0) return { ok: false, error: "Enter how many pieces are done (a whole number)" };
  if (c > t) return { ok: false, error: `Pieces done (${c}) can't be more than the ${t} allotted` };
  if (c === 0) return { ok: false, error: "0 pieces done means Not started. Enter the pieces done, or choose Not started" };
  if (c === t) return { ok: true, progress: "done", completedPieces: c, autoDone: true };
  return { ok: true, progress: "partial", completedPieces: c, autoDone: false };
}

/** Pieces still to do (null when no total was given). */
export const pendingPieces = (completed: number, total: number | null | undefined) => (total ? Math.max(0, total - completed) : null);
