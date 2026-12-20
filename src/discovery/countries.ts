// Country presets as data: the names a country goes by and the regions a remote role may name and
// still count for it. A preset only fills defaults; the saved search holds what the user chose.
// Owns the table; the filters read it and no code branches on a country.

interface Preset {
  /** Every name the country goes by in a posting's location. */
  names: string[];
  /** Regions a remote role may be open to and still count as open to the country. */
  remoteRegions: string[];
}

const WORLD = ["Worldwide", "Anywhere", "Global"];

export const COUNTRIES: Record<string, Preset> = {
  Germany: { names: ["Germany", "Deutschland"], remoteRegions: ["EMEA", "Europe", "European Union", "EU", "DACH", ...WORLD] },
  Austria: { names: ["Austria", "Österreich"], remoteRegions: ["EMEA", "Europe", "European Union", "EU", "DACH", ...WORLD] },
  Switzerland: { names: ["Switzerland", "Schweiz", "Suisse"], remoteRegions: ["EMEA", "Europe", "DACH", ...WORLD] },
  "United Kingdom": { names: ["United Kingdom", "UK", "England", "Scotland", "Wales"], remoteRegions: ["EMEA", "Europe", ...WORLD] },
  Netherlands: { names: ["Netherlands", "Nederland"], remoteRegions: ["EMEA", "Europe", "European Union", "EU", ...WORLD] },
  "United States": { names: ["United States", "USA", "U.S."], remoteRegions: ["Americas", "North America", ...WORLD] },
};

/** The names a country goes by; a country with no preset goes by the name given. */
export function namesOf(country: string): string[] {
  const key = Object.keys(COUNTRIES).find((c) => c.toLowerCase() === country.trim().toLowerCase());
  return key ? COUNTRIES[key]!.names : country.trim() === "" ? [] : [country.trim()];
}

/** The remote regions a country accepts; none for a country with no preset. */
export function remoteRegionsOf(country: string): string[] {
  const key = Object.keys(COUNTRIES).find((c) => c.toLowerCase() === country.trim().toLowerCase());
  return key ? COUNTRIES[key]!.remoteRegions : [];
}
