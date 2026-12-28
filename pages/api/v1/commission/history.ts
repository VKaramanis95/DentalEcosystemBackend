import "@/composition/wiring";
import { getCommissionHistory } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/commission/history – every change of the commission (finance.manage). */
export default apiRoute({ GET: getCommissionHistory });
