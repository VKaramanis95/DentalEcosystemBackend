import { getMyLicence, submitMyLicence } from "@/controllers/licences.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/me/licence – method → controller. */
export default apiRoute({ GET: getMyLicence, PUT: submitMyLicence });
