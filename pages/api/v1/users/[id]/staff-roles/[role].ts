import { revokeStaffRole } from "@/controllers/admin-users.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/{id}/staff-roles/{role} – method → controller. */
export default apiRoute({ DELETE: revokeStaffRole });
