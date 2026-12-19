import { listLicences } from "@/controllers/licences.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/licences – method → controller. */
export default apiRoute({ GET: listLicences });
