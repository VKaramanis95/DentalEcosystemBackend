/**
 * Greek → Latin characters (transliteration) by the Greek standard ELOT 743, the one used in Greek passports.
 * Names are not translated: "Γιώργος Παπαδόπουλος" is shown as "Giorgos Papadopoulos" on the English website.
 * Anything that is not Greek (Latin letters, digits, "Dr.", punctuation) is kept as it is.
 *
 * The website has the same rules in src/lib/i18n/latin.js; keep the two the same.
 *
 * Rules (ELOT 743):
 * - One letter each: α a, β v, γ g, δ d, ε e, ζ z, η i, θ th, ι i, κ k, λ l, μ m, ν n, ξ x, ο o, π p, ρ r, σ/ς s,
 *   τ t, υ y, φ f, χ ch, ψ ps, ω o. Accents are dropped.
 * - ου → ou; γγ → ng, γξ → nx, γχ → nch.
 * - αυ, ευ, ηυ → av, ev, iv before a vowel or β γ δ ζ λ μ ν ρ; af, ef, if before θ κ ξ π σ τ φ χ ψ or at the end of a word.
 *   With a diaeresis on υ (ϋ), or an accent on the first vowel (άυ), the two letters are separate (ay).
 * - μπ → b at the start or end of a word, mp inside it.
 * - Capitals: "Θεόδωρος" → "Theodoros", "ΘΕΟΔΩΡΟΣ" → "THEODOROS".
 */

const LETTERS: Record<string, string> = {
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x",
  ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
};
const VOICELESS = new Set(["θ", "κ", "ξ", "π", "σ", "ς", "τ", "φ", "χ", "ψ"]);
const GREEK_RANGE = /[\u0370-\u03ff\u1f00-\u1fff]/;
const DIAERESIS = "\u0308";
const ACUTE = new Set(["\u0301", "\u0300", "\u0342", "\u0313", "\u0314", "\u0345"]);

interface Letter {
  /** Lower-case Greek base letter, or the original character when it is not Greek. */
  base: string;
  greek: boolean;
  upper: boolean;
  diaeresis: boolean;
  accent: boolean;
}

/** True when the text has at least one Greek letter. */
export function hasGreek(text: string): boolean {
  return GREEK_RANGE.test(text);
}

function letters(text: string): Letter[] {
  const result: Letter[] = [];
  for (const char of text.normalize("NFD")) {
    const last = result[result.length - 1];
    if (char === DIAERESIS && last?.greek) { last.diaeresis = true; continue; }
    if (ACUTE.has(char) && last?.greek) { last.accent = true; continue; }
    const lower = char.toLocaleLowerCase("el");
    if (lower in LETTERS) result.push({ base: lower, greek: true, upper: lower !== char, diaeresis: false, accent: false });
    else result.push({ base: char, greek: false, upper: false, diaeresis: false, accent: false });
  }
  return result;
}

const isVowelPair = (first: Letter, second: Letter | undefined) =>
  !!second && second.base === "υ" && !second.diaeresis && !first.accent;

/** The Latin form of a text; non-Greek text comes back unchanged. */
export function toLatin(text: string): string {
  if (!text || !hasGreek(text)) return text;
  const items = letters(text);
  let out = "";
  let i = 0;
  while (i < items.length) {
    const item = items[i]!;
    if (!item.greek) { out += item.base; i += 1; continue; }
    const next = items[i + 1];
    let piece: string;
    let size = 1;
    if (item.base === "ο" && isVowelPair(item, next)) {
      piece = "ou"; size = 2;
    } else if ((item.base === "α" || item.base === "ε" || item.base === "η") && isVowelPair(item, next)) {
      const after = items[i + 2];
      const soft = !after || !after.greek || VOICELESS.has(after.base);
      piece = LETTERS[item.base] + (soft ? "f" : "v"); size = 2;
    } else if (item.base === "γ" && next?.greek && (next.base === "γ" || next.base === "ξ" || next.base === "χ")) {
      piece = "n" + LETTERS[next.base]; size = 2;
    } else if (item.base === "μ" && next?.greek && next.base === "π") {
      const before = items[i - 1];
      const after = items[i + 2];
      const edge = !before?.greek || !after?.greek;
      piece = edge ? "b" : "mp"; size = 2;
    } else {
      piece = LETTERS[item.base]!;
    }
    out += withCase(piece, items, i, size);
    i += size;
  }
  return out;
}

/** "th" → "Th" or "TH": all capitals only when the word around it is written in capitals. */
function withCase(piece: string, items: Letter[], start: number, size: number): string {
  const group = items.slice(start, start + size);
  if (!group[0]!.upper) return piece;
  if (piece.length === 1) return piece.toUpperCase();
  const before = items[start - 1];
  const after = items[start + size];
  const allUpper = group.every((letter) => letter.upper);
  const wordInCapitals = allUpper && ((after?.greek && after.upper) || (before?.greek && before.upper) || size > 1 && !after?.greek && !before?.greek);
  return wordInCapitals ? piece.toUpperCase() : piece[0]!.toUpperCase() + piece.slice(1);
}

/** The words of a text without letters, accents, case, spaces or punctuation: "Χαϊδάρι" and "Chaidari" → "chaidari". */
export function latinKey(value: string | null | undefined): string {
  return toLatin(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * True when two spellings are the same words ("Chaidari" and "Χαϊδάρι", "Ηλια Βενεζη 1" and "Ηλία Βενέζη 1").
 * Used so that writing an address in Greek is not treated as a new address (29 Dec 2026).
 */
export function sameInLatin(a: string | null | undefined, b: string | null | undefined): boolean {
  return latinKey(a) === latinKey(b);
}

/** The Latin form someone chose, or the automatic one. Empty choices count as none. */
export function latinName(name: string, chosen?: string | null): string {
  const own = chosen?.trim();
  return own ? own : toLatin(name);
}
