import { getCachedGeocode, saveCachedGeocode } from "./db";
import { haversineKm, type JourneySegment } from "./geo";

interface CachedRoute {
  coords: [number, number][]; // [lng, lat][]
  distanceKm: number;
}

function downsamplePoints(
  points: JourneySegment["points"],
  maxCount: number
): JourneySegment["points"] {
  if (points.length <= maxCount) return points;
  const out: JourneySegment["points"] = [points[0]];
  const step = (points.length - 1) / (maxCount - 1);
  for (let i = 1; i < maxCount - 1; i++) {
    out.push(points[Math.round(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Routes up to 25 waypoints of a journey in ONE single OSRM /route/v1/driving call.
 * Unlike /match, /route never fails with NoMatch on sparse OwnTracks pings.
 */
async function fetchOsrmMultiWaypointRoute(
  seg: JourneySegment
): Promise<CachedRoute | null> {
  const key = `route2:${seg.id}:${seg.points.length}:${seg.points[seg.points.length - 1].timestamp}`;

  try {
    const cached = await getCachedGeocode(key);
    if (cached) {
      return JSON.parse(cached) as CachedRoute;
    }
  } catch {
    // ignore cache miss
  }

  try {
    const waypoints = downsamplePoints(seg.points, 25);
    const coordsStr = waypoints.map((p) => `${p.lng},${p.lat}`).join(";");
    const url = `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`;

    const res = await fetch(url, {
      headers: { "User-Agent": "LocoMap/1.0" },
      signal: AbortSignal.timeout(3500),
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
 * 2. Routes Drive segments via batched OSRM /route/v1/driving (up to 25 waypoints
 *    in one cached call) so sparse OwnTracks pings follow real highways.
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

      // Check if journey has any gap > 120m (or sparse points) worth snapping to roads
      let hasSparseGap = seg.points.length <= 25;
      if (!hasSparseGap) {
        for (let i = 1; i < seg.points.length; i++) {
          if (
            haversineKm(
              seg.points[i - 1].lat,
              seg.points[i - 1].lng,
              seg.points[i].lat,
              seg.points[i].lng
            ) > 0.12
          ) {
            hasSparseGap = true;
            break;
          }
        }
      }

      if (!hasSparseGap) return;

      const snapped = await fetchOsrmMultiWaypointRoute(seg);
      if (snapped && snapped.coords.length >= 2 && snapped.distanceKm > 0) {
        const startTs = seg.points[0].timestamp;
        const endTs = seg.points[seg.points.length - 1].timestamp;
        const dt = endTs - startTs;
        const n = snapped.coords.length;
        seg.points = snapped.coords.map(([lng, lat], idx) => ({
          lat,
          lng,
          timestamp: Math.round(startTs + (dt * idx) / Math.max(1, n - 1)),
          speedKmh: seg.avgSpeedKmh,
        }));
        seg.distanceKm = snapped.distanceKm;
      }
    })
  );
}
