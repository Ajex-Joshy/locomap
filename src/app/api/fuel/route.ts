import { NextRequest, NextResponse } from "next/server";
import {
  deleteFuelLog,
  getFuelLogs,
  getFuelSettings,
  getLocationPoints,
  getPassengerJourneyIds,
  getPlaces,
  insertFuelLog,
  saveFuelSettings,
  setPassengerJourney,
  updateTripOdometer,
} from "@/lib/db";
import { computeDailyAnalytics } from "@/lib/geo";
import { isRequestAuthorized } from "@/lib/auth";

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const tzOffsetMin = Number(searchParams.get("tzOffset") || "0");

    const [settings, logs, allPoints, places, passengerIdList] =
      await Promise.all([
        getFuelSettings(),
        getFuelLogs(),
        getLocationPoints(),
        getPlaces(),
        getPassengerJourneyIds(),
      ]);
    const passengerIds = new Set(passengerIdList);

    const sumFuelDrivingKm = (
      stats: ReturnType<typeof computeDailyAnalytics>
    ) => {
      let km = 0;
      for (const seg of stats.segments) {
        if (
          seg.type === "journey" &&
          seg.mode !== "walking" &&
          seg.mode !== "stationary" &&
          !passengerIds.has(seg.id)
        ) {
          km += seg.distanceKm;
        }
      }
      return km;
    };

    const nowLocal = new Date(Date.now() - tzOffsetMin * 60_000);
    const monthPrefix = nowLocal.toISOString().slice(0, 7);

    let monthSpend = 0;
    let monthLiters = 0;
    for (const l of logs) {
      const logMonth = new Date(l.timestamp - tzOffsetMin * 60_000)
        .toISOString()
        .slice(0, 7);
      if (logMonth === monthPrefix) {
        monthSpend += l.amount;
        monthLiters += l.liters;
      }
    }

    // Distance ridden since the latest refuel (excluding passenger rides)
    let kmSinceLastFill = 0;
    if (logs.length > 0) {
      const latestTs = logs[0].timestamp;
      const pts = allPoints.filter((p) => p.timestamp >= latestTs);
      const stats = computeDailyAnalytics("since-fill", pts, places, tzOffsetMin);
      kmSinceLastFill = sumFuelDrivingKm(stats);
    }

    // Actual mileage between consecutive full-tank refuels (excluding passenger rides)
    const fullLogs = logs.filter((l) => l.is_full_tank);
    const mileageHistory: {
      date: string;
      km: number;
      liters: number;
      kmPerL: number;
    }[] = [];

    for (let i = 0; i < fullLogs.length - 1 && mileageHistory.length < 6; i++) {
      const newer = fullLogs[i];
      const older = fullLogs[i + 1];
      const pts = allPoints.filter(
        (p) => p.timestamp >= older.timestamp && p.timestamp <= newer.timestamp
      );
      const stats = computeDailyAnalytics(
        `span-${i}`,
        pts,
        places,
        tzOffsetMin
      );
      const spanFuelKm = sumFuelDrivingKm(stats);
      if (spanFuelKm > 1 && newer.liters > 0) {
        mileageHistory.push({
          date: new Date(newer.timestamp - tzOffsetMin * 60_000)
            .toISOString()
            .slice(5, 10),
          km: Number(spanFuelKm.toFixed(1)),
          liters: newer.liters,
          kmPerL: Number((spanFuelKm / newer.liters).toFixed(1)),
        });
      }
    }
    mileageHistory.reverse(); // chronological oldest -> newest

    const actualMileageKmPerL =
      mileageHistory.length > 0
        ? mileageHistory[mileageHistory.length - 1].kmPerL
        : null;

    const effectiveMileage = actualMileageKmPerL || settings.mileageKmPerL;
    const activePrice =
      settings.fuelType === "diesel"
        ? settings.dieselPrice
        : settings.petrolPrice;
    const costPerKm = Number((activePrice / effectiveMileage).toFixed(2));
    const maxTankRangeKm = Math.round(settings.tankSizeL * effectiveMileage);
    const estimatedRangeLeftKm =
      logs.length > 0
        ? Math.max(0, Math.round(maxTankRangeKm - kmSinceLastFill))
        : null;

    return NextResponse.json({
      settings,
      logs,
      summary: {
        monthSpend: Number(monthSpend.toFixed(2)),
        monthLiters: Number(monthLiters.toFixed(2)),
        kmSinceLastFill: Number(kmSinceLastFill.toFixed(2)),
        actualMileageKmPerL,
        costPerKm,
        estimatedRangeLeftKm,
        mileageHistory,
      },
    });
  } catch (error) {
    console.error("GET /api/fuel error:", error);
    return NextResponse.json(
      { error: "Failed to load fuel data" },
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

    if (body.action === "save_settings") {
      const updated = await saveFuelSettings({
        enabled:
          typeof body.enabled === "boolean" ? body.enabled : undefined,
        fuelType:
          body.fuelType === "diesel"
            ? "diesel"
            : body.fuelType === "petrol"
              ? "petrol"
              : undefined,
        petrolPrice: Number.isFinite(Number(body.petrolPrice))
          ? Number(body.petrolPrice)
          : undefined,
        dieselPrice: Number.isFinite(Number(body.dieselPrice))
          ? Number(body.dieselPrice)
          : undefined,
        mileageKmPerL: Number.isFinite(Number(body.mileageKmPerL))
          ? Math.max(1, Number(body.mileageKmPerL))
          : undefined,
        tankSizeL: Number.isFinite(Number(body.tankSizeL))
          ? Math.max(1, Number(body.tankSizeL))
          : undefined,
      });
      return NextResponse.json({ ok: true, settings: updated });
    }

    if (body.action === "add_log") {
      const liters = Number(body.liters);
      const amount = Number(body.amount);
      const pricePerLiter = Number(body.pricePerLiter);
      if (
        !Number.isFinite(liters) ||
        liters <= 0 ||
        !Number.isFinite(amount) ||
        amount <= 0
      ) {
        return NextResponse.json(
          { error: "Valid liters and amount are required" },
          { status: 400 }
        );
      }

      const id = await insertFuelLog({
        fuel_type: body.fuelType === "diesel" ? "diesel" : "petrol",
        liters: Number(liters.toFixed(2)),
        amount: Number(amount.toFixed(2)),
        price_per_liter: Number.isFinite(pricePerLiter)
          ? Number(pricePerLiter.toFixed(2))
          : Number((amount / liters).toFixed(2)),
        is_full_tank: Boolean(body.isFullTank),
        note: typeof body.note === "string" ? body.note.trim() : "",
        timestamp: Number(body.timestamp) || Date.now(),
      });

      if (body.resetTripB) {
        await updateTripOdometer("B", { reset: true });
      }

      return NextResponse.json({ ok: true, id });
    }

    if (body.action === "toggle_passenger" && typeof body.journeyId === "string") {
      await setPassengerJourney(body.journeyId, Boolean(body.isPassenger));
      return NextResponse.json({ ok: true });
    }

    if (body.action === "refresh_live_price") {
      // Best-effort reference prices (India average baseline; editable in Settings)
      const current = await getFuelSettings();
      let petrolPrice = current.petrolPrice || 104.5;
      let dieselPrice = current.dieselPrice || 92.0;

      // Try fetching live reference if available, fallback gracefully
      try {
        const res = await fetch(
          "https://daily-fuel-prices-india.vercel.app/api/petrol",
          { signal: AbortSignal.timeout(2000) }
        );
        if (res.ok) {
          const data = (await res.json()) as { price?: number };
          if (data.price && Number.isFinite(Number(data.price))) {
            petrolPrice = Number(data.price);
          }
        }
      } catch {
        // Keep current/baseline price
      }

      const updated = await saveFuelSettings({ petrolPrice, dieselPrice });
      return NextResponse.json({ ok: true, settings: updated });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("POST /api/fuel error:", error);
    return NextResponse.json(
      { error: "Failed to process fuel request" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isRequestAuthorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const id = Number(new URL(req.url).searchParams.get("id"));
    if (!Number.isFinite(id)) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }
    await deleteFuelLog(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/fuel error:", error);
    return NextResponse.json(
      { error: "Failed to delete fuel log" },
      { status: 500 }
    );
  }
}
