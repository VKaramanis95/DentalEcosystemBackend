import { describe, expect, it } from "vitest";
import { NominatimGeocoder, areaFromNominatim, pointFromNominatim } from "@/platform/utils/geocoder";

const address = { addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", countryCode: "GR" };

function fakeFetch(answers: unknown[]) {
  const urls: URL[] = [];
  const headers: Record<string, string>[] = [];
  const fetch = async (url: string, init: { headers: Record<string, string> }) => {
    urls.push(new URL(url));
    headers.push(init.headers);
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return { ok: answer !== "500", status: answer === "500" ? 500 : 200, json: async () => answer };
  };
  return { fetch, urls, headers };
}

describe("geocoder", () => {
  it("reads the first result", () => {
    expect(pointFromNominatim([{ lat: "38.0561", lon: "23.8077" }, { lat: "1", lon: "1" }])).toEqual({ latitude: 38.0561, longitude: 23.8077 });
    expect(pointFromNominatim([])).toBeNull();
    expect(pointFromNominatim({ error: "x" })).toBeNull();
    expect(pointFromNominatim([{ lat: "x", lon: "1" }])).toBeNull();
  });

  it("asks with the structured address first, identifying the app", async () => {
    const { fetch, urls, headers } = fakeFetch([[{ lat: "38.0561", lon: "23.8077" }]]);
    const geocoder = new NominatimGeocoder({ baseUrl: "https://geo.test/", userAgent: "DentalEcosystemGreece/1.0 (test)", fetch, minIntervalMs: 0 });
    expect(await geocoder.locate(address)).toEqual({ latitude: 38.0561, longitude: 23.8077, area: null });
    expect(urls[0]?.origin + urls[0]!.pathname).toBe("https://geo.test/search");
    expect(Object.fromEntries(urls[0]!.searchParams)).toMatchObject({ street: "Κηφισίας 10", postalcode: "15125", city: "Μαρούσι", countrycodes: "gr", format: "jsonv2", limit: "1" });
    expect(headers[0]?.["User-Agent"]).toBe("DentalEcosystemGreece/1.0 (test)");
  });

  it("falls back to free text, then the postal code", async () => {
    const { fetch, urls } = fakeFetch([[], [], [{ lat: "38.05", lon: "23.8" }]]);
    const geocoder = new NominatimGeocoder({ baseUrl: "https://geo.test", userAgent: "x", fetch, minIntervalMs: 0 });
    expect(await geocoder.locate(address)).toEqual({ latitude: 38.05, longitude: 23.8, area: null });
    expect(urls[1]?.searchParams.get("q")).toBe("Κηφισίας 10, 15125 Μαρούσι");
    expect(Object.fromEntries(urls[2]!.searchParams)).toMatchObject({ postalcode: "15125", countrycodes: "gr" });
  });

  it("returns null on errors and slow answers instead of failing", async () => {
    for (const failure of [new Error("timeout"), "500"]) {
      const { fetch } = fakeFetch([failure]);
      expect(await new NominatimGeocoder({ baseUrl: "https://geo.test", userAgent: "x", fetch, minIntervalMs: 0 }).locate(address)).toBeNull();
    }
  });

  it("waits between requests (at most one a second)", async () => {
    let clock = 1000;
    const waits: number[] = [];
    const { fetch } = fakeFetch([[], [{ lat: "38", lon: "23" }]]);
    const geocoder = new NominatimGeocoder({
      baseUrl: "https://geo.test", userAgent: "x", fetch, minIntervalMs: 1100,
      now: () => clock, sleep: async (ms) => { waits.push(ms); clock += ms; },
    });
    await geocoder.locate(address);
    expect(waits).toEqual([1100]);
  });

  it("reads the area's Greek name, to suggest it in the form (29 Dec 2026)", () => {
    expect(areaFromNominatim([{ lat: "38", lon: "23", address: { road: "Ηλία Βενέζη", city: "Χαϊδάρι", postcode: "124 61" } }])).toBe("Χαϊδάρι");
    expect(areaFromNominatim([{ lat: "38", lon: "23", address: { municipality: "Δήμος Χαϊδαρίου" } }])).toBe("Χαϊδαρίου");
    expect(areaFromNominatim([{ lat: "38", lon: "23", address: { city: "Chaidari" } }])).toBeNull();
    expect(areaFromNominatim([{ lat: "38", lon: "23" }])).toBeNull();
  });
});
