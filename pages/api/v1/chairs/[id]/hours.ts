import "@/composition/wiring";
import { setChairHours } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chairs/{id}/hours – when the chair can be rented (owner). */
export default apiRoute({ PUT: setChairHours });
