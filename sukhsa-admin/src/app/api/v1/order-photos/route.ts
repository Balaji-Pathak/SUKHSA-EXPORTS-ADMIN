import { withAuth, ApiError } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { savePhoto } from "@/lib/services/order-photos";

export const dynamic = "force-dynamic";

/** POST /api/v1/order-photos  multipart: file (a photo of the faulty part, shrunk in the browser)  -> { id } */
export const POST = withAuth(ORDER_ROLES, async (req, _ctx, actor) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "Send the photo as a form upload");
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) throw new ApiError(400, "Choose a photo");
  return savePhoto(Buffer.from(await file.arrayBuffer()), actor);
});
