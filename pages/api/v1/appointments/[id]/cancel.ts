import "@/composition/wiring";
import { cancelAppointment } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id}/cancel – the patient or the dentist cancels, until the start. */
export default apiRoute({ POST: cancelAppointment });
