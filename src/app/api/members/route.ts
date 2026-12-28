import { NextRequest, NextResponse } from "next/server";
import {
  createMember,
  deleteMember,
  getLatestMemberLocations,
  getLocationPoints,
  getMembers,
  getPlaces,
  setMemberShareHistory,
} from "@/lib/db";
import {
  computeDailyAnalytics,
  haversineKm,
  type JourneySegment,
} from "@/lib/geo";
import { reverseGeocodeStop } from "@/lib/geocode";
import { snapSparseJourneysToRoads } from "@/lib/routing";
import { isRequestAuthorized } from "@/lib/auth";

const PALETTE = [
  "#38bdf8",
  "#a855f7",
  "#f472b6",
  "#fb923c",
  "#34d399",
  "#facc15",
];

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const focusMemberId = searchParams.get("memberId");
    const tzOffsetMin = Number(searchParams.get("tzOffset") || "0");
    const requestedDate =
      searchParams.get("date") ||
      new Date(Date.now() - tzOffsetMin * 60_000).toISOString().slice(0, 10);

    const [members, latest, savedPlaces] = await Promise.all([
      getMembers(),
      getLatestMemberLocations(),
      getPlaces(),
    ]);

    const liveLocations = await Promise.all(
      latest.map(async (loc) => {
        let matchedPlace: (typeof savedPlaces)[number] | null = null;
        for (const p of savedPlaces) {
          if (
            haversineKm(loc.lat, loc.lng, p.lat, p.lng) * 1000 <=
            p.radius_m
          ) {
            matchedPlace = p;
            break;
          }
        }

        const placeName = matchedPlace
          ? matchedPlace.name
          : await reverseGeocodeStop(loc.lat, loc.lng);

        // Compute arrival timestamp at current spot from last 24h points
        const since24h = loc.timestamp - 24 * 60 * 60 * 1000;
        const recentPts = await getLocationPoints({
          memberId: loc.id,
          dateRange: [since24h, loc.timestamp],
        });
        let arrivedAt = loc.timestamp;
        const anchorLat = matchedPlace ? matchedPlace.lat : loc.lat;
        const anchorLng = matchedPlace ? matchedPlace.lng : loc.lng;
        const radiusM = matchedPlace ? matchedPlace.radius_m : 100;
        for (let i = recentPts.length - 1; i >= 0; i--) {
          const dM =
            haversineKm(
              anchorLat,
              anchorLng,
              recentPts[i].lat,
              recentPts[i].lng
            ) * 1000;
          if (dM <= radiusM) {
            arrivedAt = recentPts[i].timestamp;
          } else {
            break;
          }
        }

        return {
          id: loc.id,
          name: loc.name,
          color: loc.color,
          shareHistory: loc.share_history,
          lat: loc.lat,
          lng: loc.lng,
          speedKmh:
            loc.speed != null ? Math.max(0, Math.round(loc.speed * 3.6)) : 0,
          battery: loc.battery != null ? Math.round(loc.battery) : null,
          timestamp: loc.timestamp,
          arrivedAt,
          isSavedPlace: Boolean(matchedPlace),
          placeName,
        };
      })
    );

    let memberDaily = null;
    if (focusMemberId) {
      const target = members.find((m) => m.id === focusMemberId);
      if (target && target.share_history) {
        const startUtc =
          Date.parse(`${requestedDate}T00:00:00.000Z`) + tzOffsetMin * 60_000;
        const endUtc = startUtc + 24 * 60 * 60 * 1000 - 1;
        const rawRangePts = await getLocationPoints({
          memberId: target.id,
          dateRange: [startUtc - 18 * 3_600_000, endUtc],
        });
        const pts = rawRangePts.filter((p) => p.timestamp >= startUtc);
        let prevLastPt = null;
        for (let k = rawRangePts.length - 1; k >= 0; k--) {
          const p = rawRangePts[k];
          if (p.timestamp < startUtc && (p.accuracy == null || p.accuracy <= 350)) {
            prevLastPt = p;
            break;
          }
        }
        memberDaily = computeDailyAnalytics(
          requestedDate,
          pts,
          savedPlaces,
          tzOffsetMin,
          prevLastPt
        );
        const jSegs = memberDaily.segments.filter(
          (s): s is JourneySegment => s.type === "journey"
        );
        await Promise.all([
          ...memberDaily.segments.map(async (seg) => {
            if (seg.type === "stay" && !seg.placeName) {
              seg.placeName = await reverseGeocodeStop(seg.lat, seg.lng);
            }
          }),
          snapSparseJourneysToRoads(jSegs),
        ]);

        if (jSegs.length > 0) {
          let totalKm = 0;
          let walkingKm = 0;
          let drivingKm = 0;
          for (const j of jSegs) {
            totalKm += j.distanceKm;
            if (j.mode === "walking") walkingKm += j.distanceKm;
            else if (j.mode !== "stationary") drivingKm += j.distanceKm;
          }
          memberDaily.totalKm = Number(totalKm.toFixed(2));
          memberDaily.walkingKm = Number(walkingKm.toFixed(2));
          memberDaily.drivingKm = Number(drivingKm.toFixed(2));
          memberDaily.estimatedSteps = Math.round(memberDaily.walkingKm * 1312);
          memberDaily.activeKm = memberDaily.walkingKm;
        }
      }
    }

    return NextResponse.json({ members, liveLocations, memberDaily });
  } catch (error) {
    console.error("GET /api/members error:", error);
    return NextResponse.json(
      { error: "Failed to load members" },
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
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    const existing = await getMembers();
    const color =
      typeof body.color === "string" && body.color
        ? body.color
        : PALETTE[existing.length % PALETTE.length];

    const member = await createMember(name, color);
    return NextResponse.json({ ok: true, member });
  } catch (error) {
    console.error("POST /api/members error:", error);
    return NextResponse.json(
      { error: "Failed to add member" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }
    await setMemberShareHistory(id, Boolean(body.shareHistory));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("PATCH /api/members error:", error);
    return NextResponse.json(
      { error: "Failed to update member" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }
    await deleteMember(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/members error:", error);
    return NextResponse.json(
      { error: "Failed to remove member" },
      { status: 500 }
    );
  }
}
