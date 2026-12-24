"use client";

import React, { useState } from "react";
import { X, Database, Upload, Smartphone, Trash2, Copy, Check } from "lucide-react";

interface ImportSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataChanged: () => void;
  accessToken?: string | null;
}

export default function ImportSyncModal({
  isOpen,
  onClose,
  onDataChanged,
  accessToken,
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
      <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-zinc-950/95 p-5 text-zinc-100 shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
        <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
          <h2 className="text-sm font-semibold tracking-tight">Import & Background Sync</h2>
          <button
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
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
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-200">
                  <Upload className="h-4 w-4 text-sky-400" />
                  Import GPX Track
                </div>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Upload a `.gpx` file from Strava, Garmin, OsmAnd, or Apple
                  Health.
                </p>
              </div>
              <label className="shrink-0 cursor-pointer rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700">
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
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-200">
              <Smartphone className="h-4 w-4 text-purple-400" />
              24/7 Background Phone Sync (OwnTracks)
            </div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Mobile browsers pause GPS when locked. For continuous background
              tracking, install <strong>OwnTracks</strong> (iOS/Android) in HTTP
              mode and set its URL to:
            </p>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-sky-300">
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

          <div className="flex items-center justify-between border-t border-zinc-800 pt-3">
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
              className="rounded-xl border border-zinc-700 px-4 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
