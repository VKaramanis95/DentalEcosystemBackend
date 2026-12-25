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
  it("is public at once, with no staff approval", () => {
    const record = PublicUsername.request("u1", " smile_doc ", NOW);
    expect(record.toSnapshot()).toMatchObject({ username: "smile_doc", normalized: "smile_doc", state: "APPROVED", approvedUsername: "smile_doc", approvedNormalized: "smile_doc" });
  });

  it("changes at once; the same name changes nothing", () => {
    const record = PublicUsername.request("u1", "smile_doc", NOW);
    expect(record.change("smile_doc", LATER)).toBe(false);
    expect(record.change("Chair.Host", LATER)).toBe(true);
    expect(record.toSnapshot()).toMatchObject({ state: "APPROVED", username: "Chair.Host", normalized: "chair.host", approvedUsername: "Chair.Host", approvedNormalized: "chair.host" });
  });

  it("settles a name left waiting from before: the next change makes it public", () => {
    const record = PublicUsername.fromPersistence({
      ...PublicUsername.request("u1", "old_name", NOW).toSnapshot(),
      username: "new_name", normalized: "new_name", state: "REJECTED", rejectionReason: "x",
    });
    expect(record.change("new_name", LATER)).toBe(true);
    expect(record).toMatchObject({ state: "APPROVED", approvedUsername: "new_name", rejectionReason: null });
  });
});
