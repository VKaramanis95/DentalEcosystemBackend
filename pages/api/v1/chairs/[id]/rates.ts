import { setChairRates } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chairs/{id}/rates – method → controller. */
export default apiRoute({ PUT: setChairRates });
