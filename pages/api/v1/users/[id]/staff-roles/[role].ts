import "@/composition/wiring";
import { revokeStaffRole } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/{id}/staff-roles/{role} – method → controller. */
export default apiRoute({ DELETE: revokeStaffRole });
