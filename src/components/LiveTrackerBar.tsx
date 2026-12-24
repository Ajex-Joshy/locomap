"use client";

import React from "react";
import {
  Play,
  Pause,
  Layers,
  Upload,
  LogOut,
  Square,
} from "lucide-react";

interface LiveTrackerBarProps {
  isTracking: boolean;
  onToggleTracking: () => void;
  showFog: boolean;
  onToggleFog: () => void;
  onOpenImport: () => void;
  isReplaying: boolean;
  onToggleReplay: () => void;
  replayProgress: number; // 0 to 100
  onSeekReplay: (val: number) => void;
  canReplay: boolean;
  replayLabel: string;
  pointsLoggedSession: number;
  userEmail?: string | null;
  onSignOut?: () => void;
}

export default function LiveTrackerBar({
  isTracking,
  onToggleTracking,
  showFog,
  onToggleFog,
  onOpenImport,
  isReplaying,
  onToggleReplay,
  replayProgress,
  onSeekReplay,
  canReplay,
  replayLabel,
  pointsLoggedSession,
  userEmail,
  onSignOut,
}: LiveTrackerBarProps) {
  return (
    <>
      {/* Top-Right Floating Pill */}
      <div className="pointer-events-auto absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-zinc-950/80 p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.5)] backdrop-blur-2xl sm:right-4 sm:top-4">
        <button
          onClick={onToggleTracking}
          className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
            isTracking
              ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30"
              : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400 font-semibold"
          }`}
        >
          {isTracking ? (
            <>
              <Square className="h-3 w-3 fill-current" />
              <span>Stop ({pointsLoggedSession})</span>
            </>
          ) : (
            <>
              <span className="h-2 w-2 rounded-full bg-zinc-950" />
              <span>Record</span>
            </>
          )}
        </button>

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
          onClick={onOpenImport}
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/[0.06] hover:text-white transition"
        >
          <Upload className="h-3.5 w-3.5 text-zinc-400" />
          <span className="hidden sm:inline">Import</span>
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

      {/* Bottom-Center Floating Time-Lapse Scrubber */}
      {canReplay && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/[0.08] bg-zinc-950/85 px-4 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-2xl lg:left-[calc(50%+188px)]">
          <button
            onClick={onToggleReplay}
            className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-zinc-950 hover:bg-zinc-200 transition"
            title="Time-Lapse Day Replay"
          >
            {isReplaying ? (
              <Pause className="h-3 w-3 fill-current" />
            ) : (
              <Play className="h-3 w-3 fill-current translate-x-[0.5px]" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={replayProgress}
            onChange={(e) => onSeekReplay(Number(e.target.value))}
            className="h-1 w-32 sm:w-44 cursor-pointer accent-emerald-400"
          />
          <span className="min-w-[42px] text-right font-mono text-[11px] text-zinc-300 tabular-nums">
            {replayLabel}
          </span>
        </div>
      )}
    </>
  );
}
