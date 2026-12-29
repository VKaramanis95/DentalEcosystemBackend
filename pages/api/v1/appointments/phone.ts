import "@/composition/wiring";
import { getMyPhone, setMyPhone } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/phone – method → controller. */
export default apiRoute({ GET: getMyPhone, PUT: setMyPhone });
