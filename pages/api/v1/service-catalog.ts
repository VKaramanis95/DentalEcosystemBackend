import "@/composition/wiring";
import { getServiceCatalog } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/service-catalog – fixed list of dental services. */
export default apiRoute({ GET: getServiceCatalog });
