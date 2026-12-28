import "@/composition/wiring";
import { setChairRates } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chairs/{id}/rates – method → controller. */
export default apiRoute({ PUT: setChairRates });
