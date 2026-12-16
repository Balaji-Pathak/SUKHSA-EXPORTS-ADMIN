import { withAuth, ApiError } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { applyCostImport, previewCostImport } from "@/lib/sheets/production-cost-sheet";
import { refreshProductionSheetLater } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/v1/production-cost/import  multipart: file (.xlsx / .csv), mode = preview | apply. Only adds; never changes or deletes. */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "Send the file as a form upload");
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new ApiError(400, "Choose an Excel (.xlsx) or CSV file");
  const buf = Buffer.from(await file.arrayBuffer());
  if (String(form.get("mode")) !== "apply") return previewCostImport(buf, file.name);
  const res = await applyCostImport(buf, file.name, actor);
  if (res.created) refreshProductionSheetLater(res.months, actor);
  return res;
});
