import { NextRequest, NextResponse } from "next/server";
import {
  createMember,
  deleteMember,
  getLatestMemberLocations,
  getMembers,
  getPlaces,
} from "@/lib/db";
import { haversineKm } from "@/lib/geo";
import { reverseGeocodeStop } from "@/lib/geocode";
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
    const [members, latest, savedPlaces] = await Promise.all([
      getMembers(),
      getLatestMemberLocations(),
      getPlaces(),
    ]);

    const liveLocations = await Promise.all(
      latest.map(async (loc) => {
        let placeName: string | null = null;
        for (const p of savedPlaces) {
          if (haversineKm(loc.lat, loc.lng, p.lat, p.lng) * 1000 <= p.radius_m) {
            placeName = p.name;
            break;
          }
        }
        if (!placeName) {
          placeName = await reverseGeocodeStop(loc.lat, loc.lng);
        }
        return {
          id: loc.id,
          name: loc.name,
          color: loc.color,
          lat: loc.lat,
          lng: loc.lng,
          speedKmh:
            loc.speed != null ? Math.max(0, Math.round(loc.speed * 3.6)) : 0,
          battery: loc.battery != null ? Math.round(loc.battery) : null,
          timestamp: loc.timestamp,
          placeName,
        };
      })
    );

    return NextResponse.json({ members, liveLocations });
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
