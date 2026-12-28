"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TravelMap, { type MemberLiveLocation } from "./TravelMap";
import AnalyticsSidebar, {
  type FuelDashboardData,
  type MonthlyWeek,
  type PlaceVisit,
  type TripOdometer,
} from "./AnalyticsSidebar";
import LiveTrackerBar from "./LiveTrackerBar";
import ImportSyncModal, { type SavedPlaceItem } from "./ImportSyncModal";
import ActionModal, { type ActionModalConfig } from "./ActionModal";
import SpeedometerGauge from "./SpeedometerGauge";
import FuelLogModal from "./FuelLogModal";
import PingHistoryModal from "./PingHistoryModal";
import type { FuelSettings, MemberRow } from "@/lib/db";
import {
  computeDailyAnalytics,
  type DailyAnalytics,
  type HexFeature,
  type RawPoint,
  type StaySegment,
} from "@/lib/geo";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { BarChart3, Compass, Map as MapIcon, X } from "lucide-react";

const RECORD_PREF_KEY = "locomap_record_enabled";
const SPEEDOMETER_PREF_KEY = "locomap_speedometer_enabled";
const OFFLINE_QUEUE_KEY = "locomap_offline_queue";

interface AnalyticsResponse {
  daily: DailyAnalytics;
  recentDays: {
    date: string;
    totalKm: number;
    activeKm: number;
    movingMinutes: number;
    co2SavedKg: number;
    pointCount: number;
  }[];
  availableDates: string[];
  allTime: {
    totalKm: number;
    activeKm: number;
    movingMinutes: number;
    co2SavedKg: number;
    totalPoints: number;
    totalDays: number;
    totalUniqueHexes: number;
  };
  periods: {
    last7: {
      totalKm: number;
      activeKm: number;
      movingMinutes: number;
      co2SavedKg: number;
      avgDailyKm: number;
      deltaPctVsPrev7: number | null;
    };
    last30: {
      totalKm: number;
      activeKm: number;
      movingMinutes: number;
      co2SavedKg: number;
      avgDailyKm: number;
    };
  };
  topPlaces: { name: string; totalMinutes: number; visits: number }[];
  placeVisits?: PlaceVisit[];
  monthDays?: { date: string; totalKm: number }[];
  lastPingAt?: number | null;
  monthlyWeeks?: MonthlyWeek[];
  trips?: TripOdometer[];
  places?: SavedPlaceItem[];
  fogHexes: HexFeature[];
}

function getTodayLocalDate(): string {
  const now = new Date();
  const shifted = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 10);
}

