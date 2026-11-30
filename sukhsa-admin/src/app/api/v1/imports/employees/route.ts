import { withAuth, ApiError } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { applyEmployeeImport, previewEmployeeImport } from "@/lib/sheets/employee-import";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/imports/employees   multipart form: file (.xlsx or .csv), mode = "preview" | "apply"
 *   preview: new employees and changed fields (nothing saved) · apply: saves them (never deletes)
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
  return String(form.get("mode")) === "apply" ? applyEmployeeImport(buf, file.name, actor) : previewEmployeeImport(buf, file.name);
});
