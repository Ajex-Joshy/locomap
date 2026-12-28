import { latLngToCell, cellToBoundary } from "h3-js";

export type TransportMode =
  | "stationary"
  | "walking"
  | "cycling"
  | "driving"
  | "transit";

export interface RawPoint {
  id?: number;
  lat: number;
  lng: number;
  accuracy?: number | null;
  altitude?: number | null;
  speed?: number | null; // m/s
  heading?: number | null;
  timestamp: number; // epoch ms
  source?: string;
  battery?: number | null;
  h3_index?: string | null;
}

export interface StaySegment {
  type: "stay";
  id: string;
  lat: number;
  lng: number;
  startTime: number;
  endTime: number;
  durationMinutes: number;
  pointCount: number;
  placeName?: string;
  placeCategory?: string;
  isCustomPlace?: boolean;
}

export interface JourneySegment {
  type: "journey";
  id: string;
  startTime: number;
  endTime: number;
  durationMinutes: number;
  distanceKm: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  mode: TransportMode;
  isPassenger?: boolean;
  points: { lat: number; lng: number; timestamp: number; speedKmh: number }[];
}

export type TimelineSegment = StaySegment | JourneySegment;

export interface DailyAnalytics {
  date: string; // YYYY-MM-DD
  totalKm: number;
  movingMinutes: number;
  stationaryMinutes: number;
  placesCount: number;
  tripsCount: number;
  maxSpeedKmh: number;
  furthestFromStartKm: number;
  uniqueHexes: number;
  kmByMode: Record<TransportMode, number>;
  hourlyKm: number[]; // 24 buckets in user's local hour
  activeKm: number;
  co2SavedKg: number;
  walkingKm: number;
  walkingMinutes: number;
  estimatedSteps: number;
  drivingKm: number;
  fuelDrivingKm: number;
  drivingMinutes: number;
  segments: TimelineSegment[];
  storySummary: string;
  pointCount: number;
}

export interface HexFeature {
  h3Index: string;
  visitCount: number;
  boundary: [number, number][]; // [lng, lat]
}

const EARTH_RADIUS_KM = 6371;
export const H3_RESOLUTION = 9; // ~174m edge, ideal for neighborhood fog-of-war

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function computeH3Index(lat: number, lng: number): string {
  return latLngToCell(lat, lng, H3_RESOLUTION);
}

export function getHexBoundaries(
  hexCounts: Map<string, number>
): HexFeature[] {
  const features: HexFeature[] = [];
  for (const [h3Index, visitCount] of hexCounts.entries()) {
    // cellToBoundary returns [lat, lng][]; MapLibre expects [lng, lat][]
    const boundaryLatLng = cellToBoundary(h3Index);
    const boundary: [number, number][] = boundaryLatLng.map(([lat, lng]) => [
      lng,
      lat,
    ]);
    // Close ring
    if (boundary.length > 0) {
      boundary.push(boundary[0]);
    }
    features.push({ h3Index, visitCount, boundary });
  }
  return features;
}

export function inferTransportMode(
  avgSpeedKmh: number,
  maxSpeedKmh: number
): TransportMode {
  if (maxSpeedKmh < 1.5 && avgSpeedKmh < 1.2) return "stationary";
  if (avgSpeedKmh <= 8.5 && maxSpeedKmh <= 13) return "walking";
  return "driving";
}

/**
 * Two-tier accuracy filter:
 * - Always drops coarse cell-tower spikes (>350m) and unrealistic GPS teleports (>350 km/h).
 * - Keeps <=100m fixes always; keeps 100m-350m fixes only when no <=100m fix exists within ±2 min
 *   so sparse trips don't vanish.
 * - Suppresses high-frequency indoor micro-jitter (<10m within 45s while stationary).
 */
