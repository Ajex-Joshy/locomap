"use client";

import React, { useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Footprints,
  Bike,
  Car,
  Train,
  Plus,
  Compass,
  Download,
  Leaf,
  RotateCcw,
  Pencil,
} from "lucide-react";
import type {
  DailyAnalytics,
  StaySegment,
  TransportMode,
} from "@/lib/geo";

interface RecentDay {
  date: string;
  totalKm: number;
  activeKm?: number;
  movingMinutes?: number;
  co2SavedKg?: number;
  pointCount: number;
}

interface AllTimeStats {
  totalKm: number;
  activeKm?: number;
  movingMinutes?: number;
  co2SavedKg?: number;
  totalPoints: number;
  totalDays: number;
  totalUniqueHexes: number;
}

interface PeriodSummary {
  totalKm: number;
  activeKm: number;
  movingMinutes: number;
  co2SavedKg: number;
  avgDailyKm: number;
  deltaPctVsPrev7?: number | null;
}

interface TopPlace {
  name: string;
  totalMinutes: number;
  visits: number;
}

export interface TripOdometer {
  id: string;
  label: string;
  startedAt: number;
  totalKm: number;
  activeKm: number;
  walkingKm?: number;
  walkingMinutes?: number;
  estimatedSteps?: number;
  drivingKm?: number;
  drivingMinutes?: number;
  movingMinutes: number;
  stopsCount: number;
  maxSpeedKmh: number;
}

interface AnalyticsSidebarProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  daily: DailyAnalytics | null;
  recentDays: RecentDay[];
  allTime: AllTimeStats | null;
  periods: { last7: PeriodSummary; last30: PeriodSummary } | null;
  topPlaces: TopPlace[];
  trips: TripOdometer[];
  onResetTrip: (id: "A" | "B") => void;
  onRenameTrip: (id: "A" | "B", currentLabel: string) => void;
  onNameStay: (stay: StaySegment) => void;
}

function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return "Today";
  const d = new Date(`${dateStr}T12:00:00Z`);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    weekday: "short",
    timeZone: "UTC",
  });
}

function shiftDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

const MODE_META: Record<
  Exclude<TransportMode, "stationary">,
  { label: string; bg: string; icon: React.ReactNode }
> = {
  walking: {
    label: "Foot",
    bg: "bg-emerald-400",
    icon: <Footprints className="h-3 w-3 text-emerald-400" />,
  },
  cycling: {
    label: "Drive",
    bg: "bg-amber-400",
    icon: <Car className="h-3 w-3 text-amber-400" />,
  },
  driving: {
    label: "Drive",
    bg: "bg-amber-400",
    icon: <Car className="h-3 w-3 text-amber-400" />,
  },
  transit: {
    label: "Drive",
    bg: "bg-amber-400",
    icon: <Car className="h-3 w-3 text-amber-400" />,
  },
};

