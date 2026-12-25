"use client";

import React, { useState } from "react";
import {
  X,
  Upload,
  Smartphone,
  Trash2,
  Copy,
  Check,
  Radio,
  Download,
  RefreshCw,
  MapPin,
  Plus,
  Gauge,
  Fuel,
  Users,
} from "lucide-react";
import type { FuelSettings, MemberRow } from "@/lib/db";

export interface SavedPlaceItem {
  id: number;
  name: string;
  category: string;
  lat: number;
  lng: number;
}

interface ImportSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataChanged: () => void;
  accessToken?: string | null;
  isTracking: boolean;
  onToggleTracking: () => void;
  showSpeedometer: boolean;
  onToggleSpeedometer: () => void;
  pointsLoggedSession: number;
  offlineCount: number;
  onSyncOffline: () => Promise<void>;
  canInstallPwa: boolean;
  isStandalonePwa: boolean;
  onInstallPwa: () => void;
  places: SavedPlaceItem[];
  onSaveCurrentPlace: (name: string, category: string) => Promise<void>;
  onDeletePlace: (id: number) => Promise<void>;
  fuelSettings: FuelSettings;
  onSaveFuelSettings: (next: Partial<FuelSettings>) => Promise<void>;
  onRefreshFuelPrice: () => Promise<void>;
  members: MemberRow[];
  onAddMember: (name: string) => Promise<void>;
  onDeleteMember: (id: string) => Promise<void>;
}

