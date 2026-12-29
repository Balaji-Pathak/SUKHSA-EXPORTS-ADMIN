import { withAuth, ApiError } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { removeLogo, saveLogo } from "@/lib/services/settings";

export const dynamic = "force-dynamic";

/** POST multipart: file (PNG, shrunk in the browser) -> { width, height }.  DELETE -> back to the built-in logo.  (CEO and Admin) */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "Send the logo as a form upload");
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new ApiError(400, "Choose an image");
  return saveLogo(Buffer.from(await file.arrayBuffer()), actor);
});
export const DELETE = withAuth(ADMIN_ROLES, async (_req, _ctx, actor) => removeLogo(actor));
