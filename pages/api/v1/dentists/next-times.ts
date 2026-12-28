import "@/composition/wiring";
import { getNextTimes } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/dentists/next-times – public: the first free times of each dentist on a results page. */
export default apiRoute({ GET: getNextTimes });