export default function ImportSyncModal({
  isOpen,
  onClose,
  onDataChanged,
  accessToken,
  isTracking,
  onToggleTracking,
  showSpeedometer,
  onToggleSpeedometer,
  pointsLoggedSession,
  offlineCount,
  onSyncOffline,
  canInstallPwa,
  isStandalonePwa,
  onInstallPwa,
  places,
  onSaveCurrentPlace,
  onDeletePlace,
  fuelSettings,
  onSaveFuelSettings,
  onRefreshFuelPrice,
  members,
  onAddMember,
  onDeleteMember,
}: ImportSyncModalProps) {
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedMemberId, setCopiedMemberId] = useState<string | null>(null);
  const [showAddPlace, setShowAddPlace] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState("");
  const [customPlaceName, setCustomPlaceName] = useState("");

  if (!isOpen) return null;

  const endpointUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/locations?token=YOUR_LOCOMAP_SECRET`
      : "/api/locations?token=YOUR_LOCOMAP_SECRET";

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

          {/* Live Speedometer Toggle */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Gauge
                    className={`h-3.5 w-3.5 ${
                      showSpeedometer ? "text-amber-400" : "text-zinc-400"
                    }`}
                  />
                  Live Speedometer
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Auto-shows a round km/h gauge on the map while moving.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleSpeedometer}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  showSpeedometer ? "bg-amber-500" : "bg-zinc-700"
                }`}
                role="switch"
                aria-checked={showSpeedometer}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    showSpeedometer ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Fuel & Cost Tracker Settings */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Fuel
                    className={`h-3.5 w-3.5 ${
                      fuelSettings.enabled ? "text-amber-400" : "text-zinc-400"
                    }`}
                  />
                  Fuel & Cost Tracker
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Track fuel cost, petrol/diesel price, and real mileage.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onSaveFuelSettings({ enabled: !fuelSettings.enabled })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  fuelSettings.enabled ? "bg-amber-500" : "bg-zinc-700"
                }`}
                role="switch"
                aria-checked={fuelSettings.enabled}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                    fuelSettings.enabled ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {fuelSettings.enabled && (
              <div className="mt-3 space-y-2.5 border-t border-white/[0.06] pt-3">
                <div className="grid grid-cols-2 rounded-lg bg-white/[0.04] p-0.5 text-[11px] font-medium">
                  {(["petrol", "diesel"] as const).map((ft) => (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => onSaveFuelSettings({ fuelType: ft })}
                      className={`rounded-md py-1 capitalize transition ${
                        fuelSettings.fuelType === ft
                          ? "bg-amber-500 text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {ft}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-zinc-500">
                      Price (₹/L)
                    </label>
                    <div className="mt-0.5 flex items-center gap-1">
                      <input
                        type="number"
                        step="0.1"
                        value={
                          fuelSettings.fuelType === "diesel"
                            ? fuelSettings.dieselPrice
                            : fuelSettings.petrolPrice
                        }
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v)) return;
                          onSaveFuelSettings(
                            fuelSettings.fuelType === "diesel"
                              ? { dieselPrice: v }
                              : { petrolPrice: v }
                          );
                        }}
                        className="w-full rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-xs text-white outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={onRefreshFuelPrice}
                        className="rounded-lg border border-white/10 bg-white/[0.05] p-1 text-zinc-400 hover:text-white"
                        title="Fetch latest reference price"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-500">
                      Mileage (km/L)
                    </label>
                    <input
                      type="number"
                      step="1"
                      value={fuelSettings.mileageKmPerL}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v > 0) {
                          onSaveFuelSettings({ mileageKmPerL: v });
                        }
                      }}
                      className="mt-0.5 w-full rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-xs text-white outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-500">
                      Tank (L)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={fuelSettings.tankSizeL}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v > 0) {
                          onSaveFuelSettings({ tankSizeL: v });
                        }
                      }}
                      className="mt-0.5 w-full rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-xs text-white outline-none focus:border-amber-400"
                    />
                  </div>
                </div>
              </div>
            )}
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

          {/* Friends & Family Real-Time Circle */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Users className="h-3.5 w-3.5 text-sky-400" />
                  Friends & Family ({members.length})
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Add people and share their private OwnTracks URL.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddMember((v) => !v)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-500 text-zinc-950 hover:bg-sky-400 transition"
                title="Add friend or family member"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {showAddMember && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newMemberName.trim()) return;
                  setLoading(true);
                  setStatus(null);
                  try {
                    await onAddMember(newMemberName.trim());
                    setStatus(
                      `Added ${newMemberName.trim()}! Copy their OwnTracks URL below.`
                    );
                    setNewMemberName("");
                    setShowAddMember(false);
                  } catch {
                    setStatus("Failed to add member.");
                  } finally {
                    setLoading(false);
                  }
                }}
                className="mt-3 flex gap-1.5 border-t border-white/[0.06] pt-3"
              >
                <input
                  type="text"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Name (e.g. Bismon, Mom)..."
                  className="flex-1 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1 text-xs text-white outline-none focus:border-sky-400"
                />
                <button
                  type="submit"
                  disabled={loading || !newMemberName.trim()}
                  className="rounded-lg bg-sky-500 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  Add
                </button>
              </form>
            )}

            {members.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5">
                {members.map((m) => {
                  const mUrl =
                    typeof window !== "undefined"
                      ? `${window.location.origin}/api/locations?token=${m.token}`
                      : `/api/locations?token=${m.token}`;
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: m.color }}
                        />
                        <span className="truncate font-medium text-zinc-200">
                          {m.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(mUrl);
                            setCopiedMemberId(m.id);
                            setTimeout(() => setCopiedMemberId(null), 1800);
                          }}
                          className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] text-sky-300 hover:bg-white/10"
                          title="Copy OwnTracks URL for this person"
                        >
                          {copiedMemberId === m.id ? (
                            <>
                              <Check className="h-2.5 w-2.5 text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-2.5 w-2.5" />
                              Copy URL
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMember(m.id)}
                          className="rounded p-1 text-zinc-500 hover:text-rose-400 transition"
                          title={`Remove ${m.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saved Places Manager */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  Saved Places ({places.length})
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Mark your current spot as Home, Office, or a custom place.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddPlace((v) => !v)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 hover:bg-emerald-400 transition"
                title="Mark current location"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {showAddPlace && (
              <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { name: "Home", cat: "home" },
                    { name: "Office", cat: "work" },
                    { name: "Gym", cat: "fitness" },
                    { name: "Cafe", cat: "cafe" },
                  ].map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      disabled={loading}
                      onClick={async () => {
                        setLoading(true);
                        setStatus(null);
                        try {
                          await onSaveCurrentPlace(preset.name, preset.cat);
                          setStatus(`Saved current location as "${preset.name}".`);
                          setShowAddPlace(false);
                        } catch (err) {
                          setStatus(
                            err instanceof Error
                              ? err.message
                              : "Could not get current location"
                          );
                        } finally {
                          setLoading(false);
                        }
                      }}
                      className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-emerald-400/50 hover:text-emerald-300 transition"
                    >
                      + {preset.name}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!customPlaceName.trim()) return;
                    setLoading(true);
                    setStatus(null);
                    try {
                      await onSaveCurrentPlace(
                        customPlaceName.trim(),
                        "custom"
                      );
                      setStatus(
                        `Saved current location as "${customPlaceName.trim()}".`
                      );
                      setCustomPlaceName("");
                      setShowAddPlace(false);
                    } catch (err) {
                      setStatus(
                        err instanceof Error
                          ? err.message
                          : "Could not get current location"
                      );
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={customPlaceName}
                    onChange={(e) => setCustomPlaceName(e.target.value)}
                    placeholder="Custom place name..."
                    className="flex-1 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1 text-xs text-white outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    disabled={loading || !customPlaceName.trim()}
                    className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    Save
                  </button>
                </form>
              </div>
            )}

            {places.length > 0 && (
              <div className="mt-3 max-h-32 space-y-1.5 overflow-y-auto border-t border-white/[0.06] pt-2.5">
                {places.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-xs"
                  >
                    <div>
                      <span className="font-medium text-zinc-200">{p.name}</span>
                      <span className="ml-2 text-[10px] text-zinc-500">
                        {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeletePlace(p.id);
                      }}
                      className="rounded p-1 text-zinc-500 hover:text-rose-400 transition"
                      title={`Delete ${p.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Install PWA */}
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Download className="h-3.5 w-3.5 text-sky-400" />
                  Install as App (PWA)
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {isStandalonePwa
                    ? "Running as an installed app."
                    : canInstallPwa
                      ? "Install LocoMap directly onto your home screen."
                      : "Open in Chrome (not Incognito) → tap ⋮ → scroll down to Add to Home screen."}
                </p>
              </div>
              {isStandalonePwa ? (
                <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-300">
                  Installed
                </span>
              ) : canInstallPwa ? (
                <button
                  onClick={onInstallPwa}
                  className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition"
                >
                  Install
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setStatus(
                      "To install: open https://locomap.ajexjoshy.com in Chrome (not Incognito or an in-app browser), tap the ⋮ menu, and scroll down below Translate to tap 'Add to Home screen' or 'Install app'."
                    )
                  }
                  className="shrink-0 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 transition"
                >
                  How
                </button>
              )}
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
