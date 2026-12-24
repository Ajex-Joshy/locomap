import { NextRequest, NextResponse } from "next/server";
import { deletePlace, getPlaces, insertPlace } from "@/lib/db";
import { isRequestAuthorized } from "@/lib/auth";

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const places = await getPlaces();
    return NextResponse.json({ places });
  } catch (error) {
    console.error("GET /api/places error:", error);
    return NextResponse.json(
      { error: "Failed to fetch places" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { name, category = "custom", lat, lng, radius_m = 100 } =
      await req.json();
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return NextResponse.json(
        { error: "name, lat, and lng are required" },
        { status: 400 }
      );
    }

    const id = await insertPlace({
      name: String(name).trim(),
      category: String(category),
      lat: Number(lat),
      lng: Number(lng),
      radius_m: Number(radius_m),
    });

    return NextResponse.json({ ok: true, id });
  } catch (error) {
    console.error("POST /api/places error:", error);
    return NextResponse.json(
      { error: "Failed to create place" },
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
    const id = Number(searchParams.get("id"));
    if (!Number.isFinite(id)) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }
    await deletePlace(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/places error:", error);
    return NextResponse.json(
      { error: "Failed to delete place" },
      { status: 500 }
    );
  }
}