export function filterCleanPoints(points: RawPoint[]): RawPoint[] {
  const sorted = [...points].sort((a, b) => a.timestamp - b.timestamp);

  // Pre-collect high-accuracy timestamps (<=100m or unknown) for fallback check
  const goodTimestamps: number[] = [];
  for (const pt of sorted) {
    if (pt.accuracy == null || pt.accuracy <= 100) {
      goodTimestamps.push(pt.timestamp);
    }
  }

  let goodIdx = 0;
  const hasNearbyGoodFix = (ts: number): boolean => {
    while (
      goodIdx < goodTimestamps.length &&
      goodTimestamps[goodIdx] < ts - 120_000
    ) {
      goodIdx++;
    }
    return (
      goodIdx < goodTimestamps.length &&
      Math.abs(goodTimestamps[goodIdx] - ts) <= 120_000
    );
  };

  const cleaned: RawPoint[] = [];

  for (let idx = 0; idx < sorted.length; idx++) {
    const pt = sorted[idx];
    if (pt.accuracy != null) {
      if (pt.accuracy > 350) continue;
      if (pt.accuracy > 100 && hasNearbyGoodFix(pt.timestamp)) continue;
    }

    if (cleaned.length > 0) {
      const prev = cleaned[cleaned.length - 1];
      if (pt.timestamp === prev.timestamp) continue;

      const dtMs = pt.timestamp - prev.timestamp;
      const dtHours = dtMs / 3_600_000;
      const distKm = haversineKm(prev.lat, prev.lng, pt.lat, pt.lng);

      if (dtHours > 0 && distKm / dtHours > 350 && distKm > 0.3) {
        // Likely GPS jump/teleport
        continue;
      }

      // Suppress redundant indoor micro-jitter while keeping periodic heartbeats
      const isLastPoint = idx === sorted.length - 1;
      if (
        !isLastPoint &&
        distKm < 0.01 &&
        dtMs < 45_000 &&
        (pt.speed == null || pt.speed < 0.5)
      ) {
        continue;
      }
    }
    cleaned.push(pt);
  }

  // Drop single-point lateral GPS bounces: a >35m-accuracy ping sandwiched between
  // accurate (<=25m) neighbors within 35s that adds >40m of triangle detour.
  if (cleaned.length < 3) return cleaned;
  const debounced: RawPoint[] = [cleaned[0]];
  for (let i = 1; i < cleaned.length - 1; i++) {
    const prev = debounced[debounced.length - 1];
    const curr = cleaned[i];
    const next = cleaned[i + 1];
    if (
      curr.accuracy != null &&
      curr.accuracy > 35 &&
      (prev.accuracy == null || prev.accuracy <= 25) &&
      (next.accuracy == null || next.accuracy <= 25) &&
      next.timestamp - prev.timestamp <= 35_000
    ) {
      const d1 = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng);
      const d2 = haversineKm(curr.lat, curr.lng, next.lat, next.lng);
      const direct = haversineKm(prev.lat, prev.lng, next.lat, next.lng);
      if (d1 + d2 > direct + 0.04) {
        continue;
      }
    }
    debounced.push(curr);
  }
  debounced.push(cleaned[cleaned.length - 1]);
  return debounced;
}

export interface NamedPlace {
  name: string;
  category: string;
  lat: number;
  lng: number;
  radius_m: number;
}

function matchSavedPlace(
  lat: number,
  lng: number,
  savedPlaces: NamedPlace[]
): NamedPlace | undefined {
  for (const place of savedPlaces) {
    const distMeters = haversineKm(lat, lng, place.lat, place.lng) * 1000;
    if (distMeters <= place.radius_m) {
      return place;
    }
  }
  return undefined;
}

/**
 * Segments a day's sorted points into Stays (dwelling within 80m for >= 4 min)
 * and Journeys between them.
 */
