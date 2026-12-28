import "@/composition/wiring";
import { markAppointmentNoShow } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id}/no-show – the dentist marks that the patient did not come. */
export default apiRoute({ POST: markAppointmentNoShow });
