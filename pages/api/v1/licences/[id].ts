import "@/composition/wiring";
import { reviewLicence } from "@/modules/verification";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/licences/{id} – method → controller. */
export default apiRoute({ PATCH: reviewLicence });
