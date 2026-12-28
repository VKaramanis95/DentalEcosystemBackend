import "@/composition/wiring";
import { getCommission, setCommission } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/commission – the platform's commission on chair rentals (GET: signed in; PUT: finance.manage). */
export default apiRoute({ GET: getCommission, PUT: setCommission });
