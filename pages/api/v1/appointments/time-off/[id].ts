import "@/composition/wiring";
import { removeTimeOff } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/time-off/{id} – remove time off. */
export default apiRoute({ DELETE: removeTimeOff });
