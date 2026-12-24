"use client";

import React, { useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Footprints,
  Bike,
  Car,
  Train,
  Plus,
  Compass,
} from "lucide-react";
import type {
  DailyAnalytics,
  StaySegment,
  TransportMode,
} from "@/lib/geo";

interface RecentDay {
  date: string;
  totalKm: number;
  pointCount: number;
}

interface AllTimeStats {
  totalKm: number;
  totalPoints: number;
  totalDays: number;
  totalUniqueHexes: number;
}

interface AnalyticsSidebarProps {
  selectedDate: string;
  onSelectDate: (date: string) => void;
  daily: DailyAnalytics | null;
  recentDays: RecentDay[];
  allTime: AllTimeStats | null;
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
  { label: string; bg: string; text: string; icon: React.ReactNode }
> = {
  walking: {
    label: "Walk",
    bg: "bg-emerald-400",
    text: "text-emerald-400",
    icon: <Footprints className="h-3 w-3 text-emerald-400" />,
  },
  cycling: {
    label: "Cycle",
    bg: "bg-cyan-400",
    text: "text-cyan-400",
    icon: <Bike className="h-3 w-3 text-cyan-400" />,
  },
  driving: {
    label: "Drive",
    bg: "bg-amber-400",
    text: "text-amber-400",
    icon: <Car className="h-3 w-3 text-amber-400" />,
  },
  transit: {
    label: "Transit",
    bg: "bg-purple-400",
    text: "text-purple-400",
    icon: <Train className="h-3 w-3 text-purple-400" />,
  },
};

export default function AnalyticsSidebar({
  selectedDate,
  onSelectDate,
  daily,
  recentDays,
  allTime,
  onNameStay,
}: AnalyticsSidebarProps) {
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const maxRecentKm = Math.max(1, ...recentDays.map((d) => d.totalKm));

  const activeModes = (
    Object.keys(MODE_META) as Exclude<TransportMode, "stationary">[]
  ).filter((m) => (daily?.kmByMode[m] || 0) > 0);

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

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Hero Metric */}
        <div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-4xl font-semibold tracking-tight text-white tabular-nums">
              {daily?.totalKm ?? 0}
            </span>
            <span className="text-sm font-medium text-zinc-400">km</span>
          </div>
          <p className="mt-1 text-xs text-zinc-400 tabular-nums">
            {formatDuration(daily?.movingMinutes ?? 0)} moving ·{" "}
            {daily?.placesCount ?? 0}{" "}
            {daily?.placesCount === 1 ? "stop" : "stops"} ·{" "}
            {daily?.uniqueHexes ?? 0} zones
          </p>

          {/* Compact Secondary Strip */}
          <div className="mt-3.5 grid grid-cols-3 divide-x divide-white/[0.07] rounded-xl border border-white/[0.07] bg-white/[0.02] py-2.5 text-center">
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
                All-Time
              </div>
              <div className="mt-0.5 text-xs font-semibold text-zinc-200 tabular-nums">
                {allTime?.totalKm ?? 0} km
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
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.bg}`} />
                    <span className="text-zinc-300">{meta.label}</span>
                    <span>{km} km</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* 14-Day Activity Spark Bars */}
        {recentDays.length > 0 && (
          <div className="border-t border-white/[0.06] pt-4">
            <div className="mb-2.5 flex items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-300">Activity</span>
              <span className="text-zinc-500 tabular-nums">
                {allTime?.totalDays ?? 0} days · {allTime?.totalUniqueHexes ?? 0} zones
              </span>
            </div>
            <div className="flex h-16 items-end gap-1">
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
                    <div className="flex h-12 w-full items-end">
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

        {/* Vertical Timeline Rail */}
        <div className="border-t border-white/[0.06] pt-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-300">
              Timeline
            </span>
            <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
              {daily?.pointCount ?? 0} pts
            </span>
          </div>

          {!daily || daily.segments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-zinc-500">
              No movement recorded for {formatDisplayDate(selectedDate)}.
            </div>
          ) : (
            <div className="relative ml-2 space-y-3 border-l border-white/10 pl-4">
              {daily.segments.map((seg) =>
                seg.type === "stay" ? (
                  <div key={seg.id} className="relative flex items-start justify-between gap-2">
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-emerald-400 ring-4 ring-zinc-950" />
                    <div>
                      <div className="text-xs font-medium text-zinc-100">
                        {seg.placeName || "Unnamed Stop"}
                      </div>
                      <div className="text-[11px] text-zinc-500 tabular-nums">
                        {formatTime(seg.startTime)} – {formatTime(seg.endTime)} ·{" "}
                        {formatDuration(seg.durationMinutes)}
                      </div>
                    </div>
                    {!seg.placeName && (
                      <button
                        onClick={() => onNameStay(seg)}
                        className="flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-emerald-400/50 hover:text-emerald-300 transition"
                      >
                        <Plus className="h-2.5 w-2.5" /> Name
                      </button>
                    )}
                  </div>
                ) : (
                  <div key={seg.id} className="relative flex items-center gap-2 py-0.5">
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
      </div>
    </aside>
  );
}
