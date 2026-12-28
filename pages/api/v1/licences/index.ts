import "@/composition/wiring";
import { listLicences } from "@/modules/verification";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/licences – method → controller. */
export default apiRoute({ GET: listLicences });
