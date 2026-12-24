"use client";

import React from "react";

interface SpeedometerGaugeProps {
  speedKmh: number;
}

export default function SpeedometerGauge({ speedKmh }: SpeedometerGaugeProps) {
  // Auto-show only when traveling (> 2 km/h)
  if (speedKmh < 2) return null;

  const maxDial = 120;
  const pct = Math.min(1, speedKmh / maxDial);
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - pct * 0.78); // 280-degree arc
  const isDriving = speedKmh > 13;

  return (
    <div
      className="pointer-events-none absolute bottom-20 left-3 z-20 flex h-[72px] w-[72px] items-center justify-center rounded-full border border-white/[0.1] bg-zinc-950/85 shadow-[0_12px_36px_rgba(0,0,0,0.6)] backdrop-blur-2xl lg:bottom-4 lg:left-[380px]"
      aria-label={`Current speed ${speedKmh} km/h`}
    >
      <svg
        className="absolute inset-0 h-full w-full rotate-[140deg]"
        viewBox="0 0 68 68"
      >
        {/* Background track */}
        <circle
          cx="34"
          cy="34"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="4"
          strokeDasharray={`${circumference * 0.78} ${circumference}`}
          strokeLinecap="round"
        />
        {/* Active speed arc */}
        <circle
          cx="34"
          cy="34"
          r={radius}
          fill="none"
          stroke={isDriving ? "#f59e0b" : "#10b981"}
          strokeWidth="4"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          className="transition-all duration-300"
        />
      </svg>

      <div className="relative flex flex-col items-center justify-center leading-none">
        <span className="text-lg font-bold tracking-tight text-white tabular-nums">
          {speedKmh}
        </span>
        <span className="mt-0.5 text-[9px] font-medium uppercase tracking-wider text-zinc-400">
          km/h
        </span>
      </div>
    </div>
  );
}
