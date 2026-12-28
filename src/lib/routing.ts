import { getCachedGeocode, saveCachedGeocode } from "./db";
import { haversineKm, type JourneySegment } from "./geo";

type Point = JourneySegment["points"][number];

/**
 * Routes a single sparse gap (>250m) between two points via OSRM /route/v1/driving,
 * cached by rounded endpoints. Rejects implausible detours (>2.5x straight-line + 0.3km).
 */
async function fetchOsrmPairRoute(
  p1: Point,
  p2: Point,
  straightKm: number
): Promise<[number, number][] | null> {
  const key = `pair1:${p1.lat.toFixed(4)},${p1.lng.toFixed(4)}->${p2.lat.toFixed(4)},${p2.lng.toFixed(4)}`;

  try {
    const cached = await getCachedGeocode(key);
    if (cached) {
      return JSON.parse(cached) as [number, number][];
    }
  } catch {
    // ignore cache miss
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${p1.lng},${p1.lat};${p2.lng},${p2.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, {
      headers: { "User-Agent": "LocoMap/1.0" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      routes?: {
        distance: number;
        geometry?: { coordinates?: [number, number][] };
      }[];
    };

    const route = json.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (!route || !coords || coords.length < 2) return null;

    const osrmKm = route.distance / 1000;
    if (osrmKm > straightKm * 2.5 + 0.3) {
      return null;
    }

    await saveCachedGeocode(key, JSON.stringify(coords)).catch(() => {});
    return coords;
  } catch {
    return null;
  }
}

function smoothWalkingSegment(seg: JourneySegment): void {
  if (seg.points.length < 4) return;
  const smoothed: JourneySegment["points"] = [seg.points[0]];
  for (let i = 1; i < seg.points.length - 1; i++) {
    const prev = seg.points[i - 1];
    const curr = seg.points[i];
    const next = seg.points[i + 1];
    smoothed.push({
      ...curr,
      lat: Number((0.25 * prev.lat + 0.5 * curr.lat + 0.25 * next.lat).toFixed(6)),
      lng: Number((0.25 * prev.lng + 0.5 * curr.lng + 0.25 * next.lng).toFixed(6)),
    });
  }
  smoothed.push(seg.points[seg.points.length - 1]);
  seg.points = smoothed;

  let km = 0;
  for (let i = 1; i < smoothed.length; i++) {
    km += haversineKm(
      smoothed[i - 1].lat,
      smoothed[i - 1].lng,
      smoothed[i].lat,
      smoothed[i].lng
    );
  }
  seg.distanceKm = Number(km.toFixed(2));
}

/**
 * 1. Smooths Foot segments to remove minor GPS wobble.
 * 2. Snaps ONLY individual sparse gaps (>250m) in Drive segments to real roads via OSRM,
 *    preserving all dense GPS-recorded points so OSRM never invents detour loops.
 */
export async function snapSparseJourneysToRoads(
  segments: JourneySegment[]
): Promise<void> {
  await Promise.all(
    segments.map(async (seg) => {
      if (seg.points.length < 2) return;

      if (seg.mode === "walking") {
        smoothWalkingSegment(seg);
        return;
      }

      const gapIndices: number[] = [];
      for (let i = 1; i < seg.points.length; i++) {
        const dKm = haversineKm(
          seg.points[i - 1].lat,
          seg.points[i - 1].lng,
          seg.points[i].lat,
          seg.points[i].lng
        );
        if (dKm > 0.25) {
          gapIndices.push(i);
        }
      }

      if (gapIndices.length === 0) return;

      const gapCoordsMap = new Map<number, [number, number][]>();
      await Promise.all(
        gapIndices.slice(0, 12).map(async (idx) => {
          const p1 = seg.points[idx - 1];
          const p2 = seg.points[idx];
          const straightKm = haversineKm(p1.lat, p1.lng, p2.lat, p2.lng);
          const coords = await fetchOsrmPairRoute(p1, p2, straightKm);
          if (coords && coords.length > 2) {
            gapCoordsMap.set(idx, coords);
          }
        })
      );

      if (gapCoordsMap.size === 0) return;

      const rebuilt: Point[] = [seg.points[0]];
      for (let i = 1; i < seg.points.length; i++) {
        const p1 = seg.points[i - 1];
        const p2 = seg.points[i];
        const coords = gapCoordsMap.get(i);
        if (coords && coords.length > 2) {
          const dt = p2.timestamp - p1.timestamp;
          const innerCount = coords.length - 2;
          for (let k = 1; k <= innerCount; k++) {
            const [lng, lat] = coords[k];
            rebuilt.push({
              lat,
              lng,
              timestamp: Math.round(p1.timestamp + (dt * k) / (innerCount + 1)),
              speedKmh: seg.avgSpeedKmh,
            });
          }
        }
        rebuilt.push(p2);
      }

      seg.points = rebuilt;
      let totalKm = 0;
      for (let i = 1; i < rebuilt.length; i++) {
        totalKm += haversineKm(
          rebuilt[i - 1].lat,
          rebuilt[i - 1].lng,
          rebuilt[i].lat,
          rebuilt[i].lng
        );
      }
      seg.distanceKm = Number(totalKm.toFixed(2));
    })
  );
}
