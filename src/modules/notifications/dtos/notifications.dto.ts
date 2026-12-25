import { z } from "zod";
import { paginationQuery } from "@/platform/validation/pagination";
import { NOTIFICATION_TYPE_NAMES, type NotificationRecord } from "../models/notification.model";

/** GET /api/v1/notifications?unread=true&page=&limit= */
export const NotificationListQuery = paginationQuery(["createdAt"]).extend({
  unread: z.enum(["true", "false"]).optional().transform((value) => value === "true"),
});

export const NotificationResponse = z.object({
  id: z.uuid(),
  /** The website turns type + data into text in the reader's language. */
  type: z.enum(NOTIFICATION_TYPE_NAMES as [string, ...string[]]),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
  /** Website path to open, without the language. */
  link: z.string(),
  read: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type NotificationResponse = z.infer<typeof NotificationResponse>;

export const UnreadCountResponse = z.object({ unread: z.number().int() });

export const toNotificationResponse = (n: NotificationRecord): NotificationResponse => ({
  id: n.id,
  type: n.type,
  data: n.data,
  link: n.link,
  read: n.readAt !== null,
  createdAt: n.createdAt.toISOString(),
});
