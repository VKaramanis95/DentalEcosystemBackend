import { describe, expect, it } from "vitest";
import { renderEmail } from "@/modules/notifications/email/render";

describe("notification emails", () => {
  it("writes appointment details in readable Greek, with the date in Greek time", () => {
    const email = renderEmail(
      "APPOINTMENT_REMINDER",
      { when: "DAY", startsAt: "2027-01-12T07:00:00.000Z", service: "CHECKUP", dentist: "Μαρία Παπαδοπούλου", clinic: "Smile", address: "Κηφισίας 10, Μαρούσι" },
      "/dashboard/client/appointments",
      "https://example.gr",
      "Νίκος",
    );
    expect(email.subject).toBe("Υπενθύμιση ραντεβού");
    expect(email.text).toContain("Ημερομηνία και ώρα: Τρίτη 12 Ιανουαρίου 2027");
    expect(email.text).toContain("09:00");
    expect(email.text).toContain("Οδοντίατρος: Μαρία Παπαδοπούλου");
    expect(email.text).not.toContain("when:");
    expect(email.text).toContain("https://example.gr/gr/el/dashboard/client/appointments");
  });
});
