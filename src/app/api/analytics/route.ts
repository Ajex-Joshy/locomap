import { NextRequest, NextResponse } from "next/server";
import { getLocationPoints, getPlaces, LocationPointRow } from "@/lib/db";
import {
  computeDailyAnalytics,
  computeH3Index,
  getHexBoundaries,
  haversineKm,
  filterCleanPoints,
} from "@/lib/geo";
import { isRequestAuthorized } from "@/lib/auth";

function formatLocalDate(timestampMs: number, tzOffsetMin: number): string {
  const shifted = new Date(timestampMs - tzOffsetMin * 60_000);
  return shifted.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const tzOffsetMin = Number(searchParams.get("tzOffset") || "0");
    const requestedDate =
      searchParams.get("date") || formatLocalDate(Date.now(), tzOffsetMin);

    const [allPoints, savedPlaces] = await Promise.all([
      getLocationPoints(),
      getPlaces(),
    ]);

    const byDate = new Map<string, LocationPointRow[]>();
    const hexCounts = new Map<string, number>();

    for (const pt of allPoints) {
      const d = formatLocalDate(pt.timestamp, tzOffsetMin);
      const list = byDate.get(d);
      if (list) list.push(pt);
      else byDate.set(d, [pt]);

      const hex = pt.h3_index || computeH3Index(pt.lat, pt.lng);
      hexCounts.set(hex, (hexCounts.get(hex) || 0) + 1);
    }

    const dayPoints = byDate.get(requestedDate) || [];
    const daily = computeDailyAnalytics(requestedDate, dayPoints, savedPlaces);

    const availableDates = Array.from(byDate.keys()).sort();
    const recentDates = availableDates.slice(-14);
    const recentDays = recentDates.map((d) => {
      const pts = filterCleanPoints(byDate.get(d) || []);
      let km = 0;
      for (let i = 1; i < pts.length; i++) {
        km += haversineKm(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
      }
      return {
        date: d,
        totalKm: Number(km.toFixed(2)),
        pointCount: pts.length,
      };
    });

    let allTimeKm = 0;
    for (const [, pts] of byDate.entries()) {
      const clean = filterCleanPoints(pts);
      for (let i = 1; i < clean.length; i++) {
        allTimeKm += haversineKm(
          clean[i - 1].lat,
          clean[i - 1].lng,
          clean[i].lat,
          clean[i].lng
        );
      }
    }

    const fogHexes = getHexBoundaries(hexCounts);

    return NextResponse.json({
      daily,
      recentDays,
      availableDates,
      allTime: {
        totalKm: Number(allTimeKm.toFixed(2)),
        totalPoints: allPoints.length,
        totalDays: byDate.size,
        totalUniqueHexes: hexCounts.size,
      },
      fogHexes,
      places: savedPlaces,
    });
  } catch (error) {
    console.error("GET /api/analytics error:", error);
    return NextResponse.json(
      { error: "Failed to compute analytics" },
      { status: 500 }
    );
  }
}
