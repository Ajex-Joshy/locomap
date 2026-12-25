"use client";

import React from "react";
import {
  Layers,
  Settings,
  LogOut,
  WifiOff,
  Fuel,
} from "lucide-react";

interface LiveTrackerBarProps {
  isTracking: boolean;
  isOnline: boolean;
  offlineCount: number;
  lowFuelKmLeft?: number | null;
  showFog: boolean;
  onToggleFog: () => void;
  onOpenSettings: () => void;
  userEmail?: string | null;
  onSignOut?: () => void;
}

export default function LiveTrackerBar({
  isTracking,
  isOnline,
  offlineCount,
  lowFuelKmLeft,
  showFog,
  onToggleFog,
  onOpenSettings,
  userEmail,
  onSignOut,
}: LiveTrackerBarProps) {
  return (
    <div className="pointer-events-auto absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-zinc-950/80 p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.5)] backdrop-blur-2xl sm:right-4 sm:top-4">
      {isTracking && (
        <button
          onClick={onOpenSettings}
          className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-medium text-emerald-300"
          title="Continuous recording is ON (manage in Settings)"
        >
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          <span>REC</span>
        </button>
      )}

      {lowFuelKmLeft != null && lowFuelKmLeft <= 35 && (
        <button
          onClick={onOpenSettings}
          className="flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-1 text-[11px] font-medium text-rose-300 tabular-nums"
          title="Low Fuel Alert — tap to check settings or log fuel"
        >
          <Fuel className="h-3 w-3" />
          <span>~{lowFuelKmLeft}km</span>
        </button>
      )}

      {(!isOnline || offlineCount > 0) && (
        <button
          onClick={onOpenSettings}
          className="flex items-center gap-1.5 rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-1 text-[11px] font-medium text-rose-300 tabular-nums"
          title="Offline points buffered locally"
        >
          <WifiOff className="h-3 w-3" />
          <span>{offlineCount}</span>
        </button>
      )}

      <button
        onClick={onToggleFog}
        className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
          showFog
            ? "bg-white/10 text-emerald-300"
            : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
        }`}
        title="Toggle H3 Fog-of-War Grid"
      >
        <Layers className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Fog</span>
      </button>

      <button
        onClick={onOpenSettings}
        className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white transition"
        title="Settings, Recording & Import"
      >
        <Settings className="h-3.5 w-3.5 text-zinc-400" />
        <span className="hidden sm:inline">Settings</span>
      </button>

      {onSignOut && (
        <div className="flex items-center gap-1 border-l border-white/10 pl-1.5">
          {userEmail && (
            <span
              className="hidden md:inline max-w-[130px] truncate px-1.5 text-[11px] text-zinc-400"
              title={userEmail}
            >
              {userEmail}
            </span>
          )}
          <button
            onClick={onSignOut}
            className="rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white transition"
            title="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
