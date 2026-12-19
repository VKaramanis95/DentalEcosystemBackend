import { getMyDentistProfile, saveMyDentistProfile } from "@/controllers/dentist-profiles.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/users/me/dentist-profile – method → controller. */
export default apiRoute({ GET: getMyDentistProfile, PUT: saveMyDentistProfile });
