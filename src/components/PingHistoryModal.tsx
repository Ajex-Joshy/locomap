"use client";

import React, { useEffect, useState } from "react";
import { X, Radio, RefreshCw, MapPin, ArrowUpDown } from "lucide-react";

interface RawPingRow {
  id: number;
  lat: number;
  lng: number;
  accuracy: number | null;
  speed: number | null;
  timestamp: number;
  source: string;
  battery: number | null;
}

interface PingHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  date: string;
  accessToken?: string | null;
  memberId?: string;
  memberName?: string;
  onFocusPoint?: (lat: number, lng: number) => void;
}

function formatTime12h(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

function accuracyBadgeClass(acc: number | null): string {
  if (acc == null) return "bg-zinc-800 text-zinc-400 border-white/10";
  if (acc <= 50)
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
  if (acc <= 100) return "bg-sky-500/15 text-sky-300 border-sky-500/30";
  if (acc <= 350) return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  return "bg-rose-500/15 text-rose-300 border-rose-500/30";
}

export default function PingHistoryModal({
  isOpen,
  onClose,
  date,
  accessToken,
  memberId = "me",
  memberName,
  onFocusPoint,
}: PingHistoryModalProps) {
  const [pings, setPings] = useState<RawPingRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [newestFirst, setNewestFirst] = useState(true);

  const todayLocal = (() => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 10);
  })();
  const isToday = date === todayLocal;

  const loadPings = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const tzOffset = new Date().getTimezoneOffset();
      const headers: HeadersInit = accessToken
        ? { Authorization: `Bearer ${accessToken}` }
        : {};
      const res = await fetch(
        `/api/locations?date=${encodeURIComponent(date)}&tzOffset=${tzOffset}&memberId=${encodeURIComponent(memberId)}`,
        { headers }
      );
      if (res.ok) {
        const json = await res.json();
        setPings(json.points || []);
      }
    } catch {
      // ignore network error
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadPings();
    if (!isToday) return;
    const id = setInterval(() => loadPings(true), 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, date, memberId, accessToken, isToday]);

  if (!isOpen) return null;

  const accValues = pings
    .map((p) => p.accuracy)
    .filter((a): a is number => a != null);
  const avgAcc =
    accValues.length > 0
      ? Math.round(accValues.reduce((s, a) => s + a, 0) / accValues.length)
      : null;
  const goodCount = pings.filter(
    (p) => p.accuracy == null || p.accuracy <= 100
  ).length;
  const coarseCount = pings.length - goodCount;

  const ordered = newestFirst ? [...pings].reverse() : pings;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950/95 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-emerald-400" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-white">
                  Ping History · {memberName || "You"}
                </h3>
                {isToday && (
                  <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                    Live
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400">{date}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setNewestFirst((v) => !v)}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/10 hover:text-white transition"
              title="Toggle sort order"
            >
              <ArrowUpDown className="h-3 w-3" />
              {newestFirst ? "Newest" : "Oldest"}
            </button>
            <button
              type="button"
              onClick={() => loadPings(false)}
              disabled={loading}
              className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white transition disabled:opacity-50"
              title="Refresh pings"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white transition"
              title="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-3 gap-2 border-b border-white/[0.06] bg-white/[0.02] px-4 py-2.5 text-center">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Total Pings
            </div>
            <div className="font-mono text-sm font-semibold text-white">
              {pings.length}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Avg Accuracy
            </div>
            <div className="font-mono text-sm font-semibold text-white">
              {avgAcc != null ? `±${avgAcc}m` : "—"}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              ≤100m / &gt;100m
            </div>
            <div className="font-mono text-sm font-semibold">
              <span className="text-emerald-400">{goodCount}</span>
              <span className="text-zinc-600"> / </span>
              <span className="text-amber-400">{coarseCount}</span>
            </div>
          </div>
        </div>

        {/* Ping list */}
        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05] px-2 py-1">
          {loading && pings.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              Loading pings...
            </div>
          ) : ordered.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              No pings recorded for this date.
            </div>
          ) : (
            ordered.map((p) => {
              const speedKmh =
                p.speed != null && p.speed > 0
                  ? Math.round(p.speed * 3.6)
                  : null;
              return (
                <button
                  key={`${p.id}-${p.timestamp}`}
                  type="button"
                  onClick={() => {
                    onFocusPoint?.(p.lat, p.lng);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.05] transition"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-zinc-100">
                        {formatTime12h(p.timestamp)}
                      </span>
                      <span
                        className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] ${accuracyBadgeClass(
                          p.accuracy
                        )}`}
                      >
                        {p.accuracy != null
                          ? `±${Math.round(p.accuracy)}m`
                          : "—"}
                      </span>
                      <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {p.source}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px] text-zinc-500 font-mono">
                      <span>
                        {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                      </span>
                      {speedKmh != null && <span>· {speedKmh} km/h</span>}
                      {p.battery != null && <span>· {p.battery}%</span>}
                    </div>
                  </div>
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
