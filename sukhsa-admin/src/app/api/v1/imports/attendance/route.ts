import { withAuth, ApiError } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { applyImport, previewImport } from "@/lib/sheets/import";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/imports/attendance   multipart form: file (.xlsx or .csv), mode = "preview" | "apply"
 *   preview: what would be added / changed per employee and month, plus any problems found (nothing saved)
 *   apply:   saves the days (create or update only; frozen payroll months are skipped)
 */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "Send the file as a form upload");
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new ApiError(400, "Choose an Excel (.xlsx) or CSV file");
  const buf = Buffer.from(await file.arrayBuffer());
  const mode = String(form.get("mode") ?? "preview");
  return mode === "apply" ? applyImport(buf, file.name, actor) : previewImport(buf, file.name);
});
