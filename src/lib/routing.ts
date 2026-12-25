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

async function fetchOsrmMapMatch(
  seg: JourneySegment
): Promise<CachedRoute | null> {
  const key = `match:${seg.id}:${seg.points.length}:${seg.points[seg.points.length - 1].timestamp}`;

  try {
    const cached = await getCachedGeocode(key);
    if (cached) {
      return JSON.parse(cached) as CachedRoute;
    }
  } catch {
    // ignore cache miss
  }

  try {
    const sampled = downsamplePoints(seg.points, 65);
    const coordsStr = sampled.map((p) => `${p.lng},${p.lat}`).join(";");
    const tsStr = sampled
      .map((p) => Math.floor(p.timestamp / 1000))
      .join(";");
    const url = `https://router.project-osrm.org/match/v1/driving/${coordsStr}?timestamps=${tsStr}&geometries=geojson&overview=full&gaps=ignore`;

    const res = await fetch(url, {
      headers: { "User-Agent": "LocoMap/1.0" },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      code?: string;
      matchings?: {
        distance: number;
        geometry?: { coordinates?: [number, number][] };
      }[];
    };

    if (json.code !== "Ok" || !json.matchings || json.matchings.length === 0) {
      return null;
    }

    const allCoords: [number, number][] = [];
    let totalMeters = 0;
    for (const m of json.matchings) {
      totalMeters += m.distance || 0;
      const c = m.geometry?.coordinates;
      if (c && c.length > 0) {
        allCoords.push(...c);
      }
    }

    if (allCoords.length < 2) return null;

    const result: CachedRoute = {
      coords: allCoords,
      distanceKm: Number((totalMeters / 1000).toFixed(2)),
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
 * 2. Runs OSRM Map-Matching on multi-point Drive segments for road-centerline accuracy.
 * 3. Falls back to OSRM point-to-point routing for sparse >200m gaps.
 */
export async function snapSparseJourneysToRoads(
  segments: JourneySegment[]
): Promise<void> {
  let lookups = 0;

  for (const seg of segments) {
    if (seg.points.length < 2) continue;

    if (seg.mode === "walking") {
      smoothWalkingSegment(seg);
      continue;
    }

    // Try full OSRM map-matching for multi-point Drive journeys (>=3 points)
    if (seg.points.length >= 3 && lookups < 5) {
      lookups++;
      const matched = await fetchOsrmMapMatch(seg);
      if (matched && matched.coords.length >= 2 && matched.distanceKm > 0) {
        const startTs = seg.points[0].timestamp;
        const endTs = seg.points[seg.points.length - 1].timestamp;
        const dt = endTs - startTs;
        const n = matched.coords.length;
        seg.points = matched.coords.map(([lng, lat], idx) => ({
          lat,
          lng,
          timestamp: Math.round(startTs + (dt * idx) / Math.max(1, n - 1)),
          speedKmh: seg.avgSpeedKmh,
        }));
        seg.distanceKm = matched.distanceKm;
        continue;
      }
    }

    // Fallback: snap any sparse >200m gaps along the journey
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
