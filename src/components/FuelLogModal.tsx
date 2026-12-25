"use client";

import React, { useEffect, useState } from "react";
import { Fuel, X } from "lucide-react";

interface FuelLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  fuelType: "petrol" | "diesel";
  pricePerLiter: number;
  onSubmit: (payload: {
    fuelType: "petrol" | "diesel";
    amount: number;
    liters: number;
    pricePerLiter: number;
    isFullTank: boolean;
    resetTripB: boolean;
    note: string;
  }) => Promise<void>;
}

export default function FuelLogModal({
  isOpen,
  onClose,
  fuelType,
  pricePerLiter,
  onSubmit,
}: FuelLogModalProps) {
  const [amount, setAmount] = useState("");
  const [liters, setLiters] = useState("");
  const [isFullTank, setIsFullTank] = useState(true);
  const [resetTripB, setResetTripB] = useState(true);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setAmount("");
      setLiters("");
      setIsFullTank(true);
      setResetTripB(true);
      setNote("");
      setSaving(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAmountChange = (val: string) => {
    setAmount(val);
    const num = parseFloat(val);
    if (Number.isFinite(num) && num > 0 && pricePerLiter > 0) {
      setLiters((num / pricePerLiter).toFixed(2));
    } else {
      setLiters("");
    }
  };

  const handleLitersChange = (val: string) => {
    setLiters(val);
    const num = parseFloat(val);
    if (Number.isFinite(num) && num > 0 && pricePerLiter > 0) {
      setAmount((num * pricePerLiter).toFixed(0));
    } else {
      setAmount("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const a = parseFloat(amount);
    const l = parseFloat(liters);
    if (!Number.isFinite(a) || a <= 0 || !Number.isFinite(l) || l <= 0) return;
    setSaving(true);
    try {
      await onSubmit({
        fuelType,
        amount: a,
        liters: l,
        pricePerLiter,
        isFullTank,
        resetTripB,
        note,
      });
      onClose();
    } finally {
      setSaving(false);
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
        <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
          <div className="flex items-center gap-2">
            <Fuel className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold tracking-tight text-white">
              Log {fuelType === "diesel" ? "Diesel" : "Petrol"} Fill
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div className="text-[11px] text-zinc-400">
            Current rate:{" "}
            <span className="font-mono font-medium text-amber-300">
              ₹{pricePerLiter.toFixed(2)}/L
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[10px] uppercase tracking-wider text-zinc-500">
                Amount (₹)
              </label>
              <input
                type="number"
                step="any"
                min="1"
                value={amount}
                onChange={(e) => handleAmountChange(e.target.value)}
                placeholder="e.g. 400"
                autoFocus
                className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-zinc-500">
                Liters (L)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.1"
                value={liters}
                onChange={(e) => handleLitersChange(e.target.value)}
                placeholder="e.g. 3.83"
                className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] uppercase tracking-wider text-zinc-500">
              Station / Note (optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Shell, IndianOil..."
              className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={isFullTank}
                onChange={(e) => setIsFullTank(e.target.checked)}
                className="h-3.5 w-3.5 accent-amber-400"
              />
              Full tank (used to calculate real km/L mileage)
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={resetTripB}
                onChange={(e) => setResetTripB(e.target.checked)}
                className="h-3.5 w-3.5 accent-amber-400"
              />
              Reset Trip B odometer to 0 km
            </label>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/10 px-4 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !amount || !liters}
            className="rounded-full bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Log"}
          </button>
        </div>
      </form>
    </div>
  );
}
