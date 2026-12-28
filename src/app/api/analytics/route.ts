import { NextRequest, NextResponse } from "next/server";
import {
  getLocationPoints,
  getPassengerJourneyIds,
  getPlaces,
  getTripOdometers,
  LocationPointRow,
} from "@/lib/db";
import {
  computeDailyAnalytics,
  computeH3Index,
  getHexBoundaries,
  type DailyAnalytics,
  type JourneySegment,
} from "@/lib/geo";
import { reverseGeocodeStop } from "@/lib/geocode";
import { snapSparseJourneysToRoads } from "@/lib/routing";
import { isRequestAuthorized } from "@/lib/auth";

// In-memory cache for past days' road-snapped daily analytics so Insights & Day Report
// always agree without re-running OSRM or segmentation on every 10s poll.
const pastDayCache = new Map<string, DailyAnalytics>();

function setPastDayCache(key: string, val: DailyAnalytics) {
  if (pastDayCache.size > 120) {
    const firstKey = pastDayCache.keys().next().value;
    if (firstKey) pastDayCache.delete(firstKey);
  }
  pastDayCache.set(key, val);
}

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

    const [allPoints, savedPlaces, odometers, passengerIdList] =
      await Promise.all([
        getLocationPoints(),
        getPlaces(),
        getTripOdometers(),
        getPassengerJourneyIds(),
      ]);
    const passengerIds = new Set(passengerIdList);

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

    const getPrevDayLastPoint = (dateStr: string): LocationPointRow | null => {
      const prevMs = Date.parse(`${dateStr}T00:00:00.000Z`) - 86_400_000;
      if (Number.isNaN(prevMs)) return null;
      const prevDate = new Date(prevMs).toISOString().slice(0, 10);
      const prevPts = byDate.get(prevDate);
      if (!prevPts || prevPts.length === 0) return null;
      for (let k = prevPts.length - 1; k >= 0; k--) {
        const p = prevPts[k];
        if (p.accuracy == null || p.accuracy <= 350) return p;
      }
      return null;
    };

    const dayPoints = byDate.get(requestedDate) || [];
    const daily = computeDailyAnalytics(
      requestedDate,
      dayPoints,
      savedPlaces,
      tzOffsetMin,
      getPrevDayLastPoint(requestedDate)
    );

    // Reverse-geocode any stays in the selected day that don't have a custom place name
    // and snap sparse >200m journey gaps to real OpenStreetMap roads
    const journeySegs = daily.segments.filter(
      (s): s is JourneySegment => s.type === "journey"
    );
    await Promise.all([
      ...daily.segments.map(async (seg) => {
        if (seg.type === "stay" && !seg.placeName) {
          seg.placeName = await reverseGeocodeStop(seg.lat, seg.lng);
        }
      }),
      snapSparseJourneysToRoads(journeySegs),
    ]);

    // Recompute day km totals if road-snapping updated any journey distances
    // and mark passenger rides to exclude them from fuel calculations
    let fuelDrivingKm = 0;
    for (const j of journeySegs) {
      if (passengerIds.has(j.id)) {
        j.isPassenger = true;
      } else if (j.mode !== "walking" && j.mode !== "stationary") {
        fuelDrivingKm += j.distanceKm;
      }
    }
    if (journeySegs.length > 0) {
      let totalKm = 0;
      let walkingKm = 0;
      let drivingKm = 0;
      for (const j of journeySegs) {
        totalKm += j.distanceKm;
        if (j.mode === "walking") walkingKm += j.distanceKm;
        else if (j.mode !== "stationary") drivingKm += j.distanceKm;
      }
      daily.totalKm = Number(totalKm.toFixed(2));
      daily.walkingKm = Number(walkingKm.toFixed(2));
      daily.drivingKm = Number(drivingKm.toFixed(2));
      daily.kmByMode = {
        stationary: 0,
        walking: daily.walkingKm,
        cycling: 0,
        driving: daily.drivingKm,
        transit: 0,
      };
      daily.fuelDrivingKm = Number(fuelDrivingKm.toFixed(2));
      daily.estimatedSteps = Math.round(daily.walkingKm * 1312);
      daily.activeKm = daily.walkingKm;
    } else {
      daily.fuelDrivingKm = 0;
    }

    const availableDates = Array.from(byDate.keys()).sort();
    const recentDates = availableDates.slice(-14);

    let allTimeKm = 0;
    let allTimeActiveKm = 0;
    let allTimeMovingMin = 0;
    let allTimeCo2Saved = 0;

    const dailyStatsList: {
      date: string;
      totalKm: number;
      activeKm: number;
      movingMinutes: number;
      co2SavedKg: number;
      pointCount: number;
    }[] = [];

    const placeTotals = new Map<
      string,
      { name: string; totalMinutes: number; visits: number }
    >();
    const placeVisits: {
      name: string;
      date: string;
      startTime: number;
      endTime: number;
      durationMinutes: number;
    }[] = [];

    const todayLocal = formatLocalDate(Date.now(), tzOffsetMin);
    const placesSig = savedPlaces
      .map((p) => `${p.id}:${p.name}:${p.radius_m}`)
      .join(",");

    const dailyStatsByDate = new Map<string, DailyAnalytics>();
    dailyStatsByDate.set(requestedDate, daily);

    const otherDates = availableDates.filter((d) => d !== requestedDate);
    await Promise.all(
      otherDates.map(async (d) => {
        const pts = byDate.get(d) || [];
        const prevPt = getPrevDayLastPoint(d);
        const lastTs = pts.length > 0 ? pts[pts.length - 1].timestamp : 0;
        const cacheKey = `${d}|${pts.length}|${lastTs}|${prevPt?.timestamp ?? 0}|${placesSig}|${tzOffsetMin}`;
        if (d < todayLocal) {
          const cached = pastDayCache.get(cacheKey);
          if (cached) {
            dailyStatsByDate.set(d, cached);
            return;
          }
        }

        const stats = computeDailyAnalytics(
          d,
          pts,
          savedPlaces,
          tzOffsetMin,
          prevPt
        );
        const jSegs = stats.segments.filter(
          (s): s is JourneySegment => s.type === "journey"
        );
        if (jSegs.length > 0) {
          await snapSparseJourneysToRoads(jSegs);
          let totalKm = 0;
          let walkingKm = 0;
          let drivingKm = 0;
          for (const j of jSegs) {
            totalKm += j.distanceKm;
            if (j.mode === "walking") walkingKm += j.distanceKm;
            else if (j.mode !== "stationary") drivingKm += j.distanceKm;
          }
          stats.totalKm = Number(totalKm.toFixed(2));
          stats.walkingKm = Number(walkingKm.toFixed(2));
          stats.drivingKm = Number(drivingKm.toFixed(2));
          stats.kmByMode = {
            stationary: 0,
            walking: stats.walkingKm,
            cycling: 0,
            driving: stats.drivingKm,
            transit: 0,
          };
          stats.estimatedSteps = Math.round(stats.walkingKm * 1312);
          stats.activeKm = stats.walkingKm;
        }
        if (d < todayLocal) {
          setPastDayCache(cacheKey, stats);
        }
        dailyStatsByDate.set(d, stats);
      })
    );

    for (const d of availableDates) {
      const stats = dailyStatsByDate.get(d)!;
      allTimeKm += stats.totalKm;
      allTimeActiveKm += stats.activeKm;
      allTimeMovingMin += stats.movingMinutes;
      allTimeCo2Saved += stats.co2SavedKg;

      dailyStatsList.push({
        date: d,
        totalKm: stats.totalKm,
        activeKm: stats.activeKm,
        movingMinutes: stats.movingMinutes,
        co2SavedKg: stats.co2SavedKg,
        pointCount: stats.pointCount,
      });

      for (const seg of stats.segments) {
        if (seg.type === "stay" && seg.placeName) {
          const prev = placeTotals.get(seg.placeName) || {
            name: seg.placeName,
            totalMinutes: 0,
            visits: 0,
          };
          prev.totalMinutes += seg.durationMinutes;
          prev.visits += 1;
          placeTotals.set(seg.placeName, prev);
          placeVisits.push({
            name: seg.placeName,
            date: d,
            startTime: seg.startTime,
            endTime: seg.endTime,
            durationMinutes: seg.durationMinutes,
          });
        }
      }
    }

    const recentDays = recentDates.map((d) => {
      const found = dailyStatsList.find((x) => x.date === d);
      return (
        found || {
          date: d,
          totalKm: 0,
          activeKm: 0,
          movingMinutes: 0,
          co2SavedKg: 0,
          pointCount: 0,
        }
      );
    });

    const summarizeWindow = (days: typeof dailyStatsList) => {
      const totalKm = Number(
        days.reduce((s, x) => s + x.totalKm, 0).toFixed(2)
      );
      const activeKm = Number(
        days.reduce((s, x) => s + x.activeKm, 0).toFixed(2)
      );
      const movingMinutes = days.reduce((s, x) => s + x.movingMinutes, 0);
      const co2SavedKg = Number(
        days.reduce((s, x) => s + x.co2SavedKg, 0).toFixed(2)
      );
      const avgDailyKm =
        days.length > 0 ? Number((totalKm / days.length).toFixed(1)) : 0;
      return { totalKm, activeKm, movingMinutes, co2SavedKg, avgDailyKm };
    };

    const last7 = dailyStatsList.slice(-7);
    const prev7 = dailyStatsList.slice(-14, -7);
    const last7Summary = summarizeWindow(last7);
    const prev7Summary = summarizeWindow(prev7);
    const deltaPctVsPrev7 =
      prev7Summary.totalKm > 0
        ? Math.round(
            ((last7Summary.totalKm - prev7Summary.totalKm) /
              prev7Summary.totalKm) *
              100
          )
        : null;

    const last30Summary = summarizeWindow(dailyStatsList.slice(-30));
    const topPlaces = Array.from(placeTotals.values())
      .sort((a, b) => b.totalMinutes - a.totalMinutes)
      .slice(0, 5);

    const monthPrefix = requestedDate.slice(0, 7); // YYYY-MM
    const monthDays = dailyStatsList
      .filter((d) => d.date.startsWith(monthPrefix))
      .map((d) => ({ date: d.date, totalKm: d.totalKm }));

    const lastPingAt =
      allPoints.length > 0
        ? allPoints[allPoints.length - 1].timestamp
        : null;

    // 4-Week breakdown for the selectedDate's month (Days 1-7, 8-14, 15-21, 22-end)
    const monthlyWeeks = [
      { label: "Week 1", range: "1–7", totalKm: 0, walkingKm: 0, drivingKm: 0 },
      { label: "Week 2", range: "8–14", totalKm: 0, walkingKm: 0, drivingKm: 0 },
      { label: "Week 3", range: "15–21", totalKm: 0, walkingKm: 0, drivingKm: 0 },
      { label: "Week 4", range: "22+", totalKm: 0, walkingKm: 0, drivingKm: 0 },
    ];
    for (const d of availableDates) {
      if (!d.startsWith(monthPrefix)) continue;
      const dayNum = Number(d.slice(8, 10));
      const idx = dayNum <= 7 ? 0 : dayNum <= 14 ? 1 : dayNum <= 21 ? 2 : 3;
      const stats = dailyStatsByDate.get(d);
      if (!stats) continue;
      monthlyWeeks[idx].totalKm = Number(
        (monthlyWeeks[idx].totalKm + stats.totalKm).toFixed(2)
      );
      monthlyWeeks[idx].walkingKm = Number(
        (monthlyWeeks[idx].walkingKm + stats.walkingKm).toFixed(2)
      );
      monthlyWeeks[idx].drivingKm = Number(
        (monthlyWeeks[idx].drivingKm + stats.drivingKm).toFixed(2)
      );
    }

    const trips = await Promise.all(
      odometers.map(async (odo) => {
        const pts = allPoints.filter((p) => p.timestamp >= odo.started_at);
        const stats = computeDailyAnalytics(`trip-${odo.id}`, pts, savedPlaces, 0);
        const tripJSegs = stats.segments.filter(
          (s): s is JourneySegment => s.type === "journey"
        );
        if (tripJSegs.length > 0) {
          await snapSparseJourneysToRoads(tripJSegs);
        }
        let totalKm = 0;
        let walkingKm = 0;
        let drivingKm = 0;
        let tripFuelDrivingKm = 0;
        for (const seg of tripJSegs) {
          totalKm += seg.distanceKm;
          if (seg.mode === "walking") {
            walkingKm += seg.distanceKm;
          } else if (seg.mode !== "stationary") {
            drivingKm += seg.distanceKm;
            if (!passengerIds.has(seg.id)) {
              tripFuelDrivingKm += seg.distanceKm;
            }
          }
        }
        const finalTotalKm = Number(totalKm.toFixed(2));
        const finalWalkingKm = Number(walkingKm.toFixed(2));
        const finalDrivingKm = Number(drivingKm.toFixed(2));
        return {
          id: odo.id,
          label: odo.label,
          startedAt: odo.started_at,
          totalKm: finalTotalKm,
          activeKm: finalWalkingKm,
          walkingKm: finalWalkingKm,
          walkingMinutes: stats.walkingMinutes,
          estimatedSteps: Math.round(finalWalkingKm * 1312),
          drivingKm: finalDrivingKm,
          fuelDrivingKm: Number(tripFuelDrivingKm.toFixed(2)),
          drivingMinutes: stats.drivingMinutes,
          movingMinutes: stats.movingMinutes,
          stopsCount: stats.placesCount,
          maxSpeedKmh: stats.maxSpeedKmh,
        };
      })
    );

    const fogHexes = getHexBoundaries(hexCounts);
    placeVisits.sort((a, b) => b.startTime - a.startTime);

    return NextResponse.json({
      daily,
      recentDays,
      availableDates,
      allTime: {
        totalKm: Number(allTimeKm.toFixed(2)),
        activeKm: Number(allTimeActiveKm.toFixed(2)),
        movingMinutes: allTimeMovingMin,
        co2SavedKg: Number(allTimeCo2Saved.toFixed(2)),
        totalPoints: allPoints.length,
        totalDays: byDate.size,
        totalUniqueHexes: hexCounts.size,
      },
      periods: {
        last7: { ...last7Summary, deltaPctVsPrev7 },
        last30: last30Summary,
      },
      topPlaces,
      placeVisits,
      monthDays,
      lastPingAt,
      monthlyWeeks,
      trips,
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
