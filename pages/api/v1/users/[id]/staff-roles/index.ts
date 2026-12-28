import "@/composition/wiring";
import { assignStaffRole } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/{id}/staff-roles – method → controller. */
export default apiRoute({ POST: assignStaffRole });
