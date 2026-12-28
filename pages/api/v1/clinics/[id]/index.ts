import "@/composition/wiring";
import { deleteClinic, updateClinic } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/clinics/{id} – method → controller. */
export default apiRoute({ PATCH: updateClinic, DELETE: deleteClinic });
