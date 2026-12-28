import "@/composition/wiring";
import { listDentistReviews } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/dentists/{slug}/reviews – public: a dentist's reviews and rating. */
export default apiRoute({ GET: listDentistReviews });
