"use client";

import React, { useEffect, useState } from "react";
import { X } from "lucide-react";

export interface ActionModalConfig {
  mode: "prompt" | "confirm";
  title: string;
  description?: string;
  placeholder?: string;
  initialValue?: string;
  presets?: string[];
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: (value: string) => void | Promise<void>;
}

interface ActionModalProps {
  config: ActionModalConfig | null;
  onClose: () => void;
}

export default function ActionModal({ config, onClose }: ActionModalProps) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (config) {
      setValue(config.initialValue ?? "");
      setSubmitting(false);
    }
  }, [config]);

  useEffect(() => {
    if (!config) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [config, onClose]);

  if (!config) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (config.mode === "prompt" && !value.trim()) return;
    setSubmitting(true);
    try {
      await config.onConfirm(value.trim());
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-zinc-950/95 p-5 text-zinc-100 shadow-[0_24px_64px_rgba(0,0,0,0.8)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-white">
              {config.title}
            </h3>
            {config.description && (
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                {config.description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {config.mode === "prompt" && (
          <div className="mt-4 space-y-3">
            {config.presets && config.presets.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {config.presets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setValue(preset)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      value === preset
                        ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-300"
                        : "border-white/10 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}

            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={config.placeholder || "Enter name..."}
              autoFocus
              className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-400"
            />
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-full border border-white/10 px-4 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={
              submitting || (config.mode === "prompt" && !value.trim())
            }
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
              config.destructive
                ? "bg-rose-500 text-white hover:bg-rose-400"
                : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
            }`}
          >
            {submitting ? "Saving..." : config.confirmLabel || "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
