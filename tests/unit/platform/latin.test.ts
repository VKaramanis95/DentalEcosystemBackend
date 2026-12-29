import { describe, expect, it } from "vitest";
import { hasGreek, latinName, sameInLatin, toLatin } from "@/platform/text/latin";

describe("toLatin (ELOT 743)", () => {
  it.each([
    ["Γιώργος Παπαδόπουλος", "Giorgos Papadopoulos"],
    ["Μαρία Κωνσταντίνου", "Maria Konstantinou"],
    ["Dr. Δημήτρης Χριστοδούλου", "Dr. Dimitris Christodoulou"],
    ["Θεόδωρος Ψαρράς", "Theodoros Psarras"],
    ["ΘΕΟΔΩΡΟΣ ΨΑΡΡΑΣ", "THEODOROS PSARRAS"],
    ["Ευάγγελος", "Evangelos"],
    ["Αυγερινός", "Avgerinos"],
    ["Ευτυχία", "Eftychia"],
    ["Ναύπλιο", "Nafplio"],
    ["Μπάμπης Λαμπράκης", "Bampis Lamprakis"],
    ["Ταϋγέτη", "Taygeti"],
    ["Αγγελική Σφίγγα", "Angeliki Sfinga"],
    ["Έλεγχος", "Elenchos"],
    ["Οδοντιατρείο Smile", "Odontiatreio Smile"],
    ["Ουρανία", "Ourania"],
    ["Χ. Παπαδάκης", "Ch. Papadakis"],
  ])("%s → %s", (greek, latin) => {
    expect(toLatin(greek)).toBe(latin);
  });

  it("keeps text without Greek letters as it is", () => {
    expect(toLatin("John Smith")).toBe("John Smith");
    expect(toLatin("")).toBe("");
  });

  it("knows Greek text", () => {
    expect(hasGreek("Καλημέρα")).toBe(true);
    expect(hasGreek("Hello 123")).toBe(false);
  });

  it("prefers the form the person chose", () => {
    expect(latinName("Γεώργιος", "Georgios")).toBe("Georgios");
    expect(latinName("Γεώργιος", "  ")).toBe("Georgios");
    expect(latinName("Γεώργιος", null)).toBe("Georgios");
  });
});

describe("sameInLatin", () => {
  it("treats other letters, accents and case as the same words", () => {
    expect(sameInLatin("Chaidari", "Χαϊδάρι")).toBe(true);
    expect(sameInLatin("Ηλια Βενεζη 1", "Ηλία Βενέζη 1")).toBe(true);
    expect(sameInLatin("Μαρούσι", "Αθήνα")).toBe(false);
    expect(sameInLatin(null, "")).toBe(true);
  });
});