export default function LocoMapDashboard() {
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [showFog, setShowFog] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFuelModalOpen, setIsFuelModalOpen] = useState(false);
  const [isPingHistoryOpen, setIsPingHistoryOpen] = useState(false);
  const [fuelData, setFuelData] = useState<FuelDashboardData | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(
    null
  );
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [memberLocations, setMemberLocations] = useState<MemberLiveLocation[]>(
    []
  );
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [selectedMemberDaily, setSelectedMemberDaily] =
    useState<DailyAnalytics | null>(null);
  const [showMemberInSidebar, setShowMemberInSidebar] = useState(false);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    ts: number;
  } | null>(null);
  const [actionModal, setActionModal] = useState<ActionModalConfig | null>(
    null
  );
  const [mobileTab, setMobileTab] = useState<"map" | "analytics">("map");
  const [authState, setAuthState] = useState<
    "checking" | "authenticated" | "locked"
  >("checking");
  const [tokenInput, setTokenInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [supabaseEnabled, setSupabaseEnabled] = useState(false);
  const [secretRequired, setSecretRequired] = useState(false);

  // Live GPS tracking & offline queue state
  const [isTracking, setIsTracking] = useState(false);
  const [showSpeedometer, setShowSpeedometer] = useState(true);
  const [liveSpeedKmh, setLiveSpeedKmh] = useState(0);
  const [isOnline, setIsOnline] = useState(true);
  const [offlineQueue, setOfflineQueue] = useState<RawPoint[]>([]);
  const [livePosition, setLivePosition] = useState<{
    lat: number;
    lng: number;
    accuracy?: number;
  } | null>(null);
  const [pointsLoggedSession, setPointsLoggedSession] = useState(0);
  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const fetchAnalytics = useCallback(
    async (dateStr: string) => {
      setIsRefreshing(true);
      try {
        const tzOffset = new Date().getTimezoneOffset();
        const headers: HeadersInit = accessToken
          ? { Authorization: `Bearer ${accessToken}` }
          : {};
        const [res, fuelRes, membersRes] = await Promise.all([
          fetch(
            `/api/analytics?date=${encodeURIComponent(dateStr)}&tzOffset=${tzOffset}`,
            { headers }
          ),
          fetch(`/api/fuel?tzOffset=${tzOffset}`, { headers }),
          fetch(`/api/members`, { headers }),
        ]);
        if (res.ok) {
          const json: AnalyticsResponse = await res.json();
          setData(json);
        }
        if (fuelRes.ok) {
          const fJson: FuelDashboardData = await fuelRes.json();
          setFuelData(fJson);
        }
        if (membersRes.ok) {
          const mJson = (await membersRes.json()) as {
            members: MemberRow[];
            liveLocations: MemberLiveLocation[];
          };
          setMembers(mJson.members || []);
          setMemberLocations(mJson.liveLocations || []);
        }
      } catch (err) {
        console.error("Failed to fetch analytics:", err);
      } finally {
        setIsRefreshing(false);
      }
    },
    [accessToken]
  );

  useEffect(() => {
    setSelectedDate(getTodayLocalDate());
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLivePosition({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          });
        },
        () => {},
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    }

    const sb = getSupabaseBrowserClient();
    let subscription: { unsubscribe: () => void } | null = null;

    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get("error_description") || params.get("error");
    if (oauthErr) {
      setAuthError(oauthErr);
      window.history.replaceState({}, "", window.location.pathname);
    }

    const initAuth = async () => {
      if (sb) {
        setSupabaseEnabled(true);
        const {
          data: { session },
        } = await sb.auth.getSession();
        if (session?.access_token) {
          setAccessToken(session.access_token);
          setUserEmail(session.user?.email ?? null);
          setAuthState("authenticated");
          if (window.location.hash.includes("access_token=")) {
            window.history.replaceState({}, "", window.location.pathname);
          }
        } else {
          setAuthState("locked");
        }

        const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
          if (session?.access_token) {
            setAccessToken(session.access_token);
            setUserEmail(session.user?.email ?? null);
            setAuthState("authenticated");
          } else {
            setAccessToken(null);
            setUserEmail(null);
            setAuthState("locked");
          }
        });
        subscription = sub.subscription;
        return;
      }

      try {
        const r = await fetch("/api/auth");
        const d = await r.json();
        setSecretRequired(Boolean(d.authRequired));
        if (!d.authRequired || d.authenticated) {
          setAuthState("authenticated");
        } else {
          setAuthState("locked");
        }
      } catch {
        setAuthState("authenticated");
      }
    };

    initAuth();
    return () => subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    if (!selectedDate || authState !== "authenticated") return;
    setSelectedSegmentId(null);
    fetchAnalytics(selectedDate);
  }, [selectedDate, authState, fetchAnalytics]);

  // Auto-refresh today's travel every 10s while tab is visible (for OwnTracks live trail)
  useEffect(() => {
    if (authState !== "authenticated" || !selectedDate) return;
    if (selectedDate !== getTodayLocalDate()) return;

    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchAnalytics(selectedDate);
      }
    }, 10_000);

    return () => clearInterval(interval);
  }, [selectedDate, authState, fetchAnalytics]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: tokenInput }),
    });
    if (res.ok) {
      setAuthState("authenticated");
      setTokenInput("");
    } else {
      setAuthError("Invalid secret token");
    }
  };

  // Load offline queue, speedometer pref, and online listeners
  useEffect(() => {
    setIsOnline(navigator.onLine);
    try {
      const speedPref = localStorage.getItem(SPEEDOMETER_PREF_KEY);
      if (speedPref === "false") setShowSpeedometer(false);
      const saved = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setOfflineQueue(parsed);
      }
    } catch {
      // ignore
    }

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const persistOfflineQueue = useCallback((next: RawPoint[]) => {
    setOfflineQueue(next);
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const flushOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) return;
    let current: RawPoint[] = [];
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (raw) current = JSON.parse(raw);
    } catch {
      return;
    }
    if (!Array.isArray(current) || current.length === 0) return;

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const res = await fetch("/api/locations", {
        method: "POST",
        headers,
        body: JSON.stringify({ points: current }),
      });
      if (res.ok) {
        persistOfflineQueue([]);
        if (selectedDate) fetchAnalytics(selectedDate);
      }
    } catch {
      // Keep in queue for next online retry
    }
  }, [accessToken, persistOfflineQueue, selectedDate, fetchAnalytics]);

  useEffect(() => {
    if (isOnline && authState === "authenticated") {
      flushOfflineQueue();
    }
  }, [isOnline, authState, flushOfflineQueue]);

  // Register PWA Service Worker
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // Live GPS Tracking (persisted in localStorage so refresh never turns it off)
  const stopTracking = useCallback((clearPref = false) => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    if (clearPref) {
      try {
        localStorage.setItem(RECORD_PREF_KEY, "false");
      } catch {
        // ignore
      }
    }
    setIsTracking(false);
  }, []);

  const startTracking = useCallback(async () => {
    if (watchIdRef.current !== null) return;
    if (!navigator.geolocation) {
      alert("Geolocation is not supported in this browser.");
      return;
    }

    try {
      localStorage.setItem(RECORD_PREF_KEY, "true");
    } catch {
      // ignore
    }

    setIsTracking(true);

    try {
      if ("wakeLock" in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
      }
    } catch {
      // WakeLock optional
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const { latitude, longitude, accuracy, altitude, speed, heading } =
          pos.coords;
        setLivePosition({ lat: latitude, lng: longitude, accuracy });
        if (speed != null && (accuracy == null || accuracy <= 40)) {
          setLiveSpeedKmh(Math.max(0, Math.round(speed * 3.6)));
        }

        const pointPayload: RawPoint = {
          lat: latitude,
          lng: longitude,
          accuracy,
          altitude,
          speed,
          heading,
          timestamp: pos.timestamp || Date.now(),
          source: "browser-pwa",
        };

        const enqueueOffline = () => {
          setOfflineQueue((prev) => {
            const next = [...prev, pointPayload];
            try {
              localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
            } catch {
              // ignore
            }
            return next;
          });
        };

        if (!navigator.onLine) {
          enqueueOffline();
          setPointsLoggedSession((c) => c + 1);
          return;
        }

        try {
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
          };
          if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
          const res = await fetch("/api/locations", {
            method: "POST",
            headers,
            body: JSON.stringify(pointPayload),
          });
          if (!res.ok) throw new Error("Upload failed");
          setPointsLoggedSession((c) => c + 1);
          if (selectedDate) fetchAnalytics(selectedDate);
        } catch {
          enqueueOffline();
          setPointsLoggedSession((c) => c + 1);
        }
      },
      (err) => {
        console.error("Geolocation error:", err);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000,
      }
    );
  }, [accessToken, selectedDate, fetchAnalytics]);

  const handleToggleTracking = useCallback(() => {
    if (isTracking) {
      stopTracking(true);
    } else {
      setPointsLoggedSession(0);
      startTracking();
    }
  }, [isTracking, stopTracking, startTracking]);

  const handleToggleSpeedometer = () => {
    setShowSpeedometer((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SPEEDOMETER_PREF_KEY, String(next));
      } catch {
        // ignore
      }
      if (!next) setLiveSpeedKmh(0);
      return next;
    });
  };

  // Watch GPS speed when Live Speedometer is ON (even if database recording is OFF)
  useEffect(() => {
    if (authState !== "authenticated" || !showSpeedometer || isTracking) {
      return;
    }
    if (!("geolocation" in navigator)) return;

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed } = pos.coords;
        setLivePosition({ lat: latitude, lng: longitude, accuracy });
        if (speed != null && (accuracy == null || accuracy <= 40)) {
          setLiveSpeedKmh(Math.max(0, Math.round(speed * 3.6)));
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [authState, showSpeedometer, isTracking]);

  // Auto-resume recording if it was turned ON before page refresh
  useEffect(() => {
    if (authState !== "authenticated") return;
    try {
      if (localStorage.getItem(RECORD_PREF_KEY) === "true") {
        startTracking();
      }
    } catch {
      // ignore
    }
    return () => stopTracking(false);
  }, [authState, startTracking, stopTracking]);

  // Merge offline queued points for the selected date into live map & analytics
  const offlinePointsForDay = useMemo(() => {
    if (!selectedDate || offlineQueue.length === 0) return [];
    const tzOffsetMin = new Date().getTimezoneOffset();
    return offlineQueue.filter((pt) => {
      const shifted = new Date(pt.timestamp - tzOffsetMin * 60_000);
      return shifted.toISOString().slice(0, 10) === selectedDate;
    });
  }, [offlineQueue, selectedDate]);

  const mergedDaily = useMemo(() => {
    const base = data?.daily ?? null;
    if (offlinePointsForDay.length === 0) return base;

    const tzOffsetMin = new Date().getTimezoneOffset();
    const offlineStats = computeDailyAnalytics(
      selectedDate || getTodayLocalDate(),
      offlinePointsForDay,
      [],
      tzOffsetMin
    );

    if (!base) return offlineStats;

    return {
      ...base,
      totalKm: Number((base.totalKm + offlineStats.totalKm).toFixed(2)),
      activeKm: Number((base.activeKm + offlineStats.activeKm).toFixed(2)),
      movingMinutes: base.movingMinutes + offlineStats.movingMinutes,
      pointCount: base.pointCount + offlineStats.pointCount,
      maxSpeedKmh: Math.max(base.maxSpeedKmh, offlineStats.maxSpeedKmh),
    };
  }, [data?.daily, offlinePointsForDay, selectedDate]);

  const handleNameStay = (stay: StaySegment) => {
    setActionModal({
      mode: "prompt",
      title: "Name this place",
      description: stay.placeName
        ? `Current area: ${stay.placeName}`
        : `Coordinates: ${stay.lat.toFixed(4)}, ${stay.lng.toFixed(4)}`,
      placeholder: "e.g. Home, Office, Gym...",
      presets: ["Home", "Office", "Gym", "Cafe"],
      confirmLabel: "Save Place",
      onConfirm: async (name) => {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
        await fetch("/api/places", {
          method: "POST",
          headers,
          body: JSON.stringify({
            name,
            category: name.toLowerCase(),
            lat: stay.lat,
            lng: stay.lng,
            radius_m: 120,
          }),
        });
        if (selectedDate) fetchAnalytics(selectedDate);
      },
    });
  };

  const handleResetTrip = (id: "A" | "B") => {
    setActionModal({
      mode: "confirm",
      title: `Reset Trip ${id} Odometer?`,
      description: `This will zero out Trip ${id} and start counting distance from now.`,
      confirmLabel: `Reset Trip ${id}`,
      destructive: true,
      onConfirm: async () => {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
        await fetch("/api/trips", {
          method: "POST",
          headers,
          body: JSON.stringify({ id, action: "reset" }),
        });
        if (selectedDate) fetchAnalytics(selectedDate);
      },
    });
  };

  const handleRenameTrip = (id: "A" | "B", currentLabel: string) => {
    setActionModal({
      mode: "prompt",
      title: `Rename Trip ${id}`,
      description: "Give this odometer a custom label.",
      initialValue: currentLabel,
      placeholder: "e.g. Weekend Trip, Fuel Tank...",
      presets: ["Weekend Trip", "Fuel Tank", "Commute"],
      confirmLabel: "Rename",
      onConfirm: async (label) => {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
        await fetch("/api/trips", {
          method: "POST",
          headers,
          body: JSON.stringify({ id, action: "rename", label }),
        });
        if (selectedDate) fetchAnalytics(selectedDate);
      },
    });
  };

  const handleSaveCurrentPlace = async (name: string, category: string) => {
    let coords = livePosition;
    if (!coords) {
      coords = await new Promise<{ lat: number; lng: number }>((resolve, reject) => {
        if (!("geolocation" in navigator)) {
          reject(new Error("Geolocation is not supported in this browser."));
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          (err) => reject(new Error(err.message)),
          { enableHighAccuracy: true, timeout: 10000 }
        );
      });
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch("/api/places", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name,
        category,
        lat: coords.lat,
        lng: coords.lng,
        radius_m: 120,
      }),
    });
    if (!res.ok) throw new Error("Failed to save place");
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleDeletePlace = async (id: number) => {
    const headers: HeadersInit = accessToken
      ? { Authorization: `Bearer ${accessToken}` }
      : {};
    await fetch(`/api/places?id=${id}`, { method: "DELETE", headers });
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleSaveFuelSettings = async (next: Partial<FuelSettings>) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch("/api/fuel", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "save_settings", ...next }),
    });
    if (res.ok && selectedDate) fetchAnalytics(selectedDate);
  };

  const handleRefreshFuelPrice = async () => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch("/api/fuel", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "refresh_live_price" }),
    });
    if (res.ok && selectedDate) fetchAnalytics(selectedDate);
  };

  const handleAddFuelLog = async (payload: {
    fuelType: "petrol" | "diesel";
    amount: number;
    liters: number;
    pricePerLiter: number;
    isFullTank: boolean;
    resetTripB: boolean;
    note: string;
  }) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    await fetch("/api/fuel", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "add_log", ...payload }),
    });
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleDeleteFuelLog = async (id: number) => {
    const headers: HeadersInit = accessToken
      ? { Authorization: `Bearer ${accessToken}` }
      : {};
    await fetch(`/api/fuel?id=${id}`, { method: "DELETE", headers });
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleTogglePassenger = async (
    journeyId: string,
    isPassenger: boolean
  ) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    await fetch("/api/fuel", {
      method: "POST",
      headers,
      body: JSON.stringify({
        action: "toggle_passenger",
        journeyId,
        isPassenger,
      }),
    });
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleAddMember = async (name: string) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch("/api/members", {
      method: "POST",
      headers,
      body: JSON.stringify({ name }),
    });
    if (!res.ok) throw new Error("Failed to add member");
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleDeleteMember = async (id: string) => {
    const headers: HeadersInit = accessToken
      ? { Authorization: `Bearer ${accessToken}` }
      : {};
    await fetch(`/api/members?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers,
    });
    if (selectedMemberId === id) {
      setSelectedMemberId(null);
      setSelectedMemberDaily(null);
    }
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleToggleMemberHistory = async (
    id: string,
    shareHistory: boolean
  ) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    await fetch("/api/members", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ id, shareHistory }),
    });
    if (selectedMemberId === id && !shareHistory) {
      setSelectedMemberDaily(null);
    }
    if (selectedDate) fetchAnalytics(selectedDate);
  };

  const handleInspectMember = useCallback(
    async (loc: MemberLiveLocation) => {
      setSelectedMemberId(loc.id);
      setFocusTarget({ lat: loc.lat, lng: loc.lng, ts: Date.now() });
      if (!loc.shareHistory) {
        setSelectedMemberDaily(null);
        return;
      }
      try {
        const tzOffset = new Date().getTimezoneOffset();
        const headers: HeadersInit = accessToken
          ? { Authorization: `Bearer ${accessToken}` }
          : {};
        const d = selectedDate || getTodayLocalDate();
        const res = await fetch(
          `/api/members?memberId=${encodeURIComponent(loc.id)}&date=${encodeURIComponent(d)}&tzOffset=${tzOffset}`,
          { headers }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            memberDaily?: DailyAnalytics | null;
          };
          setSelectedMemberDaily(json.memberDaily ?? null);
        }
      } catch {
        setSelectedMemberDaily(null);
      }
    },
    [accessToken, selectedDate]
  );

  const selectedMemberLoc = useMemo(
    () => memberLocations.find((m) => m.id === selectedMemberId) ?? null,
    [memberLocations, selectedMemberId]
  );

  const handleGoogleSignIn = async () => {
    const sb = getSupabaseBrowserClient();
    if (!sb) return;
    setAuthError(null);
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) setAuthError(error.message);
  };

  const handleSignOut = async () => {
    const sb = getSupabaseBrowserClient();
    if (sb) await sb.auth.signOut();
  };

  if (authState === "locked") {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-[#07080a] p-4 text-zinc-100">
        <div className="w-full max-w-[360px] rounded-2xl border border-white/[0.08] bg-zinc-950/90 p-7 shadow-[0_24px_64px_rgba(0,0,0,0.7)]">
          <div className="flex items-center gap-2.5">
            <Compass className="h-5 w-5 text-emerald-400" />
            <span className="text-base font-semibold tracking-tight text-white">
              LocoMap
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Sign in to view your travel routes, daily distance, and explored
            zones.
          </p>

          {supabaseEnabled && (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-xl bg-white py-2.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              Continue with Google
            </button>
          )}

          {secretRequired && (
            <form
              onSubmit={handleUnlock}
              className="mt-4 border-t border-white/[0.08] pt-4"
            >
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Secret token"
                className="w-full rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                className="mt-2.5 w-full rounded-xl bg-emerald-500 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 transition"
              >
                Unlock
              </button>
            </form>
          )}

          {authError && (
            <p className="mt-3 text-xs text-rose-400">{authError}</p>
          )}
        </div>
      </div>
    );
  }

  const handleManualRefresh = async () => {
    if (!selectedDate || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await fetchAnalytics(selectedDate);
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#07080a]">
      {/* Full-Bleed Map Canvas */}
      <main className="h-full w-full">
        <TravelMap
          segments={mergedDaily?.segments ?? []}
          offlinePoints={offlinePointsForDay}
          fogHexes={data?.fogHexes ?? []}
          showFog={showFog}
          livePosition={livePosition}
          memberLocations={memberLocations}
          memberRouteSegments={selectedMemberDaily?.segments ?? []}
          memberRouteColor={selectedMemberLoc?.color ?? "#38bdf8"}
          focusTarget={focusTarget}
          selectedSegmentId={selectedSegmentId}
          onSelectStay={handleNameStay}
          onSelectMember={handleInspectMember}
        />

        {/* Quick Friends & Family Locator Strip */}
        {memberLocations.length > 0 && (
          <div className="pointer-events-auto absolute left-3 top-14 z-20 flex max-w-[calc(100vw-24px)] items-center gap-1.5 overflow-x-auto rounded-full border border-white/[0.08] bg-zinc-950/80 p-1 shadow-xl backdrop-blur-2xl lg:left-[380px] lg:top-4">
            {memberLocations.map((loc) => {
              const isSelected = loc.id === selectedMemberId;
              const ageMin = Math.max(
                0,
                Math.round((Date.now() - loc.timestamp) / 60_000)
              );
              const isLive = ageMin <= 15;
              const isStale = ageMin >= 120;
              const ageLabel =
                ageMin < 60
                  ? `${ageMin}m`
                  : ageMin < 1440
                    ? `${Math.floor(ageMin / 60)}h`
                    : `${Math.floor(ageMin / 1440)}d`;
              return (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() =>
                    isSelected
                      ? (setSelectedMemberId(null), setSelectedMemberDaily(null))
                      : handleInspectMember(loc)
                  }
                  className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    isSelected
                      ? "bg-white/15 text-white"
                      : "text-zinc-200 hover:bg-white/10"
                  }`}
                  title={`Inspect ${loc.name}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isLive ? "animate-pulse" : isStale ? "opacity-50" : ""
                    }`}
                    style={{ backgroundColor: loc.color }}
                  />
                  <span>{loc.name}</span>
                  {isLive ? (
                    <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-medium text-emerald-400">
                      Live
                    </span>
                  ) : isStale ? (
                    <span className="text-[10px] text-zinc-500">
                      {ageLabel} ago
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}

        {/* Friend Status & Daily Route Card */}
        {selectedMemberLoc && (
          <div className="pointer-events-auto absolute bottom-16 left-3 right-3 z-20 rounded-2xl border border-white/[0.1] bg-zinc-950/90 p-3.5 text-zinc-100 shadow-2xl backdrop-blur-2xl sm:left-auto sm:right-4 sm:w-80 lg:bottom-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: selectedMemberLoc.color }}
                />
                <div>
                  <div className="text-xs font-semibold text-white">
                    {selectedMemberLoc.name}
                    {selectedMemberLoc.battery != null && (
                      <span className="ml-1.5 font-mono text-[10px] text-zinc-400">
                        {selectedMemberLoc.battery}%
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {selectedMemberLoc.speedKmh > 2
                      ? `Moving · ${selectedMemberLoc.speedKmh} km/h`
                      : selectedMemberLoc.arrivedAt
                        ? `Arrived at ${selectedMemberLoc.placeName || "spot"} at ${new Date(
                            selectedMemberLoc.arrivedAt
                          ).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                            hour12: true,
                          })}`
                        : selectedMemberLoc.placeName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedMemberId(null);
                  setSelectedMemberDaily(null);
                  setShowMemberInSidebar(false);
                }}
                className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {selectedMemberLoc.shareHistory ? (
              selectedMemberDaily ? (
                <div className="mt-2.5 border-t border-white/[0.07] pt-2.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-300 tabular-nums">
                    <span>Today: {selectedMemberDaily.totalKm} km</span>
                    <span className="text-zinc-500">
                      {selectedMemberDaily.placesCount} stops ·{" "}
                      {selectedMemberDaily.movingMinutes}m moving
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMemberInSidebar(true);
                      setMobileTab("analytics");
                    }}
                    className="mt-2.5 w-full rounded-xl border border-white/10 bg-white/[0.06] py-1.5 text-[11px] font-medium text-white hover:bg-white/12 transition"
                  >
                    View Full Timeline
                  </button>
                  {selectedMemberDaily.segments.length > 0 && (
                    <div className="mt-2 max-h-24 space-y-1 overflow-y-auto text-[10px] text-zinc-400">
                      {selectedMemberDaily.segments
                        .filter((s) => s.type === "stay")
                        .map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between"
                          >
                            <span className="truncate text-zinc-300">
                              {s.placeName || "Stop"}
                            </span>
                            <span className="shrink-0 font-mono text-zinc-500">
                              {new Date(s.startTime).toLocaleTimeString([], {
                                hour: "numeric",
                                minute: "2-digit",
                                hour12: true,
                              })}{" "}
                              ({s.durationMinutes}m)
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-2 text-[11px] text-zinc-500">
                  Loading today&apos;s route...
                </div>
              )
            ) : (
              <div className="mt-2 border-t border-white/[0.07] pt-2 text-[11px] text-zinc-500">
                Live location only (daily route hidden).
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Glass Inspector (Left on Desktop, Fullscreen Sheet on Mobile Analytics Tab) */}
      <div
        className={`${
          mobileTab === "analytics"
            ? "fixed inset-0 bottom-14 z-30 flex"
            : "hidden"
        } lg:absolute lg:inset-auto lg:left-4 lg:top-4 lg:bottom-4 lg:z-20 lg:flex lg:w-[356px]`}
      >
        <AnalyticsSidebar
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          daily={
            showMemberInSidebar && selectedMemberDaily
              ? selectedMemberDaily
              : mergedDaily
          }
          recentDays={data?.recentDays ?? []}
          allTime={data?.allTime ?? null}
          periods={data?.periods ?? null}
          topPlaces={data?.topPlaces ?? []}
          placeVisits={data?.placeVisits ?? []}
          monthDays={data?.monthDays ?? []}
          lastPingAt={data?.lastPingAt ?? null}
          isRefreshing={isRefreshing}
          onRefresh={handleManualRefresh}
          monthlyWeeks={data?.monthlyWeeks ?? []}
          trips={data?.trips ?? []}
          fuelData={showMemberInSidebar ? null : fuelData}
          selectedSegmentId={selectedSegmentId}
          viewingMember={
            showMemberInSidebar && selectedMemberLoc
              ? {
                  name: selectedMemberLoc.name,
                  color: selectedMemberLoc.color,
                }
              : null
          }
          onExitMemberView={() => setShowMemberInSidebar(false)}
          onSelectSegment={(seg) => {
            setSelectedSegmentId((prev) => (prev === seg.id ? null : seg.id));
            setMobileTab("map");
          }}
          onOpenFuelLog={() => setIsFuelModalOpen(true)}
          onOpenPingHistory={() => setIsPingHistoryOpen(true)}
          onDeleteFuelLog={handleDeleteFuelLog}
          onTogglePassenger={handleTogglePassenger}
          onResetTrip={handleResetTrip}
          onRenameTrip={handleRenameTrip}
          onNameStay={handleNameStay}
        />
      </div>

      {/* Floating Top-Right Pill & Bottom-Center Scrubber */}
      <LiveTrackerBar
        isTracking={isTracking}
        isOnline={isOnline}
        offlineCount={offlineQueue.length}
        lowFuelKmLeft={
          fuelData?.settings.enabled
            ? fuelData.summary.estimatedRangeLeftKm
            : null
        }
        showFog={showFog}
        onToggleFog={() => setShowFog((v) => !v)}
        onOpenSettings={() => setIsImportOpen(true)}
        userEmail={userEmail}
        onSignOut={supabaseEnabled ? handleSignOut : undefined}
      />

      {/* Live Round Speedometer (auto-shows when moving > 2 km/h) */}
      {showSpeedometer && <SpeedometerGauge speedKmh={liveSpeedKmh} />}

      {/* Mobile Bottom Tab Switcher */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex h-14 border-t border-white/[0.08] bg-zinc-950/90 backdrop-blur-xl lg:hidden">
        <button
          onClick={() => setMobileTab("map")}
          className={`flex flex-1 items-center justify-center gap-2 text-xs font-medium ${
            mobileTab === "map" ? "text-emerald-400" : "text-zinc-400"
          }`}
        >
          <MapIcon className="h-4 w-4" />
          Map
        </button>
        <button
          onClick={() => setMobileTab("analytics")}
          className={`flex flex-1 items-center justify-center gap-2 text-xs font-medium tabular-nums ${
            mobileTab === "analytics" ? "text-emerald-400" : "text-zinc-400"
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          {isRefreshing ? (
            <span className="flex items-center gap-1.5 text-emerald-400">
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400" />
              Updating...
            </span>
          ) : (
            <span>Analytics ({mergedDaily?.totalKm ?? 0} km)</span>
          )}
        </button>
      </nav>

      <ImportSyncModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onDataChanged={() => fetchAnalytics(selectedDate)}
        accessToken={accessToken}
        isTracking={isTracking}
        onToggleTracking={handleToggleTracking}
        showSpeedometer={showSpeedometer}
        onToggleSpeedometer={handleToggleSpeedometer}
        pointsLoggedSession={pointsLoggedSession}
        offlineCount={offlineQueue.length}
        onSyncOffline={flushOfflineQueue}
        places={data?.places ?? []}
        onSaveCurrentPlace={handleSaveCurrentPlace}
        onDeletePlace={handleDeletePlace}
        fuelSettings={
          fuelData?.settings ?? {
            enabled: true,
            fuelType: "petrol",
            petrolPrice: 104.5,
            dieselPrice: 92.0,
            mileageKmPerL: 45,
            tankSizeL: 5.5,
          }
        }
        onSaveFuelSettings={handleSaveFuelSettings}
        onRefreshFuelPrice={handleRefreshFuelPrice}
        members={members}
        onAddMember={handleAddMember}
        onToggleMemberHistory={handleToggleMemberHistory}
        onDeleteMember={handleDeleteMember}
      />

      <FuelLogModal
        isOpen={isFuelModalOpen}
        onClose={() => setIsFuelModalOpen(false)}
        fuelType={fuelData?.settings.fuelType ?? "petrol"}
        pricePerLiter={
          fuelData?.settings.fuelType === "diesel"
            ? fuelData.settings.dieselPrice
            : (fuelData?.settings.petrolPrice ?? 104.5)
        }
        onSubmit={handleAddFuelLog}
      />

      <PingHistoryModal
        isOpen={isPingHistoryOpen}
        onClose={() => setIsPingHistoryOpen(false)}
        date={selectedDate}
        accessToken={accessToken}
        memberId={
          showMemberInSidebar && selectedMemberLoc
            ? selectedMemberLoc.id
            : "me"
        }
        memberName={
          showMemberInSidebar && selectedMemberLoc
            ? selectedMemberLoc.name
            : undefined
        }
        onFocusPoint={(lat, lng) => {
          setFocusTarget({ lat, lng, ts: Date.now() });
          setMobileTab("map");
        }}
      />

      <ActionModal
        config={actionModal}
        onClose={() => setActionModal(null)}
      />
    </div>
  );
}
