import "@/composition/wiring";
import { getPublicDentist } from "@/modules/directory";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/dentists/{slug} – a listed dentist's public profile. */
export default apiRoute({ GET: getPublicDentist });
