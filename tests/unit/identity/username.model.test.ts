import { describe, expect, it } from "vitest";
import { PublicUsername, usernameProblem } from "@/modules/identity/models/username.model";

const NOW = new Date("2026-12-19T10:00:00.000Z");
const LATER = new Date("2026-12-20T10:00:00.000Z");

describe("username rules", () => {
  it("accepts short Latin names with single separators", () => {
    for (const ok of ["smile_doc", "Chair.Owner", "dr-x7", "abc"]) expect(usernameProblem(ok)).toBeNull();
  });

  it("refuses bad length, characters, start/end, double separators", () => {
    expect(usernameProblem("ab")).toBe("LENGTH");
    expect(usernameProblem("a".repeat(31))).toBe("LENGTH");
    expect(usernameProblem("οδοντίατρος")).toBe("CHARACTERS");
    expect(usernameProblem("smile doc")).toBe("CHARACTERS");
    expect(usernameProblem("1smile")).toBe("START");
    expect(usernameProblem("smile_")).toBe("START");
    expect(usernameProblem("smile__doc")).toBe("SEPARATORS");
  });

  it("refuses names that look official or carry contact details", () => {
    expect(usernameProblem("Admin_Maria")).toBe("RESERVED");
    expect(usernameProblem("dental.ecosystem")).toBe("RESERVED");
    expect(usernameProblem("doc6945123456")).toBe("CONTACT");
    expect(usernameProblem("wwwsmile")).toBe("CONTACT");
  });

  it("refuses the user's real first or last name, also written in Greek", () => {
    expect(usernameProblem("dimakis_chairs", ["Γιώργος", "Δημάκης"])).toBe("REAL_NAME");
    expect(usernameProblem("george.k", ["George", "Ko"])).toBe("REAL_NAME");
    expect(usernameProblem("smile_doc", ["Γιώργος", "Δημάκης"])).toBeNull();
  });
});

describe("PublicUsername", () => {
  it("is pending until staff approve it, then becomes the public name", () => {
    const record = PublicUsername.request("u1", " smile_doc ", NOW);
    expect(record.toSnapshot()).toMatchObject({ username: "smile_doc", normalized: "smile_doc", state: "PENDING", approvedUsername: null });
    record.review("APPROVED", "admin", NOW);
    expect(record.toSnapshot()).toMatchObject({ state: "APPROVED", approvedUsername: "smile_doc", approvedNormalized: "smile_doc" });
  });

  it("keeps the approved name visible while a change waits, and after a rejection", () => {
    const record = PublicUsername.request("u1", "smile_doc", NOW);
    record.review("APPROVED", "admin", NOW);
    expect(record.change("chair.host", LATER)).toBe(true);
    expect(record).toMatchObject({ state: "PENDING", username: "chair.host", approvedUsername: "smile_doc" });
    expect(() => record.review("REJECTED", "admin", LATER, " ")).toThrow(expect.objectContaining({ code: "REJECTION_REASON_REQUIRED" }));
    record.review("REJECTED", "admin", LATER, "Too close to a brand");
    expect(record).toMatchObject({ state: "REJECTED", approvedUsername: "smile_doc", rejectionReason: "Too close to a brand" });
    expect(() => record.review("APPROVED", "admin", LATER)).toThrow(expect.objectContaining({ code: "USERNAME_NOT_PENDING" }));
  });

  it("does nothing for the same name, and going back to the approved name needs no review", () => {
    const record = PublicUsername.request("u1", "smile_doc", NOW);
    record.review("APPROVED", "admin", NOW);
    expect(record.change("smile_doc", LATER)).toBe(false);
    record.change("other_name", LATER);
    expect(record.change("smile_doc", LATER)).toBe(true);
    expect(record.state).toBe("APPROVED");
  });
});
