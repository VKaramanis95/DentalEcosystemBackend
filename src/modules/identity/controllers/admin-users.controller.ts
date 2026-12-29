import {
  ListUsersQuery,
  StaffRoleParams,
  StaffRoleRequest,
  UpdateStatusRequest,
  UpdateVerificationRequest,
  UserIdParams,
  toAdminUserResponse,
} from "../dtos/admin-users.dto";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";
import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { requireAuth } from "../middleware/require-auth";
import { requirePermission } from "../middleware/require-permission";
import { adminUsersService } from "../container";

/**
 * Admin panel: staff manage user accounts. Ported from the NestJS UsersController.
 * Every endpoint needs an ACTIVE staff account with the listed permission.
 * Errors on all endpoints: 400 VALIDATION_ERROR, 401 UNAUTHORIZED, 403 FORBIDDEN, 404 NOT_FOUND.
 */

/** GET /api/v1/users?page&limit – permission users.read → 200 { data: AdminUserResponse[], meta } */
export const listUsers: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "users.read");
  const query = parseInput(ListUsersQuery, req.query);
  const { items, meta } = await adminUsersService.list(actor, { page: query.page, limit: query.limit }, { q: query.q, accountType: query.accountType, status: query.status });
  sendData(res, 200, items.map(toAdminUserResponse), { ...meta });
};

/** GET /api/v1/users/{id} – permission users.read → 200 { data: AdminUserResponse } */
export const getUser: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "users.read");
  const { id } = parseInput(UserIdParams, req.query);
  const user = await adminUsersService.get(actor, id);
  sendData(res, 200, toAdminUserResponse(user));
};

/**
 * PATCH /api/v1/users/{id}/status – permission users.manage
 * Body: { status } → 200 { data: AdminUserResponse }. 400 for a same/invalid transition or own account.
 */
export const changeUserStatus: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "users.manage");
  const { id } = parseInput(UserIdParams, req.query);
  const { status } = parseInput(UpdateStatusRequest, req.body);
  const { user, effects } = await adminUsersService.changeStatusWithEffects(actor, id, status, metaFromNodeRequest(req));
  // What else ended because the account can no longer be used: upcoming visits, chair rentals, waiting rental requests.
  sendData(res, 200, toAdminUserResponse(user), {
    appointmentsCancelled: effects.appointmentsCancelled ?? 0,
    rentalsCancelled: effects.rentalsCancelled ?? 0,
    rentalRequestsClosed: effects.rentalRequestsClosed ?? 0,
  });
};

/** PATCH /api/v1/users/{id}/verification – permission verification.review. Body: { verificationStatus } */
export const setUserVerification: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "verification.review");
  const { id } = parseInput(UserIdParams, req.query);
  const { verificationStatus } = parseInput(UpdateVerificationRequest, req.body);
  const user = await adminUsersService.setVerification(actor, id, verificationStatus, metaFromNodeRequest(req));
  sendData(res, 200, toAdminUserResponse(user));
};

/** POST /api/v1/users/{id}/staff-roles – permission staff.manage. Body: { role } → 201. 409 if already held. */
export const assignStaffRole: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "staff.manage");
  const { id } = parseInput(UserIdParams, req.query);
  const { role } = parseInput(StaffRoleRequest, req.body);
  const user = await adminUsersService.assignStaffRole(actor, id, role, metaFromNodeRequest(req));
  sendData(res, 201, toAdminUserResponse(user));
};

/** DELETE /api/v1/users/{id}/staff-roles/{role} – permission staff.manage → 200. 404 if not held. */
export const revokeStaffRole: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "staff.manage");
  const { id, role } = parseInput(StaffRoleParams, req.query);
  const user = await adminUsersService.revokeStaffRole(actor, id, role, metaFromNodeRequest(req));
  sendData(res, 200, toAdminUserResponse(user));
};

/** DELETE /api/v1/users/{id} – permission staff.manage → 200 { data: { deleted: true } } */
export const deleteUser: RouteHandler = async (req, res) => {
  const { user: actor } = await requireAuth(req);
  requirePermission(actor, "staff.manage");
  const { id } = parseInput(UserIdParams, req.query);
  await adminUsersService.delete(actor, id, metaFromNodeRequest(req));
  sendData(res, 200, { deleted: true });
};
