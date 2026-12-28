import "@/composition/wiring";
import { listMyAppointments } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/mine – the patient's visits. */
export default apiRoute({ GET: listMyAppointments });
