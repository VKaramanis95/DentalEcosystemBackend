import { requireAuth, requirePermission } from "@/modules/identity";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { commissionService } from "../container";
import { SetCommissionRequest, toBasisPoints, toCommissionRateResponse } from "../dtos/commission.dto";

/** GET /api/v1/commission → the rate in effect now (any signed-in user: owners see what they will receive). */
export const getCommission: RouteHandler = async (req, res) => {
  await requireAuth(req);
  sendData(res, 200, toCommissionRateResponse(await commissionService.current()));
};

/** GET /api/v1/commission/history → { current, history } – finance.manage */
export const getCommissionHistory: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "finance.manage");
  const [current, history] = await Promise.all([commissionService.current(), commissionService.history()]);
  sendData(res, 200, { current: toCommissionRateResponse(current), history: history.map(toCommissionRateResponse) });
};

/** PUT /api/v1/commission { percent, note? } → 200, the new rate – finance.manage. Applies to new requests. */
export const setCommission: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "finance.manage");
  const body = parseInput(SetCommissionRequest, req.body);
  sendData(res, 200, toCommissionRateResponse(await commissionService.set(actor, toBasisPoints(body.percent), body.note, metaFromNodeRequest(req))));
};