export default function AnalyticsSidebar({
  selectedDate,
  onSelectDate,
  daily,
  recentDays,
  allTime,
  periods,
  topPlaces,
  trips,
  onResetTrip,
  onRenameTrip,
  onNameStay,
}: AnalyticsSidebarProps) {
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<"day" | "insights">("day");
  const [windowKey, setWindowKey] = useState<"7d" | "30d" | "all">("7d");

  const maxRecentKm = Math.max(1, ...recentDays.map((d) => d.totalKm));
  const hourlyKm = daily?.hourlyKm || new Array(24).fill(0);
  const maxHourlyKm = Math.max(0.2, ...hourlyKm);

  const activeModes = (
    Object.keys(MODE_META) as Exclude<TransportMode, "stationary">[]
  ).filter((m) => (daily?.kmByMode[m] || 0) > 0);

  const handleExportCsv = () => {
    if (!daily) return;
    const rows = [
      ["Type", "Start", "End", "DurationMin", "DistanceKm", "Mode", "Place"],
      ...daily.segments.map((s) =>
        s.type === "stay"
          ? [
              "stay",
              new Date(s.startTime).toISOString(),
              new Date(s.endTime).toISOString(),
              String(s.durationMinutes),
              "0",
              "stationary",
              s.placeName || `${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`,
            ]
          : [
              "journey",
              new Date(s.startTime).toISOString(),
              new Date(s.endTime).toISOString(),
              String(s.durationMinutes),
              String(s.distanceKm),
              s.mode,
              "",
            ]
      ),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `locomap-${daily.date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activePeriod =
    windowKey === "7d"
      ? periods?.last7
      : windowKey === "30d"
        ? periods?.last30
        : allTime
          ? {
              totalKm: allTime.totalKm,
              activeKm: allTime.activeKm ?? 0,
              movingMinutes: allTime.movingMinutes ?? 0,
              co2SavedKg: allTime.co2SavedKg ?? 0,
              avgDailyKm:
                allTime.totalDays > 0
                  ? Number((allTime.totalKm / allTime.totalDays).toFixed(1))
                  : 0,
            }
          : null;

  const maxPlaceMinutes = Math.max(
    1,
    ...topPlaces.map((p) => p.totalMinutes)
  );

  return (
    <aside className="flex h-full w-full flex-col overflow-hidden bg-zinc-950/82 text-zinc-100 backdrop-blur-2xl lg:rounded-2xl lg:border lg:border-white/[0.08] lg:shadow-[0_24px_60px_rgba(0,0,0,0.6)]">
      {/* Top Bar */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] px-4 py-3">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-emerald-400" />
          <span className="text-[13px] font-semibold tracking-tight text-white">
            LocoMap
          </span>
        </div>

        <div className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-white/[0.04] p-0.5">
          <button
            onClick={() => onSelectDate(shiftDate(selectedDate, -1))}
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white transition"
            title="Previous day"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => dateInputRef.current?.showPicker?.()}
            className="relative px-2 py-0.5 text-[11px] font-medium text-zinc-200 hover:text-white transition"
          >
            {formatDisplayDate(selectedDate)}
            <input
              ref={dateInputRef}
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && onSelectDate(e.target.value)}
              className="pointer-events-none absolute inset-0 opacity-0"
              tabIndex={-1}
            />
          </button>

          <button
            onClick={() => onSelectDate(shiftDate(selectedDate, 1))}
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white transition"
            title="Next day"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Segmented View Switcher: Day | Insights */}
      <div className="shrink-0 border-b border-white/[0.06] px-4 py-2">
        <div className="grid grid-cols-2 rounded-lg bg-white/[0.04] p-0.5 text-[11px] font-medium">
          <button
            onClick={() => setTab("day")}
            className={`rounded-md py-1 transition ${
              tab === "day"
                ? "bg-white/12 text-white shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Day Report
          </button>
          <button
            onClick={() => setTab("insights")}
            className={`rounded-md py-1 transition ${
              tab === "insights"
                ? "bg-white/12 text-white shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Insights & Places
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {tab === "day" ? (
          <>
            {/* Hero Metric */}
            <div>
              <div className="flex items-baseline justify-between">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-semibold tracking-tight text-white tabular-nums">
                    {daily?.totalKm ?? 0}
                  </span>
                  <span className="text-sm font-medium text-zinc-400">km</span>
                </div>
                {(daily?.co2SavedKg ?? 0) > 0 && (
                  <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300 tabular-nums">
                    <Leaf className="h-3 w-3" />
                    {daily?.co2SavedKg} kg CO₂ saved
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-400 tabular-nums">
                {formatDuration(daily?.movingMinutes ?? 0)} moving ·{" "}
                {daily?.placesCount ?? 0}{" "}
                {daily?.placesCount === 1 ? "stop" : "stops"} ·{" "}
                {daily?.uniqueHexes ?? 0} zones
              </p>

              {/* On Foot vs Drive Split */}
              <div className="mt-3.5 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-emerald-400">
                    <Footprints className="h-3 w-3" />
                    On Foot
                  </div>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="text-lg font-semibold text-white tabular-nums">
                      {daily?.walkingKm ?? 0}
                    </span>
                    <span className="text-[11px] text-zinc-400">km</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-400 tabular-nums">
                    ~{(daily?.estimatedSteps ?? 0).toLocaleString()} steps ·{" "}
                    {formatDuration(daily?.walkingMinutes ?? 0)}
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-amber-400">
                    <Car className="h-3 w-3" />
                    Drive
                  </div>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="text-lg font-semibold text-white tabular-nums">
                      {daily?.drivingKm ?? 0}
                    </span>
                    <span className="text-[11px] text-zinc-400">km</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-400 tabular-nums">
                    {formatDuration(daily?.drivingMinutes ?? 0)} ·{" "}
                    {daily?.maxSpeedKmh ?? 0} km/h peak
                  </div>
                </div>
              </div>

              {/* Compact Secondary Strip */}
              <div className="mt-2 grid grid-cols-3 divide-x divide-white/[0.07] rounded-xl border border-white/[0.07] bg-white/[0.02] py-2 text-center">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Peak
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-zinc-200 tabular-nums">
                    {daily?.maxSpeedKmh ?? 0} km/h
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Radius
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-zinc-200 tabular-nums">
                    {daily?.furthestFromStartKm ?? 0} km
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    Zones
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-zinc-200 tabular-nums">
                    {daily?.uniqueHexes ?? 0} hex
                  </div>
                </div>
              </div>
            </div>

            {/* Stacked Mode Breakdown */}
            {daily && daily.totalKm > 0 && activeModes.length > 0 && (
              <div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  {activeModes.map((mode) => {
                    const km = daily.kmByMode[mode] || 0;
                    const pct = (km / daily.totalKm) * 100;
                    return (
                      <div
                        key={mode}
                        className={`${MODE_META[mode].bg} h-full transition-all`}
                        style={{ width: `${pct}%` }}
                      />
                    );
                  })}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                  {activeModes.map((mode) => {
                    const km = daily.kmByMode[mode] || 0;
                    const meta = MODE_META[mode];
                    return (
                      <span
                        key={mode}
                        className="flex items-center gap-1.5 text-[11px] text-zinc-400 tabular-nums"
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${meta.bg}`}
                        />
                        <span className="text-zinc-300">{meta.label}</span>
                        <span>{km} km</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 24-Hour Time-of-Day Movement Graph */}
            {daily && daily.totalKm > 0 && (
              <div className="border-t border-white/[0.06] pt-4">
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-300">
                    Hourly Pace
                  </span>
                  <span className="text-zinc-500">km / hour</span>
                </div>
                <div className="flex h-10 items-end gap-[2px]">
                  {hourlyKm.map((km, hour) => {
                    const hPct =
                      km > 0
                        ? Math.max(14, Math.round((km / maxHourlyKm) * 100))
                        : 6;
                    return (
                      <div
                        key={hour}
                        title={`${String(hour).padStart(2, "0")}:00 — ${km} km`}
                        className={`flex-1 rounded-t-xs transition-all ${
                          km > 0 ? "bg-sky-400/80" : "bg-white/[0.06]"
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    );
                  })}
                </div>
                <div className="mt-1 flex justify-between font-mono text-[9px] text-zinc-500">
                  <span>12a</span>
                  <span>6a</span>
                  <span>12p</span>
                  <span>6p</span>
                  <span>11p</span>
                </div>
              </div>
            )}

            {/* 14-Day Activity Spark Bars */}
            {recentDays.length > 0 && (
              <div className="border-t border-white/[0.06] pt-4">
                <div className="mb-2.5 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-300">14-Day Trend</span>
                  <span className="text-zinc-500 tabular-nums">
                    {allTime?.totalDays ?? 0}d · {allTime?.totalUniqueHexes ?? 0}{" "}
                    zones
                  </span>
                </div>
                <div className="flex h-14 items-end gap-1">
                  {recentDays.map((d) => {
                    const heightPct = Math.max(
                      10,
                      Math.round((d.totalKm / maxRecentKm) * 100)
                    );
                    const isSelected = d.date === selectedDate;
                    return (
                      <button
                        key={d.date}
                        onClick={() => onSelectDate(d.date)}
                        title={`${d.date}: ${d.totalKm} km`}
                        className="group flex flex-1 flex-col items-center gap-1"
                      >
                        <div className="flex h-10 w-full items-end">
                          <div
                            className={`w-full rounded-sm transition-all ${
                              isSelected
                                ? "bg-emerald-400"
                                : "bg-white/15 group-hover:bg-white/35"
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span
                          className={`text-[9px] font-mono tabular-nums ${
                            isSelected
                              ? "text-emerald-400 font-semibold"
                              : "text-zinc-500"
                          }`}
                        >
                          {d.date.slice(8)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Vertical Timeline Rail + CSV Export */}
            <div className="border-t border-white/[0.06] pt-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-300">
                  Timeline
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                    {daily?.pointCount ?? 0} pts
                  </span>
                  {daily && daily.segments.length > 0 && (
                    <button
                      onClick={handleExportCsv}
                      className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-white/10 hover:text-white transition"
                      title="Export day timeline as CSV"
                    >
                      <Download className="h-2.5 w-2.5" /> CSV
                    </button>
                  )}
                </div>
              </div>

              {!daily || daily.segments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-zinc-500">
                  No movement recorded for {formatDisplayDate(selectedDate)}.
                </div>
              ) : (
                <div className="relative ml-2 space-y-3 border-l border-white/10 pl-4">
                  {daily.segments.map((seg) =>
                    seg.type === "stay" ? (
                      <div
                        key={seg.id}
                        className="relative flex items-start justify-between gap-2"
                      >
                        <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-emerald-400 ring-4 ring-zinc-950" />
                        <div>
                          <div className="text-xs font-medium text-zinc-100">
                            {seg.placeName ||
                              `${seg.lat.toFixed(4)}, ${seg.lng.toFixed(4)}`}
                          </div>
                          <div className="text-[11px] text-zinc-500 tabular-nums">
                            {formatTime(seg.startTime)} –{" "}
                            {formatTime(seg.endTime)} ·{" "}
                            {formatDuration(seg.durationMinutes)}
                          </div>
                        </div>
                        {!seg.isCustomPlace && (
                          <button
                            onClick={() => onNameStay(seg)}
                            className="flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-emerald-400/50 hover:text-emerald-300 transition"
                            title="Save custom name (e.g. Home, Office)"
                          >
                            <Plus className="h-2.5 w-2.5" /> Name
                          </button>
                        )}
                      </div>
                    ) : (
                      <div
                        key={seg.id}
                        className="relative flex items-center gap-2 py-0.5"
                      >
                        <span className="absolute -left-[19.5px] h-1.5 w-1.5 rounded-full bg-zinc-600 ring-4 ring-zinc-950" />
                        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 tabular-nums">
                          {seg.mode !== "stationary"
                            ? MODE_META[seg.mode].icon
                            : null}
                          <span className="capitalize text-zinc-300">
                            {seg.mode}
                          </span>
                          <span>·</span>
                          <span className="font-medium text-zinc-200">
                            {seg.distanceKm} km
                          </span>
                          <span className="text-zinc-500">
                            ({seg.durationMinutes}m)
                          </span>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          /* Insights & Top Places Tab */
          <div className="space-y-5">
            {/* Trip A / Trip B Odometers */}
            {trips.length > 0 && (
              <div>
                <div className="mb-2.5 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-300">
                    Trip Odometers
                  </span>
                  <span className="text-zinc-500">Resettable</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {trips.map((trip) => (
                    <div
                      key={trip.id}
                      className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <button
                          onClick={() =>
                            onRenameTrip(
                              trip.id === "B" ? "B" : "A",
                              trip.label
                            )
                          }
                          className="flex items-center gap-1 truncate text-[11px] font-medium text-zinc-300 hover:text-white"
                          title="Rename trip"
                        >
                          <span className="truncate">{trip.label}</span>
                          <Pencil className="h-2.5 w-2.5 shrink-0 text-zinc-500" />
                        </button>
                        <button
                          onClick={() =>
                            onResetTrip(trip.id === "B" ? "B" : "A")
                          }
                          className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-rose-300 transition"
                          title={`Reset ${trip.label}`}
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span className="text-xl font-semibold text-white tabular-nums">
                          {trip.totalKm}
                        </span>
                        <span className="text-[11px] text-zinc-400">km</span>
                      </div>
                      <div className="mt-1 text-[10px] text-zinc-500 tabular-nums">
                        {formatDuration(trip.movingMinutes)} · {trip.stopsCount}{" "}
                        stops
                      </div>
                      <div className="mt-1.5 flex items-center justify-between border-t border-white/[0.06] pt-1.5 text-[10px] tabular-nums">
                        <span className="text-emerald-400">
                          {trip.walkingKm ?? 0}km foot
                        </span>
                        <span className="text-amber-400">
                          {trip.drivingKm ?? 0}km drive
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Period Switcher */}
            <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
              <span className="text-xs font-medium text-zinc-300">
                Travel Rollup
              </span>
              <div className="flex rounded-lg bg-white/[0.04] p-0.5 text-[11px] font-medium">
                {(["7d", "30d", "all"] as const).map((k) => (
                  <button
                    key={k}
                    onClick={() => setWindowKey(k)}
                    className={`rounded-md px-2.5 py-0.5 uppercase transition ${
                      windowKey === k
                        ? "bg-white/12 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>

            {activePeriod && (
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tracking-tight text-white tabular-nums">
                    {activePeriod.totalKm}
                  </span>
                  <span className="text-xs text-zinc-400">km</span>
                  {windowKey === "7d" &&
                    periods?.last7.deltaPctVsPrev7 != null && (
                      <span
                        className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums ${
                          periods.last7.deltaPctVsPrev7 >= 0
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-zinc-800 text-zinc-400"
                        }`}
                      >
                        {periods.last7.deltaPctVsPrev7 >= 0 ? "+" : ""}
                        {periods.last7.deltaPctVsPrev7}% vs prev 7d
                      </span>
                    )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Avg / Day
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-zinc-100 tabular-nums">
                      {activePeriod.avgDailyKm} km
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Moving Time
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-zinc-100 tabular-nums">
                      {formatDuration(activePeriod.movingMinutes)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Active Travel
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-emerald-300 tabular-nums">
                      {activePeriod.activeKm} km
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      CO₂ Saved
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-emerald-300 tabular-nums">
                      {activePeriod.co2SavedKg} kg
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Top Places Leaderboard */}
            <div className="border-t border-white/[0.06] pt-4">
              <div className="mb-3 flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-300">
                  Top Places (Time Spent)
                </span>
                <span className="text-zinc-500">All-time</span>
              </div>

              {topPlaces.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-zinc-500">
                  Name any stop on your timeline to track time spent at your
                  favorite places.
                </div>
              ) : (
                <div className="space-y-3">
                  {topPlaces.map((place) => {
                    const pct = Math.max(
                      8,
                      Math.round((place.totalMinutes / maxPlaceMinutes) * 100)
                    );
                    return (
                      <div key={place.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-zinc-200">
                            {place.name}
                          </span>
                          <span className="text-zinc-400 tabular-nums">
                            {formatDuration(place.totalMinutes)} ·{" "}
                            {place.visits}x
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full bg-emerald-400/80"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
