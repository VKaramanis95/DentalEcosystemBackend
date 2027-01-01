import { MailRejectedError } from "@/platform/utils/mailer";
import { describe, expect, it, vi } from "vitest";
import { NotificationsService } from "@/modules/notifications/services/notifications.service";
import type { NewNotification, NotificationsRepository, PendingEmail } from "@/modules/notifications/repositories/notifications.repository";
import type { NotificationRecord } from "@/modules/notifications/models/notification.model";

const NOW = new Date("2027-01-10T10:00:00Z");

class InMemoryNotifications implements NotificationsRepository {
  rows: (NotificationRecord & { emailWanted: boolean; emailedAt: Date | null; emailClaimedAt: Date | null })[] = [];
  staff = new Map<string, string[]>();
  async createMany(rows: NewNotification[]) {
    for (const row of rows) this.rows.push({ ...row, id: `00000000-0000-4000-8000-${String(this.rows.length + 1).padStart(12, "0")}`, readAt: null, createdAt: new Date(NOW.getTime() + this.rows.length), emailedAt: null, emailClaimedAt: null });
  }
  async list(userId: string, query: { unreadOnly: boolean; skip: number; take: number }) {
    const mine = this.rows.filter((row) => row.userId === userId && (!query.unreadOnly || !row.readAt)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return { items: mine.slice(query.skip, query.skip + query.take), total: mine.length };
  }
  async countUnread(userId: string) {
    return this.rows.filter((row) => row.userId === userId && !row.readAt).length;
  }
  async markRead(userId: string, id: string, now: Date) {
    const row = this.rows.find((item) => item.id === id && item.userId === userId);
    if (!row) return false;
    row.readAt ??= now;
    return true;
  }
  async markAllRead(userId: string, now: Date) {
    let count = 0;
    for (const row of this.rows) if (row.userId === userId && !row.readAt) { row.readAt = now; count += 1; }
    return count;
  }
  async staffUserIds(roles: readonly string[]) {
    return [...new Set(roles.flatMap((role) => this.staff.get(role) ?? []))];
  }
  async claimEmails(limit: number, now: Date, staleBefore: Date): Promise<PendingEmail[]> {
    const free = this.rows.filter((row) => row.emailWanted && !row.emailedAt && (!row.emailClaimedAt || row.emailClaimedAt < staleBefore)).slice(0, limit);
    for (const row of free) row.emailClaimedAt = now;
    return free.map((row) => ({ id: row.id, type: row.type, data: row.data, link: row.link, email: `${row.userId}@test.gr`, name: row.userId === "en-user" ? "Μαρία Παπαδοπούλου" : "Test", locale: row.userId === "en-user" ? "en" : "el" }));
  }
  async releaseEmails(ids: string[]) {
    for (const row of this.rows) if (ids.includes(row.id) && !row.emailedAt) row.emailClaimedAt = null;
  }
  async markEmailed(ids: string[], now: Date) {
    for (const row of this.rows) if (ids.includes(row.id)) {
      row.emailedAt = now;
      row.emailClaimedAt = null;
    }
  }
}

describe("notifications", () => {
  const setup = () => {
    const repository = new InMemoryNotifications();
    return { repository, service: new NotificationsService({ notifications: repository, now: () => NOW }) };
  };

  it("notifies each person once, and staff by role without the person who caused it", async () => {
    const { repository, service } = setup();
    await service.toUsers(["a", "a", "b"], { type: "RENTAL_REQUESTED", data: { code: "Chair 1" }, link: "/x" });
    expect(repository.rows.map((row) => row.userId)).toEqual(["a", "b"]);
    expect(repository.rows[0]).toMatchObject({ type: "RENTAL_REQUESTED", data: { code: "Chair 1" }, link: "/x", emailWanted: true });

    repository.staff.set("SUPER_ADMIN", ["boss", "dentist-admin"]).set("VERIFICATION_ADMIN", ["checker", "boss"]);
    await service.toStaff(["SUPER_ADMIN", "VERIFICATION_ADMIN"], { type: "ADMIN_LICENCE_SUBMITTED", link: "/admin/verification" }, undefined, "dentist-admin");
    expect(repository.rows.slice(2).map((row) => row.userId)).toEqual(["boss", "checker"]);
    expect(repository.rows[2]!.emailWanted).toBe(false);
  });

  it("lists my notifications with the unread count, and marks only my own read", async () => {
    const { service } = setup();
    await service.toUsers(["me"], { type: "LICENCE_APPROVED", link: "/v" });
    await service.toUsers(["me"], { type: "RENTAL_ACCEPTED", link: "/r" });
    await service.toUsers(["other"], { type: "RENTAL_ACCEPTED", link: "/r" });
    const { items, meta } = await service.list("me", { page: 1, limit: 20 });
    expect(items.map((item) => item.type)).toEqual(["RENTAL_ACCEPTED", "LICENCE_APPROVED"]);
    expect(meta).toMatchObject({ total: 2, unread: 2 });

    const others = (await service.list("other", { page: 1, limit: 20 })).items[0]!;
    expect(await service.markRead("me", others.id)).toBe(false);
    expect(await service.markRead("me", items[0]!.id)).toBe(true);
    expect(await service.unreadCount("me")).toBe(1);
    expect((await service.list("me", { page: 1, limit: 20, unreadOnly: true })).items.map((item) => item.type)).toEqual(["LICENCE_APPROVED"]);
    expect(await service.markAllRead("me")).toBe(1);
    expect(await service.unreadCount("other")).toBe(1);
  });

  it("keeps important ones in the email outbox until emails are switched on", async () => {
    const { repository, service } = setup();
    await service.toUsers(["me"], { type: "RENTAL_DECLINED", data: { code: "Chair 1", reason: "Full" }, link: "/dashboard/dentist/locations?view=rentals" });
    await service.toUsers(["me"], { type: "RENTAL_REVIEWED", link: "/r" });
    const sent: { to: string; subject: string; text: string }[] = [];
    const mailer = { send: async (message: { to: string; subject: string; text: string }) => void sent.push(message) };

    expect(await service.sendPendingEmails(mailer, { enabled: false, websiteUrl: "https://dental.gr" })).toBe(0);
    expect(sent).toHaveLength(0);

    expect(await service.sendPendingEmails(mailer, { enabled: true, websiteUrl: "https://dental.gr" })).toBe(1);
    expect(sent[0]).toMatchObject({ to: "me@test.gr", subject: "Το αίτημα ενοικίασης απορρίφθηκε" });
    expect(sent[0]!.text).toContain("https://dental.gr/gr/el/dashboard/dentist/locations?view=rentals");
    expect(sent[0]!.text).toContain("Αιτιολογία: Full");
    expect(repository.rows[0]!.emailedAt).toEqual(NOW);
    // Nothing is sent twice.
    expect(await service.sendPendingEmails(mailer, { enabled: true, websiteUrl: "https://dental.gr" })).toBe(0);
  });

  it("writes each email in its reader's language and keeps going when one fails (29 Dec 2026)", async () => {
    const { repository, service } = setup();
    await service.toUsers(["en-user"], {
      type: "APPOINTMENT_CONFIRMED",
      data: { startsAt: "2026-12-31T07:30:00.000Z", service: "CHECKUP", dentist: "Γιώργος Δημάκης", clinic: "Οδοντιατρείο Δημάκη" },
      link: "/dashboard/client/appointments",
    });
    await service.toUsers(["refused"], { type: "RENTAL_DECLINED", data: { reason: "Full" }, link: "/r" });
    await service.toUsers(["down"], { type: "RENTAL_DECLINED", data: { reason: "Full" }, link: "/r" });
    const sent: { to: string; subject: string; text: string }[] = [];
    const mailer = {
      send: async (message: { to: string; subject: string; text: string }) => {
        if (message.to.startsWith("refused")) throw new MailRejectedError("bad address");
        if (message.to.startsWith("down")) throw new Error("timeout");
        sent.push(message);
      },
    };
    expect(await service.sendPendingEmails(mailer, { enabled: true, websiteUrl: "https://dental.gr" })).toBe(2);
    expect(sent[0]).toMatchObject({ subject: "Your appointment is confirmed" });
    expect(sent[0]!.text).toContain("Hello Maria Papadopoulou,");
    expect(sent[0]!.text).toContain("Date and time: Thursday, 31 December 2026 at 09:30");
    expect(sent[0]!.text).toContain("Service: Check-up");
    expect(sent[0]!.text).toContain("Dentist: Giorgos Dimakis");
    expect(sent[0]!.text).toContain("https://dental.gr/gr/en/dashboard/client/appointments");
    // The refused address is not tried again; the one that timed out waits for the next run.
    expect(repository.rows.filter((row) => !row.emailedAt).map((row) => row.userId)).toEqual(["down"]);
  });

  it("sends the emails right after the notifications, once, and the endpoint finds nothing left (30 Dec 2026)", async () => {
    vi.useFakeTimers();
    try {
      const repository = new InMemoryNotifications();
      const sent: string[] = [];
      const mailer = { send: async (message: { to: string }) => void sent.push(message.to) };
      const service = new NotificationsService({ notifications: repository, now: () => NOW, instantEmails: { mailer, websiteUrl: "https://dental.gr", delayMs: 10 } });
      await service.toUsers(["patient"], { type: "APPOINTMENT_CONFIRMED", data: {}, link: "/a" });
      await service.toUsers(["dentist"], { type: "APPOINTMENT_BOOKED", data: {}, link: "/b" });
      expect(sent).toEqual([]);
      await vi.advanceTimersByTimeAsync(20);
      expect(sent.sort()).toEqual(["dentist@test.gr", "patient@test.gr"]);
      // The endpoint at the same time does not send them again.
      expect(await service.sendPendingEmails(mailer, { enabled: true, websiteUrl: "https://dental.gr" })).toBe(0);
      expect(sent).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never sends an email twice when two runs meet, and gives a failed one back to the queue (30 Dec 2026)", async () => {
    const { repository, service } = setup();
    await service.toUsers(["a", "b", "flaky"], { type: "APPOINTMENT_CONFIRMED", data: {}, link: "/a" });
    const sent: string[] = [];
    let flakyDown = true;
    const mailer = {
      send: async (message: { to: string }) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (message.to.startsWith("flaky") && flakyDown) throw new Error("timeout");
        sent.push(message.to);
      },
    };
    const options = { enabled: true, websiteUrl: "https://dental.gr" };
    const [first, second] = await Promise.all([service.sendPendingEmails(mailer, options), service.sendPendingEmails(mailer, options)]);
    expect(first + second).toBe(2);
    expect(sent.sort()).toEqual(["a@test.gr", "b@test.gr"]);
    expect(repository.rows.find((row) => row.userId === "flaky")).toMatchObject({ emailedAt: null, emailClaimedAt: null });
    flakyDown = false;
    expect(await service.sendPendingEmails(mailer, options)).toBe(1);
    expect(sent).toContain("flaky@test.gr");
  });
});

