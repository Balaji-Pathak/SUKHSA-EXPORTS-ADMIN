import { withAuth, ApiError } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { applyWorkImport, previewWorkImport } from "@/lib/sheets/work-log-sheet";
import { refreshWorkLogSheetLater } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/v1/work-log/import  multipart: file (.xlsx / .csv), mode = preview | apply. Only adds; never changes or deletes. */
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
  if (String(form.get("mode")) !== "apply") return previewWorkImport(buf, file.name);
  const res = await applyWorkImport(buf, file.name, actor);
  if (res.created) refreshWorkLogSheetLater(res.months, actor);
  return res;
});
