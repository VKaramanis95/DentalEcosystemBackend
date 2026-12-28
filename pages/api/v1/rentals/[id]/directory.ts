import "@/composition/wiring";
import { setRentalDirectory } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/{id}/directory – the renter shows these days in "Find a dentist". */
export default apiRoute({ PUT: setRentalDirectory });
