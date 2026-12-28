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
  Fuel,
  Trash2,
  RefreshCw,
  Radio,
  Search,
  X,
} from "lucide-react";
import type { FuelLogRow, FuelSettings } from "@/lib/db";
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

export interface PlaceVisit {
  name: string;
  date: string;
  startTime: number;
  endTime: number;
  durationMinutes: number;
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
  fuelDrivingKm?: number;
  drivingMinutes?: number;
  movingMinutes: number;
  stopsCount: number;
  maxSpeedKmh: number;
}

export interface MonthlyWeek {
  label: string;
  range: string;
  totalKm: number;
  walkingKm: number;
  drivingKm: number;
}

export interface FuelDashboardData {
  settings: FuelSettings;
  logs: FuelLogRow[];
  summary: {
    monthSpend: number;
    monthLiters: number;
    kmSinceLastFill: number;
    actualMileageKmPerL: number | null;
    costPerKm?: number;
    estimatedRangeLeftKm: number | null;
    mileageHistory?: {
      date: string;
      km: number;
      liters: number;
      kmPerL: number;
    }[];
  };
}

interface AnalyticsSidebarProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  daily: DailyAnalytics | null;
  recentDays: RecentDay[];
  allTime: AllTimeStats | null;
  periods: { last7: PeriodSummary; last30: PeriodSummary } | null;
  topPlaces: TopPlace[];
  placeVisits?: PlaceVisit[];
  monthDays?: { date: string; totalKm: number }[];
  lastPingAt?: number | null;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  monthlyWeeks?: MonthlyWeek[];
  trips: TripOdometer[];
  fuelData?: FuelDashboardData | null;
  selectedSegmentId?: string | null;
  onSelectSegment?: (seg: StaySegment | import("@/lib/geo").JourneySegment) => void;
  viewingMember?: { name: string; color: string } | null;
  onExitMemberView?: () => void;
  onOpenFuelLog?: () => void;
  onOpenPingHistory?: () => void;
  onDeleteFuelLog?: (id: number) => void;
  onTogglePassenger?: (journeyId: string, isPassenger: boolean) => void;
  onResetTrip: (id: "A" | "B") => void;
  onRenameTrip: (id: "A" | "B", currentLabel: string) => void;
  onNameStay: (stay: StaySegment) => void;
}

function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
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

