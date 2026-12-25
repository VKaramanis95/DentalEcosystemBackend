import { parseInput, sendData, type RouteHandler } from "@/platform/middleware/api-handler";
import { IdParams } from "@/platform/validation/id";
import { NotFoundError } from "@/platform/errors/app.errors";
import { notificationsService } from "../container";
import { NotificationListQuery, toNotificationResponse } from "../dtos/notifications.dto";

/**
 * The signed-in person's notifications. Notifications has no dependencies, so the route passes the signed-in user id
 * (from identity's requireAuth) in `currentUserId`; see `withUser` in the page routes.
 */
export type CurrentUser = (req: Parameters<RouteHandler>[0]) => Promise<string>;

export const listNotifications = (currentUser: CurrentUser): RouteHandler => async (req, res) => {
  const userId = await currentUser(req);
  const query = parseInput(NotificationListQuery, req.query);
  const { items, meta } = await notificationsService.list(userId, { page: query.page, limit: query.limit, unreadOnly: query.unread });
  sendData(res, 200, items.map(toNotificationResponse), { ...meta });
};

export const unreadNotificationCount = (currentUser: CurrentUser): RouteHandler => async (req, res) => {
  const userId = await currentUser(req);
  sendData(res, 200, { unread: await notificationsService.unreadCount(userId) });
};

export const markNotificationRead = (currentUser: CurrentUser): RouteHandler => async (req, res) => {
  const userId = await currentUser(req);
  const { id } = parseInput(IdParams, req.query);
  if (!(await notificationsService.markRead(userId, id))) throw new NotFoundError("Notification");
  sendData(res, 200, { unread: await notificationsService.unreadCount(userId) });
};

export const markAllNotificationsRead = (currentUser: CurrentUser): RouteHandler => async (req, res) => {
  const userId = await currentUser(req);
  await notificationsService.markAllRead(userId);
  sendData(res, 200, { unread: 0 });
};
