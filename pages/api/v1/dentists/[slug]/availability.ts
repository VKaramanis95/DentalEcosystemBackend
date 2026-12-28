import "@/composition/wiring";
import { getAvailability } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/dentists/{slug}/availability – public: free starts of one service at one address. */
export default apiRoute({ GET: getAvailability });
