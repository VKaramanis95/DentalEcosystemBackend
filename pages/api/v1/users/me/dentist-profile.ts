import "@/composition/wiring";
import { getMyDentistProfile, saveMyDentistProfile } from "@/modules/profiles";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/dentist-profile – method → controller. */
export default apiRoute({ GET: getMyDentistProfile, PUT: saveMyDentistProfile });
