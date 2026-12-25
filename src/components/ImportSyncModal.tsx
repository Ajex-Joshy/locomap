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
  places: SavedPlaceItem[];
  onSaveCurrentPlace: (name: string, category: string) => Promise<void>;
  onDeletePlace: (id: number) => Promise<void>;
  fuelSettings: FuelSettings;
  onSaveFuelSettings: (next: Partial<FuelSettings>) => Promise<void>;
  onRefreshFuelPrice: () => Promise<void>;
  members: MemberRow[];
  onAddMember: (name: string) => Promise<void>;
  onToggleMemberHistory: (id: string, shareHistory: boolean) => Promise<void>;
  onDeleteMember: (id: string) => Promise<void>;
}

type SettingsTab = "tracking" | "fuel" | "places" | "family";

function ToggleSwitch({
  checked,
  onChange,
  accent = "emerald",
}: {
  checked: boolean;
  onChange: () => void;
  accent?: "emerald" | "amber";
}) {
  const activeBg = accent === "amber" ? "bg-amber-500" : "bg-emerald-500";
  return (
    <button
      type="button"
      onClick={onChange}
      role="switch"
      aria-checked={checked}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
        checked ? activeBg : "bg-zinc-700"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
          checked ? "translate-x-4" : "translate-x-0"
        }`}
      />
    </button>
  );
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
  places,
  onSaveCurrentPlace,
  onDeletePlace,
  fuelSettings,
  onSaveFuelSettings,
  onRefreshFuelPrice,
  members,
  onAddMember,
  onToggleMemberHistory,
  onDeleteMember,
}: ImportSyncModalProps) {
  const [tab, setTab] = useState<SettingsTab>("tracking");
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedMemberId, setCopiedMemberId] = useState<string | null>(null);
  const [showAddPlace, setShowAddPlace] = useState(false);
  const [customPlaceName, setCustomPlaceName] = useState("");
  const [newMemberName, setNewMemberName] = useState("");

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
      setStatus(`Imported ${data.importedPoints} points from ${file.name}.`);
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-0 backdrop-blur-md sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-dvh w-full flex-col overflow-hidden bg-zinc-950 text-zinc-100 sm:h-auto sm:max-h-[85dvh] sm:max-w-md sm:rounded-2xl sm:border sm:border-white/[0.08] sm:bg-zinc-950/95 sm:shadow-[0_24px_64px_rgba(0,0,0,0.8)]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between px-5 pt-4 pb-3">
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Settings
          </h2>
          <button
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="shrink-0 border-b border-white/[0.07] px-5 pb-3">
          <div className="grid grid-cols-4 rounded-xl bg-white/[0.04] p-1 text-[11px] font-medium">
            {(
              [
                { id: "tracking", label: "Tracking" },
                { id: "fuel", label: "Fuel" },
                { id: "places", label: "Places" },
                { id: "family", label: "Family" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setStatus(null);
                }}
                className={`rounded-lg py-1.5 transition ${
                  tab === t.id
                    ? "bg-white/12 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === "tracking" && (
            <>
              <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
                <div className="flex items-center justify-between gap-3 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <Radio
                      className={`mt-0.5 h-4 w-4 ${
                        isTracking ? "text-emerald-400" : "text-zinc-500"
                      }`}
                    />
                    <div>
                      <div className="text-xs font-medium text-zinc-100">
                        Browser Recording
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Stays ON across refreshes
                        {isTracking ? ` · ${pointsLoggedSession} pts` : ""}
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={isTracking}
                    onChange={onToggleTracking}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <Gauge
                      className={`mt-0.5 h-4 w-4 ${
                        showSpeedometer ? "text-amber-400" : "text-zinc-500"
                      }`}
                    />
                    <div>
                      <div className="text-xs font-medium text-zinc-100">
                        Live Speedometer
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Auto-show km/h gauge when moving
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={showSpeedometer}
                    onChange={onToggleSpeedometer}
                    accent="amber"
                  />
                </div>
              </div>

              {offlineCount > 0 && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5">
                  <div>
                    <div className="text-xs font-semibold text-rose-200">
                      {offlineCount} Offline Points Queued
                    </div>
                    <div className="text-[11px] text-rose-300/80">
                      Auto-syncs when back online
                    </div>
                  </div>
                  <button
                    onClick={onSyncOffline}
                    className="flex items-center gap-1 rounded-full bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
                  >
                    <RefreshCw className="h-3 w-3" /> Sync
                  </button>
                </div>
              )}

              {/* OwnTracks Endpoint */}
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                  <Smartphone className="h-3.5 w-3.5 text-purple-400" />
                  OwnTracks 24/7 URL (HTTP Mode)
                </div>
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

              {/* GPX Import + Clear */}
              <div className="flex items-center justify-between pt-1">
                <label className="flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/10 transition">
                  <Upload className="h-3 w-3 text-sky-400" />
                  Import .gpx
                  <input
                    type="file"
                    accept=".gpx"
                    onChange={handleGpxUpload}
                    className="hidden"
                  />
                </label>

                <button
                  onClick={handleClearAll}
                  disabled={loading}
                  className="flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear location data
                </button>
              </div>
            </>
          )}

          {tab === "fuel" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                <div className="flex items-start gap-2.5">
                  <Fuel
                    className={`mt-0.5 h-4 w-4 ${
                      fuelSettings.enabled ? "text-amber-400" : "text-zinc-500"
                    }`}
                  />
                  <div>
                    <div className="text-xs font-medium text-zinc-100">
                      Fuel & Cost Tracker
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Show trip cost & refuel log
                    </div>
                  </div>
                </div>
                <ToggleSwitch
                  checked={fuelSettings.enabled}
                  onChange={() =>
                    onSaveFuelSettings({ enabled: !fuelSettings.enabled })
                  }
                  accent="amber"
                />
              </div>

              {fuelSettings.enabled && (
                <div className="space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5">
                  <div className="grid grid-cols-2 rounded-lg bg-white/[0.04] p-0.5 text-xs font-medium">
                    {(["petrol", "diesel"] as const).map((ft) => (
                      <button
                        key={ft}
                        type="button"
                        onClick={() => onSaveFuelSettings({ fuelType: ft })}
                        className={`rounded-md py-1.5 capitalize transition ${
                          fuelSettings.fuelType === ft
                            ? "bg-amber-500 text-zinc-950 font-semibold"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {ft}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[10px] text-zinc-400">
                        Price (₹/L)
                      </label>
                      <div className="mt-1 flex items-center gap-1">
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
                          className="w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                        />
                        <button
                          type="button"
                          onClick={onRefreshFuelPrice}
                          className="rounded-lg border border-white/10 bg-white/[0.05] p-1.5 text-zinc-400 hover:text-white"
                          title="Fetch latest reference price"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] text-zinc-400">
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
                        className="mt-1 w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] text-zinc-400">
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
                        className="mt-1 w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "places" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  Saved Places ({places.length})
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddPlace((v) => !v)}
                  className="flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 transition"
                >
                  <Plus className="h-3.5 w-3.5" /> Mark Current
                </button>
              </div>

              {showAddPlace && (
                <div className="space-y-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3">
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
                        className="rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-emerald-400/50 hover:text-emerald-300"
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
                      className="flex-1 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-400"
                    />
                    <button
                      type="submit"
                      disabled={loading || !customPlaceName.trim()}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      Save
                    </button>
                  </form>
                </div>
              )}

              {places.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
                  No saved places yet. Tap <strong>Mark Current</strong> to add
                  Home or Office.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {places.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-zinc-200">
                          {p.name}
                        </span>
                        <span className="ml-2 font-mono text-[10px] text-zinc-500">
                          {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeletePlace(p.id)}
                        className="rounded p-1 text-zinc-500 hover:text-rose-400 transition"
                        title={`Delete ${p.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "family" && (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                <Users className="h-3.5 w-3.5 text-sky-400" />
                Friends & Family ({members.length})
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newMemberName.trim()) return;
                  setLoading(true);
                  setStatus(null);
                  try {
                    await onAddMember(newMemberName.trim());
                    setStatus(
                      `Added ${newMemberName.trim()}! Share their OwnTracks URL below.`
                    );
                    setNewMemberName("");
                  } catch {
                    setStatus("Failed to add member.");
                  } finally {
                    setLoading(false);
                  }
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Add person (e.g. Bismon, Mom)..."
                  className="flex-1 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
                />
                <button
                  type="submit"
                  disabled={loading || !newMemberName.trim()}
                  className="flex items-center gap-1 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </form>

              {members.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
                  Add a friend or family member to generate their private
                  OwnTracks link.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {members.map((m) => {
                    const mUrl =
                      typeof window !== "undefined"
                        ? `${window.location.origin}/api/locations?token=${m.token}`
                        : `/api/locations?token=${m.token}`;
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs"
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
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onToggleMemberHistory(m.id, !m.share_history)
                            }
                            className={`rounded-full border px-2 py-1 text-[10px] font-medium transition ${
                              m.share_history
                                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                                : "border-white/10 bg-white/[0.04] text-zinc-400"
                            }`}
                            title="Toggle daily route history visibility"
                          >
                            {m.share_history ? "History" : "Live Only"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(mUrl);
                              setCopiedMemberId(m.id);
                              setTimeout(() => setCopiedMemberId(null), 1800);
                            }}
                            className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[10px] text-sky-300 hover:bg-white/10"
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
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {status && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              {status}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
