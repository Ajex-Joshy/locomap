import { getCachedGeocode, saveCachedGeocode } from "./db";
import { haversineKm, type JourneySegment } from "./geo";

interface CachedRoute {
  coords: [number, number][]; // [lng, lat][]
  distanceKm: number;
}

async function fetchOsrmSegment(
  p1: { lat: number; lng: number },
  p2: { lat: number; lng: number }
): Promise<CachedRoute | null> {
  const key = `osrm:${p1.lat.toFixed(4)},${p1.lng.toFixed(4)}->${p2.lat.toFixed(4)},${p2.lng.toFixed(4)}`;

  try {
    const cached = await getCachedGeocode(key);
    if (cached) {
      return JSON.parse(cached) as CachedRoute;
    }
  } catch {
    // ignore cache miss
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${p1.lng},${p1.lat};${p2.lng},${p2.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, {
      headers: { "User-Agent": "LocoMap/1.0" },
      signal: AbortSignal.timeout(2200),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      code?: string;
      routes?: {
        distance: number;
        geometry?: { coordinates?: [number, number][] };
      }[];
    };

    const route = json.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (!route || !coords || coords.length < 2) return null;

    const result: CachedRoute = {
      coords,
      distanceKm: Number((route.distance / 1000).toFixed(2)),
    };

    await saveCachedGeocode(key, JSON.stringify(result)).catch(() => {});
    return result;
  } catch {
    return null;
  }
}

/**
 * Snaps sparse gaps (>200m between consecutive pings) onto real OpenStreetMap roads via OSRM.
 * Returns the updated total distance delta in km if any segment was snapped.
 */
export async function snapSparseJourneysToRoads(
  segments: JourneySegment[]
): Promise<void> {
  let lookups = 0;

  for (const seg of segments) {
    if (seg.points.length < 2) continue;

    let modified = false;
    const newPoints: JourneySegment["points"] = [seg.points[0]];

    for (let i = 1; i < seg.points.length; i++) {
      const prev = seg.points[i - 1];
      const curr = seg.points[i];
      const gapKm = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng);

      if (gapKm > 0.2 && gapKm <= 50 && lookups < 6) {
        lookups++;
        const snapped = await fetchOsrmSegment(prev, curr);
        if (snapped && snapped.coords.length >= 2) {
          modified = true;
          const totalPts = snapped.coords.length;
          const dt = curr.timestamp - prev.timestamp;
          for (let k = 1; k < totalPts - 1; k++) {
            const [lng, lat] = snapped.coords[k];
            newPoints.push({
              lat,
              lng,
              timestamp: Math.round(prev.timestamp + (dt * k) / (totalPts - 1)),
              speedKmh: curr.speedKmh,
            });
          }
        }
      }
      newPoints.push(curr);
    }

    if (modified) {
      seg.points = newPoints;
      let roadKm = 0;
      for (let i = 1; i < newPoints.length; i++) {
        roadKm += haversineKm(
          newPoints[i - 1].lat,
          newPoints[i - 1].lng,
          newPoints[i].lat,
          newPoints[i].lng
        );
      }
      seg.distanceKm = Number(roadKm.toFixed(2));
    }
  }
}
