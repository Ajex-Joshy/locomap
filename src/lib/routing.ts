import { getCachedGeocode, saveCachedGeocode } from "./db";
import { haversineKm, type JourneySegment } from "./geo";

type Point = JourneySegment["points"][number];

function pathKm(points: { lat: number; lng: number }[]): number {
  let km = 0;
  for (let i = 1; i < points.length; i++) {
    km += haversineKm(
      points[i - 1].lat,
      points[i - 1].lng,
      points[i].lat,
      points[i].lng
    );
  }
  return km;
}

/**
 * Map-matches a dense GPS chunk (<=8 points) onto real roads via OSRM /match/v1/driving.
 * Public OSRM rejects >10 points with 400 TooBig, so chunks are capped at 8 points.
 * Uses strict distance sanity bounds (0.90x .. 1.22x + 0.2km) to reject fake loops.
 */
async function matchChunkWithOsrm(
  chunk: Point[]
): Promise<[number, number][] | null> {
  if (chunk.length < 4) return null;

  const key = `match3:${chunk[0].timestamp}:${chunk[chunk.length - 1].timestamp}:${chunk.length}`;
  try {
    const cached = await getCachedGeocode(key);
    if (cached) {
      return JSON.parse(cached) as [number, number][];
    }
  } catch {
    // ignore cache miss
  }

  // OSRM /match requires strictly increasing integer unix timestamps (seconds)
  const deduped: { pt: Point; sec: number }[] = [];
  for (const pt of chunk) {
    const sec = Math.floor(pt.timestamp / 1000);
    if (deduped.length === 0 || sec > deduped[deduped.length - 1].sec) {
      deduped.push({ pt, sec });
    }
  }
  if (deduped.length < 4) return null;

  const gpsKm = pathKm(deduped.map((d) => d.pt));
  if (gpsKm < 0.08) return null;

  try {
    const coordsStr = deduped
      .map((d) => `${d.pt.lng},${d.pt.lat}`)
      .join(";");
    const tsStr = deduped.map((d) => d.sec).join(";");
    const radStr = deduped.map(() => "50").join(";");
    const url = `https://router.project-osrm.org/match/v1/driving/${coordsStr}?overview=full&geometries=geojson&timestamps=${tsStr}&radiuses=${radStr}&gaps=ignore&tidy=true`;

    const res = await fetch(url, {
      headers: { "User-Agent": "LocoMap/1.0" },
      signal: AbortSignal.timeout(4000),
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

    const coords: [number, number][] = [];
    let totalDistM = 0;
    for (const m of json.matchings) {
      const mc = m.geometry?.coordinates;
      if (!mc || mc.length < 2) continue;
      totalDistM += m.distance;
      if (coords.length === 0) coords.push(...mc);
      else coords.push(...mc.slice(1));
    }
    if (coords.length < 2) return null;

    const matchedKm = totalDistM / 1000;
    if (matchedKm < gpsKm * 0.9 || matchedKm > gpsKm * 1.22 + 0.2) {
      return null;
    }

    await saveCachedGeocode(key, JSON.stringify(coords)).catch(() => {});
    return coords;
  } catch {
    return null;
  }
}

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
 * 2. Map-matches dense Drive runs (<=250m spacing) via chunked OSRM /match/v1/driving
 *    with strict distance sanity bounds so curves/hairpins hug the real road without fake loops.
 * 3. Bridges sparse Drive gaps (>250m) via cached OSRM pair routing.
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

      // Partition into dense runs (gaps <= 250m) separated by sparse gaps (> 250m)
      const runs: Point[][] = [];
      let currentRun: Point[] = [seg.points[0]];

      for (let i = 1; i < seg.points.length; i++) {
        const prev = seg.points[i - 1];
        const curr = seg.points[i];
        const dKm = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng);
        if (dKm > 0.25) {
          runs.push(currentRun);
          currentRun = [curr];
        } else {
          currentRun.push(curr);
        }
      }
      runs.push(currentRun);

      // Process each dense run via batched 8-point OSRM /match chunks
      const processedRuns: Point[][] = await Promise.all(
        runs.map(async (run) => {
          if (run.length < 4) return run;

          // Thin dense low-speed clusters (<40m spacing) while keeping endpoints
          const thinned: Point[] = [run[0]];
          for (let i = 1; i < run.length - 1; i++) {
            const last = thinned[thinned.length - 1];
            if (
              haversineKm(last.lat, last.lng, run[i].lat, run[i].lng) >= 0.04
            ) {
              thinned.push(run[i]);
            }
          }
          thinned.push(run[run.length - 1]);
          if (thinned.length < 4) return run;

          const chunks: Point[][] = [];
          for (let s = 0; s < thinned.length; s += 7) {
            const slice = thinned.slice(s, s + 8);
            if (slice.length >= 2) chunks.push(slice);
            if (s + 8 >= thinned.length) break;
          }

          const matchedChunks: Point[][] = new Array(chunks.length);
          const BATCH_SIZE = 5;
          for (let b = 0; b < chunks.length; b += BATCH_SIZE) {
            const batch = chunks.slice(b, b + BATCH_SIZE);
            await Promise.all(
              batch.map(async (chunk, offset) => {
                const coords = await matchChunkWithOsrm(chunk);
                if (!coords || coords.length < 2) {
                  matchedChunks[b + offset] = chunk;
                  return;
                }
                const startTs = chunk[0].timestamp;
                const endTs = chunk[chunk.length - 1].timestamp;
                const dt = endTs - startTs;
                const n = coords.length;
                matchedChunks[b + offset] = coords.map(([lng, lat], idx) => ({
                  lat,
                  lng,
                  timestamp: Math.round(
                    startTs + (dt * idx) / Math.max(1, n - 1)
                  ),
                  speedKmh: seg.avgSpeedKmh,
                }));
              })
            );
          }

          const stitched: Point[] = [];
          for (let c = 0; c < matchedChunks.length; c++) {
            const pts = matchedChunks[c];
            if (c === 0) stitched.push(...pts);
            else stitched.push(...pts.slice(1));
          }
          return stitched;
        })
      );

      // Bridge sparse gaps (> 250m) between consecutive runs
      const gapBridges: ([number, number][] | null)[] = await Promise.all(
        runs.slice(0, -1).map(async (run, idx) => {
          if (idx >= 12) return null;
          const p1 = run[run.length - 1];
          const p2 = runs[idx + 1][0];
          const straightKm = haversineKm(p1.lat, p1.lng, p2.lat, p2.lng);
          return fetchOsrmPairRoute(p1, p2, straightKm);
        })
      );

      const rebuilt: Point[] = [...processedRuns[0]];
      for (let r = 1; r < processedRuns.length; r++) {
        const p1 = runs[r - 1][runs[r - 1].length - 1];
        const p2 = runs[r][0];
        const bridge = gapBridges[r - 1];
        if (bridge && bridge.length > 2) {
          const dt = p2.timestamp - p1.timestamp;
          const innerCount = bridge.length - 2;
          for (let k = 1; k <= innerCount; k++) {
            const [lng, lat] = bridge[k];
            rebuilt.push({
              lat,
              lng,
              timestamp: Math.round(p1.timestamp + (dt * k) / (innerCount + 1)),
              speedKmh: seg.avgSpeedKmh,
            });
          }
        }
        rebuilt.push(...processedRuns[r]);
      }

      if (rebuilt.length >= 2) {
        seg.points = rebuilt;
        seg.distanceKm = Number(pathKm(rebuilt).toFixed(2));
      }
    })
  );
}
