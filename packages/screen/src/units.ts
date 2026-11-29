/** Distances the way the player wants them: meters and kilometers, or feet and miles. */
export const UNITS = ["km", "mi"] as const;
export type Units = (typeof UNITS)[number];

export function isUnits(value: unknown): value is Units {
  return (UNITS as readonly unknown[]).includes(value);
}

/** A short distance, such as one step: "150 m", "490 ft", "1.2 km", "0.3 mi". */
export function formatDistance(meters: number, units: Units): string {
  if (units === "mi") {
    const feet = meters * 3.28084;
    return feet < 1000 ? `${Math.round(feet)} ft` : `${(feet / 5280).toFixed(1)} mi`;
  }
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}
