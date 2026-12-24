import { NextRequest, NextResponse } from "next/server";
import {
  getLocationPoints,
  getPlaces,
  getTripOdometers,
  updateTripOdometer,
} from "@/lib/db";
import { computeDailyAnalytics } from "@/lib/geo";
import { isRequestAuthorized } from "@/lib/auth";

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const [odometers, allPoints, places] = await Promise.all([
      getTripOdometers(),
      getLocationPoints(),
      getPlaces(),
    ]);

    const trips = odometers.map((odo) => {
      const pts = allPoints.filter((p) => p.timestamp >= odo.started_at);
      const stats = computeDailyAnalytics(`trip-${odo.id}`, pts, places, 0);
      return {
        id: odo.id,
        label: odo.label,
        startedAt: odo.started_at,
        totalKm: stats.totalKm,
        activeKm: stats.activeKm,
        walkingKm: stats.walkingKm,
        walkingMinutes: stats.walkingMinutes,
        estimatedSteps: stats.estimatedSteps,
        drivingKm: stats.drivingKm,
        drivingMinutes: stats.drivingMinutes,
        movingMinutes: stats.movingMinutes,
        stopsCount: stats.placesCount,
        maxSpeedKmh: stats.maxSpeedKmh,
      };
    });

    return NextResponse.json({ trips });
  } catch (error) {
    console.error("GET /api/trips error:", error);
    return NextResponse.json(
      { error: "Failed to load trip odometers" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const id = body.id === "B" ? "B" : "A";
    const reset = body.action === "reset";
    const label = typeof body.label === "string" ? body.label : undefined;

    await updateTripOdometer(id, { reset, label });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST /api/trips error:", error);
    return NextResponse.json(
      { error: "Failed to update trip odometer" },
      { status: 500 }
    );
  }
}
