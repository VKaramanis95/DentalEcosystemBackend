import "@/composition/wiring";
import { bookAppointment } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments – a patient books a free time (confirmed at once). */
export default apiRoute({ POST: bookAppointment });
