"use client";

import React, { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type {
  HexFeature,
  JourneySegment,
  StaySegment,
  TimelineSegment,
  TransportMode,
} from "@/lib/geo";

export interface MemberLiveLocation {
  id: string;
  name: string;
  color: string;
  shareHistory?: boolean;
  lat: number;
  lng: number;
  speedKmh: number;
  battery: number | null;
  timestamp: number;
  arrivedAt?: number;
  isSavedPlace?: boolean;
  placeName: string | null;
}

interface TravelMapProps {
  segments: TimelineSegment[];
  offlinePoints?: { lat: number; lng: number; timestamp: number }[];
  fogHexes: HexFeature[];
  showFog: boolean;
  livePosition: { lat: number; lng: number; accuracy?: number } | null;
  memberLocations?: MemberLiveLocation[];
  memberRouteSegments?: TimelineSegment[];
  memberRouteColor?: string;
  focusTarget?: { lat: number; lng: number; ts: number } | null;
  selectedSegmentId?: string | null;
  onSelectStay?: (stay: StaySegment) => void;
  onSelectMember?: (loc: MemberLiveLocation) => void;
}

const MODE_COLORS: Record<TransportMode, string> = {
  stationary: "#64748b",
  walking: "#10b981",
  cycling: "#f59e0b",
  driving: "#f59e0b",
  transit: "#f59e0b",
};

export default function TravelMap({
  segments,
  offlinePoints = [],
  fogHexes,
  showFog,
  livePosition,
  memberLocations = [],
  memberRouteSegments = [],
  memberRouteColor = "#38bdf8",
  focusTarget,
  selectedSegmentId,
  onSelectStay,
  onSelectMember,
}: TravelMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const stayMarkersRef = useRef<maplibregl.Marker[]>([]);
  const memberMarkersRef = useRef<maplibregl.Marker[]>([]);
  const liveMarkerRef = useRef<maplibregl.Marker | null>(null);
  const isMapLoadedRef = useRef(false);
  const lastFittedKeyRef = useRef<string>("");

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    maplibregl.setWorkerUrl("/maplibre-gl-worker.js");

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://tiles.openfreemap.org/styles/dark",
      center: [77.5946, 12.9716],
      zoom: 12.5,
      pitch: 45,
      bearing: -10,
      attributionControl: false,
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true }),
      "bottom-right"
    );

    map.on("load", () => {
      isMapLoadedRef.current = true;

      map.addSource("fog-hexes", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "fog-hexes-fill",
        type: "fill",
        source: "fog-hexes",
        paint: {
          "fill-color": "#10b981",
          "fill-opacity": [
            "interpolate",
            ["linear"],
            ["get", "visitCount"],
            1,
            0.14,
            10,
            0.28,
            50,
            0.42,
          ],
        },
      });

      map.addLayer({
        id: "fog-hexes-line",
        type: "line",
        source: "fog-hexes",
        paint: {
          "line-color": "#34d399",
          "line-width": 1,
          "line-opacity": 0.35,
        },
      });

      map.addSource("journeys", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "journeys-glow",
        type: "line",
        source: "journeys",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 8,
          "line-opacity": 0.22,
        },
      });

      map.addLayer({
        id: "journeys-line",
        type: "line",
        source: "journeys",
        filter: ["!=", ["get", "mode"], "walking"],
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 3.5,
          "line-opacity": 0.95,
        },
      });

      map.addLayer({
        id: "journeys-foot-line",
        type: "line",
        source: "journeys",
        filter: ["==", ["get", "mode"], "walking"],
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#10b981",
          "line-width": 3.5,
          "line-dasharray": [0.4, 1.8],
          "line-opacity": 0.95,
        },
      });

      map.addSource("selected-journey", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "selected-journey-halo",
        type: "line",
        source: "selected-journey",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#ffffff",
          "line-width": 9,
          "line-opacity": 0.45,
        },
      });

      map.addSource("member-route", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "member-route-line",
        type: "line",
        source: "member-route",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": 4,
          "line-opacity": 0.9,
        },
      });

      map.addSource("offline-route", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });

      map.addLayer({
        id: "offline-route-glow",
        type: "line",
        source: "offline-route",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#fb7185",
          "line-width": 8,
          "line-opacity": 0.25,
        },
      });

      map.addLayer({
        id: "offline-route-line",
        type: "line",
        source: "offline-route",
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#fb7185",
          "line-width": 3.5,
          "line-dasharray": [2, 1.5],
          "line-opacity": 0.95,
        },
      });
    });

    mapRef.current = map;

    return () => {
      resizeObserver.disconnect();
      for (const m of memberMarkersRef.current) m.remove();
      map.remove();
      mapRef.current = null;
      isMapLoadedRef.current = false;
    };
  }, []);

  // Update Fog of War hex layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoadedRef.current) return;

    const visibility = showFog ? "visible" : "none";
    if (map.getLayer("fog-hexes-fill")) {
      map.setLayoutProperty("fog-hexes-fill", "visibility", visibility);
      map.setLayoutProperty("fog-hexes-line", "visibility", visibility);
    }

    const src = map.getSource("fog-hexes") as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData({
        type: "FeatureCollection",
        features: fogHexes.map((hex) => ({
          type: "Feature",
          properties: {
            h3Index: hex.h3Index,
            visitCount: hex.visitCount,
          },
          geometry: {
            type: "Polygon",
            coordinates: [hex.boundary],
          },
        })),
      });
    }
  }, [fogHexes, showFog]);

  // Update Journeys & Stays & Replay state
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateData = () => {
      const journeys = segments.filter(
        (s): s is JourneySegment => s.type === "journey"
      );
      const stays = segments.filter(
        (s): s is StaySegment => s.type === "stay"
      );

      // Build journey GeoJSON
      const features = journeys
        .map((j) => {
          const pts = j.points;
          if (pts.length < 2) return null;
          return {
            type: "Feature" as const,
            properties: {
              id: j.id,
              mode: j.mode,
              color: j.isPassenger
                ? "#38bdf8"
                : MODE_COLORS[j.mode] || "#f59e0b",
              distanceKm: j.distanceKm,
            },
            geometry: {
              type: "LineString" as const,
              coordinates: pts.map((p) => [p.lng, p.lat]),
            },
          };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);

      const src = map.getSource("journeys") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (src) {
        src.setData({
          type: "FeatureCollection",
          features,
        });
      }

      // Update offline route GeoJSON (distinct rose/coral dashed line)
      const offlineSrc = map.getSource("offline-route") as
        | maplibregl.GeoJSONSource
        | undefined;
      if (offlineSrc) {
        offlineSrc.setData({
          type: "FeatureCollection",
          features:
            offlinePoints.length >= 2
              ? [
                  {
                    type: "Feature",
                    properties: {},
                    geometry: {
                      type: "LineString",
                      coordinates: offlinePoints.map((p) => [p.lng, p.lat]),
                    },
                  },
                ]
              : [],
        });
      }

      // Clear & re-add stay markers
      for (const m of stayMarkersRef.current) m.remove();
      stayMarkersRef.current = [];

      const bounds = new maplibregl.LngLatBounds();
      let hasBounds = false;

      for (const s of stays) {
        bounds.extend([s.lng, s.lat]);
        hasBounds = true;

        const el = document.createElement("button");
        el.type = "button";
        el.className =
          "group flex items-center gap-1.5 rounded-full bg-zinc-950/85 border border-white/15 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-lg backdrop-blur-md hover:border-emerald-400/60 transition";
        el.innerHTML = `<span class="h-1.5 w-1.5 rounded-full bg-emerald-400"></span><span>${
          s.placeName || `${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`
        }</span><span class="font-mono text-[10px] text-zinc-400">${s.durationMinutes}m</span>`;
        el.onclick = () => onSelectStay?.(s);

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([s.lng, s.lat])
          .addTo(map);
        stayMarkersRef.current.push(marker);
      }

      for (const j of journeys) {
        for (const p of j.points) {
          bounds.extend([p.lng, p.lat]);
          hasBounds = true;
        }
      }

      // Fit bounds only on first load of a day's segments (not on every 10s live refresh)
      const fitKey = `${segments[0]?.id ?? "empty"}-${segments.length}`;
      if (hasBounds && lastFittedKeyRef.current !== fitKey) {
        lastFittedKeyRef.current = fitKey;
        map.fitBounds(bounds, { padding: 70, maxZoom: 14.5, duration: 700 });
      }
    };

    if (isMapLoadedRef.current) {
      updateData();
    } else {
      map.once("load", updateData);
    }
  }, [segments, offlinePoints, onSelectStay]);

  // Highlight & fly to selected Timeline segment
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoadedRef.current) return;

    const selSrc = map.getSource("selected-journey") as
      | maplibregl.GeoJSONSource
      | undefined;

    if (!selectedSegmentId) {
      selSrc?.setData({ type: "FeatureCollection", features: [] });
      return;
    }

    const seg = segments.find((s) => s.id === selectedSegmentId);
    if (!seg) {
      selSrc?.setData({ type: "FeatureCollection", features: [] });
      return;
    }

    if (seg.type === "stay") {
      selSrc?.setData({ type: "FeatureCollection", features: [] });
      map.flyTo({ center: [seg.lng, seg.lat], zoom: 16, duration: 750 });
    } else if (seg.points.length >= 2) {
      selSrc?.setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {},
            geometry: {
              type: "LineString",
              coordinates: seg.points.map((p) => [p.lng, p.lat]),
            },
          },
        ],
      });
      const b = new maplibregl.LngLatBounds();
      for (const p of seg.points) b.extend([p.lng, p.lat]);
      map.fitBounds(b, { padding: 90, maxZoom: 16, duration: 750 });
    }
  }, [selectedSegmentId, segments]);

  // Live position marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!livePosition) {
      if (liveMarkerRef.current) {
        liveMarkerRef.current.remove();
        liveMarkerRef.current = null;
      }
      return;
    }

    if (!liveMarkerRef.current) {
      const el = document.createElement("div");
      el.className = "relative flex h-5 w-5 items-center justify-center";
      el.innerHTML = `
        <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75"></span>
        <span class="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-500 shadow"></span>
      `;
      liveMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([livePosition.lng, livePosition.lat])
        .addTo(map);
      if (segments.length === 0) {
        map.flyTo({ center: [livePosition.lng, livePosition.lat], zoom: 14.5 });
      }
    } else {
      liveMarkerRef.current.setLngLat([livePosition.lng, livePosition.lat]);
    }
  }, [livePosition, segments.length]);

  // Live Friends & Family markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of memberMarkersRef.current) m.remove();
    memberMarkersRef.current = [];

    const formatAgo = (ts: number) => {
      const mins = Math.max(0, Math.round((Date.now() - ts) / 60_000));
      if (mins < 1) return "now";
      if (mins < 60) return `${mins}m`;
      const hrs = Math.floor(mins / 60);
      return `${hrs}h`;
    };

    for (const loc of memberLocations) {
      const el = document.createElement("div");
      el.className =
        "flex items-center gap-1.5 rounded-full bg-zinc-950/90 border border-white/20 px-2.5 py-1 text-[11px] font-medium text-white shadow-xl backdrop-blur-md";
      const sub =
        loc.speedKmh > 2
          ? `${loc.speedKmh} km/h`
          : loc.placeName || formatAgo(loc.timestamp);
      const batt = loc.battery != null ? ` · ${loc.battery}%` : "";
      el.innerHTML = `<span class="h-2.5 w-2.5 rounded-full shrink-0" style="background:${loc.color}; box-shadow: 0 0 8px ${loc.color};"></span><span>${loc.name}</span><span class="text-[10px] text-zinc-400">${sub}${batt}</span>`;
      el.onclick = () => {
        map.flyTo({ center: [loc.lng, loc.lat], zoom: 15, duration: 700 });
        onSelectMember?.(loc);
      };

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([loc.lng, loc.lat])
        .addTo(map);
      memberMarkersRef.current.push(marker);
    }
  }, [memberLocations, onSelectMember]);

  // Render selected friend's daily route on the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapLoadedRef.current) return;
    const src = map.getSource("member-route") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!src) return;

    const journeys = memberRouteSegments.filter(
      (s): s is JourneySegment => s.type === "journey"
    );
    const features = journeys
      .filter((j) => j.points.length >= 2)
      .map((j) => ({
        type: "Feature" as const,
        properties: { color: memberRouteColor },
        geometry: {
          type: "LineString" as const,
          coordinates: j.points.map((p) => [p.lng, p.lat]),
        },
      }));

    src.setData({ type: "FeatureCollection", features });
  }, [memberRouteSegments, memberRouteColor]);

  // Fly to focused friend/place
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo({
      center: [focusTarget.lng, focusTarget.lat],
      zoom: 15,
      duration: 750,
    });
  }, [focusTarget]);

  return (
    <div className="relative h-full w-full min-h-[400px]">
      <div ref={containerRef} className="absolute inset-0 h-full w-full" />
      {/* Subtle Mode Legend */}
      <div className="pointer-events-none absolute bottom-4 right-14 hidden sm:flex items-center gap-3 rounded-full border border-white/10 bg-zinc-950/80 px-3 py-1.5 text-[11px] text-zinc-400 backdrop-blur-xl">
        <span className="flex items-center gap-1.5">
          <span className="w-3 border-b-2 border-dotted border-emerald-400" /> Foot
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full bg-amber-400" /> Drive
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded-full bg-sky-400" /> Passenger
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 border-b-2 border-dashed border-rose-400" /> Offline
        </span>
      </div>
    </div>
  );
}