export function segmentDayTimeline(
  rawPoints: RawPoint[],
  savedPlaces: NamedPlace[] = []
): TimelineSegment[] {
  const points = filterCleanPoints(rawPoints);
  if (points.length === 0) return [];

  const STAY_RADIUS_KM = 0.08; // 80 meters
  const MIN_STAY_MS = 4 * 60 * 1000; // 4 minutes

  const segments: TimelineSegment[] = [];
  let i = 0;
  let journeyBuffer: RawPoint[] = [];

  const MAX_IDLE_GAP_MS = 10 * 60 * 1000; // 10 minutes

  const emitJourneyChunk = (chunk: RawPoint[]) => {
    if (chunk.length < 2) return;
    let distanceKm = 0;
    let maxSpeedKmh = 0;
    const ptsWithSpeed: {
      lat: number;
      lng: number;
      timestamp: number;
      speedKmh: number;
    }[] = [];

    for (let k = 0; k < chunk.length; k++) {
      const curr = chunk[k];
      let speedKmh = curr.speed != null ? curr.speed * 3.6 : 0;
      if (k > 0) {
        const prev = chunk[k - 1];
        const segKm = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng);
        distanceKm += segKm;
        const dtHours = (curr.timestamp - prev.timestamp) / 3_600_000;
        if (dtHours > 0 && curr.speed == null) {
          speedKmh = segKm / dtHours;
        }
      }
      if (speedKmh > maxSpeedKmh && speedKmh < 300) {
        maxSpeedKmh = speedKmh;
      }
      ptsWithSpeed.push({
        lat: curr.lat,
        lng: curr.lng,
        timestamp: curr.timestamp,
        speedKmh: Number(speedKmh.toFixed(1)),
      });
    }

    const startPt = chunk[0];
    const endPt = chunk[chunk.length - 1];
    const netDisplacementKm = haversineKm(
      startPt.lat,
      startPt.lng,
      endPt.lat,
      endPt.lng
    );
    const startTime = startPt.timestamp;
    const endTime = endPt.timestamp;
    const durationMinutes = Math.max(1, (endTime - startTime) / 60_000);
    const avgSpeedKmh =
      durationMinutes > 0 ? distanceKm / (durationMinutes / 60) : 0;

    // Ignore stationary indoor jitter loops that go nowhere
    if (distanceKm < 0.05) return;
    if (durationMinutes > 5 && netDisplacementKm < 0.04 && distanceKm < 0.3) {
      return;
    }

    let mode = inferTransportMode(avgSpeedKmh, maxSpeedKmh);
    // Sparse 2-3 point road jumps (>=300m) shouldn't be misclassified as Foot from gap-averaged speed
    if (chunk.length <= 3 && distanceKm >= 0.3 && maxSpeedKmh === 0) {
      mode = "driving";
    }

    segments.push({
      type: "journey",
      id: `journey-${startTime}`,
      startTime,
      endTime,
      durationMinutes: Math.round(durationMinutes),
      distanceKm: Number(distanceKm.toFixed(2)),
      avgSpeedKmh: Number(avgSpeedKmh.toFixed(1)),
      maxSpeedKmh: Number(maxSpeedKmh.toFixed(1)),
      mode,
      points: ptsWithSpeed,
    });
  };

  const flushJourney = () => {
    if (journeyBuffer.length < 2) {
      journeyBuffer = [];
      return;
    }

    // Split on >10-minute idle gaps so sleeping/stationary periods never count as moving time
    let chunk: RawPoint[] = [journeyBuffer[0]];
    for (let k = 1; k < journeyBuffer.length; k++) {
      const prev = journeyBuffer[k - 1];
      const curr = journeyBuffer[k];
      const dtMs = curr.timestamp - prev.timestamp;
      const gapKm = haversineKm(prev.lat, prev.lng, curr.lat, curr.lng);

      if (dtMs > MAX_IDLE_GAP_MS) {
        const gapSpeedKmh = gapKm / (dtMs / 3_600_000);

        const prevSaved = matchSavedPlace(prev.lat, prev.lng, savedPlaces);
        const isLikelyStop =
          gapSpeedKmh < 5 ||
          (Boolean(prevSaved) && gapSpeedKmh < 20) ||
          (dtMs >= 20 * 60_000 && gapSpeedKmh < 12);

        if (gapKm <= 0.15) {
          emitJourneyChunk(chunk);
          // Stationary overnight/idle gap -> emit as a Stay
          const centerLat = (prev.lat + curr.lat) / 2;
          const centerLng = (prev.lng + curr.lng) / 2;
          const matched = matchSavedPlace(centerLat, centerLng, savedPlaces);
          segments.push({
            type: "stay",
            id: `stay-${prev.timestamp}`,
            lat: Number(centerLat.toFixed(6)),
            lng: Number(centerLng.toFixed(6)),
            startTime: prev.timestamp,
            endTime: curr.timestamp,
            durationMinutes: Math.round(dtMs / 60_000),
            pointCount: 2,
            placeName: matched?.name,
            placeCategory: matched?.category,
            isCustomPlace: Boolean(matched),
          });
          chunk = [curr];
        } else if (isLikelyStop) {
          emitJourneyChunk(chunk);
          // Quiet stop at `prev` followed by departure to `curr`
          const estTravelMs = Math.min(
            Math.round(dtMs * 0.25),
            Math.max(60_000, Math.round((gapKm / 18) * 3_600_000))
          );
          const stayEnd = curr.timestamp - estTravelMs;
          if (stayEnd - prev.timestamp >= MIN_STAY_MS) {
            const matched = prevSaved || matchSavedPlace(prev.lat, prev.lng, savedPlaces);
            segments.push({
              type: "stay",
              id: `stay-${prev.timestamp}`,
              lat: Number(prev.lat.toFixed(6)),
              lng: Number(prev.lng.toFixed(6)),
              startTime: prev.timestamp,
              endTime: stayEnd,
              durationMinutes: Math.round((stayEnd - prev.timestamp) / 60_000),
              pointCount: 1,
              placeName: matched?.name,
              placeCategory: matched?.category,
              isCustomPlace: Boolean(matched),
            });
          }
          emitJourneyChunk([{ ...prev, timestamp: stayEnd }, curr]);
          chunk = [curr];
        } else {
          // Moving across a sparse ping gap (>= 5 km/h) -> keep as one continuous journey
          chunk.push(curr);
        }
      } else {
        chunk.push(curr);
      }
    }
    emitJourneyChunk(chunk);
    journeyBuffer = [];
  };

  while (i < points.length) {
    let sumLat = points[i].lat;
    let sumLng = points[i].lng;
    let count = 1;
    let lastValidIdx = i;
    let j = i + 1;

    while (j < points.length) {
      const centroidLat = sumLat / count;
      const centroidLng = sumLng / count;
      const dist = haversineKm(
        centroidLat,
        centroidLng,
        points[j].lat,
        points[j].lng
      );

      if (dist <= STAY_RADIUS_KM) {
        sumLat += points[j].lat;
        sumLng += points[j].lng;
        count++;
        lastValidIdx = j;
        j++;
        continue;
      }

      // Tolerate a single noisy GPS spike if the next ping returns within 80m of centroid
      if (
        j + 1 < points.length &&
        points[j + 1].timestamp - points[j].timestamp <= 120_000
      ) {
        const nextDist = haversineKm(
          centroidLat,
          centroidLng,
          points[j + 1].lat,
          points[j + 1].lng
        );
        if (nextDist <= STAY_RADIUS_KM) {
          j++;
          continue;
        }
      }
      break;
    }

    const clusterDuration = points[lastValidIdx].timestamp - points[i].timestamp;
    if (clusterDuration >= MIN_STAY_MS && count >= 2) {
      // Connect last journey point to stay start for seamless line
      if (journeyBuffer.length > 0) {
        journeyBuffer.push(points[i]);
        flushJourney();
      }

      const centerLat = sumLat / count;
      const centerLng = sumLng / count;
      const matched = matchSavedPlace(centerLat, centerLng, savedPlaces);

      segments.push({
        type: "stay",
        id: `stay-${points[i].timestamp}`,
        lat: Number(centerLat.toFixed(6)),
        lng: Number(centerLng.toFixed(6)),
        startTime: points[i].timestamp,
        endTime: points[lastValidIdx].timestamp,
        durationMinutes: Math.round(clusterDuration / 60_000),
        pointCount: count,
        placeName: matched?.name,
        placeCategory: matched?.category,
        isCustomPlace: Boolean(matched),
      });

      // Next journey can start from the last point of this stay
      journeyBuffer.push(points[lastValidIdx]);
      i = j;
    } else {
      journeyBuffer.push(points[i]);
      i++;
    }
  }

  flushJourney();

  // Merge consecutive stays at the same place (or within 120m) separated only by
  // a brief GPS-wander loop (<0.25 km or <4 min).
  const merged: TimelineSegment[] = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    const prevPrev = merged.length >= 2 ? merged[merged.length - 2] : null;

    if (seg.type === "stay" && prev?.type === "stay") {
      const sameNamed =
        seg.isCustomPlace &&
        prev.isCustomPlace &&
        seg.placeName === prev.placeName;
      const closeEnough =
        haversineKm(prev.lat, prev.lng, seg.lat, seg.lng) <= 0.12;
      if (sameNamed || closeEnough) {
        prev.endTime = seg.endTime;
        prev.durationMinutes = Math.round(
          (prev.endTime - prev.startTime) / 60_000
        );
        prev.pointCount += seg.pointCount;
        continue;
      }
    }

    if (
      seg.type === "stay" &&
      prev?.type === "journey" &&
      prevPrev?.type === "stay" &&
      prev.distanceKm < 0.25 &&
      prev.durationMinutes < 4
    ) {
      const sameNamed =
        seg.isCustomPlace &&
        prevPrev.isCustomPlace &&
        seg.placeName === prevPrev.placeName;
      const closeEnough =
        haversineKm(prevPrev.lat, prevPrev.lng, seg.lat, seg.lng) <= 0.12;
      if (sameNamed || closeEnough) {
        merged.pop(); // drop the tiny jitter journey
        prevPrev.endTime = seg.endTime;
        prevPrev.durationMinutes = Math.round(
          (prevPrev.endTime - prevPrev.startTime) / 60_000
        );
        prevPrev.pointCount += seg.pointCount;
        continue;
      }
    }

    if (seg.type === "journey" && prev?.type === "journey") {
      // Merge consecutive journeys that have no Stay between them
      prev.endTime = seg.endTime;
      prev.durationMinutes = Math.max(
        1,
        Math.round((prev.endTime - prev.startTime) / 60_000)
      );
      prev.distanceKm = Number((prev.distanceKm + seg.distanceKm).toFixed(2));
      prev.maxSpeedKmh = Math.max(prev.maxSpeedKmh, seg.maxSpeedKmh);
      prev.points = [...prev.points, ...seg.points.slice(1)];
      prev.avgSpeedKmh = Number(
        (prev.distanceKm / (prev.durationMinutes / 60)).toFixed(1)
      );
      if (prev.mode === "walking" && seg.mode !== "walking") {
        prev.mode = seg.mode;
      }
      continue;
    }

    merged.push(seg);
  }

  return merged;
}

