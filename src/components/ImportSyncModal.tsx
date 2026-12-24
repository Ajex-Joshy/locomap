"use client";

import React, { useState } from "react";
import {
  X,
  Database,
  Upload,
  Smartphone,
  Trash2,
  Copy,
  Check,
  Radio,
  Download,
  RefreshCw,
} from "lucide-react";

interface ImportSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataChanged: () => void;
  accessToken?: string | null;
  isTracking: boolean;
  onToggleTracking: () => void;
  pointsLoggedSession: number;
  offlineCount: number;
  onSyncOffline: () => Promise<void>;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

export default function ImportSyncModal({
  isOpen,
  onClose,
  onDataChanged,
  accessToken,
  isTracking,
  onToggleTracking,
  pointsLoggedSession,
  offlineCount,
  onSyncOffline,
  canInstallPwa,
  onInstallPwa,
}: ImportSyncModalProps) {
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const endpointUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/locations?token=YOUR_LOCOMAP_SECRET`
      : "/api/locations?token=YOUR_LOCOMAP_SECRET";

  const handleLoadDemo = async () => {
    setLoading(true);
    setStatus(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch("/api/import", {
        method: "POST",
        headers,
        body: JSON.stringify({
          type: "demo",
          tzOffset: new Date().getTimezoneOffset(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setStatus(
        `Loaded ${data.importedPoints} GPS points and ${data.importedPlaces} places across 7 days!`
      );
      onDataChanged();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Failed to load demo");
    } finally {
      setLoading(false);
    }
  };

  const handleGpxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setStatus(null);
    try {
      const text = await file.text();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch("/api/import", {
        method: "POST",
        headers,
        body: JSON.stringify({ type: "gpx", content: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "GPX import failed");
      setStatus(`Imported ${data.importedPoints} points from ${file.name}!`);
      onDataChanged();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "GPX import failed");
    } finally {
      setLoading(false);
    }
  };

  const handleClearAll = async () => {
    setLoading(true);
    setStatus(null);
    try {
      const headers: HeadersInit = accessToken
        ? { Authorization: `Bearer ${accessToken}` }
        : {};
      await fetch("/api/locations", { method: "DELETE", headers });
      setStatus("Cleared all recorded locations.");
      onDataChanged();
    } catch {
      setStatus("Failed to clear locations.");
    } finally {
      setLoading(false);
    }
  };

  const copyEndpoint = () => {
    navigator.clipboard.writeText(endpointUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md">
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/[0.08] bg-zinc-950/95 p-5 text-zinc-100 shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
        <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
          <h2 className="text-sm font-semibold tracking-tight">
            Settings & Sync
          </h2>
          <button
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {/* Continuous Recording Toggle */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Radio
                    className={`h-3.5 w-3.5 ${
                      isTracking ? "text-emerald-400" : "text-zinc-400"
                    }`}
                  />
                  Continuous Browser Recording
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Stays ON across page refreshes until you turn it off.
                  {isTracking ? ` (${pointsLoggedSession} pts this session)` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleTracking}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  isTracking ? "bg-emerald-500" : "bg-zinc-700"
                }`}
                role="switch"
                aria-checked={isTracking}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    isTracking ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Offline Buffer Status */}
          {offlineCount > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-rose-200">
                    {offlineCount} Offline Points Queued
                  </div>
                  <p className="mt-0.5 text-[11px] text-rose-300/80">
                    Shown in coral on the map. Syncs automatically when online.
                  </p>
                </div>
                <button
                  onClick={onSyncOffline}
                  className="flex shrink-0 items-center gap-1 rounded-full bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 transition"
                >
                  <RefreshCw className="h-3 w-3" />
                  Sync
                </button>
              </div>
            </div>
          )}

          {/* Install PWA */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Download className="h-3.5 w-3.5 text-sky-400" />
                  Install as App (PWA)
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {canInstallPwa
                    ? "Install LocoMap directly onto your home screen."
                    : "In Chrome: Menu → Install app. On iPhone Safari: Share → Add to Home Screen."}
                </p>
              </div>
              {canInstallPwa && (
                <button
                  onClick={onInstallPwa}
                  className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition"
                >
                  Install
                </button>
              )}
            </div>
          </div>

          {/* Demo Data */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Database className="h-3.5 w-3.5 text-emerald-400" />
                  Sample 7-Day Dataset
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Load realistic trips, stops, and H3 zones to preview analytics.
                </p>
              </div>
              <button
                onClick={handleLoadDemo}
                disabled={loading}
                className="shrink-0 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 transition"
              >
                Load
              </button>
            </div>
          </div>

          {/* GPX Upload */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Upload className="h-3.5 w-3.5 text-sky-400" />
                  Import GPX Track
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Upload a `.gpx` file from Strava, Garmin, or OsmAnd.
                </p>
              </div>
              <label className="shrink-0 cursor-pointer rounded-full border border-white/10 bg-white/[0.05] px-3.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/10 transition">
                Choose .gpx
                <input
                  type="file"
                  accept=".gpx"
                  onChange={handleGpxUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* 24/7 Background Phone Tracking */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <Smartphone className="h-3.5 w-3.5 text-purple-400" />
              24/7 Background Sync (OwnTracks)
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
              For background tracking when your screen is locked, set{" "}
              <strong>OwnTracks</strong> (HTTP mode) URL to:
            </p>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] text-sky-300">
              <span className="truncate">{endpointUrl}</span>
              <button
                onClick={copyEndpoint}
                className="shrink-0 text-zinc-400 hover:text-white"
                title="Copy URL"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {status && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              {status}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-white/[0.07] pt-3">
            <button
              onClick={handleClearAll}
              disabled={loading}
              className="flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear all location data
            </button>
            <button
              onClick={onClose}
              className="rounded-full border border-white/10 px-4 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 transition"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
