import { describe, expect, it } from "vitest";
import { ChairListing, areaMatches, containsContactDetails, contactDetailFields, currentRates, normalizeChairContent, rateChanges, type ChairRateVersion } from "@/modules/rent-a-chair/models/chair.model";

const NOW = new Date("2026-12-19T10:00:00.000Z");
const LATER = new Date("2026-12-20T10:00:00.000Z");
const content = { description: "Bright surgery with a modern chair and full suction.", conditions: "", exclusions: "", facilities: [] };
const listing = (state: ChairListing["state"] = "DRAFT") => ChairListing.fromPersistence({ ...ChairListing.draft(content), id: "l1", state });
const version = (unit: ChairRateVersion["unit"], priceMinor: number, at: Date, active = true, id = `${unit}-${at.getTime()}`): ChairRateVersion => ({
  id, unit, priceMinor, active, currency: "EUR", minimumUnits: 1, taxIncluded: true, effectiveFrom: at,
});
/** A day price, and clinic hours on Monday (day and month rentals follow them). */
const RATES = [version("DAY", 8000, NOW)];
const WEEK = [{ weekday: 1, intervals: [{ opensAt: 480, closesAt: 1200 }] }];

describe("chair content", () => {
  it("tidies text, keeps one facility per code in a fixed order and drops prices on included facilities", () => {
    const tidy = normalizeChairContent({
      description: "  Bright   room \r\n\r\n\r\n second line ",
      conditions: " ",
      exclusions: "",
      facilities: [
        { code: "PARKING", availability: "EXTRA", extraPriceMinor: 500 },
        { code: "SUCTION", availability: "INCLUDED", extraPriceMinor: 300 },
        { code: "PARKING", availability: "INCLUDED", extraPriceMinor: null },
      ],
    });
    expect(tidy.description).toBe("Bright room\n\nsecond line");
    expect(tidy.facilities).toEqual([
      { code: "SUCTION", availability: "INCLUDED", extraPriceMinor: null },
      { code: "PARKING", availability: "INCLUDED", extraPriceMinor: null },
    ]);
  });
});

describe("chair rates", () => {
  it("takes the newest version per unit and leaves out units that were removed", () => {
    const versions = [version("DAY", 8000, NOW), version("DAY", 9000, LATER), version("HOUR", 2000, NOW), version("HOUR", 2000, LATER, false)];
    expect(currentRates(versions).map((rate) => [rate.unit, rate.priceMinor])).toEqual([["DAY", 9000]]);
  });

  it("adds versions only for new, changed and removed units", () => {
    const current = [version("DAY", 8000, NOW), version("HOUR", 2000, NOW)];
    const changes = rateChanges(current, [
      { unit: "DAY", priceMinor: 8000, minimumUnits: 1, taxIncluded: true },
      { unit: "CALENDAR_MONTH", priceMinor: 150000, minimumUnits: 1, taxIncluded: false },
    ]);
    expect(changes).toEqual([
      { unit: "CALENDAR_MONTH", priceMinor: 150000, minimumUnits: 1, taxIncluded: false, active: true },
      { unit: "HOUR", priceMinor: 2000, minimumUnits: 1, taxIncluded: true, active: false },
    ]);
  });
});

describe("contact details in listing texts", () => {
  it("finds emails, phone numbers, links, handles and messenger names", () => {
    for (const text of [
      "Γράψτε στο chair@smile.gr", "Τηλ. 694 512 3456", "+30 210-123-4567", "δείτε το www.smile.gr", "https://x.co/a",
      "smileclinic.gr", "ακολουθήστε @smile_dental", "μιλήστε μου στο Viber",
    ]) expect(containsContactDetails(text), text).toBe(true);
  });

  it("allows times, prices, postcodes and ordinary text", () => {
    for (const text of ["Δευτέρα–Παρασκευή 09:00–17:00", "Τιμή 80 € ανά ημέρα, 1.500 € τον μήνα", "Τ.Κ. 151 25, 2ος όροφος", "π.χ. χωρίς μικροσκόπιο", "e.g. no microscope"]) {
      expect(containsContactDetails(text), text).toBe(false);
    }
  });

  it("names the fields that need fixing", () => {
    expect(contactDetailFields({ description: "ok text", conditions: "call 6945123456", exclusions: "mail me a@b.gr" })).toEqual(["conditions", "exclusions"]);
  });
});