export function computeDailyAnalytics(
  date: string,
  rawPoints: RawPoint[],
  savedPlaces: NamedPlace[] = [],
  tzOffsetMin = 0,
  prevDayLastPoint?: RawPoint | null
): DailyAnalytics {
  const points = filterCleanPoints(rawPoints);
  const isCalendarDay = /^\d{4}-\d{2}-\d{2}$/.test(date);

  // Carry over previous day's last known location as a 12:00 AM anchor when
  // the first ping of the day arrives later in the morning (within 18h).
  let timelineInput = points;
  if (isCalendarDay && prevDayLastPoint) {
    const dayStartUtc =
      Date.parse(`${date}T00:00:00.000Z`) + tzOffsetMin * 60_000;
    const sincePrevMs = dayStartUtc - prevDayLastPoint.timestamp;
    if (
      sincePrevMs >= 0 &&
      sincePrevMs <= 18 * 3_600_000 &&
      (points.length === 0 || points[0].timestamp - dayStartUtc > 4 * 60_000)
    ) {
      timelineInput = [
        { ...prevDayLastPoint, timestamp: dayStartUtc, speed: 0 },
        ...points,
      ];
    }
  }

  const segments = segmentDayTimeline(timelineInput, savedPlaces);

  // For past calendar days, ensure the timeline reaches 11:59 PM:
  // - If the final segment is a stay, extend it to 11:59 PM.
  // - If the final segment is a journey, add an arrival stay from its end to 11:59 PM.
  if (isCalendarDay && segments.length > 0) {
    const todayLocal = new Date(Date.now() - tzOffsetMin * 60_000)
      .toISOString()
      .slice(0, 10);
    if (date < todayLocal) {
      const dayStartUtc =
        Date.parse(`${date}T00:00:00.000Z`) + tzOffsetMin * 60_000;
      const dayEndUtc = dayStartUtc + 24 * 60 * 60 * 1000 - 1;
      const lastSeg = segments[segments.length - 1];

      if (lastSeg.type === "stay") {
        if (lastSeg.endTime < dayEndUtc) {
          lastSeg.endTime = dayEndUtc;
          lastSeg.durationMinutes = Math.round(
            (dayEndUtc - lastSeg.startTime) / 60_000
          );
        }
      } else if (
        lastSeg.type === "journey" &&
        lastSeg.points.length > 0 &&
        dayEndUtc - lastSeg.endTime >= 4 * 60_000
      ) {
        const endPt = lastSeg.points[lastSeg.points.length - 1];
        const matched = matchSavedPlace(endPt.lat, endPt.lng, savedPlaces);
        segments.push({
          type: "stay",
          id: `stay-${lastSeg.endTime}`,
          lat: Number(endPt.lat.toFixed(6)),
          lng: Number(endPt.lng.toFixed(6)),
          startTime: lastSeg.endTime,
          endTime: dayEndUtc,
          durationMinutes: Math.round((dayEndUtc - lastSeg.endTime) / 60_000),
          pointCount: 1,
          placeName: matched?.name,
          placeCategory: matched?.category,
          isCustomPlace: Boolean(matched),
        });
      }
    }
  }

  const kmByMode: Record<TransportMode, number> = {
    stationary: 0,
    walking: 0,
    cycling: 0,
    driving: 0,
    transit: 0,
  };

  let totalKm = 0;
  let movingMinutes = 0;
  let stationaryMinutes = 0;
  let placesCount = 0;
  let tripsCount = 0;
  let maxSpeedKmh = 0;
  let walkingMinutes = 0;
  let drivingMinutes = 0;
  const hourlyKm = new Array<number>(24).fill(0);

  for (const seg of segments) {
    if (seg.type === "stay") {
      placesCount++;
      stationaryMinutes += seg.durationMinutes;
    } else {
      tripsCount++;
      totalKm += seg.distanceKm;
      movingMinutes += seg.durationMinutes;
      if (seg.mode === "walking") {
        walkingMinutes += seg.durationMinutes;
      } else if (seg.mode !== "stationary") {
        drivingMinutes += seg.durationMinutes;
      }
      kmByMode[seg.mode] = Number(
        (kmByMode[seg.mode] + seg.distanceKm).toFixed(2)
      );
      if (seg.maxSpeedKmh > maxSpeedKmh) maxSpeedKmh = seg.maxSpeedKmh;

      // Attribute each point-to-point sub-segment to its local hour
      for (let k = 1; k < seg.points.length; k++) {
        const p1 = seg.points[k - 1];
        const p2 = seg.points[k];
        const dKm = haversineKm(p1.lat, p1.lng, p2.lat, p2.lng);
        const localHour = new Date(p2.timestamp - tzOffsetMin * 60_000).getUTCHours();
        hourlyKm[localHour] = Number((hourlyKm[localHour] + dKm).toFixed(2));
      }
    }
  }

  let furthestFromStartKm = 0;
  const hexSet = new Set<string>();
  if (points.length > 0) {
    const origin = points[0];
    for (const pt of points) {
      const d = haversineKm(origin.lat, origin.lng, pt.lat, pt.lng);
      if (d > furthestFromStartKm) furthestFromStartKm = d;
      hexSet.add(pt.h3_index || computeH3Index(pt.lat, pt.lng));
    }
  }

  totalKm = Number(totalKm.toFixed(2));
  const walkingKm = Number((kmByMode.walking || 0).toFixed(2));
  const drivingKm = Number(
    ((kmByMode.driving || 0) + (kmByMode.cycling || 0) + (kmByMode.transit || 0)).toFixed(2)
  );
  const estimatedSteps = Math.round(walkingKm * 1312);
  const activeKm = walkingKm;
  const co2SavedKg = Number((activeKm * 0.171).toFixed(2));
  furthestFromStartKm = Number(furthestFromStartKm.toFixed(2));
  maxSpeedKmh = Number(maxSpeedKmh.toFixed(1));

  const hrs = Math.floor(movingMinutes / 60);
  const mins = movingMinutes % 60;
  const movingStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;

  const storySummary =
    points.length === 0
      ? `No travel recorded on ${date}.`
      : `${totalKm} km traveled • ${movingStr} moving • ${placesCount} ${
          placesCount === 1 ? "place" : "places"
        } • ${hexSet.size} zones explored`;

  return {
    date,
    totalKm,
    movingMinutes,
    stationaryMinutes,
    placesCount,
    tripsCount,
    maxSpeedKmh,
    furthestFromStartKm,
    uniqueHexes: hexSet.size,
    kmByMode,
    hourlyKm,
    activeKm,
    co2SavedKg,
    walkingKm,
    walkingMinutes,
    estimatedSteps,
    drivingKm,
    fuelDrivingKm: drivingKm,
    drivingMinutes,
    segments,
    storySummary,
    pointCount: points.length,
  };
}

