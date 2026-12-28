import { NextRequest, NextResponse } from "next/server";
import {
  deleteLocationPoints,
  getLocationPoints,
  getMemberByToken,
  insertLocationPoints,
  NewLocationPoint,
} from "@/lib/db";
import { computeH3Index } from "@/lib/geo";
import { isRequestAuthorized } from "@/lib/auth";

interface IncomingPoint {
  lat?: number;
  lng?: number;
  lon?: number; // OwnTracks
  accuracy?: number | null;
  acc?: number | null; // OwnTracks
  altitude?: number | null;
  alt?: number | null; // OwnTracks
  speed?: number | null;
  vel?: number | null; // OwnTracks (km/h)
  heading?: number | null;
  cog?: number | null; // OwnTracks
  timestamp?: number;
  tst?: number; // OwnTracks (epoch seconds)
  source?: string;
  battery?: number | null;
  batt?: number | null; // OwnTracks
  _type?: string; // OwnTracks
}

function normalizePoint(raw: IncomingPoint): NewLocationPoint | null {
  const isOwnTracks = raw._type === "location" || raw.lon !== undefined;
  const lat = Number(raw.lat);
  const lng = Number(raw.lng ?? raw.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  const timestamp = raw.timestamp
    ? Number(raw.timestamp)
    : raw.tst
      ? Number(raw.tst) * 1000
      : Date.now();

  const accuracy = raw.accuracy ?? raw.acc ?? null;
  const altitude = raw.altitude ?? raw.alt ?? null;
  // OwnTracks vel is km/h; standard Geolocation speed is m/s
  const speed =
    raw.speed != null
      ? Number(raw.speed)
      : raw.vel != null
        ? Number(raw.vel) / 3.6
        : null;
  const heading = raw.heading ?? raw.cog ?? null;
  const battery = raw.battery ?? raw.batt ?? null;
  const source = raw.source || (isOwnTracks ? "owntracks" : "browser");

  return {
    lat,
    lng,
    accuracy: accuracy != null ? Number(accuracy) : null,
    altitude: altitude != null ? Number(altitude) : null,
    speed,
    heading: heading != null ? Number(heading) : null,
    timestamp,
    source,
    battery: battery != null ? Number(battery) : null,
    h3_index: computeH3Index(lat, lng),
  };
}

export async function POST(req: NextRequest) {
  const urlToken = new URL(req.url).searchParams.get("token");
  const matchedMember = urlToken ? await getMemberByToken(urlToken) : null;

  if (!matchedMember && !(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const memberId = matchedMember ? matchedMember.id : "me";

  try {
    const body = await req.json();
    // OwnTracks sends non-location messages (e.g. _type: "lwt" or "transition")
    if (body._type && body._type !== "location") {
      return NextResponse.json([]);
    }

    const rawList: IncomingPoint[] = Array.isArray(body.points)
      ? body.points
      : Array.isArray(body)
        ? body
        : [body];

    const normalized = rawList
      .map(normalizePoint)
      .filter((pt): pt is NewLocationPoint => pt !== null)
      .map((pt) => ({ ...pt, member_id: memberId }));

    const inserted = await insertLocationPoints(normalized);

    // OwnTracks expects an empty JSON array on success
    if (body._type === "location") {
      return NextResponse.json([]);
    }

    return NextResponse.json({ ok: true, inserted });
  } catch (error) {
    console.error("POST /api/locations error:", error);
    return NextResponse.json(
      { error: "Failed to save location" },
      { status: 400 }
    );
  }
}

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date");
    const tzOffsetMin = Number(searchParams.get("tzOffset") || "0");
    const memberId = searchParams.get("memberId") || "me";

    let points;
    if (date) {
      const startUtc =
        Date.parse(`${date}T00:00:00.000Z`) + tzOffsetMin * 60_000;
      const endUtc = startUtc + 24 * 60 * 60 * 1000 - 1;
      points = await getLocationPoints({
        dateRange: [startUtc, endUtc],
        memberId,
      });
    } else {
      points = await getLocationPoints({ memberId });
    }

    return NextResponse.json({ points });
  } catch (error) {
    console.error("GET /api/locations error:", error);
    return NextResponse.json(
      { error: "Failed to fetch locations" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date");
    const tzOffsetMin = Number(searchParams.get("tzOffset") || "0");

    if (date) {
      const startUtc =
        Date.parse(`${date}T00:00:00.000Z`) + tzOffsetMin * 60_000;
      const endUtc = startUtc + 24 * 60 * 60 * 1000 - 1;
      await deleteLocationPoints([startUtc, endUtc]);
    } else {
      await deleteLocationPoints();
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/locations error:", error);
    return NextResponse.json(
      { error: "Failed to delete locations" },
      { status: 500 }
    );
  }
}
