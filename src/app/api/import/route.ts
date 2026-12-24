import { NextRequest, NextResponse } from "next/server";
import { insertLocationPoints, insertPlace, NewLocationPoint } from "@/lib/db";
import { computeH3Index, parseGpxText, RawPoint } from "@/lib/geo";
import { isRequestAuthorized } from "@/lib/auth";

function interpolateRoute(
  start: [number, number],
  end: [number, number],
  startTimeMs: number,
  durationMin: number,
  steps: number,
  jitterScale = 0.0004
): RawPoint[] {
  const pts: RawPoint[] = [];
  const totalMs = durationMin * 60_000;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wave = Math.sin(t * Math.PI) * jitterScale;
    const lat = start[0] + (end[0] - start[0]) * t + wave;
    const lng = start[1] + (end[1] - start[1]) * t - wave * 0.7;
    pts.push({
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      accuracy: 12,
      timestamp: Math.round(startTimeMs + totalMs * t),
      source: "demo",
    });
  }
  return pts;
}

function generateDemoData(tzOffsetMin: number): {
  points: RawPoint[];
  places: { name: string; category: string; lat: number; lng: number }[];
} {
  const home: [number, number] = [12.9716, 77.5946];
  const office: [number, number] = [12.9352, 77.6245];
  const cafe: [number, number] = [12.9784, 77.6408];
  const park: [number, number] = [12.9763, 77.5929];
  const gym: [number, number] = [12.9612, 77.6054];

  const places = [
    { name: "Home", category: "home", lat: home[0], lng: home[1] },
    { name: "Office Hub", category: "work", lat: office[0], lng: office[1] },
    { name: "Third Wave Cafe", category: "cafe", lat: cafe[0], lng: cafe[1] },
    { name: "Cubbon Park", category: "park", lat: park[0], lng: park[1] },
    { name: "IronWorks Gym", category: "fitness", lat: gym[0], lng: gym[1] },
  ];

  const points: RawPoint[] = [];
  const nowLocal = Date.now() - tzOffsetMin * 60_000;
  const todayMidnightUtc =
    Date.parse(
      new Date(nowLocal).toISOString().slice(0, 10) + "T00:00:00.000Z"
    ) +
    tzOffsetMin * 60_000;

  for (let dayOffset = 6; dayOffset >= 0; dayOffset--) {
    const dayStart = todayMidnightUtc - dayOffset * 86_400_000;
    const h = (hour: number, min = 0) => dayStart + (hour * 60 + min) * 60_000;

    points.push(...interpolateRoute(home, home, h(7, 0), 20, 4, 0.00005));

    if (dayOffset % 2 === 0) {
      points.push(...interpolateRoute(home, park, h(7, 25), 10, 8, 0.0002));
      points.push(...interpolateRoute(park, park, h(7, 36), 25, 6, 0.0003));
      points.push(...interpolateRoute(park, home, h(8, 2), 10, 8, 0.0002));
    }

    if (dayOffset !== 1) {
      points.push(
        ...interpolateRoute(home, office, h(9, 15), 28, 24, 0.0012)
      );
      points.push(
        ...interpolateRoute(office, office, h(9, 45), 240, 8, 0.00005)
      );

      if (dayOffset % 3 === 0) {
        points.push(
          ...interpolateRoute(office, cafe, h(13, 50), 18, 16, 0.0008)
        );
        points.push(
          ...interpolateRoute(cafe, cafe, h(14, 10), 40, 5, 0.00005)
        );
        points.push(
          ...interpolateRoute(cafe, office, h(14, 52), 18, 16, 0.0008)
        );
      }

      if (dayOffset % 2 === 1) {
        points.push(
          ...interpolateRoute(office, gym, h(18, 15), 16, 14, 0.0006)
        );
        points.push(...interpolateRoute(gym, gym, h(18, 35), 50, 6, 0.00005));
        points.push(
          ...interpolateRoute(gym, home, h(19, 30), 12, 10, 0.0004)
        );
      } else {
        points.push(
          ...interpolateRoute(office, home, h(18, 30), 30, 22, 0.0011)
        );
      }
    } else {
      points.push(...interpolateRoute(home, cafe, h(11, 0), 22, 18, 0.0009));
      points.push(...interpolateRoute(cafe, cafe, h(11, 25), 65, 6, 0.00005));
      points.push(...interpolateRoute(cafe, park, h(12, 35), 18, 14, 0.0007));
      points.push(...interpolateRoute(park, park, h(12, 55), 45, 6, 0.0003));
      points.push(...interpolateRoute(park, home, h(13, 45), 12, 10, 0.0002));
    }

    points.push(...interpolateRoute(home, home, h(21, 0), 15, 3, 0.00004));
  }

  return { points, places };
}

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();

    if (body.type === "demo") {
      const tzOffsetMin = Number(body.tzOffset || "0");
      const { points, places } = generateDemoData(tzOffsetMin);

      for (const p of places) {
        await insertPlace({
          name: p.name,
          category: p.category,
          lat: p.lat,
          lng: p.lng,
          radius_m: 120,
        });
      }

      const toInsert: NewLocationPoint[] = points.map((pt) => ({
        lat: pt.lat,
        lng: pt.lng,
        accuracy: pt.accuracy ?? 12,
        altitude: null,
        speed: null,
        heading: null,
        timestamp: pt.timestamp,
        source: "demo",
        battery: null,
        h3_index: computeH3Index(pt.lat, pt.lng),
      }));

      const importedPoints = await insertLocationPoints(toInsert);

      return NextResponse.json({
        ok: true,
        importedPoints,
        importedPlaces: places.length,
      });
    }

    if (body.type === "gpx" && typeof body.content === "string") {
      const points = parseGpxText(body.content);
      if (points.length === 0) {
        return NextResponse.json(
          { error: "No valid <trkpt> points found in GPX file" },
          { status: 400 }
        );
      }

      const toInsert: NewLocationPoint[] = points.map((pt) => ({
        lat: pt.lat,
        lng: pt.lng,
        accuracy: null,
        altitude: pt.altitude ?? null,
        speed: null,
        heading: null,
        timestamp: pt.timestamp,
        source: "gpx",
        battery: null,
        h3_index: computeH3Index(pt.lat, pt.lng),
      }));

      const importedPoints = await insertLocationPoints(toInsert);
      return NextResponse.json({ ok: true, importedPoints });
    }

    return NextResponse.json(
      { error: "Unsupported import type" },
      { status: 400 }
    );
  } catch (error) {
    console.error("POST /api/import error:", error);
    return NextResponse.json(
      { error: "Failed to import data" },
      { status: 500 }
    );
  }
}
