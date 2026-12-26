import { withAuth, ApiError } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { applyBomImport, previewBomImport } from "@/lib/services/boms";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/v1/boms/import  multipart: file (.xlsx / .csv), mode = preview | apply. Only adds new BOMs; never changes or deletes. */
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
  return String(form.get("mode")) === "apply" ? applyBomImport(buf, file.name, actor) : previewBomImport(buf, file.name);
});