describe("ChairListing", () => {
  it("starts as a private draft and refuses contact details and a short description from the start", () => {
    expect(ChairListing.draft(content)).toMatchObject({ state: "DRAFT", submittedAt: null, publishedAt: null });
    expect(() => ChairListing.draft({ ...content, description: "  short text  " })).toThrow(expect.objectContaining({ code: "CHAIR_DESCRIPTION_TOO_SHORT", details: { minimum: 20 } }));
    expect(() => listing().edit({ ...content, description: "short" }, NOW)).toThrow(expect.objectContaining({ code: "CHAIR_DESCRIPTION_TOO_SHORT" }));
    expect(() => ChairListing.draft({ ...content, conditions: "Τηλ. 6945123456" })).toThrow(expect.objectContaining({ code: "CHAIR_CONTACT_DETAILS", details: { fields: ["conditions"] } }));
  });

  it("is published at once with an approved address, a price and a description, and then needs a staff check", () => {
    const empty = ChairListing.fromPersistence({ ...ChairListing.draft(content), id: "l2", description: "short" });
    expect(empty.missingToPublish(false, [], WEEK)).toEqual(["APPROVED_ADDRESS", "PRICE", "DESCRIPTION"]);
    expect(() => empty.publish(NOW, false, [], WEEK)).toThrow(expect.objectContaining({ code: "CHAIR_NOT_READY", details: { missing: ["APPROVED_ADDRESS", "PRICE", "DESCRIPTION"] } }));
    // Every way to rent needs the chair's hours (when it can be rented).
    expect(listing().missingToPublish(true, RATES, [])).toEqual(["HOURS"]);
    const hourly = [version("HOUR", 2500, NOW)];
    expect(listing().missingToPublish(true, hourly, [])).toEqual(["HOURS"]);
    expect(listing().missingToPublish(true, hourly, WEEK)).toEqual([]);
    const ready = listing();
    ready.publish(NOW, true, RATES, WEEK);
    expect(ready.toSnapshot()).toMatchObject({ state: "PUBLISHED", publishedAt: NOW, submittedAt: NOW, reviewedAt: null });
    expect(ready.needsCheck).toBe(true);
    expect(() => ready.publish(NOW, true, RATES, WEEK)).toThrow(expect.objectContaining({ code: "CHAIR_LISTING_STATE" }));
  });

  it("refuses to publish an older text that holds contact details", () => {
    const old = ChairListing.fromPersistence({ ...ChairListing.draft(content), id: "l3", exclusions: "viber 6945123456" });
    expect(() => old.publish(NOW, true, RATES, WEEK)).toThrow(expect.objectContaining({ code: "CHAIR_CONTACT_DETAILS" }));
  });

  it("is checked by staff afterwards, or deactivated with a reason that only staff can lift", () => {
    const checked = listing();
    checked.publish(NOW, true, RATES, WEEK);
    checked.review("APPROVED", "admin", LATER);
    expect(checked.toSnapshot()).toMatchObject({ state: "PUBLISHED", reviewedById: "admin", reviewedAt: LATER, publishedAt: NOW });
    expect(checked.needsCheck).toBe(false);

    const takenDown = listing("PUBLISHED");
    expect(() => takenDown.review("REJECTED", "admin", NOW, "  ")).toThrow(expect.objectContaining({ code: "REJECTION_REASON_REQUIRED" }));
    takenDown.review("REJECTED", "admin", NOW, " Remove the brand names ");
    expect(takenDown.toSnapshot()).toMatchObject({ state: "REJECTED", rejectionReason: "Remove the brand names" });
    expect(() => takenDown.publish(LATER, true, RATES, WEEK)).toThrow(expect.objectContaining({ code: "CHAIR_DEACTIVATED" }));
    expect(takenDown.edit({ ...content, conditions: "Weekdays only" }, LATER)).toBe(false);
    expect(() => takenDown.review("REJECTED", "admin", LATER, "again")).toThrow(expect.objectContaining({ code: "CHAIR_LISTING_STATE" }));
    takenDown.review("APPROVED", "admin", LATER);
    expect(takenDown.toSnapshot()).toMatchObject({ state: "PUBLISHED", rejectionReason: null, publishedAt: LATER, reviewedAt: LATER });

    expect(() => listing("DRAFT").review("APPROVED", "admin", NOW)).toThrow(expect.objectContaining({ code: "CHAIR_LISTING_STATE" }));
  });

  it("publishes an old pending listing when staff approve it", () => {
    const pending = listing("PENDING_REVIEW");
    expect(pending.needsCheck).toBe(true);
    pending.review("APPROVED", "admin", NOW);
    expect(pending.toSnapshot()).toMatchObject({ state: "PUBLISHED", publishedAt: NOW });
  });

  it("stays public after an edit, but a changed text returns to the staff check list", () => {
    const published = listing("PUBLISHED");
    published.review("APPROVED", "admin", NOW);
    expect(published.edit(content, LATER)).toBe(false);
    expect(published.needsCheck).toBe(false);
    expect(published.edit({ ...content, exclusions: "No implant work" }, LATER)).toBe(true);
    expect(published.toSnapshot()).toMatchObject({ state: "PUBLISHED", submittedAt: LATER, reviewedAt: null });
    expect(() => published.edit({ ...content, exclusions: "mail a@b.gr" }, LATER)).toThrow(expect.objectContaining({ code: "CHAIR_CONTACT_DETAILS" }));

    const rejected = listing("REJECTED");
    expect(rejected.edit({ ...content, conditions: "Weekdays only" }, LATER)).toBe(false);
    expect(rejected.state).toBe("REJECTED");
  });

  it("can be taken down by the owner while published", () => {
    const published = listing("PUBLISHED");
    published.unpublish();
    expect(published.state).toBe("UNPUBLISHED");
    published.publish(LATER, true, RATES, WEEK);
    expect(published.state).toBe("PUBLISHED");
    expect(() => listing("DRAFT").unpublish()).toThrow(expect.objectContaining({ code: "CHAIR_LISTING_STATE" }));
  });
});

describe("area search", () => {
  it("ignores accents and capitals, and matches postal codes by their start", () => {
    expect(areaMatches("μαρουσι", "Μαρούσι", "15125")).toBe(true);
    expect(areaMatches("ΠΕΙΡΑΙΑΣ", "Πειραιάς", "18531")).toBe(true);
    expect(areaMatches("151 2", "Μαρούσι", "15125")).toBe(true);
    expect(areaMatches("185", "Μαρούσι", "15125")).toBe(false);
    expect(areaMatches("Κηφισιά", "Μαρούσι", "15125")).toBe(false);
    expect(areaMatches("  ", "Μαρούσι", "15125")).toBe(true);
  });
});
