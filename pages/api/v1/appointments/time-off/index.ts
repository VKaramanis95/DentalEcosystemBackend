import "@/composition/wiring";
import { addTimeOff, listTimeOff } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/time-off – the dentist's time off. */
export default apiRoute({ GET: listTimeOff, POST: addTimeOff });
