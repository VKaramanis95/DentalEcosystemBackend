import "@/composition/wiring";
import { listStaffAppointments } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/staff – method → controller. */
export default apiRoute({ GET: listStaffAppointments });