/**
 * Lightweight GPX <trkpt> parser for browser/server import without extra XML dependencies.
 */
export function parseGpxText(gpxXml: string): RawPoint[] {
  const points: RawPoint[] = [];
  const trkptRegex =
    /<trkpt\b[^>]*lat=["']([^"']+)["'][^>]*lon=["']([^"']+)["'][^>]*>([\s\S]*?)<\/trkpt>/gi;
  const timeRegex = /<time>([^<]+)<\/time>/i;
  const eleRegex = /<ele>([^<]+)<\/ele>/i;

  let match: RegExpExecArray | null;
  let fallbackTime = Date.now() - 3_600_000;

  while ((match = trkptRegex.exec(gpxXml)) !== null) {
    const lat = parseFloat(match[1]);
    const lng = parseFloat(match[2]);
    const inner = match[3];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const timeMatch = timeRegex.exec(inner);
    const eleMatch = eleRegex.exec(inner);
    const timestamp = timeMatch
      ? Date.parse(timeMatch[1].trim())
      : (fallbackTime += 10_000);
    const altitude = eleMatch ? parseFloat(eleMatch[1]) : null;

    if (Number.isFinite(timestamp)) {
      points.push({
        lat,
        lng,
        altitude: altitude != null && Number.isFinite(altitude) ? altitude : null,
        timestamp,
        source: "gpx",
      });
    }
  }
  return points;
}
