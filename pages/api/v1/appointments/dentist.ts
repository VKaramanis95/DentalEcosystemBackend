import "@/composition/wiring";
import { listDentistAppointments } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/dentist – the dentist's visits at every address. */
export default apiRoute({ GET: listDentistAppointments });
