import "@/composition/wiring";
import { getRescheduleTimes } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id}/reschedule-times – method → controller. */
export default apiRoute({ GET: getRescheduleTimes });
