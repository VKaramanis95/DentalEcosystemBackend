import { beforeEach, describe, expect, it } from "vitest";
import { ChairsService, type ChairInput } from "@/modules/rent-a-chair/services/chairs.service";
import { RentalsService } from "@/modules/rent-a-chair/services/rentals.service";
import { toRentalResponse } from "@/modules/rent-a-chair/dtos/rentals.dto";
import type { ChairRateInput } from "@/modules/rent-a-chair/models/chair.model";
import { PracticesService } from "@/modules/practices/services/practices.service";
import { FakeAudit, FakeNotifier, InMemoryChairsRepository, InMemoryPracticesRepository, InMemoryRentalsRepository, InMemoryReviewsRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff, buildUser } from "../../helpers/users";

const NOW = new Date("2027-01-05T10:00:00.000Z");
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const RENTER_ID = "22222222-2222-4222-8222-222222222222";
const SECOND_ID = "33333333-3333-4333-8333-333333333333";
const verified = (id: string) => buildUser({ id, accountType: "DENTIST", verificationStatus: "VERIFIED" });
const address = { addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", chairCount: 3, phone: "+30 210 1234567" };
const chairInput: ChairInput & { rates: ChairRateInput[] } = {
  code: "Chair 1",
  description: "Bright surgery with a modern chair and full suction.",
  conditions: "",
  exclusions: "",
  facilities: [],
  rates: [
    { unit: "HOUR", priceMinor: 2500, minimumUnits: 2, taxIncluded: true },
    { unit: "DAY", priceMinor: 8000, minimumUnits: 1, taxIncluded: true },
  ],
};
const threeDays = { period: { unit: "DAY" as const, startDate: "2027-01-12", endDate: "2027-01-14" }, message: "Endodontics, own microscope." };
const morning = { period: { unit: "HOUR" as const, date: "2027-01-13", startHour: 9, endHour: 13 } };

describe("RentalsService", () => {
  /** The clinic is open every day 07:00–22:00; the chair is offered every day 08:00–21:00 unless a test changes it. */
  const openingWeek = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, intervals: [{ opensAt: 420, closesAt: 1320 }] }));
  let practices: InMemoryPracticesRepository;
  let chairs: InMemoryChairsRepository;
  let rentals: InMemoryRentalsRepository;
  let reviews: InMemoryReviewsRepository;
  let audit: FakeAudit;
  let practicesService: PracticesService;
  let chairsService: ChairsService;
  let service: RentalsService;
  let now: Date;
  const owner = verified(OWNER_ID);
  const renter = verified(RENTER_ID);
  const second = verified(SECOND_ID);
  const admin = buildStaff(["VERIFICATION_ADMIN"]);

  let notify = new FakeNotifier();
  /** The platform's commission at the time of the request (basis points). */
  let commission = 0;

  async function publishedChair() {
    const { organization, location } = await practicesService.createClinic(owner, { publicName: "Smile Marousi", location: address });
    await practicesService.reviewLocation(admin, location.id, "APPROVED", null);
    const { chair } = await chairsService.create(owner, location.id, chairInput);
    await chairsService.setHours(owner, chair.id, openingWeek);
    await chairsService.publish(owner, chair.id);
    return { chairId: chair.id, locationId: location.id, organizationId: organization.id };
  }

  beforeEach(() => {
    now = NOW;
    commission = 0;
    notify = new FakeNotifier();
    practices = new InMemoryPracticesRepository();
    chairs = new InMemoryChairsRepository(practices);
    rentals = new InMemoryRentalsRepository(chairs, practices);
    reviews = new InMemoryReviewsRepository();
    audit = new FakeAudit();
    const tx = fakeTransactionRunner();
    service = new RentalsService({ rentals, reviews, chairs, practices: { getLocationSummary: (id, db) => practicesService.getLocationSummary(id, db), isLocationOwner: (u, l, db) => practicesService.isLocationOwner(u, l, db) }, audit, runInTransaction: tx.run, now: () => now, commissionBasisPoints: async () => commission, notify, locationOwnerIds: (id, db) => practicesService.locationOwnerIds(id, db) });
    practicesService = new PracticesService({
      practices, audit, runInTransaction: tx.run, now: () => now,
      usageChecks: [async (locationId, db) => ((await service.hasActiveAtLocation(locationId, db)) ? ["CHAIR_RENTALS"] : [])],
    });
    chairsService = new ChairsService({ chairs, practices: practicesService, audit, runInTransaction: tx.run, now: () => now, hasActiveRentals: (id, db) => service.hasActiveForChair(id, db), hostRatings: (ids) => service.hostRatings(ids), blockedHosts: () => service.blockedHosts() });
    rentals.people.set(OWNER_ID, { firstName: "Giorgos", lastName: "Dimakis", email: "dimakis@test.gr", username: "dimakis_dental" });
    rentals.people.set(RENTER_ID, { firstName: "Rita", lastName: "Papa", email: "rita@test.gr", username: "dr_rita" });
  });

  it("lets a verified dentist ask for a published chair of another clinic, at the frozen price", async () => {
    const { chairId } = await publishedChair();
    await expect(service.request(buildUser({ id: RENTER_ID, accountType: "DENTIST", verificationStatus: "PENDING" }), chairId, threeDays)).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
    await expect(service.request(owner, chairId, threeDays)).rejects.toMatchObject({ code: "OWN_CHAIR" });
    await expect(service.request(renter, "missing", threeDays)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const view = await service.request(renter, chairId, threeDays);
    expect(view.rental.toSnapshot()).toMatchObject({ status: "PENDING", unit: "DAY", quantity: 3, totalMinor: 24000, renterId: RENTER_ID });
    expect(rentals.locks).toEqual([chairId]);
    expect(audit.entries.at(-1)).toMatchObject({ action: "rentals.requested", entityType: "chair_rental", actorUserId: RENTER_ID });

    await expect(service.request(renter, chairId, threeDays)).rejects.toMatchObject({ code: "RENTAL_DUPLICATE" });
    await expect(service.request(renter, chairId, { period: { unit: "HOUR", date: "2027-01-20", startHour: 9, endHour: 10 } })).rejects.toMatchObject({ code: "RENTAL_MINIMUM", details: { minimum: 2 } });
    await expect(service.request(renter, chairId, { period: { unit: "CALENDAR_MONTH", startMonth: "2027-03", months: 1 } })).rejects.toMatchObject({ code: "RENTAL_PERIOD", details: { reason: "UNIT_NOT_OFFERED" } });
  });

  it("hides names, the clinic and the exact address until the owner accepts", async () => {
    const { chairId } = await publishedChair();
    const view = await service.request(renter, chairId, threeDays);
    expect(toRentalResponse(view, RENTER_ID)).toMatchObject({
      role: "RENTER",
      place: { municipality: "Μαρούσι", clinicName: null, addressLine1: null, phone: null },
      owner: { username: "dimakis_dental", name: null, email: null },
      renter: { name: "Rita Papa" },
    });
    expect(toRentalResponse(view, OWNER_ID)).toMatchObject({
      role: "OWNER",
      place: { clinicName: "Smile Marousi", addressLine1: "Κηφισίας 10" },
      renter: { username: "dr_rita", verified: true, name: null, email: null },
    });

    const { view: accepted } = await service.accept(owner, view.rental.id);
    expect(toRentalResponse(accepted, RENTER_ID)).toMatchObject({
      status: "ACCEPTED",
      place: { clinicName: "Smile Marousi", addressLine1: "Κηφισίας 10", postalCode: "15125", phone: "+30 210 1234567" },
      owner: { name: "Giorgos Dimakis", email: "dimakis@test.gr" },
    });
    expect(toRentalResponse(accepted, OWNER_ID).renter).toMatchObject({ name: "Rita Papa", email: "rita@test.gr" });
  });

  it("notifies the other side at each step: request, decision, auto-decline, cancellation, rating", async () => {
    const { chairId } = await publishedChair();
    const first = await service.request(renter, chairId, threeDays);
    const clash = await service.request(second, chairId, threeDays);
    expect(notify.typesFor(OWNER_ID)).toEqual(["RENTAL_REQUESTED", "RENTAL_REQUESTED"]);
    expect(notify.sent[0]).toMatchObject({ data: { code: "Chair 1", unit: "DAY" }, link: "/dashboard/dentist/locations?view=owner" });
    expect(JSON.stringify(notify.sent)).not.toContain("rita@test.gr");

    await service.accept(owner, first.rental.id);
    expect(notify.typesFor(RENTER_ID)).toEqual(["RENTAL_ACCEPTED"]);
    expect(notify.typesFor(SECOND_ID)).toEqual(["RENTAL_AUTO_DECLINED"]);
    expect(notify.sent.find((item) => item.userId === RENTER_ID)!.link).toBe("/dashboard/dentist/locations?view=rentals");

    await service.cancel(owner, first.rental.id, "Sorry, the chair is under repair");
    expect(notify.typesFor(RENTER_ID)).toEqual(["RENTAL_ACCEPTED", "RENTAL_CANCELLED"]);
    expect(notify.sent.at(-1)).toMatchObject({ data: { by: "HOST", reason: "Sorry, the chair is under repair" } });
    expect(clash.rental.id).toBeTruthy();
  });

  it("freezes the platform's commission on each request and shows it to the owner only", async () => {
    const { chairId } = await publishedChair();
    commission = 1000; // 10%
    const first = await service.request(renter, chairId, threeDays);
    const total = first.rental.totalMinor;
    expect(first.rental.toSnapshot()).toMatchObject({ commissionBasisPoints: 1000, commissionMinor: Math.round(total / 10) });
    expect(toRentalResponse(first, OWNER_ID).commission).toEqual({ percent: 10, amountMinor: Math.round(total / 10), ownerNetMinor: total - Math.round(total / 10) });
    expect(toRentalResponse(first, RENTER_ID)).toMatchObject({ totalMinor: total, commission: null });

    // A later change applies to new requests only.
    commission = 1500;
    const { view } = await service.accept(owner, first.rental.id);
    expect(toRentalResponse(view, OWNER_ID).commission?.percent).toBe(10);
  });

  it("on acceptance declines waiting requests for overlapping times automatically, and refuses that time afterwards", async () => {
    const { chairId } = await publishedChair();
    const first = await service.request(renter, chairId, threeDays);
    const clash = await service.request(second, chairId, morning);
    const later = await service.request(second, chairId, { period: { unit: "DAY", startDate: "2027-01-20", endDate: "2027-01-20" } });

    await expect(service.accept(renter, first.rental.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.accept(verified("44444444-4444-4444-8444-444444444444"), first.rental.id)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const { view, autoDeclined } = await service.accept(owner, first.rental.id);
    expect(view.rental.toSnapshot().status).toBe("ACCEPTED");
    expect(autoDeclined).toBe(1);
    expect((await rentals.findById(clash.rental.id))!.toSnapshot()).toMatchObject({ status: "DECLINED", autoDeclined: true });
    expect((await rentals.findById(later.rental.id))!.toSnapshot().status).toBe("PENDING");
    expect(audit.entries.map((entry) => entry.action)).toEqual(expect.arrayContaining(["rentals.accepted", "rentals.auto_declined"]));

    await expect(service.request(second, chairId, morning)).rejects.toMatchObject({ code: "CHAIR_NOT_AVAILABLE" });
    await expect(service.accept(owner, clash.rental.id)).rejects.toMatchObject({ code: "CHAIR_NOT_AVAILABLE" });
  });

  it("lets the owner decline with a reason and the requester withdraw, only while it waits", async () => {
    const { chairId } = await publishedChair();
    const one = await service.request(renter, chairId, threeDays);
    const declined = await service.decline(owner, one.rental.id, "Fully booked");
    expect(declined.rental.toSnapshot()).toMatchObject({ status: "DECLINED", declineReason: "Fully booked" });
    await expect(service.withdraw(renter, one.rental.id)).rejects.toMatchObject({ code: "RENTAL_STATE" });

    const two = await service.request(renter, chairId, threeDays);
    await expect(service.withdraw(owner, two.rental.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await service.withdraw(renter, two.rental.id)).rental.toSnapshot().status).toBe("WITHDRAWN");
    expect(audit.entries.at(-1)).toMatchObject({ action: "rentals.withdrawn" });
  });

  it("lists each side's rentals, shows them to the two sides only, and expires unanswered ones", async () => {
    const { chairId } = await publishedChair();
    const view = await service.request(renter, chairId, threeDays);
    expect((await service.listIncoming(owner, { page: 1, limit: 20 })).items).toHaveLength(1);
    expect((await service.listIncoming(renter, { page: 1, limit: 20 })).items).toHaveLength(0);
    expect((await service.listMine(renter, { page: 1, limit: 20, statuses: ["PENDING"] })).items).toHaveLength(1);
    await expect(service.get(second, view.rental.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await service.get(owner, view.rental.id)).chair.code).toBe("Chair 1");

    now = new Date("2027-01-12T08:00:00.000Z");
    expect((await service.listMine(renter, { page: 1, limit: 20, statuses: ["EXPIRED"] })).items).toHaveLength(1);
    await expect(service.accept(owner, view.rental.id)).rejects.toMatchObject({ code: "RENTAL_STATE", details: { status: "EXPIRED" } });
  });

  it("blocks deleting the chair and deactivating or deleting the address while rentals wait or run", async () => {
    const { chairId, locationId, organizationId } = await publishedChair();
    const view = await service.request(renter, chairId, threeDays);
    await expect(chairsService.delete(owner, chairId)).rejects.toMatchObject({ code: "CHAIR_IN_USE" });
    await expect(practicesService.setLocationActive(owner, locationId, false)).rejects.toMatchObject({ code: "LOCATION_IN_USE", details: { blockers: ["CHAIR_RENTALS"] } });
    await service.accept(owner, view.rental.id);
    await expect(practicesService.setClinicActive(owner, organizationId, false)).rejects.toMatchObject({ code: "LOCATION_IN_USE" });

    now = new Date("2027-01-15T10:00:00.000Z");
    expect((await practicesService.setLocationActive(owner, locationId, false)).active).toBe(false);
    await chairsService.delete(owner, chairId);
  });

  it("lets both sides rate once after the rental ends, within 14 days, and shows ratings only when both rated or time is up", async () => {
    const { chairId } = await publishedChair();
    const view = await service.request(renter, chairId, threeDays);
    const id = view.rental.id;
    await expect(service.rate(renter, id, { stars: 5 })).rejects.toMatchObject({ code: "RENTAL_REVIEW_NOT_ALLOWED", details: { reason: "NOT_ACCEPTED" } });
    await service.accept(owner, id);
    await expect(service.rate(renter, id, { stars: 5 })).rejects.toMatchObject({ details: { reason: "NOT_FINISHED" } });

    now = new Date("2027-01-15T10:00:00.000Z");
    expect(toRentalResponse(await service.get(renter, id), RENTER_ID, now).review).toMatchObject({ canReview: true, mine: null, theirs: null, theirsWaiting: false });
    await expect(service.rate(second, id, { stars: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.rate(renter, id, { stars: 5, comment: "Call 6912345678" })).rejects.toMatchObject({ code: "RENTAL_CONTACT_DETAILS" });

    const rated = await service.rate(renter, id, { stars: 5, comment: " Spotless surgery, great assistant. " });
    expect(audit.entries.at(-1)).toMatchObject({ action: "rentals.reviewed", metadata: { subjectRole: "HOST", stars: 5 } });
    expect(toRentalResponse(rated, RENTER_ID, now).review).toMatchObject({ canReview: false, mine: { stars: 5, comment: "Spotless surgery, great assistant." } });
    await expect(service.rate(renter, id, { stars: 4 })).rejects.toMatchObject({ code: "RENTAL_REVIEW_EXISTS" });
    // Not visible yet: the owner has not rated and the 14 days are not over.
    expect(toRentalResponse(await service.get(owner, id), OWNER_ID, now).review).toMatchObject({ canReview: true, theirs: null, theirsWaiting: true });
    expect((await service.hostRatings([OWNER_ID])).get(OWNER_ID)).toBeUndefined();

    const both = await service.rate(owner, id, { stars: 4 });
    expect(toRentalResponse(both, OWNER_ID, now).review).toMatchObject({ theirs: { stars: 5, comment: "Spotless surgery, great assistant." }, mine: { stars: 4 } });
    expect(toRentalResponse(both, RENTER_ID, now)).toMatchObject({ owner: { rating: { average: 5, count: 1 } }, renter: { rating: { average: 4, count: 1 } } });
    expect((await service.hostRatings([OWNER_ID])).get(OWNER_ID)).toEqual({ average: 5, count: 1 });
  });

  it("shows a one-sided rating when the 14 days are over, and closes rating then", async () => {
    const { chairId } = await publishedChair();
    const view = await service.request(renter, chairId, threeDays);
    await service.accept(owner, view.rental.id);
    now = new Date("2027-01-16T10:00:00.000Z");
    await service.rate(owner, view.rental.id, { stars: 3, comment: "Left late." });
    expect((await service.listIncoming(owner, { page: 1, limit: 20 })).items[0]!.renterRating).toEqual({ average: null, count: 0 });

    now = new Date("2027-01-29T22:00:00.000Z");
    await expect(service.rate(renter, view.rental.id, { stars: 5 })).rejects.toMatchObject({ details: { reason: "WINDOW_CLOSED" } });
    const later = (await service.listIncoming(owner, { page: 1, limit: 20 })).items[0]!;
    expect(later.renterRating).toEqual({ average: 3, count: 1 });
    expect(toRentalResponse(await service.get(renter, view.rental.id), RENTER_ID, now).review).toMatchObject({ canReview: false, theirs: { stars: 3 } });
  });

  it("lets either side cancel an accepted rental up to 48 hours before, and frees the time", async () => {
    const { chairId } = await publishedChair();
    const view = await service.request(renter, chairId, threeDays);
    await expect(service.cancel(renter, view.rental.id, null)).rejects.toMatchObject({ code: "RENTAL_STATE" });
    await service.accept(owner, view.rental.id);
    await expect(service.cancel(second, view.rental.id, null)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.cancel(renter, view.rental.id, "call 6912345678")).rejects.toMatchObject({ code: "RENTAL_CONTACT_DETAILS" });

    const { view: cancelled, standing } = await service.cancel(renter, view.rental.id, " Patient moved the date ");
    expect(cancelled.rental.toSnapshot()).toMatchObject({ status: "CANCELLED", cancelledSide: "RENTER", cancelledById: RENTER_ID, cancelReason: "Patient moved the date" });
    expect(standing).toEqual({ cancellations: 1, limit: 3, windowDays: 90, blockedUntil: null });
    expect(audit.entries.at(-1)).toMatchObject({ action: "rentals.cancelled", metadata: { side: "RENTER" } });
    expect(toRentalResponse(cancelled, OWNER_ID, now).cancel).toMatchObject({ canCancel: false, side: "RENTER", reason: "Patient moved the date" });
    // The time is free again.
    expect((await service.request(second, chairId, morning)).rental.toSnapshot().status).toBe("PENDING");

    const late = await service.request(renter, chairId, { period: { unit: "DAY", startDate: "2027-01-20", endDate: "2027-01-20" } });
    await service.accept(owner, late.rental.id);
    expect(toRentalResponse(await service.get(owner, late.rental.id), OWNER_ID, now).cancel).toMatchObject({ canCancel: true, deadline: "2027-01-18T05:00:00.000Z" });
    now = new Date("2027-01-18T10:00:00.000Z");
    await expect(service.cancel(owner, late.rental.id, null)).rejects.toMatchObject({ code: "RENTAL_CANCEL_TOO_LATE", details: { deadline: "2027-01-18T05:00:00.000Z" } });
  });

  it("ends a suspended dentist's rentals and requests on both sides, without counting them against anyone", async () => {
    const { chairId } = await publishedChair();
    const running = await service.request(renter, chairId, threeDays);
    await service.accept(owner, running.rental.id);
    const waiting = await service.request(second, chairId, { period: { unit: "DAY", startDate: "2027-01-20", endDate: "2027-01-20" } });
    const visits: string[] = [];
    service.onRentalCancelled(async (rental, context) => {
      visits.push(`${rental.id}:${context.side}`);
      return 2;
    });
    notify.sent = [];
    now = new Date("2027-01-12T12:00:00.000Z"); // the 3-day rental has started: it is still ended (inside 48 hours too)

    // The owner is suspended: the running rental is cancelled by the platform, the waiting request declined.
    const effects = await service.endForDeactivatedAccount({ id: OWNER_ID, accountType: "DENTIST", status: "SUSPENDED" }, { actorId: "staff-1" }, {} as never);
    expect(effects).toEqual({ rentalsCancelled: 1, rentalRequestsClosed: 1, appointmentsCancelled: 2 });
    expect((await rentals.findById(running.rental.id))!.toSnapshot()).toMatchObject({ status: "CANCELLED", cancelledSide: null, cancelledById: "staff-1" });
    expect((await rentals.findById(waiting.rental.id))!.toSnapshot()).toMatchObject({ status: "DECLINED", autoDeclined: false });
    expect(visits).toEqual([`${running.rental.id}:PLATFORM`]);
    expect(notify.sent.map((item) => [item.userId, item.type, item.data.by ?? null])).toEqual([
      [RENTER_ID, "RENTAL_CANCELLED", "PLATFORM"],
      [SECOND_ID, "RENTAL_DECLINED", null],
    ]);
    expect(toRentalResponse(await service.get(renter, running.rental.id), RENTER_ID, now).cancel.side).toBeNull();
    expect((await service.standing(renter)).renter.cancellations).toBe(0);
    expect(await service.endForDeactivatedAccount({ id: OWNER_ID, accountType: "DENTIST", status: "SUSPENDED" }, { actorId: "staff-1" }, {} as never)).toEqual({ rentalsCancelled: 0, rentalRequestsClosed: 0, appointmentsCancelled: 0 });
  });

  it("withdraws a suspended renter's waiting requests without telling the owner", async () => {
    const { chairId } = await publishedChair();
    const waiting = await service.request(renter, chairId, threeDays);
    notify.sent = [];
    expect(await service.endForDeactivatedAccount({ id: RENTER_ID, accountType: "DENTIST", status: "SUSPENDED" }, { actorId: "staff-1" }, {} as never)).toEqual({ rentalsCancelled: 0, rentalRequestsClosed: 1, appointmentsCancelled: 0 });
    expect((await rentals.findById(waiting.rental.id))!.toSnapshot().status).toBe("WITHDRAWN");
    expect(notify.sent).toEqual([]);
  });

  it("blocks a renter for 14 days after the 3rd cancellation within 90 days", async () => {
    const { chairId } = await publishedChair();
    const dates = ["2027-02-01", "2027-02-02", "2027-02-03"];
    for (const [index, date] of dates.entries()) {
      const view = await service.request(renter, chairId, { period: { unit: "DAY", startDate: date, endDate: date } });
      await service.accept(owner, view.rental.id);
      const { standing } = await service.cancel(renter, view.rental.id, null);
      expect(standing.cancellations).toBe(index + 1);
      if (index < 2) expect(standing.blockedUntil).toBeNull();
      else expect(standing.blockedUntil?.toISOString()).toBe("2027-01-19T10:00:00.000Z");
    }
    expect(audit.entries.at(-1)).toMatchObject({ action: "rentals.blocked", metadata: { side: "RENTER", cancellations: 3 } });
    await expect(service.request(renter, chairId, threeDays)).rejects.toMatchObject({ code: "RENTAL_BLOCKED", details: { until: "2027-01-19T10:00:00.000Z" } });
    expect((await service.standing(renter)).host).toMatchObject({ cancellations: 0, blockedUntil: null });

    now = new Date("2027-01-19T10:00:01.000Z");
    expect((await service.request(renter, chairId, { period: { unit: "DAY", startDate: "2027-02-10", endDate: "2027-02-10" } })).rental.toSnapshot().status).toBe("PENDING");
  });

  it("hides every chair of a host for 14 days after the host's 3rd cancellation", async () => {
    const { chairId } = await publishedChair();
    for (const date of ["2027-02-01", "2027-02-02", "2027-02-03"]) {
      const view = await service.request(renter, chairId, { period: { unit: "DAY", startDate: date, endDate: date } });
      await service.accept(owner, view.rental.id);
      await service.cancel(owner, view.rental.id, "Surgery under repair");
    }
    expect((await service.standing(owner)).host.blockedUntil?.toISOString()).toBe("2027-01-19T10:00:00.000Z");
    expect((await chairsService.searchPublished(second, { page: 1, limit: 20 })).items).toHaveLength(0);
    await expect(chairsService.findPublished(second, chairId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.request(second, chairId, threeDays)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // The owner still sees their own chair.
    expect((await chairsService.findPublished(owner, chairId)).ownedBySearcher).toBe(true);

    now = new Date("2027-01-20T10:00:00.000Z");
    expect((await chairsService.searchPublished(second, { page: 1, limit: 20 })).items).toHaveLength(1);
  });

  it("accepts hourly rentals only inside the chair's hours, at the hours the renter picks", async () => {
    const { chairId } = await publishedChair();
    // 13 Jan 2027 is a Wednesday (3): chairs can be rented only on Wednesdays, 09:00–14:00 and 17:00–21:00.
    await chairsService.setHours(owner, chairId, [{ weekday: 3, intervals: [{ opensAt: 540, closesAt: 840 }, { opensAt: 1020, closesAt: 1260 }] }]);
    expect((await service.request(renter, chairId, morning)).rental.toSnapshot().status).toBe("PENDING");
    const evening = (startHour: number, endHour: number) => ({ period: { unit: "HOUR" as const, date: "2027-01-13", startHour, endHour } });
    await expect(service.request(second, chairId, evening(18, 22))).rejects.toMatchObject({ code: "RENTAL_PERIOD", details: { reason: "OUTSIDE_HOURS" } });
    await expect(service.request(second, chairId, evening(13, 18))).rejects.toMatchObject({ details: { reason: "OUTSIDE_HOURS" } });
    await expect(service.request(second, chairId, { period: { unit: "HOUR", date: "2027-01-14", startHour: 9, endHour: 11 } })).rejects.toMatchObject({ details: { reason: "OUTSIDE_HOURS" } });
    expect((await service.request(second, chairId, evening(18, 21))).rental.toSnapshot().status).toBe("PENDING");
    // A day rental is worked in the same chair hours: Wednesday 20 Jan counts, Thursday does not.
    expect((await service.request(second, chairId, { period: { unit: "DAY", startDate: "2027-01-20", endDate: "2027-01-21" } })).rental.toSnapshot()).toMatchObject({ status: "PENDING", quantity: 1 });
  });

  it("works day and month rentals in the chair's hours and charges only the days they are set", async () => {
    const { chairId } = await publishedChair();
    // The clinic is open Monday to Friday 09:00–14:00 and closed at the weekend.
    const clinic = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, intervals: [{ opensAt: 540, closesAt: 840 }] }));
    await chairsService.setHours(owner, chairId, clinic);
    // Fri 15 → Mon 18 Jan 2027: Friday and Monday are worked, the weekend is not.
    const view = await service.request(renter, chairId, { period: { unit: "DAY", startDate: "2027-01-15", endDate: "2027-01-18" } });
    expect(view.rental.toSnapshot()).toMatchObject({
      quantity: 2, totalMinor: 16000, workWeek: clinic,
      startsAt: new Date("2027-01-15T07:00:00.000Z"), endsAt: new Date("2027-01-18T12:00:00.000Z"),
    });
    expect(toRentalResponse(view, RENTER_ID, now).workWeek?.[0]).toEqual({ weekday: 1, intervals: [{ opens: "09:00", closes: "14:00" }] });
    await service.accept(owner, view.rental.id);
    // By the hour: the afternoon is outside the chair's hours, the morning is already taken.
    await expect(service.request(second, chairId, { period: { unit: "HOUR", date: "2027-01-15", startHour: 15, endHour: 18 } })).rejects.toMatchObject({ details: { reason: "OUTSIDE_HOURS" } });
    await expect(service.request(second, chairId, { period: { unit: "HOUR", date: "2027-01-15", startHour: 10, endHour: 12 } })).rejects.toMatchObject({ code: "CHAIR_NOT_AVAILABLE" });
    await expect(service.request(second, chairId, { period: { unit: "DAY", startDate: "2027-01-16", endDate: "2027-01-17" } })).rejects.toMatchObject({ details: { reason: "NO_WORKING_DAYS" } });
    // A month is worked on the same days; the price is per month.
    await chairsService.setRates(owner, chairId, [...chairInput.rates, { unit: "CALENDAR_MONTH", priceMinor: 150000, minimumUnits: 1, taxIncluded: true }]);
    const month = await service.request(second, chairId, { period: { unit: "CALENDAR_MONTH", startMonth: "2027-03", months: 1 } });
    expect(month.rental.toSnapshot()).toMatchObject({ quantity: 1, startsAt: new Date("2027-03-01T07:00:00.000Z"), endsAt: new Date("2027-03-31T11:00:00.000Z") });
  });
});
