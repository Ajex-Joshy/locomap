import { getCachedGeocode, saveCachedGeocode } from "./db";

function formatAddress(addr: Record<string, string | undefined>): string | null {
  const primary =
    addr.amenity ||
    addr.shop ||
    addr.building ||
    addr.office ||
    addr.leisure ||
    addr.tourism ||
    addr.road ||
    addr.neighbourhood ||
    addr.suburb ||
    addr.village ||
    addr.town ||
    addr.city;

  const secondary = addr.suburb || addr.neighbourhood || addr.city || addr.town;

  if (primary && secondary && primary !== secondary) {
    return `${primary}, ${secondary}`;
  }
  return primary || secondary || null;
}

export async function reverseGeocodeStop(
  lat: number,
  lng: number
): Promise<string> {
  const latKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;

  try {
    const cached = await getCachedGeocode(latKey);
    if (cached) return cached;
  } catch {
    // Cache read failed; proceed to live lookup
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=17&addressdetails=1`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "LocoMap/1.0 (https://locomap.ajexjoshy.com)",
        "Accept-Language": "en",
      },
      signal: AbortSignal.timeout(2500),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        name?: string;
        display_name?: string;
        address?: Record<string, string | undefined>;
      };

      const label =
        (json.name && json.address?.suburb
          ? `${json.name}, ${json.address.suburb}`
          : null) ||
        (json.address ? formatAddress(json.address) : null) ||
        (json.display_name
          ? json.display_name.split(",").slice(0, 2).join(",").trim()
          : null);

      if (label) {
        await saveCachedGeocode(latKey, label).catch(() => {});
        return label;
      }
    }
  } catch {
    // Network timeout or offline
  }

  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}
