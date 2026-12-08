import { withAuth, ApiError } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { applyProductImport, previewProductImport } from "@/lib/inventory/import";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/v1/inventory/import   multipart form: file (.xlsx / .csv), mode = preview | apply, update = 1 | 0
 *   preview: what would be added and changed (nothing saved) · apply: saves it (never deletes)
 */
export const POST = withAuth(INVENTORY_MANAGE_ROLES, async (req, _ctx, actor) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "Send the file as a form upload");
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new ApiError(400, "Choose an Excel (.xlsx) or CSV file");
  const buf = Buffer.from(await file.arrayBuffer());
  const update = String(form.get("update") ?? "1") !== "0";
  return String(form.get("mode")) === "apply" ? applyProductImport(buf, file.name, actor, update) : previewProductImport(buf, file.name, update);
});
