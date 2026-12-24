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
  if (avgSpeedKmh <= 7.5 && maxSpeedKmh <= 12) return "walking";
  if (avgSpeedKmh <= 24 && maxSpeedKmh <= 35) return "cycling";
  if (maxSpeedKmh > 110) return "transit";
  return "driving";
}

/**
 * Filters out low-accuracy points (>150m) and unrealistic GPS teleport spikes (>350 km/h).
 */
export function filterCleanPoints(points: RawPoint[]): RawPoint[] {
  const sorted = [...points].sort((a, b) => a.timestamp - b.timestamp);
  const cleaned: RawPoint[] = [];

  for (const pt of sorted) {
    if (pt.accuracy != null && pt.accuracy > 150) continue;
    if (cleaned.length > 0) {
      const prev = cleaned[cleaned.length - 1];
      const dtHours = (pt.timestamp - prev.timestamp) / 3_600_000;
      const distKm = haversineKm(prev.lat, prev.lng, pt.lat, pt.lng);
      if (dtHours > 0 && distKm / dtHours > 350 && distKm > 0.5) {
        // Likely GPS jump/teleport
        continue;
      }
      // Deduplicate exact same timestamp
      if (pt.timestamp === prev.timestamp) continue;
    }
    cleaned.push(pt);
  }
  return cleaned;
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

  const flushJourney = () => {
    if (journeyBuffer.length < 2) {
      journeyBuffer = [];
      return;
    }
    let distanceKm = 0;
    let maxSpeedKmh = 0;
    const ptsWithSpeed: {
      lat: number;
      lng: number;
      timestamp: number;
      speedKmh: number;
    }[] = [];

    for (let k = 0; k < journeyBuffer.length; k++) {
      const curr = journeyBuffer[k];
      let speedKmh = curr.speed != null ? curr.speed * 3.6 : 0;
      if (k > 0) {
        const prev = journeyBuffer[k - 1];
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

    const startTime = journeyBuffer[0].timestamp;
    const endTime = journeyBuffer[journeyBuffer.length - 1].timestamp;
    const durationMinutes = Math.max(1, (endTime - startTime) / 60_000);
    const avgSpeedKmh =
      durationMinutes > 0 ? distanceKm / (durationMinutes / 60) : 0;

    if (distanceKm >= 0.03) {
      segments.push({
        type: "journey",
        id: `journey-${startTime}`,
        startTime,
        endTime,
        durationMinutes: Math.round(durationMinutes),
        distanceKm: Number(distanceKm.toFixed(2)),
        avgSpeedKmh: Number(avgSpeedKmh.toFixed(1)),
        maxSpeedKmh: Number(maxSpeedKmh.toFixed(1)),
        mode: inferTransportMode(avgSpeedKmh, maxSpeedKmh),
        points: ptsWithSpeed,
      });
    }
    journeyBuffer = [];
  };

  while (i < points.length) {
    let j = i + 1;
    while (j < points.length) {
      const dist = haversineKm(
        points[i].lat,
        points[i].lng,
        points[j].lat,
        points[j].lng
      );
      if (dist > STAY_RADIUS_KM) break;
      j++;
    }

    const clusterDuration = points[j - 1].timestamp - points[i].timestamp;
    if (clusterDuration >= MIN_STAY_MS && j - i >= 2) {
      // Connect last journey point to stay start for seamless line
      if (journeyBuffer.length > 0) {
        journeyBuffer.push(points[i]);
        flushJourney();
      }

      let sumLat = 0;
      let sumLng = 0;
      for (let k = i; k < j; k++) {
        sumLat += points[k].lat;
        sumLng += points[k].lng;
      }
      const centerLat = sumLat / (j - i);
      const centerLng = sumLng / (j - i);
      const matched = matchSavedPlace(centerLat, centerLng, savedPlaces);

      segments.push({
        type: "stay",
        id: `stay-${points[i].timestamp}`,
        lat: Number(centerLat.toFixed(6)),
        lng: Number(centerLng.toFixed(6)),
        startTime: points[i].timestamp,
        endTime: points[j - 1].timestamp,
        durationMinutes: Math.round(clusterDuration / 60_000),
        pointCount: j - i,
        placeName: matched?.name,
        placeCategory: matched?.category,
      });

      // Next journey can start from the last point of this stay
      journeyBuffer.push(points[j - 1]);
      i = j;
    } else {
      journeyBuffer.push(points[i]);
      i++;
    }
  }

  flushJourney();
  return segments;
}

export function computeDailyAnalytics(
  date: string,
  rawPoints: RawPoint[],
  savedPlaces: NamedPlace[] = []
): DailyAnalytics {
  const points = filterCleanPoints(rawPoints);
  const segments = segmentDayTimeline(points, savedPlaces);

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

  for (const seg of segments) {
    if (seg.type === "stay") {
      placesCount++;
      stationaryMinutes += seg.durationMinutes;
    } else {
      tripsCount++;
      totalKm += seg.distanceKm;
      movingMinutes += seg.durationMinutes;
      kmByMode[seg.mode] = Number(
        (kmByMode[seg.mode] + seg.distanceKm).toFixed(2)
      );
      if (seg.maxSpeedKmh > maxSpeedKmh) maxSpeedKmh = seg.maxSpeedKmh;
    }
  }

  // Fallback if points exist but no segmented journey reached threshold
  if (totalKm === 0 && points.length >= 2) {
    for (let k = 1; k < points.length; k++) {
      totalKm += haversineKm(
        points[k - 1].lat,
        points[k - 1].lng,
        points[k].lat,
        points[k].lng
      );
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
