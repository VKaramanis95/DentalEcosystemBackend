import { describe, expect, it } from "vitest";
import { Review, publicAuthor, reviewDeadline, type ReviewProps } from "@/modules/appointments/models/review.model";

const base = (): ReviewProps => ({
  id: "r1", appointmentId: "a1", patientId: "p", dentistId: "d", rating: 4, comment: "Πολύ καλή", commentState: "PENDING",
  commentRejectReason: null, reply: "", replyState: "NONE", replyRejectReason: null, repliedAt: null, hidden: false,
  hiddenReason: null, hiddenAt: null, createdAt: new Date("2027-01-12T10:00:00Z"),
});
const NOW = new Date("2027-01-13T10:00:00Z");

describe("review", () => {
  it("shows the reviewer as first name and initial, and is open for 30 days", () => {
    expect(publicAuthor("Νίκος", "Ασθενής", "x")).toBe("Νίκος Α.");
    expect(publicAuthor(null, null, "maria papadopoulou")).toBe("maria P.");
    expect(publicAuthor(null, null, "Μαρία")).toBe("Μαρία");
    expect(reviewDeadline(new Date("2027-01-01T00:00:00Z"))).toEqual(new Date("2027-01-31T00:00:00Z"));
  });

  it("takes one reply (again after a rejection), and staff approve or reject pending texts with a reason", () => {
    const review = Review.fromProps(base());
    expect(() => review.moderate("COMMENT", "REJECTED", null)).toThrow(expect.objectContaining({ code: "REVIEW_STATE", status: 400 }));
    review.moderate("COMMENT", "APPROVED", null);
    expect(() => review.moderate("COMMENT", "APPROVED", null)).toThrow(expect.objectContaining({ details: { reason: "NOT_PENDING" } }));
    review.reply("Ευχαριστώ!", NOW);
    expect(() => review.reply("Ξανά", NOW)).toThrow(expect.objectContaining({ details: { reason: "ALREADY_REPLIED" } }));
    review.moderate("REPLY", "REJECTED", "Προσωπικά στοιχεία");
    expect(review.toSnapshot()).toMatchObject({ commentState: "APPROVED", replyState: "REJECTED", replyRejectReason: "Προσωπικά στοιχεία" });
    review.reply("Ευχαριστούμε πολύ.", NOW);
    expect(review.toSnapshot()).toMatchObject({ replyState: "PENDING", replyRejectReason: null, repliedAt: NOW });
  });

  it("is hidden by staff with a reason, and then takes no reply", () => {
    const review = Review.fromProps(base());
    expect(() => review.setHidden(true, null, NOW)).toThrow(expect.objectContaining({ details: { reason: "REASON_REQUIRED" } }));
    review.setHidden(true, "Προσβλητικό", NOW);
    expect(review.canReply()).toBe(false);
    expect(() => review.reply("x", NOW)).toThrow(expect.objectContaining({ details: { reason: "HIDDEN" } }));
    review.setHidden(false, null, NOW);
    expect(review.toSnapshot()).toMatchObject({ hidden: false, hiddenReason: null, hiddenAt: null });
  });
});
