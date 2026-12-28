import "@/composition/wiring";
import { getMyLicence, submitMyLicence } from "@/modules/verification";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/licence – method → controller. */
export default apiRoute({ GET: getMyLicence, PUT: submitMyLicence });