function formatSyncAgo(epochMs: number | null): string {
  if (!epochMs) return "No pings yet";
  const mins = Math.max(0, Math.round((Date.now() - epochMs) / 60_000));
  if (mins < 1) return "Synced just now";
  if (mins < 60) return `Synced ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Synced ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `Synced ${days}d ago`;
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
  placeVisits = [],
  monthDays = [],
  lastPingAt = null,
  isRefreshing = false,
  onRefresh,
  monthlyWeeks = [],
  trips,
  fuelData,
  selectedSegmentId,
  onSelectSegment,
  viewingMember,
  onExitMemberView,
  onOpenFuelLog,
  onOpenPingHistory,
  onDeleteFuelLog,
  onTogglePassenger,
  onResetTrip,
  onRenameTrip,
  onNameStay,
}: AnalyticsSidebarProps) {
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<"day" | "insights">("day");
  const [windowKey, setWindowKey] = useState<"7d" | "30d" | "all">("7d");
  const [placeQuery, setPlaceQuery] = useState("");

  const maxWeekKm = Math.max(1, ...monthlyWeeks.map((w) => w.totalKm));
  const hourlyKm = daily?.hourlyKm || new Array(24).fill(0);
  const maxHourlyKm = Math.max(0.2, ...hourlyKm);

  const activeModes = (
    Object.keys(MODE_META) as Exclude<TransportMode, "stationary">[]
  ).filter((m) => (daily?.kmByMode[m] || 0) > 0);

  const fuelEnabled = Boolean(fuelData?.settings.enabled);
  const activeFuelPrice = fuelData
    ? fuelData.settings.fuelType === "diesel"
      ? fuelData.settings.dieselPrice
      : fuelData.settings.petrolPrice
    : 104.5;
  const effectiveMileage =
    fuelData?.summary.actualMileageKmPerL ||
    fuelData?.settings.mileageKmPerL ||
    45;
  const calcFuelCost = (km: number) =>
    Math.round((km / effectiveMileage) * activeFuelPrice);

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

      {/* Viewing Member Banner */}
      {viewingMember && (
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] bg-white/[0.04] px-4 py-2 text-xs">
          <div className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: viewingMember.color }}
            />
            <span className="font-medium text-white">
              {viewingMember.name}&apos;s Timeline
            </span>
          </div>
          {onExitMemberView && (
            <button
              type="button"
              onClick={onExitMemberView}
              className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-white/15 transition"
            >
              Back to Me
            </button>
          )}
        </div>
      )}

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
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="text-xs text-zinc-400 tabular-nums">
                  {formatDuration(daily?.movingMinutes ?? 0)} moving ·{" "}
                  {daily?.placesCount ?? 0}{" "}
                  {daily?.placesCount === 1 ? "stop" : "stops"}
                </p>
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={isRefreshing}
                  className="flex items-center gap-1 text-[10px] text-zinc-500 hover:text-zinc-200 transition"
                  title="Refresh travel data"
                >
                  <span>{formatSyncAgo(lastPingAt)}</span>
                  <RefreshCw
                    className={`h-2.5 w-2.5 ${
                      isRefreshing ? "animate-spin text-emerald-400" : ""
                    }`}
                  />
                  {isRefreshing && (
                    <span className="text-emerald-400 font-medium">
                      Updating...
                    </span>
                  )}
                </button>
              </div>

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
                    {formatDuration(daily?.drivingMinutes ?? 0)} driving
                    {fuelEnabled &&
                    (daily?.fuelDrivingKm ?? daily?.drivingKm ?? 0) > 0
                      ? ` · ₹${calcFuelCost(daily?.fuelDrivingKm ?? daily?.drivingKm ?? 0)}`
                      : ""}
                  </div>
                </div>
              </div>
            </div>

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

            {/* Vertical Timeline Rail + CSV Export */}
            <div className="border-t border-white/[0.06] pt-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-300">
                  Timeline
                </span>
                <div className="flex items-center gap-1.5">
                  {onOpenPingHistory && (
                    <button
                      type="button"
                      onClick={onOpenPingHistory}
                      className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-white/10 hover:text-white transition"
                      title="View raw GPS ping history"
                    >
                      <Radio className="h-2.5 w-2.5" /> Pings
                    </button>
                  )}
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
                        onClick={() => onSelectSegment?.(seg)}
                        className={`relative flex cursor-pointer items-start justify-between gap-2 rounded-lg px-2 py-1 -mx-2 transition ${
                          selectedSegmentId === seg.id
                            ? "bg-emerald-500/15 ring-1 ring-emerald-400/40"
                            : "hover:bg-white/[0.04]"
                        }`}
                      >
                        <span className="absolute -left-[13px] top-2.5 h-2 w-2 rounded-full bg-emerald-400 ring-4 ring-zinc-950" />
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
                            onClick={(e) => {
                              e.stopPropagation();
                              onNameStay(seg);
                            }}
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
                        onClick={() => onSelectSegment?.(seg)}
                        className={`relative flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 -mx-2 transition ${
                          selectedSegmentId === seg.id
                            ? "bg-white/10 ring-1 ring-white/30"
                            : "hover:bg-white/[0.04]"
                        }`}
                      >
                        <span className="absolute -left-[11.5px] h-1.5 w-1.5 rounded-full bg-zinc-600 ring-4 ring-zinc-950" />
                        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 tabular-nums">
                          {seg.mode !== "stationary"
                            ? MODE_META[seg.mode].icon
                            : null}
                          <span className="capitalize text-zinc-300">
                            {seg.isPassenger ? "Passenger" : seg.mode}
                          </span>
                          <span>·</span>
                          <span className="font-medium text-zinc-200">
                            {seg.distanceKm} km
                          </span>
                          <span className="text-zinc-500">
                            ({seg.durationMinutes}m)
                          </span>
                        </div>
                        {seg.mode !== "walking" && onTogglePassenger && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePassenger(seg.id, !seg.isPassenger);
                            }}
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-medium transition ${
                              seg.isPassenger
                                ? "border-sky-400/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                                : "border-white/10 bg-white/[0.04] text-zinc-400 hover:border-amber-400/40 hover:text-amber-300"
                            }`}
                            title="Toggle between My Vehicle and Passenger (friend's car/cab)"
                          >
                            {seg.isPassenger ? "Passenger" : "My Vehicle"}
                          </button>
                        )}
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
                          {trip.drivingKm ?? 0}km
                          {fuelEnabled &&
                          (trip.fuelDrivingKm ?? trip.drivingKm ?? 0) > 0
                            ? ` · ₹${calcFuelCost(trip.fuelDrivingKm ?? trip.drivingKm ?? 0)}`
                            : " drive"}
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

            {/* Fuel & Refuel Log */}
            {fuelEnabled && fuelData && (
              <div className="border-t border-white/[0.06] pt-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                    <Fuel className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      {fuelData.settings.fuelType === "diesel"
                        ? "Diesel"
                        : "Petrol"}{" "}
                      Log
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      ₹{activeFuelPrice}/L
                    </span>
                  </div>
                  <button
                    onClick={onOpenFuelLog}
                    className="flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-[10px] font-semibold text-zinc-950 hover:bg-amber-400 transition"
                  >
                    <Plus className="h-3 w-3" /> Log Fuel
                  </button>
                </div>

                <div className="grid grid-cols-4 divide-x divide-white/[0.07] rounded-xl border border-white/[0.07] bg-white/[0.02] py-2 text-center">
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                      Month
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-amber-300 tabular-nums">
                      ₹{Math.round(fuelData.summary.monthSpend)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                      Since Fill
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-zinc-200 tabular-nums">
                      {fuelData.summary.kmSinceLastFill}km
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                      Cost/km
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-zinc-200 tabular-nums">
                      ₹{fuelData.summary.costPerKm ?? "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-zinc-500">
                      Range
                    </div>
                    <div
                      className={`mt-0.5 text-xs font-semibold tabular-nums ${
                        fuelData.summary.estimatedRangeLeftKm != null &&
                        fuelData.summary.estimatedRangeLeftKm <= 35
                          ? "text-rose-400"
                          : "text-emerald-300"
                      }`}
                    >
                      {fuelData.summary.estimatedRangeLeftKm != null
                        ? `~${fuelData.summary.estimatedRangeLeftKm}km`
                        : `${fuelData.settings.mileageKmPerL}km/L`}
                    </div>
                  </div>
                </div>

                {fuelData.summary.estimatedRangeLeftKm != null &&
                  fuelData.summary.estimatedRangeLeftKm <= 35 && (
                    <div className="mt-2 flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                      <span className="font-medium">Low Fuel Alert</span>
                      <span className="font-mono tabular-nums">
                        ~{fuelData.summary.estimatedRangeLeftKm} km left
                      </span>
                    </div>
                  )}

                {fuelData.summary.mileageHistory &&
                  fuelData.summary.mileageHistory.length > 0 && (() => {
                    const hist = fuelData.summary.mileageHistory!;
                    const maxM = Math.max(1, ...hist.map((h) => h.kmPerL));
                    return (
                      <div className="mt-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5">
                        <div className="mb-2 flex items-center justify-between text-[10px]">
                          <span className="font-medium text-zinc-300">
                            Mileage Trend
                          </span>
                          <span className="text-emerald-300 tabular-nums">
                            Latest: {hist[hist.length - 1].kmPerL} km/L
                          </span>
                        </div>
                        <div className="flex h-12 items-end gap-1.5">
                          {hist.map((h, idx) => {
                            const pct = Math.max(
                              18,
                              Math.round((h.kmPerL / maxM) * 100)
                            );
                            return (
                              <div
                                key={`${h.date}-${idx}`}
                                title={`${h.date}: ${h.kmPerL} km/L (${h.km} km / ${h.liters}L)`}
                                className="flex flex-1 flex-col items-center gap-1"
                              >
                                <span className="text-[9px] font-mono text-zinc-300 tabular-nums">
                                  {h.kmPerL}
                                </span>
                                <div className="flex h-7 w-full items-end">
                                  <div
                                    className="w-full rounded-sm bg-emerald-400/80"
                                    style={{ height: `${pct}%` }}
                                  />
                                </div>
                                <span className="text-[8px] font-mono text-zinc-500">
                                  {h.date}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                {fuelData.logs.length > 0 && (
                  <div className="mt-2.5 space-y-1.5">
                    {fuelData.logs.slice(0, 5).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px]"
                      >
                        <div>
                          <span className="font-medium text-zinc-200 tabular-nums">
                            ₹{log.amount} · {log.liters}L
                          </span>
                          <span className="ml-2 text-[10px] text-zinc-500">
                            {new Date(log.timestamp).toLocaleDateString(
                              undefined,
                              { month: "short", day: "numeric" }
                            )}
                            {log.note ? ` · ${log.note}` : ""}
                          </span>
                        </div>
                        {onDeleteFuelLog && (
                          <button
                            onClick={() => onDeleteFuelLog(log.id)}
                            className="rounded p-1 text-zinc-500 hover:text-rose-400 transition"
                            title="Delete fuel log"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Monthly Calendar Heatmap */}
            {selectedDate && (() => {
              const year = Number(selectedDate.slice(0, 4));
              const monthIdx = Number(selectedDate.slice(5, 7)) - 1;
              const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
              // Monday=0 .. Sunday=6
              const firstDow = (new Date(Date.UTC(year, monthIdx, 1)).getUTCDay() + 6) % 7;
              const kmByDate = new Map(monthDays.map((d) => [d.date, d.totalKm]));
              const maxDayKm = Math.max(1, ...monthDays.map((d) => d.totalKm));
              const prefix = selectedDate.slice(0, 7);

              return (
                <div className="border-t border-white/[0.06] pt-4">
                  <div className="mb-2.5 flex items-center justify-between text-[11px]">
                    <span className="font-medium text-zinc-300">
                      Calendar Heatmap
                    </span>
                    <span className="text-zinc-500">{prefix}</span>
                  </div>
                  <div className="grid grid-cols-7 gap-1 text-center text-[9px] text-zinc-500 mb-1">
                    <span>M</span>
                    <span>T</span>
                    <span>W</span>
                    <span>T</span>
                    <span>F</span>
                    <span>S</span>
                    <span>S</span>
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: firstDow }).map((_, i) => (
                      <div key={`empty-${i}`} className="h-7" />
                    ))}
                    {Array.from({ length: daysInMonth }).map((_, idx) => {
                      const dayNum = idx + 1;
                      const dStr = `${prefix}-${String(dayNum).padStart(2, "0")}`;
                      const km = kmByDate.get(dStr) || 0;
                      const ratio = km / maxDayKm;
                      const bgClass =
                        km <= 0
                          ? "bg-white/[0.03] text-zinc-500"
                          : ratio > 0.65
                            ? "bg-emerald-400/80 text-zinc-950 font-semibold"
                            : ratio > 0.25
                              ? "bg-emerald-500/45 text-white"
                              : "bg-emerald-500/20 text-emerald-200";
                      const isSel = dStr === selectedDate;
                      return (
                        <button
                          key={dStr}
                          type="button"
                          onClick={() => {
                            onSelectDate(dStr);
                            setTab("day");
                          }}
                          title={`${dStr}: ${km} km`}
                          className={`flex h-7 items-center justify-center rounded-md text-[10px] tabular-nums transition hover:ring-1 hover:ring-white/40 ${bgClass} ${
                            isSel ? "ring-1.5 ring-white" : ""
                          }`}
                        >
                          {dayNum}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* 4-Week Monthly Breakdown */}
            {monthlyWeeks.length > 0 && (
              <div className="border-t border-white/[0.06] pt-4">
                <div className="mb-3 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-300">
                    Monthly Trend (4 Weeks)
                  </span>
                  <span className="text-zinc-500">
                    {selectedDate ? selectedDate.slice(0, 7) : ""}
                  </span>
                </div>
                <div className="grid grid-cols-4 items-end gap-2.5">
                  {monthlyWeeks.map((w) => {
                    const heightPct =
                      w.totalKm > 0
                        ? Math.max(14, Math.round((w.totalKm / maxWeekKm) * 100))
                        : 6;
                    return (
                      <div
                        key={w.label}
                        className="flex flex-col items-center gap-1.5"
                      >
                        <span className="text-[10px] font-mono text-zinc-300 tabular-nums">
                          {w.totalKm}km
                        </span>
                        <div className="flex h-20 w-full items-end rounded-lg bg-white/[0.03] p-1">
                          <div
                            className={`w-full rounded-md transition-all ${
                              w.totalKm > 0
                                ? "bg-emerald-400/85"
                                : "bg-white/10"
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <div className="text-center">
                          <div className="text-[10px] font-medium text-zinc-300">
                            {w.label}
                          </div>
                          <div className="text-[9px] text-zinc-500">
                            Days {w.range}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Place & Visit Search */}
            <div className="border-t border-white/[0.06] pt-4">
              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={placeQuery}
                  onChange={(e) => setPlaceQuery(e.target.value)}
                  placeholder="Search places & visits (e.g. Jeffin, Church)..."
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-2 pl-8 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-400/50 focus:outline-none"
                />
                {placeQuery && (
                  <button
                    type="button"
                    onClick={() => setPlaceQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                    title="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {placeQuery.trim() ? (
                <div className="mb-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Matching visits</span>
                    <span>
                      {
                        placeVisits.filter((v) =>
                          v.name
                            .toLowerCase()
                            .includes(placeQuery.trim().toLowerCase())
                        ).length
                      }{" "}
                      found
                    </span>
                  </div>
                  {placeVisits
                    .filter((v) =>
                      v.name
                        .toLowerCase()
                        .includes(placeQuery.trim().toLowerCase())
                    )
                    .slice(0, 15)
                    .map((v, idx) => (
                      <button
                        key={`${v.date}-${v.startTime}-${idx}`}
                        type="button"
                        onClick={() => {
                          onSelectDate(v.date);
                          setTab("day");
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-left hover:border-emerald-400/40 hover:bg-white/[0.06] transition"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-zinc-100">
                            {v.name}
                          </div>
                          <div className="text-[10px] text-zinc-400">
                            {formatDisplayDate(v.date)} ·{" "}
                            {formatTime(v.startTime)} – {formatTime(v.endTime)}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-emerald-400">
                          {formatDuration(v.durationMinutes)}
                        </span>
                      </button>
                    ))}
                  {placeVisits.filter((v) =>
                    v.name
                      .toLowerCase()
                      .includes(placeQuery.trim().toLowerCase())
                  ).length === 0 && (
                    <div className="rounded-xl border border-dashed border-white/10 px-4 py-4 text-center text-xs text-zinc-500">
                      No visits matching &ldquo;{placeQuery.trim()}&rdquo;.
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Top Places Leaderboard */}
            <div className="border-t border-white/[0.06] pt-4">
              <div className="mb-3 flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-300">
                  Top Places (Time Spent)
                </span>
                <span className="text-zinc-500">Tap to filter</span>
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
                      <button
                        key={place.name}
                        type="button"
                        onClick={() => setPlaceQuery(place.name)}
                        className="w-full space-y-1 text-left hover:opacity-90 transition"
                      >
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
                      </button>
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
