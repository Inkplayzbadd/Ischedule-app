import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Vibration,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  palette as paletteDark,
  paletteLight,
  radius,
  spacing,
  useTheme,
} from '../theme';
import AccentGlossFill from './AccentGlossFill';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import useKeyboardHeight, {
  MODAL_SCROLL_WEB_STYLE,
} from '../hooks/useKeyboardHeight';
import { readSavedBusStops, writeSavedBusStops } from '../data/localStore';
import { SG_BUS_STOPS_SEED } from '../data/sgBusStopsSeed';
import { animateExpand } from '../utils/motion';
import { previewAlarmSound } from '../utils/alarmSounds';
import * as Notifications from 'expo-notifications';

// sw253/sw255/sw256/sw257: full-screen Singabus-style bus tracker.
// Top ~44%: full-width dark Leaflet map (web iframe via srcDoc,
// OneMap Night tiles with dark-OSM fallback) with nearby-stop pins,
// live GPS bus markers and route polylines. Bottom ~56%: solid
// dark panel (#111215) with Nearby / Favorites / Search tabs, a
// search bar, the selected-stop header (initials badge, LIVE
// pill, heart favorite toggle) and compact service rows.
// Favorites persist under @ischedule/busStops/v1; arrivals come
// from the LTA DataMall proxy (api/bus-arrival) first on web,
// falling back to BusRouter's ArriveLa2 proxy.
const STOPS_DIRECTORY_URL = 'https://data.busrouter.sg/v1/stops.min.json';
const ROUTES_URL = 'https://data.busrouter.sg/v1/routes.min.json';
const arrivalsUrlFor = (code) =>
  `https://arrivelah2.busrouter.sg/?id=${encodeURIComponent(code)}`;
const REFRESH_INTERVAL_MS = 12000;
const NEARBY_RADIUS_M = 1500;

const ACCENT = '#2563EB';
const ACCENT_BRIGHT = '#5E93FF';
const SHEET_BG = '#0A0B0D';
const PANEL_BG = '#111215';
const PANEL_SURFACE = '#1C1C1E';
const TX = '#FFFFFF';
const TX_DIM = '#C6CEDD';
const TX_FAINT = '#8E8E93';
const HAIRLINE = 'rgba(235, 235, 245, 0.10)';

const LOAD_COLORS = {
  SEA: '#30D158',
  SDA: '#FF9F0A',
  LSD: '#FF453A',
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatClock(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(
    date.getSeconds(),
  )}`;
}

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function stopCoords(stop) {
  if (!stop) return null;
  const lat = finiteNumber(stop.lat);
  const lng = finiteNumber(stop.lng);
  return lat != null && lng != null ? { lat, lng } : null;
}

function haversineMeters(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatDistance(meters) {
  if (meters == null || !Number.isFinite(meters)) return '';
  return meters < 1000
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toFixed(1)} km`;
}

// "Ngee Ann Poly" -> "NP" (first + last meaningful word initials)
function initialsForStop(label) {
  const stopwords = new Set([
    'opp',
    'aft',
    'bef',
    'blk',
    'stn',
    'the',
    'and',
    'at',
  ]);
  const words = String(label || '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter(
    (w) => !stopwords.has(w.toLowerCase()),
  );
  const picks = meaningful.length ? meaningful : words;
  if (!picks.length) return '•';
  if (picks.length === 1) return picks[0].slice(0, 2).toUpperCase();
  return (picks[0][0] + picks[picks.length - 1][0]).toUpperCase();
}

// sw274: stops.min.json is [lng, lat, name, road], but validate
// against Singapore bounds and swap reversed entries so no stop
// is filtered out or plotted off-screen (lat/lng ranges disjoint).
function normalizeSingaporeCoords(first, second) {
  const a = finiteNumber(first);
  const b = finiteNumber(second);
  if (a == null || b == null) return { lat: null, lng: null };
  const inSg = (lat, lng) =>
    lat >= 1.15 && lat <= 1.5 && lng >= 103.55 && lng <= 104.1;
  if (inSg(b, a)) return { lat: b, lng: a };
  if (inSg(a, b)) return { lat: a, lng: b };
  return { lat: b, lng: a };
}

// data.busrouter.sg stops format: { code: [lng, lat, name, road] }
function normalizeDirectory(json) {
  if (!json || typeof json !== 'object') return [];
  const list = [];
  for (const [code, entry] of Object.entries(json)) {
    if (!Array.isArray(entry)) continue;
    // sw283: strictly bus-only UI - drop 'Stn' suffixes from
    // directory stop names (codes/coords unchanged).
    const label = String(entry[2] || '')
      .trim()
      .replace(/\s+Stn\.?$/i, '')
      .trim();
    const road = String(entry[3] || '').trim();
    if (!label && !road) continue;
    const coords = normalizeSingaporeCoords(entry[0], entry[1]);
    list.push({
      code: String(code),
      label: label || String(code),
      road,
      lat: coords.lat,
      lng: coords.lng,
    });
  }
  return list;
}

let directoryCache = null;
let directoryPromise = null;

// sw277/sw290: same-origin /api/bus-stops first on web
 // (WKWebView-safe), then busrouter, then Overpass island-wide.
let directoryLastSource = 'network';

async function fetchStopsDirectoryJson() {
  // sw290: same-origin /api/bus-stops first on web (avoids iOS
  // WKWebView cross-origin blocks on mobile), then busrouter,
  // then the island-wide Overpass fallback (local preview).
  const fromApi = async () => {
    const response = await fetch('/api/bus-stops');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    directoryLastSource = 'api';
    return response.json();
  };
  const fromBusrouter = async () => {
    const response = await fetch(STOPS_DIRECTORY_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    directoryLastSource = 'network';
    return response.json();
  };
  const fromOverpassIsland = async () => {
    const query =
      '[out:json][timeout:25];node["highway"="bus_stop"](1.22,103.60,1.47,104.05);out;';
    const url =
      'https://overpass-api.de' +
      '/api/interpreter?data=' +
      encodeURIComponent(query);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
    const json = await response.json();
    const merged = {};
    for (const stop of SG_BUS_STOPS_SEED) {
      merged[stop.code] = [stop.lng, stop.lat, stop.label, stop.road];
    }
    for (const el of Array.isArray(json?.elements) ? json.elements : []) {
      const lat = finiteNumber(el?.lat);
      const lng = finiteNumber(el?.lon);
      if (lat == null || lng == null) continue;
      const tags = el.tags || {};
      const code = String(tags.ref || '').trim() || `ov${el.id}`;
      if (merged[code]) continue;
      const label = String(tags.name || '')
        .trim()
        .replace(/\s+Stn\.?$/i, '')
        .trim();
      const road = String(tags['addr:street'] || '').trim();
      if (!label && !road) continue;
      merged[code] = [lng, lat, label || code, road];
    }
    directoryLastSource = 'overpass';
    return merged;
  };
  const sources =
    Platform.OS === 'web'
      ? [fromApi, fromBusrouter, fromOverpassIsland]
      : [fromBusrouter, fromApi, fromOverpassIsland];
  for (const attempt of sources) {
    try {
      return await attempt();
    } catch (e) {
      // fall through to the next directory source
    }
  }
  // sw279: bundled seed keeps badges rendering when every
  // directory source is unreachable.
  directoryLastSource = 'seed';
  const seeded = {};
  for (const stop of SG_BUS_STOPS_SEED) {
    seeded[stop.code] = [stop.lng, stop.lat, stop.label, stop.road];
  }
  return seeded;
}

async function loadStopsDirectory() {
  if (directoryCache) return directoryCache;
  if (!directoryPromise) {
    directoryPromise = fetchStopsDirectoryJson()
      .then((json) => {
        directoryCache = normalizeDirectory(json);
        return directoryCache;
      })
      .catch((e) => {
        directoryPromise = null;
        throw e;
      });
  }
  return directoryPromise;
}

function getDirectorySource() {
  return directoryLastSource;
}

// sw279: CORS-free Overpass viewport fallback (bus_stop nodes
// inside the visible bounds) for when the directory sources
// failed but the user is panned around Singapore at zoom>=12.5.
async function fetchOverpassBusStops(bounds) {
  const query =
    `[out:json][timeout:25];(nwr["highway"="bus_stop"](${bounds.south},${bounds.west},${bounds.north},${bounds.east}););out center;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Overpass HTTP ${response.status}`);
  const json = await response.json();
  const entries = [];
  for (const el of Array.isArray(json?.elements) ? json.elements : []) {
    const elCenter = el?.center || {};
    const lat = finiteNumber(el?.lat ?? elCenter.lat);
    const lng = finiteNumber(el?.lon ?? elCenter.lon);
    if (lat == null || lng == null) continue;
    const tags = el.tags || {};
    const code = String(tags.ref || '').trim() || `ov${el.id}`;
    entries.push({
      code,
      label: String(tags.name || tags.ref || code).trim() || code,
      road: String(tags['addr:street'] || '').trim(),
      lat,
      lng,
    });
  }
  return entries;
}

// sw291: live stop-name search for when the full directory is
// unavailable (local preview / /api 404): OneMap Elastic Search
// + Overpass name regex, normalized to directory entries.
function extractStopCode(...texts) {
  for (const text of texts) {
    const match = String(text || '').match(/\b(\d{5})\b/);
    if (match) return match[1];
  }
  return null;
}

function normalizeLiveSearchStop(code, label, road, lat, lng) {
  const la = finiteNumber(lat);
  const lo = finiteNumber(lng);
  if (!code || la == null || lo == null) return null;
  return {
    code: String(code),
    label: String(label || code).trim() || String(code),
    road: String(road || '').trim(),
    lat: la,
    lng: lo,
  };
}

async function fetchLiveStopSearch(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (q.length < 2) return [];
  const found = [];
  const seen = new Set();
  const consider = (entry) => {
    if (!entry || seen.has(entry.code)) return;
    seen.add(entry.code);
    found.push(entry);
  };
  // OneMap Elastic Search (free, CORS-enabled).
  try {
    const oneMapUrl =
      'https://www.onemap.gov.sg/api/common/elastic/search?searchVal=' +
      encodeURIComponent(q) +
      '&returnGeom=Y&getAddrDetails=Y&pageNum=1';
    const response = await fetch(oneMapUrl);
    if (response.ok) {
      const json = await response.json();
      for (const item of Array.isArray(json?.results) ? json.results : []) {
        const code = extractStopCode(item?.SEARCHVAL, item?.ADDRESS);
        if (!code) continue;
        const label = String(item?.SEARCHVAL || '')
          .replace(/\s*\d{5}\s*$/, '')
          .trim();
        consider(
          normalizeLiveSearchStop(
            code,
            label || code,
            item?.ADDRESS,
            item?.LATITUDE,
            item?.LONGITUDE,
          ),
        );
      }
    }
  } catch (e) {}
  // Overpass name match across Singapore.
  try {
    const safeRegex = q
      .replace(/\\/g, '\\\\')
      .replace(/[.*+?^${}()|[\]]/g, '\\$&')
      .replace(/"/g, '');
    const query = `[out:json][timeout:10];node["highway"="bus_stop"]["name"~"${safeRegex}",i](1.22,103.60,1.47,104.05);out 30;`;
    const url =
      'https://overpass-api.de/api/interpreter?data=' +
      encodeURIComponent(query);
    const response = await fetch(url);
    if (response.ok) {
      const json = await response.json();
      for (const el of Array.isArray(json?.elements) ? json.elements : []) {
        const tags = el?.tags || {};
        const code =
          extractStopCode(tags.ref) ||
          extractStopCode(tags.name, tags['addr:street']);
        if (!code) continue;
        consider(
          normalizeLiveSearchStop(
            code,
            tags.name || code,
            tags['addr:street'],
            el?.lat,
            el?.lon,
          ),
        );
      }
    }
  } catch (e) {}
  return found;
}

// routes.min.json: { serviceNo: [encodedPolyline per direction] }
let routesCache = null;
let routesPromise = null;

function decodePolyline(encoded) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const len = String(encoded || '').length;
  while (index < len) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      byte = String(encoded).charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < len);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      byte = String(encoded).charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < len);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

async function loadRouteLines(serviceNo) {
  if (!serviceNo) return [];
  if (!routesCache) {
    if (!routesPromise) {
      routesPromise = fetch(ROUTES_URL)
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        })
        .then((json) => {
          routesCache = json && typeof json === 'object' ? json : {};
          return routesCache;
        })
        .catch((e) => {
          routesPromise = null;
          throw e;
        });
    }
    await routesPromise;
  }
  const lines = routesCache?.[serviceNo];
  if (!Array.isArray(lines)) return [];
  return lines
    .map((encoded) => decodePolyline(encoded))
    .filter((line) => line.length > 1);
}

function rankDirectoryResults(list, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = [];
  for (const stop of list) {
    const name = stop.label.toLowerCase();
    const road = stop.road.toLowerCase();
    let score = -1;
    if (stop.code === q) score = 0;
    else if (stop.code.startsWith(q)) score = 1;
    else if (name.startsWith(q)) score = 2;
    else if (name.includes(q)) score = 3;
    else if (road.includes(q)) score = 4;
    if (score >= 0) scored.push({ stop, score });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.stop.label.localeCompare(b.stop.label) ||
      a.stop.code.localeCompare(b.stop.code),
  );
  return scored.slice(0, 30).map((entry) => entry.stop);
}

function sortServices(services) {
  const keyOf = (no) => {
    const match = String(no || '').match(/^(\d+)(.*)$/);
    return match
      ? [parseInt(match[1], 10), match[2]]
      : [Number.MAX_SAFE_INTEGER, String(no || '')];
  };
  return services.slice().sort((a, b) => {
    const [numA, sufA] = keyOf(a?.no);
    const [numB, sufB] = keyOf(b?.no);
    return numA - numB || sufA.localeCompare(sufB);
  });
}

// sw256/sw259: countdown strictly from the ISO arrival timestamp
// (never the proxy's static duration_ms), rounded like Singabus
// via Math.round(diff / 60000) so 4m50s away reads "5". "Arr"
// while arrival is within [-45000ms, 45000ms]; older/missing "-".
const ARR_DUE_EARLY_MS = -45000;
const ARR_DUE_LATE_MS = 45000;

function arrivalInfo(bus, nowMs) {
  const dash = { label: '—', mins: null, arrivalMs: null };
  if (!bus || typeof bus !== 'object') return dash;
  const rawTime = bus.time || bus.estimatedArrival || bus.EstimatedArrival;
  const arrivalMs = rawTime ? Date.parse(rawTime) : NaN;
  if (!Number.isFinite(arrivalMs)) return dash;
  const diff = arrivalMs - nowMs;
  if (diff < ARR_DUE_EARLY_MS) return dash;
  if (diff <= ARR_DUE_LATE_MS) return { label: 'Arr', mins: 0, arrivalMs };
  const mins = Math.round(diff / 60000);
  return { label: `${mins} min`, mins, arrivalMs };
}

// monitored === 0 = static schedule estimate (no live GPS yet).
function isScheduledBus(bus) {
  return Number(bus?.monitored) === 0;
}

function arrivalLabel(bus, nowMs) {
  const { label } = arrivalInfo(bus, nowMs);
  if (label === '—') return label;
  return isScheduledBus(bus) ? `~${label}` : label;
}

// Compact Singabus row text: Arr / 7 / 18 / ~8 / -
function arrivalCompactLabel(bus, nowMs) {
  const { label } = arrivalInfo(bus, nowMs);
  if (label === '—') return '-';
  const text = label.replace(/\s*min$/, '');
  return isScheduledBus(bus) ? `~${text}` : text;
}

function deckLabelFor(bus) {
  const type = String(bus?.type || '').toUpperCase();
  if (type === 'DD') return 'Double';
  if (type === 'SD') return 'Single';
  if (type === 'BD') return 'Bendy';
  return '';
}

function loadColorFor(bus) {
  const load = String(bus?.load || '').toUpperCase();
  return LOAD_COLORS[load] || null;
}

function busGpsCoords(bus) {
  if (!bus || typeof bus !== 'object') return null;
  const lat = finiteNumber(bus.lat ?? bus.latitude);
  const lng = finiteNumber(bus.lng ?? bus.longitude);
  if (lat == null || lng == null) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

// sw287: "Ring when nearby" predicate - the approaching (next)
// bus is <=75s out by ETA (Arr) or <=250m GPS from the stop.
function busIsArriving(bus, stopCoords) {
  if (!bus) return false;
  const durationMs = finiteNumber(bus.duration_ms);
  if (durationMs != null && durationMs <= 75000) return true;
  const coords = busGpsCoords(bus);
  if (coords && stopCoords) {
    return haversineMeters(coords, stopCoords) <= 250;
  }
  return false;
}

// Leaflet map document (web only, rendered via iframe srcDoc).
// Parent -> iframe: { type: 'bus-map-state', center, stops, buses, routeLines, userLocation }
// Iframe -> parent: { type: 'bus-map-ready' } / { type: 'bus-stop-pick', code }
const MAP_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { height: 100%; margin: 0; background: #101114; overflow: hidden; }
  .leaflet-container { background: #101114; }
  .leaflet-control-attribution { display: none !important; }
  .leaflet-popup-content { font-family: -apple-system, system-ui, sans-serif; }
  .osm-dark-tiles { filter: invert(100%) hue-rotate(180deg) brightness(92%) contrast(92%); }
  .dark-sg-tiles { filter: invert(90%) hue-rotate(180deg) saturate(1.45) brightness(0.88) contrast(1.12); }
  .stop-badge-wrap { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; position: relative; z-index: 650; }
  .stop-badge {
    width: 28px; height: 28px; border-radius: 50%;
    background: #1E3A8A; border: 2px solid #FFFFFF;
    box-shadow: 0 2px 6px rgba(0,0,0,0.55);
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; position: relative; flex: none; z-index: 650;
  }
  .stop-badge.fav { background: linear-gradient(135deg, #FFD60A 0%, #D97706 100%); }
  .stop-badge.selected { width: 34px; height: 34px; background: #2563EB; }
  .stop-badge.selected::after {
    content: ''; position: absolute; inset: -8px; border-radius: 50%;
    border: 2px solid rgba(37, 99, 235, 0.85);
    animation: stopPulse 1.6s ease-out infinite;
  }
  /* sw292: Singabus zoom-out grey-out + numbered clusters. */
  .stop-badge.greyed {
    background: #2C2F36;
    border-color: rgba(255,255,255,0.28);
    opacity: 0.52;
  }
  .stop-cluster {
    width: 28px; height: 28px; border-radius: 50%;
    background: #1E3A8A; border: 1px solid rgba(255,255,255,0.28);
    color: #FFFFFF; font: 800 12px/28px -apple-system, system-ui, sans-serif;
    text-align: center; box-sizing: border-box;
    box-shadow: 0 2px 6px rgba(0,0,0,0.55); cursor: pointer;
  }
  .stop-cluster.greyed { background: #2C2F36; opacity: 0.52; }
  @keyframes stopPulse {
    0% { transform: scale(0.55); opacity: 0.9; }
    70% { transform: scale(1.25); opacity: 0; }
    100% { transform: scale(1.25); opacity: 0; }
  }
  .bus-pill {
    background: #2563EB; color: #FFFFFF;
    border: 1.5px solid #FFFFFF; border-radius: 999px;
    padding: 3px 9px; font: 700 11px/1.2 -apple-system, system-ui, sans-serif;
    white-space: nowrap; text-align: center;
    box-shadow: 0 0 12px rgba(37,99,235,0.85), 0 2px 6px rgba(0,0,0,0.5);
    cursor: pointer; position: relative; z-index: 650;
  }
  .user-dot {
    width: 16px; height: 16px; border-radius: 50%;
    background: #30D158; border: 3px solid #FFFFFF;
    box-shadow: 0 1px 6px rgba(0,0,0,0.6);
  }
  .tracked-bus {
    width: 40px; height: 40px; border-radius: 50%;
    background: #111827; border: 2px solid #FFFFFF; color: #FFFFFF;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2px 10px rgba(0,0,0,0.6); position: relative; z-index: 900;
  }
  .tracked-bus svg { width: 26px; height: 26px; }
  .tracked-bus.near-stop {
    border-color: #FF3B30;
    box-shadow: 0 0 0 3px rgba(255,59,48,0.55), 0 0 18px 6px rgba(255,59,48,0.75);
  }
  .tracked-bus.near-stop::after {
    content: ''; position: absolute; inset: -10px; border-radius: 50%;
    border: 2px solid rgba(255,59,48,0.9);
    animation: trackedPulse 1.2s ease-out infinite;
  }
  @keyframes trackedPulse {
    0% { transform: scale(0.6); opacity: 1; }
    100% { transform: scale(1.25); opacity: 0; }
  }
  .zoom-controls {
    position: absolute; right: 12px; bottom: 62px; z-index: 800;
    display: flex; flex-direction: column; gap: 4px;
  }
  .zoom-controls button {
    width: 40px; height: 40px; border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: rgba(16, 17, 20, 0.88); color: #FFFFFF;
    font-size: 22px; line-height: 1; cursor: pointer;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
    display: flex; align-items: center; justify-content: center;
  }
  .zoom-controls button:active { background: rgba(37, 99, 235, 0.88); }
</style>
</head>
<body>
<div id="map"></div>
<div class="zoom-controls">
  <button type="button" id="zoom-in" aria-label="Zoom in">+</button>
  <button type="button" id="zoom-out" aria-label="Zoom out">&#8722;</button>
</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var ONEMAP_NIGHT_URL = 'https://www.onemap.gov.sg/maps/tiles/Night/{z}/{x}/{y}.png';
  var ONEMAP_ORIGINAL_URL = 'https://www.onemap.gov.sg/maps/tiles/Original/{z}/{x}/{y}.png';
  var OSM_DARK_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  var latestState = null;
  var backend = 'leaflet';
  var leafletMap = null;
  var leafletLayers = null;
  var frozenStops = null; // sw292: last zoom>=15.5 Leaflet stops frame
  var domFrozenStops = null; // sw292: DOM-tier equivalent
  var leafletCenterKey = '';
  var leafletFitKey = '';
  var trackedMarker = null;
  var trackedAnimId = null;
  var trackedPos = null;
  var domListenersRegistered = false;
  var DOM_ZOOM = 16;
  var domZoom = DOM_ZOOM;
  var domCenter = null;
  var domCenterKey = '';
  var domDragMoved = false;
  var domFitKey = '';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var BUS_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M5 10h14"/><path d="M7.5 17v2.5M16.5 17v2.5"/><path d="M7 14.5h.01M17 14.5h.01"/></svg>';

  var BUS_LIVE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="13" rx="2.5"/><path d="M4 10h16"/><path d="M8 3v7M16 3v7"/><circle cx="7.5" cy="13.5" r="1" fill="currentColor"/><circle cx="16.5" cy="13.5" r="1" fill="currentColor"/><path d="M6 16v2.5M18 16v2.5"/><circle cx="7" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/><path d="M9.5 19.5h5"/></svg>';

  function pinClass(stop) {
    var cls = 'stop-badge';
    if (stop.favorite) cls += ' fav';
    if (stop.selected) cls += ' selected';
    return cls;
  }

  function stopPopupHtml(stop) {
    return '<b>' + esc(stop.label) + '</b><br>' + esc(stop.road) + ' &middot; Stop ' + esc(stop.code);
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type !== 'bus-map-state') return;
    latestState = data;
    if (backend === 'dom') {
      renderDomState(data);
    } else {
      renderLeafletState(data);
    }
  });

  // sw271: if a bus-map-state arrived before Leaflet finished
  // executing, replay the last state once on window load.
  window.addEventListener('load', function () {
    if (!latestState) return;
    if (backend === 'dom') {
      renderDomState(latestState);
    } else {
      renderLeafletState(latestState);
    }
  });

  function initLeafletMap() {
    if (backend !== 'leaflet' || leafletMap) return;
    var container = document.getElementById('map');
    if (container) container.innerHTML = '';
    leafletMap = L.map('map', { zoomControl: false, scrollWheelZoom: true, dragging: true, touchZoom: true, doubleClickZoom: true, attributionControl: false, minZoom: 11, maxZoom: 20, zoomSnap: 0.5 }).setView([1.3521, 103.8198], 16);
    // sw290: dedicated top pane so stop badges always render
    // above tiles/polylines (default marker pane sits at 600).
    leafletMap.createPane('busStopPane');
    leafletMap.getPane('busStopPane').style.zIndex = 1000;
    // sw280-sw282: full-color OneMap Original + tuned dark
    // filter (navy water, emerald parks, white labels).
    // detectRetina off with maxNativeZoom caps so Leaflet never
    // requests non-existent z20 Retina tiles (404 -> blank
    // map); it scales crisp native tiles past native zoom.
    var fallbackShown = false;
    var primaryTiles = L.tileLayer(ONEMAP_ORIGINAL_URL, { attribution: '', minZoom: 11, maxNativeZoom: 19, maxZoom: 20, detectRetina: false, className: 'dark-sg-tiles' }).addTo(leafletMap);
    primaryTiles.on('tileerror', function () {
      if (fallbackShown) return;
      fallbackShown = true;
      try { leafletMap.removeLayer(primaryTiles); } catch (e) {}
      L.tileLayer(OSM_DARK_URL, { attribution: '', minZoom: 11, maxNativeZoom: 18, maxZoom: 20, detectRetina: false, className: 'dark-sg-tiles' }).addTo(leafletMap);
    });
    leafletLayers = {
      routes: L.layerGroup().addTo(leafletMap),
      stops: L.layerGroup().addTo(leafletMap),
      buses: L.layerGroup().addTo(leafletMap),
      user: L.layerGroup().addTo(leafletMap)
    };
    // sw276: report the visible center so panning/zooming out
    // reloads nearby stops around what is actually on screen.
    leafletMap.on('moveend', function () {
      var c = leafletMap.getCenter();
      window.parent.postMessage({ type: 'bus-map-center', center: { lat: c.lat, lng: c.lng } }, '*');
      postMapBounds();
    });
    leafletMap.on('zoomend', function () {
      postMapBounds();
    });
    if (latestState) renderLeafletState(latestState);
    postMapBounds();
  }

  function trackedRaf(cb) {
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
    return setTimeout(function () { cb(Date.now()); }, 16);
  }

  function trackedCancelRaf() {
    if (!trackedAnimId) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(trackedAnimId);
    clearTimeout(trackedAnimId);
    trackedAnimId = null;
  }

  // sw287: glide the tracked-bus marker between GPS updates.
  function animateTrackedTo(lat, lng) {
    if (!trackedMarker) return;
    trackedCancelRaf();
    var from = trackedPos || { lat: lat, lng: lng };
    var start = null;
    var step = function (ts) {
      if (!start) start = ts;
      var t = Math.min(1, (ts - start) / 900);
      var cur = { lat: from.lat + (lat - from.lat) * t, lng: from.lng + (lng - from.lng) * t };
      trackedPos = cur;
      try { trackedMarker.setLatLng([cur.lat, cur.lng]); } catch (e) {}
      if (t < 1) trackedAnimId = trackedRaf(step);
    };
    trackedAnimId = trackedRaf(step);
  }

  function renderLeafletState(state) {
    if (!state || !leafletMap || !leafletLayers) return;

    leafletLayers.routes.clearLayers();
    (state.routeLines || []).forEach(function (line) {
      if (line && line.length > 1) {
        L.polyline(line, { color: '#5E93FF', weight: 4, opacity: 0.9, lineJoin: 'round', lineCap: 'round' }).addTo(leafletLayers.routes);
      }
    });

    leafletLayers.stops.clearLayers();
    // sw292: Singabus zoom behavior - at zoom>=15.5 stops follow
    // the viewport live; below 15.5 the last zoomed-in frame is
    // frozen (incoming pans do not reload stops) and every
    // non-selected badge greys out. Selected always stays current.
    var currentZoom = leafletMap.getZoom ? leafletMap.getZoom() : 16;
    var zoomedOut = currentZoom < 15.5;
    var incomingStops = state.stops || [];
    var incomingSelectedCode = null;
    incomingStops.forEach(function (s) { if (s && s.selected) incomingSelectedCode = s.code; });
    var stopsToRender;
    if (!zoomedOut) {
      frozenStops = incomingStops.slice();
      stopsToRender = frozenStops;
    } else if (frozenStops && frozenStops.length) {
      stopsToRender = frozenStops.map(function (s) {
        return Object.assign({}, s, { selected: s.code === incomingSelectedCode });
      });
      var selectedIncoming = null;
      incomingStops.forEach(function (s) { if (s && s.code === incomingSelectedCode) selectedIncoming = s; });
      if (selectedIncoming && !stopsToRender.some(function (s) { return s.code === selectedIncoming.code; })) {
        stopsToRender.push(Object.assign({}, selectedIncoming, { selected: true }));
      }
    } else {
      stopsToRender = incomingStops.slice();
      frozenStops = stopsToRender.slice();
    }
    // sw292: cluster non-selected stops whose screen points are
    // within 34px into one numbered circle; tap zooms +2 (max 18).
    var clusters = [];
    var singles = [];
    stopsToRender.forEach(function (stop) {
      if (!stop || stop.lat == null || stop.lng == null) return;
      if (stop.selected) { singles.push(stop); return; }
      var pt = null;
      try {
        pt = leafletMap.latLngToContainerPoint
          ? leafletMap.latLngToContainerPoint([stop.lat, stop.lng])
          : null;
      } catch (e) { pt = null; }
      if (!pt) { singles.push(stop); return; }
      for (var ci = 0; ci < clusters.length; ci++) {
        var dx = pt.x - clusters[ci].px;
        var dy = pt.y - clusters[ci].py;
        if (dx * dx + dy * dy <= 34 * 34) {
          clusters[ci].members.push(stop);
          return;
        }
      }
      clusters.push({ px: pt.x, py: pt.y, members: [stop] });
    });
    clusters.forEach(function (cluster) {
      if (cluster.members.length === 1) {
        singles.push(cluster.members[0]);
        return;
      }
      var latSum = 0;
      var lngSum = 0;
      cluster.members.forEach(function (m) { latSum += m.lat; lngSum += m.lng; });
      var clusterCenter = [
        latSum / cluster.members.length,
        lngSum / cluster.members.length,
      ];
      var cIcon = L.divIcon({
        className: '',
        html: '<div class="stop-cluster' + (zoomedOut ? ' greyed' : '') + '">' + cluster.members.length + '</div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      var cMarker = L.marker(clusterCenter, { pane: 'busStopPane', icon: cIcon, zIndexOffset: 1000 }).addTo(leafletLayers.stops);
      cMarker.on('click', function () {
        leafletMap.setView(clusterCenter, Math.min(leafletMap.getZoom() + 2, 18), { animate: true });
      });
    });
    singles.forEach(function (stop) {
      // sw284: pixel-center the badge on the stop coord
      // (28px/[14,14] normal, 34px/[17,17] selected, no margins).
      var badgeSelected = !!stop.selected;
      var badgeClass = pinClass(stop) + (zoomedOut && !badgeSelected ? ' greyed' : '');
      var icon = L.divIcon({ className: '', html: '<div class="stop-badge-wrap"><div class="' + badgeClass + '">' + BUS_ICON_SVG + '</div></div>', iconSize: badgeSelected ? [34, 34] : [28, 28], iconAnchor: badgeSelected ? [17, 17] : [14, 14] });
      var marker = L.marker([stop.lat, stop.lng], { pane: 'busStopPane', icon: icon, zIndexOffset: 1000 }).addTo(leafletLayers.stops);
      marker.bindPopup(stopPopupHtml(stop));
      marker.on('click', function () {
        window.parent.postMessage({ type: 'bus-stop-pick', code: String(stop.code) }, '*');
      });
    });

    leafletLayers.buses.clearLayers();
    (state.buses || []).forEach(function (bus) {
      if (!bus || bus.lat == null || bus.lng == null) return;
      var bIcon = L.divIcon({ className: '', html: '<div class="bus-pill" style="transform:translate(-50%,-50%)">' + esc(bus.label || '') + '</div>', iconSize: [0, 0], iconAnchor: [0, 0] });
      var bMarker = L.marker([bus.lat, bus.lng], { pane: 'busStopPane', icon: bIcon, zIndexOffset: 1050 }).addTo(leafletLayers.buses);
      if (bus.label) bMarker.bindPopup('<b>' + esc(bus.label) + '</b>');
    });

    // sw287: tracked live bus - persistent marker that glides
    // between GPS fixes; red glow/pulse within 60m of a stop.
    if (state.tracked && state.tracked.lat != null && state.tracked.lng != null) {
      var trackedIcon = L.divIcon({ className: '', html: '<div class="tracked-bus' + (state.tracked.nearStop ? ' near-stop' : '') + '">' + BUS_LIVE_SVG + '</div>', iconSize: [40, 40], iconAnchor: [20, 20] });
      if (!trackedMarker) {
        trackedPos = { lat: state.tracked.lat, lng: state.tracked.lng };
        trackedMarker = L.marker([state.tracked.lat, state.tracked.lng], { pane: 'busStopPane', icon: trackedIcon, zIndexOffset: 1100 }).addTo(leafletMap);
      } else {
        try { trackedMarker.setIcon(trackedIcon); } catch (e) {}
      }
      animateTrackedTo(state.tracked.lat, state.tracked.lng);
    } else if (trackedMarker) {
      trackedCancelRaf();
      try { leafletMap.removeLayer(trackedMarker); } catch (e) {}
      trackedMarker = null;
      trackedPos = null;
    }

    leafletLayers.user.clearLayers();
    if (state.userLocation) {
      L.circleMarker([state.userLocation.lat, state.userLocation.lng], {
        radius: 8, color: '#FFFFFF', weight: 2, fillColor: '#30D158', fillOpacity: 1
      }).addTo(leafletLayers.user);
    }

    if (state.center) {
      var key = state.center.lat.toFixed(5) + ',' + state.center.lng.toFixed(5);
      if (key !== leafletCenterKey) {
        leafletCenterKey = key;
        leafletMap.setView([state.center.lat, state.center.lng], 16, { animate: true });
      }
    }

    // sw287: "Bus route" fits the whole route into view once.
    if (state.fitBounds && state.fitKey) {
      if (state.fitKey !== leafletFitKey) {
        leafletFitKey = state.fitKey;
        try { leafletMap.fitBounds(state.fitBounds, { padding: [24, 24] }); } catch (e) {}
      }
    }
  }

  function slippyWorld(lat, lng, zoom) {
    var size = 256 * Math.pow(2, zoom);
    var sin = Math.sin((lat * Math.PI) / 180);
    return {
      x: ((lng + 180) / 360) * size,
      y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
    };
  }

  function worldToLatLng(wx, wy, zoom) {
    var n = Math.pow(2, zoom);
    var size = 256 * n;
    var lng = (wx / size) * 360 - 180;
    var latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * wy) / size)));
    return { lat: (latRad * 180) / Math.PI, lng };
  }

  // sw277: report visible bounds + center to the parent so
  // badges render for exactly what is on screen (Singabus-style).
  function postMapBounds() {
    if (backend === 'dom') {
      if (!domCenter) return;
      var domContainer = document.getElementById('map');
      var W = (domContainer && domContainer.clientWidth) || 320;
      var H = (domContainer && domContainer.clientHeight) || 200;
      var cw = slippyWorld(domCenter.lat, domCenter.lng, domZoom);
      var nw = worldToLatLng(cw.x - W / 2, cw.y - H / 2, domZoom);
      var se = worldToLatLng(cw.x + W / 2, cw.y + H / 2, domZoom);
      window.parent.postMessage(
        {
          type: 'bus-map-bounds',
          bounds: { north: nw.lat, south: se.lat, east: se.lng, west: nw.lng, zoom: domZoom },
          center: { lat: domCenter.lat, lng: domCenter.lng },
        },
        '*',
      );
    } else if (leafletMap) {
      var b = leafletMap.getBounds();
      var c = leafletMap.getCenter();
      window.parent.postMessage(
        {
          type: 'bus-map-bounds',
          bounds: {
            north: b.getNorth(),
            south: b.getSouth(),
            east: b.getEast(),
            west: b.getWest(),
            zoom: leafletMap.getZoom(),
          },
          center: { lat: c.lat, lng: c.lng },
        },
        '*',
      );
    }
  }

  // sw276: +/- buttons + DOM wheel share this step logic.
  function domZoomStep(delta) {
    if (backend === 'dom') {
      var nextZoom = Math.max(11, Math.min(19, domZoom + delta));
      if (nextZoom === domZoom) return;
      domZoom = nextZoom;
      if (latestState) renderDomState(latestState);
      postMapBounds();
    } else if (leafletMap) {
      if (delta > 0) leafletMap.zoomIn();
      else leafletMap.zoomOut();
    }
  }

  // sw268: zero-dependency fallback (used only when the Leaflet
  // CDN script is unavailable): OneMap Night <img> tile grid with
  // per-tile fallback to dark-filtered OSM, plus projected pins,
  // bus pills, SVG route lines and the user dot.
  function initDomFallback() {
    if (backend === 'dom') return;
    backend = 'dom';
    var container = document.getElementById('map');
    if (!container) return;
    container.style.position = 'relative';
    container.style.overflow = 'hidden';
    container.innerHTML = '';
    if (!domListenersRegistered) {
      domListenersRegistered = true;
      container.addEventListener('click', function (event) {
        if (domDragMoved) { domDragMoved = false; return; }
        var target = event && event.target;
        var guard = 0;
        while (target && guard < 6) {
          if (target.getAttribute && target.getAttribute('data-code')) {
            window.parent.postMessage({ type: 'bus-stop-pick', code: String(target.getAttribute('data-code')) }, '*');
            return;
          }
          target = target.parentNode;
          guard += 1;
        }
      });
      container.addEventListener('error', function (event) {
        var t = event && event.target;
        if (!t || t.tagName !== 'IMG' || !t.getAttribute || !t.getAttribute('data-onemap')) return;
        var x = t.getAttribute('data-x');
        var y = t.getAttribute('data-y');
        t.removeAttribute('data-onemap');
        if (x != null && y != null) {
          t.src = 'https://tile.openstreetmap.org/' + domZoom + '/' + x + '/' + y + '.png';
        }
      }, true);
    }
    // sw276: pointer-drag pan + wheel/trackpad zoom (DOM tier).
    var dragStart = null;
    container.addEventListener('pointerdown', function (event) {
      if (!domCenter) return;
      dragStart = {
        x: event.clientX,
        y: event.clientY,
        center: { lat: domCenter.lat, lng: domCenter.lng },
      };
    });
    container.addEventListener('pointermove', function (event) {
      if (!dragStart) return;
      var dx = event.clientX - dragStart.x;
      var dy = event.clientY - dragStart.y;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) domDragMoved = true;
      var w = slippyWorld(dragStart.center.lat, dragStart.center.lng, domZoom);
      domCenter = worldToLatLng(w.x - dx, w.y - dy, domZoom);
      if (latestState) renderDomState(latestState);
    });
    function endDomDrag() {
      if (!dragStart) return;
      dragStart = null;
      if (domCenter) {
        window.parent.postMessage({ type: 'bus-map-center', center: { lat: domCenter.lat, lng: domCenter.lng } }, '*');
      }
      postMapBounds();
    }
    container.addEventListener('pointerup', endDomDrag);
    container.addEventListener('pointercancel', endDomDrag);
    container.addEventListener('wheel', function (event) {
      var nextZoom = Math.max(11, Math.min(19, domZoom + (event.deltaY < 0 ? 1 : -1)));
      if (nextZoom === domZoom) return;
      event.preventDefault();
      domZoom = nextZoom;
      if (latestState) renderDomState(latestState);
      if (domCenter) {
        window.parent.postMessage({ type: 'bus-map-center', center: { lat: domCenter.lat, lng: domCenter.lng } }, '*');
      }
      postMapBounds();
    }, { passive: false });
    if (latestState) renderDomState(latestState);
    postMapBounds();
  }

  function renderDomState(state) {
    if (!state) return;
    var container = document.getElementById('map');
    if (!container) return;
    var stateCenter = state.center || state.userLocation || { lat: 1.3521, lng: 103.8198 };
    var centerKey = stateCenter.lat.toFixed(5) + ',' + stateCenter.lng.toFixed(5);
    var centerChanged = centerKey !== domCenterKey;
    if (centerChanged) {
      domCenterKey = centerKey;
      domCenter = { lat: stateCenter.lat, lng: stateCenter.lng };
      domZoom = DOM_ZOOM;
    }
    var zoom = domZoom;
    var center = domCenter || stateCenter;
    var W = container.clientWidth || 320;
    var H = container.clientHeight || 200;
    // sw287: DOM-tier route fit (zoom from bounds span).
    if (state.fitBounds && state.fitKey && state.fitKey !== domFitKey) {
      domFitKey = state.fitKey;
      var fb = state.fitBounds;
      center = { lat: (fb[0][0] + fb[1][0]) / 2, lng: (fb[0][1] + fb[1][1]) / 2 };
      domCenter = { lat: center.lat, lng: center.lng };
      var dlng = Math.max(0.001, Math.abs(fb[1][1] - fb[0][1]));
      var dlat = Math.max(0.001, Math.abs(fb[1][0] - fb[0][0]));
      var zw = Math.floor(Math.log2((W * 360) / (256 * dlng)));
      var zh = Math.floor(Math.log2((H * 360) / (256 * dlat)));
      domZoom = Math.max(11, Math.min(19, Math.min(zw, zh)));
      zoom = domZoom;
    }
    var cw = slippyWorld(center.lat, center.lng, zoom);
    var n = Math.pow(2, zoom);
    var x0 = Math.floor((cw.x - W / 2) / 256);
    var x1 = Math.floor((cw.x + W / 2) / 256);
    var y0 = Math.floor((cw.y - H / 2) / 256);
    var y1 = Math.floor((cw.y + H / 2) / 256);
    var html = '';
    for (var tx = x0; tx <= x1; tx++) {
      for (var ty = y0; ty <= y1; ty++) {
        if (ty < 0 || ty >= n) continue;
        var wx = ((tx % n) + n) % n;
        var left = Math.round(tx * 256 - (cw.x - W / 2));
        var top = Math.round(ty * 256 - (cw.y - H / 2));
        html += '<img alt="" draggable="false" class="dark-sg-tiles" data-onemap="1" data-x="' + wx + '" data-y="' + ty + '" src="https://www.onemap.gov.sg/maps/tiles/Original/' + zoom + '/' + wx + '/' + ty + '.png" style="position:absolute;width:256px;height:256px;left:' + left + 'px;top:' + top + 'px;max-width:none;" />';
      }
    }
    (state.routeLines || []).forEach(function (line) {
      if (!line || line.length < 2) return;
      var pts = [];
      line.forEach(function (pt) {
        if (!pt || pt.length < 2 || !isFinite(pt[0]) || !isFinite(pt[1])) return;
        var w = slippyWorld(pt[0], pt[1], zoom);
        pts.push(Math.round(w.x - cw.x + W / 2) + ',' + Math.round(w.y - cw.y + H / 2));
      });
      if (pts.length > 1) {
        html += '<svg width="100%" height="100%" style="position:absolute;left:0;top:0;"><polyline points="' + pts.join(' ') + '" fill="none" stroke="#5E93FF" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" opacity="0.9" /></svg>';
      }
    });
    // sw292: DOM-tier mirror of the Singabus freeze/grey-out.
    var domZoomedOut = zoom < 15.5;
    var domIncomingStops = state.stops || [];
    var domSelectedCode = null;
    domIncomingStops.forEach(function (s) { if (s && s.selected) domSelectedCode = s.code; });
    var domStopsToRender;
    if (!domZoomedOut) {
      domFrozenStops = domIncomingStops.slice();
      domStopsToRender = domFrozenStops;
    } else if (domFrozenStops && domFrozenStops.length) {
      domStopsToRender = domFrozenStops.map(function (s) {
        return Object.assign({}, s, { selected: s.code === domSelectedCode });
      });
      domIncomingStops.forEach(function (s) {
        if (s && s.code === domSelectedCode && !domStopsToRender.some(function (x) { return x.code === s.code; })) {
          domStopsToRender.push(Object.assign({}, s, { selected: true }));
        }
      });
    } else {
      domStopsToRender = domIncomingStops.slice();
      domFrozenStops = domStopsToRender.slice();
    }
    domStopsToRender.forEach(function (stop) {
      if (!stop || stop.lat == null || stop.lng == null) return;
      var w2 = slippyWorld(stop.lat, stop.lng, zoom);
      var px = Math.round(w2.x - cw.x + W / 2);
      var py = Math.round(w2.y - cw.y + H / 2);
      var domBadgeClass = pinClass(stop) + (domZoomedOut && !stop.selected ? ' greyed' : '');
      html += '<div class="' + domBadgeClass + '" data-code="' + esc(stop.code) + '" style="position:absolute;left:' + px + 'px;top:' + py + 'px;transform:translate(-50%,-50%);">' + BUS_ICON_SVG + '</div>';
    });
    (state.buses || []).forEach(function (bus) {
      if (!bus || bus.lat == null || bus.lng == null) return;
      var w3 = slippyWorld(bus.lat, bus.lng, zoom);
      var bx = Math.round(w3.x - cw.x + W / 2);
      var by = Math.round(w3.y - cw.y + H / 2);
      html += '<div class="bus-pill" style="position:absolute;left:' + bx + 'px;top:' + by + 'px;transform:translate(-50%,-50%);">' + esc(bus.label || '') + '</div>';
    });
    if (state.tracked && state.tracked.lat != null && state.tracked.lng != null) {
      var w5 = slippyWorld(state.tracked.lat, state.tracked.lng, zoom);
      var tx5 = Math.round(w5.x - cw.x + W / 2);
      var ty5 = Math.round(w5.y - cw.y + H / 2);
      html += '<div class="tracked-bus' + (state.tracked.nearStop ? ' near-stop' : '') + '" style="position:absolute;left:' + tx5 + 'px;top:' + ty5 + 'px;transform:translate(-50%,-50%);">' + BUS_LIVE_SVG + '</div>';
    }
    if (state.userLocation) {
      var w4 = slippyWorld(state.userLocation.lat, state.userLocation.lng, zoom);
      var ux = Math.round(w4.x - cw.x + W / 2);
      var uy = Math.round(w4.y - cw.y + H / 2);
      html += '<div class="user-dot" style="position:absolute;left:' + ux + 'px;top:' + uy + 'px;transform:translate(-50%,-50%);"></div>';
    }
    container.innerHTML = html;
    if (centerChanged) postMapBounds();
  }

  // sw286: Leaflet primary (MapLibre removed - its async
  // style failure left a black canvas); DOM canvas fallback.
  try {
    if (window.L) {
      initLeafletMap();
    } else {
      initDomFallback();
    }
  } catch (e) {
    initDomFallback();
  }

  var zoomInBtn = document.getElementById('zoom-in');
  var zoomOutBtn = document.getElementById('zoom-out');
  if (zoomInBtn) zoomInBtn.addEventListener('click', function () { domZoomStep(1); });
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', function () { domZoomStep(-1); });

  window.parent.postMessage({ type: 'bus-map-ready' }, '*');
</script>
</body>
</html>`;
const TABS = [
  { id: 'nearby', label: 'Nearby', icon: 'navigate', iconOutline: 'navigate-outline' },
  { id: 'favorites', label: 'Favorites', icon: 'heart', iconOutline: 'heart-outline' },
  { id: 'search', label: 'Search', icon: 'search', iconOutline: 'search-outline' },
];

export default function BusTimingsSheet({ visible, onClose }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);
  const isWeb = Platform.OS === 'web';

  const [stops, setStops] = useState([]);
  const [stopsLoaded, setStopsLoaded] = useState(false);
  const [selectedCode, setSelectedCode] = useState(null);
  const [mapCenterCoords, setMapCenterCoords] = useState(null);
  const [mapBounds, setMapBounds] = useState(null);

  const [activeTab, setActiveTab] = useState('nearby');
  const [contentView, setContentView] = useState('arrivals'); // arrivals|nearby|favorites|search

  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  // sw259/sw263: which backend answered last ('LTA DIRECT' via
  // /api/bus-arrival, or 'PROXY' / 'PROXY (501)' etc. via the
  // ArriveLa2 fallback, naming the direct HTTP status if known).
  const [dataSource, setDataSource] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const fetchSeqRef = useRef(0);
  const selectedCodeRef = useRef(null);
  selectedCodeRef.current = selectedCode;

  const [query, setQuery] = useState('');
  const [liveSearchResults, setLiveSearchResults] = useState([]); // sw291
  const [directory, setDirectory] = useState(null);
  const [directoryStatus, setDirectoryStatus] = useState('idle'); // idle|loading|ready|error
  const [directorySource, setDirectorySource] = useState('network'); // sw279/sw289: network|api|overpass|seed
  const searchInputRef = useRef(null);

  const [userLocation, setUserLocation] = useState(null);
  const [nearMe, setNearMe] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState(null);
  const [locationToast, setLocationToast] = useState(null); // sw291 neutral location notice

  const [plottedKey, setPlottedKey] = useState(null); // { no, index }
  const [routeLines, setRouteLines] = useState([]);
  const [routeStatus, setRouteStatus] = useState('idle'); // idle|loading|ready|none

  const iframeRef = useRef(null);
  const mapReadyRef = useRef(false);
  const [mapReadyTick, setMapReadyTick] = useState(0);

  // sw287/sw288: service-row action popup + live tracking + ring watch.
  // sw288 TDZ audit: declared up here, before the first useEffect (the
  // fresh-open reset at sw287 referenced these setters from above).
  const [servicePopup, setServicePopup] = useState(null);
  const popupAnim = useRef(new Animated.Value(0)).current;
  const [trackingKey, setTrackingKey] = useState(null);
  const [routeFit, setRouteFit] = useState(null);
  const [nearbyAlarm, setNearbyAlarm] = useState(null);
  const [alarmBanner, setAlarmBanner] = useState(null);

  const trackedService = useMemo(() => {
    if (!trackingKey) return null;
    const direct = services[trackingKey.index];
    if (direct && String(direct?.no) === trackingKey.no) return direct;
    return services.find((stopService) => String(stopService?.no) === trackingKey.no) || null;
  }, [trackingKey, services]);

  const trackedBus = useMemo(() => {
    if (!trackedService) return null;
    const coords = busGpsCoords(trackedService.next);
    if (!coords) return null;
    return { ...coords, no: String(trackedService.no || '') };
  }, [trackedService]);

  // Load saved stops on every open (fresh seeds on first ever run).
  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    (async () => {
      const saved = await readSavedBusStops();
      if (cancelled) return;
      setStops(saved);
      setStopsLoaded(true);
      setSelectedCode((prev) => prev || saved[0]?.code || null);
    })();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !stopsLoaded) return;
    setSelectedCode((prev) => prev || stops[0]?.code || null);
  }, [visible, stopsLoaded, stops]);

  // Fresh panel state on open: Nearby tab, arrivals showing.
  useEffect(() => {
    if (!visible) return;
    setActiveTab('nearby');
    setContentView('arrivals');
    setQuery('');
    setNearMe(false);
    setPlottedKey(null);
    setTrackingKey(null);
    setRouteFit(null);
    setNearbyAlarm(null);
    setRouteLines([]);
    setRouteStatus('idle');
  }, [visible]);

  const fetchArrivals = useCallback(async (code) => {
    if (!code) return;
    const seq = (fetchSeqRef.current += 1);
    setLoading(true);
    try {
      let data = null;
      let usedDirect = false;
      let directStatus = null;
      // sw256: on web, prefer the direct LTA DataMall proxy
      // (api/bus-arrival.js; needs LTA_API_KEY server-side). Any
      // failure falls back to the BusRouter ArriveLa2 proxy.
      if (Platform.OS === 'web') {
        try {
          const proxied = await fetch(
            `/api/bus-arrival?code=${encodeURIComponent(code)}&_t=${Date.now()}`,
            { cache: 'no-store' },
          );
          if (proxied.ok) {
            const parsed = await proxied.json();
            if (Array.isArray(parsed?.services)) {
              data = parsed;
              usedDirect = true;
            }
          } else {
            directStatus = proxied.status;
          }
        } catch (e) {
          data = null;
        }
      }
      if (!data) {
        const response = await fetch(
          `${arrivalsUrlFor(code)}&_t=${Date.now()}`,
          { cache: 'no-store' },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        data = await response.json();
      }
      if (seq !== fetchSeqRef.current) return;
      const list = Array.isArray(data?.services) ? data.services : [];
      // sw263: name the direct failure in the pill (PROXY (501),
      // PROXY (502)) so LTA_API_KEY / DataMall health is visible.
      setDataSource(
        usedDirect
          ? 'LTA DIRECT'
          : directStatus
            ? `PROXY (${directStatus})`
            : 'PROXY',
      );
      setServices(sortServices(list));
      setLastUpdated(new Date());
      setNowTick(Date.now());
      setError(null);
    } catch (e) {
      if (seq !== fetchSeqRef.current) return;
      setError(e?.message || 'Could not load arrivals');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, []);

  // Fetch on selection/open, then auto-refresh every 12s while open.
  useEffect(() => {
    if (!visible || !selectedCode) return undefined;
    fetchArrivals(selectedCode);
    const timer = setInterval(
      () => fetchArrivals(selectedCode),
      REFRESH_INTERVAL_MS,
    );
    return () => clearInterval(timer);
  }, [visible, selectedCode, fetchArrivals]);

  // sw256: 1s ticker while open, so ISO-based countdowns tick
  // down smoothly between polls instead of jumping every 12s.
  useEffect(() => {
    if (!visible) return undefined;
    const ticker = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(ticker);
  }, [visible]);

  // sw259: refresh immediately when the app returns to the
  // foreground (AppState on native, visibilitychange on web).
  useEffect(() => {
    if (!visible) return undefined;
    const refreshNow = () => {
      if (selectedCodeRef.current) fetchArrivals(selectedCodeRef.current);
    };
    const appSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshNow();
    });
    const onVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        refreshNow();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      appSubscription?.remove?.();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [fetchArrivals, visible]);

  // Directory loads lazily on first open and is then cached for
  // the session (module-level), powering search + map pins.
  useEffect(() => {
    if (!visible || directoryStatus !== 'idle') return undefined;
    let cancelled = false;
    setDirectoryStatus('loading');
    loadStopsDirectory()
      .then((list) => {
        if (cancelled) return;
        setDirectory(list);
        setDirectorySource(getDirectorySource());
        setDirectoryStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setDirectoryStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [visible, directoryStatus]);

  // sw279/sw290: Overpass viewport refill on every moveend
  // (each mapBounds change) when the directory sources failed/
  // seeded OR the loaded directory is incomplete (<500 stops,
  // i.e. the full ~5,500-stop dataset never arrived). directory
  // is read at moveend-render time and deliberately not a dep
  // (merging results would otherwise retrigger this effect).
  const overpassSeqRef = useRef(0);
  useEffect(() => {
    if (!visible || !isWeb) return undefined;
    if (!mapBounds || mapBounds.zoom < 12.5) return undefined;
    const directoryCount = directory?.length || 0;
    if (
      directoryCount >= 500 &&
      directoryStatus !== 'error' &&
      directorySource !== 'seed'
    ) {
      return undefined;
    }
    const seq = (overpassSeqRef.current += 1);
    const timer = setTimeout(() => {
      fetchOverpassBusStops(mapBounds)
        .then((entries) => {
          if (seq !== overpassSeqRef.current || !entries.length) return;
          setDirectory((prev) => {
            const byCode = new Map();
            for (const stop of prev || []) byCode.set(stop.code, stop);
            for (const stop of entries) byCode.set(stop.code, stop);
            return [...byCode.values()];
          });
          if (directoryStatus === 'error') setDirectoryStatus('ready');
        })
        .catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
  }, [directorySource, directoryStatus, isWeb, mapBounds, visible]);

  const savedCodes = useMemo(
    () => new Set(stops.map((stop) => stop.code)),
    [stops],
  );

  const directoryByCode = useMemo(() => {
    const map = new Map();
    for (const entry of directory || []) map.set(entry.code, entry);
    return map;
  }, [directory]);

  const selectedStop = useMemo(() => {
    if (!selectedCode) return null;
    const saved = stops.find((stop) => stop.code === selectedCode);
    if (saved) {
      const fromDirectory = directoryByCode.get(selectedCode);
      // sw276: official directory GPS wins over saved coords.
      const coords = stopCoords(fromDirectory) || stopCoords(saved);
      return {
        ...saved,
        road: saved.road || fromDirectory?.road || '',
        lat: coords?.lat ?? saved.lat ?? null,
        lng: coords?.lng ?? saved.lng ?? null,
      };
    }
    return directoryByCode.get(selectedCode) || null;
  }, [directoryByCode, selectedCode, stops]);

  const selectedCoords = useMemo(
    () => stopCoords(selectedStop),
    [selectedStop],
  );



  // sw276: forget the panned center whenever the anchor stop /
  // Near Me changes so the map recenters on the new anchor.
  useEffect(() => {
    setMapCenterCoords(null);
    setMapBounds(null);
  }, [selectedCode, nearMe]);

  const center = useMemo(() => {
    if (trackedBus) return trackedBus;
    if (nearMe && userLocation) return userLocation;
    return selectedCoords;
  }, [nearMe, selectedCoords, trackedBus, userLocation]);

  const nearbyCenter = mapCenterCoords || center;

  const nearbyStops = useMemo(() => {
    if (!nearbyCenter || !directory) return [];
    return directory
      .map((entry) => {
        const coords = stopCoords(entry);
        if (!coords) return null;
        const distance = haversineMeters(nearbyCenter, coords);
        return distance <= NEARBY_RADIUS_M ? { ...entry, distance } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 60);
  }, [directory, nearbyCenter]);

  // sw291: instant local/seeded search - never waits on the
  // directory download; live results (when fetched) lead.
  const searchResults = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    const normalizeLocal = (stop) => {
      if (!stop?.code) return null;
      const coords = stopCoords(stop);
      return {
        code: String(stop.code),
        label: String(stop.label || stop.code),
        road: String(stop.road || ''),
        lat: coords?.lat ?? stop.lat ?? null,
        lng: coords?.lng ?? stop.lng ?? null,
      };
    };
    const localPool = [
      ...(directory || []),
      ...(stops || []),
      ...SG_BUS_STOPS_SEED,
    ]
      .map(normalizeLocal)
      .filter(Boolean);
    const merged = [];
    const seen = new Set();
    const pushStop = (stop) => {
      if (!stop?.code || seen.has(stop.code)) return;
      seen.add(stop.code);
      merged.push(stop);
    };
    liveSearchResults.forEach(pushStop);
    rankDirectoryResults(localPool, q).forEach(pushStop);
    return merged.slice(0, 30);
  }, [directory, liveSearchResults, query, stops]);

  // sw291: debounced (300ms) live search only while the full
  // directory is unavailable (<500 stops); results merge into
  // both the search list (liveSearchResults) and directory.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setLiveSearchResults([]);
      return undefined;
    }
    if ((directory?.length || 0) >= 500) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchLiveStopSearch(q)
        .then((entries) => {
          if (cancelled || !entries.length) return;
          setLiveSearchResults(entries);
          setDirectory((prev) => {
            const byCode = new Map(
              (prev || []).map((stop) => [stop.code, stop]),
            );
            let added = false;
            for (const entry of entries) {
              if (!byCode.has(entry.code)) {
                byCode.set(entry.code, entry);
                added = true;
              }
            }
            return added ? [...byCode.values()] : prev;
          });
        })
        .catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // directory intentionally read at query-change time only:
    // depending on it would refetch after every live merge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Red <=60m pulse: nearest directory stop to the tracked bus.
  const trackedNearStop = useMemo(() => {
    if (!trackedBus || !directory) return false;
    let min = Infinity;
    for (const entry of directory) {
      const coords = stopCoords(entry);
      if (!coords) continue;
      const d = haversineMeters(trackedBus, coords);
      if (d < min) min = d;
      if (min <= 60) break;
    }
    return min <= 60;
  }, [directory, trackedBus]);

  const trackedState = trackedBus
    ? { lat: trackedBus.lat, lng: trackedBus.lng, label: trackedBus.no, nearStop: trackedNearStop }
    : null;

  const plottedService = useMemo(() => {
    if (!plottedKey) return null;
    const direct = services[plottedKey.index];
    if (direct && String(direct?.no) === plottedKey.no) return direct;
    return services.find((s) => String(s?.no) === plottedKey.no) || null;
  }, [plottedKey, services]);

  const plottedBuses = useMemo(() => {
    if (!plottedService) return [];
    const trackedSlotHidden = Boolean(
      trackingKey &&
        plottedKey &&
        trackingKey.no === plottedKey.no &&
        trackingKey.index === plottedKey.index,
    );
    return [plottedService.next, plottedService.next2, plottedService.next3]
      .map((bus, slot) => {
        const coords = busGpsCoords(bus);
        if (!coords) return null;
        return {
          ...coords,
          label: `${plottedService.no} · ${arrivalLabel(bus, nowTick)}`,
          slot,
        };
      })
      .filter(Boolean)
      .filter((bus) => !(trackedSlotHidden && bus.slot === 0));
  }, [nowTick, plottedKey, plottedService, trackingKey]);

  const gpsMissing = Boolean(
    plottedKey && plottedService && plottedBuses.length === 0,
  );

  const selectStop = useCallback((code) => {
    if (!code) return;
    setSelectedCode(code);
    setNearMe(false);
    setPlottedKey(null);
    setTrackingKey(null);
    setRouteFit(null);
    setRouteLines([]);
    setRouteStatus('idle');
  }, []);

  const pickStop = useCallback(
    (code) => {
      selectStop(code);
      setContentView('arrivals');
    },
    [selectStop],
  );

  const handleTabPress = useCallback((tabId) => {
    setActiveTab(tabId);
    setContentView(tabId);
    if (tabId === 'search') {
      // Let the panel settle, then focus the search bar.
      setTimeout(() => searchInputRef.current?.focus?.(), 60);
    }
  }, []);

  const persistStops = useCallback(async (next) => {
    setStops(next);
    await writeSavedBusStops(next);
  }, []);

  // sw276: snap saved stops onto official LTA directory GPS
  // coordinates as soon as the directory is available (persisted
  // once; equality guard prevents loops on later renders).
  useEffect(() => {
    if (!directory || !stops.length) return;
    let changed = false;
    const next = stops.map((stop) => {
      const fromDirectory = directoryByCode.get(stop.code);
      const coords = stopCoords(fromDirectory);
      if (!coords) return stop;
      const dLat = stop.lat == null ? Infinity : Math.abs(coords.lat - stop.lat);
      const dLng = stop.lng == null ? Infinity : Math.abs(coords.lng - stop.lng);
      if (dLat <= 1e-7 && dLng <= 1e-7) return stop;
      changed = true;
      return {
        ...stop,
        lat: coords.lat,
        lng: coords.lng,
        road: stop.road || fromDirectory.road || '',
      };
    });
    if (changed) persistStops(next);
  }, [directory, directoryByCode, persistStops, stops]);

  const toggleFavorite = useCallback(
    async (stopLike) => {
      const code = String(stopLike?.code || '').trim();
      if (!code) return;
      if (savedCodes.has(code)) {
        await persistStops(stops.filter((stop) => stop.code !== code));
      } else {
        const fromDirectory = directoryByCode.get(code);
        const source = { ...fromDirectory, ...stopLike };
        const lat = finiteNumber(fromDirectory?.lat ?? source.lat);
        const lng = finiteNumber(fromDirectory?.lng ?? source.lng);
        await persistStops([
          ...stops,
          {
            code,
            label: String(source.label || source.name || code).trim() || code,
            road: String(source.road || '').trim(),
            lat,
            lng,
          },
        ]);
      }
    },
    [directoryByCode, persistStops, savedCodes, stops],
  );

  const handleNearMe = useCallback(() => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation
    ) {
      // sw291: neutral toast, never the red banner, when
      // geolocation is unavailable/blocked in this document.
      setLocationToast('Location blocked in preview — showing map area');
      return;
    }
    setLocating(true);
    setLocationError(null);
    setLocationToast(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords || {};
        if (finiteNumber(latitude) == null || finiteNumber(longitude) == null) {
          setLocationError('Could not determine your location.');
        } else {
          setUserLocation({ lat: latitude, lng: longitude });
          setNearMe(true);
          setPlottedKey(null);
          setRouteLines([]);
          setRouteStatus('idle');
        }
        setLocating(false);
      },
      (geoError) => {
        const message = String(geoError?.message || '');
        const restricted =
          geoError?.code === 1 ||
          /permission|denied|policy|not allowed/i.test(message);
        if (restricted) {
          // sw291: permissions-policy / denied (sandboxed preview
          // iframes) - suppress the red banner; keep showing the
          // current map area, whose stops sort by
          // mapCenterCoords || center via nearbyCenter.
          setLocationError(null);
          setLocationToast('Location blocked in preview — showing map area');
          const fallbackCenter = mapCenterCoords || center;
          if (fallbackCenter) setMapCenterCoords(fallbackCenter);
        } else {
          setLocationError(message || 'Could not get your location.');
        }
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, [center, mapCenterCoords]);

  // sw291: auto-dismiss the neutral location toast.
  useEffect(() => {
    if (!locationToast) return undefined;
    const timer = setTimeout(() => setLocationToast(null), 4000);
    return () => clearTimeout(timer);
  }, [locationToast]);

  const handleTapService = useCallback(async (service, index, options = {}) => {
    const no = String(service?.no || '');
    setPlottedKey({ no, index });
    setRouteFit(null);
    setRouteLines([]);
    setRouteStatus('loading');
    try {
      const lines = await loadRouteLines(no);
      setRouteLines(lines);
      setRouteStatus(lines.length ? 'ready' : 'none');
      if (options.fit && lines.length) {
        let south = Infinity;
        let west = Infinity;
        let north = -Infinity;
        let east = -Infinity;
        for (const line of lines) {
          for (const pt of line || []) {
            if (!pt) continue;
            const lat = Number(pt[0]);
            const lng = Number(pt[1]);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            if (lat < south) south = lat;
            if (lat > north) north = lat;
            if (lng < west) west = lng;
            if (lng > east) east = lng;
          }
        }
        if (Number.isFinite(south)) {
          setRouteFit({
            key: `${no}-${lines.length}-${south.toFixed(4)}-${west.toFixed(4)}`,
            bounds: [
              [south, west],
              [north, east],
            ],
          });
        }
      }
    } catch (e) {
      setRouteLines([]);
      setRouteStatus('none');
    }
  }, []);

  // sw287: animated 3-button service popup - same mounted +
  // animateExpand (EXPAND_SPRING) pattern as TodoCard gearPill.
  const openServicePopup = useCallback(
    (service, index) => {
      setServicePopup({ service, index });
      popupAnim.setValue(0);
      animateExpand(popupAnim, 1).start();
    },
    [popupAnim],
  );

  const closeServicePopup = useCallback(() => {
    animateExpand(popupAnim, 0).start(({ finished }) => {
      if (finished) setServicePopup(null);
    });
  }, [popupAnim]);

  const handleTrackBus = useCallback(() => {
    if (!servicePopup) return;
    const { service, index } = servicePopup;
    setTrackingKey({ no: String(service?.no || ''), index });
    handleTapService(service, index);
    closeServicePopup();
  }, [closeServicePopup, handleTapService, servicePopup]);

  const handleShowRoute = useCallback(() => {
    if (!servicePopup) return;
    const { service, index } = servicePopup;
    setTrackingKey(null);
    handleTapService(service, index, { fit: true });
    closeServicePopup();
  }, [closeServicePopup, handleTapService, servicePopup]);

  const handleToggleRing = useCallback(() => {
    if (!servicePopup) return;
    const no = String(servicePopup.service?.no || '');
    if (nearbyAlarm?.no === no) {
      setNearbyAlarm(null);
    } else {
      setNearbyAlarm({ no });
      if (
        isWeb &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        Notification.requestPermission().catch(() => {});
      }
    }
    closeServicePopup();
  }, [closeServicePopup, isWeb, nearbyAlarm, servicePopup]);

  const fireNearbyRing = useCallback(
    async (no, stopLabel) => {
      const title = 'Reaching bus stop!';
      const body = `Bus ${no} is reaching ${stopLabel}.`;
      if (!isWeb) {
        try {
          await Notifications.scheduleNotificationAsync({
            content: { title, body, sound: true },
            trigger: null,
          });
        } catch (e) {}
        return;
      }
      try {
        if (typeof window !== 'undefined' && 'Notification' in window) {
          if (Notification.permission === 'default') {
            await Notification.requestPermission();
          }
          if (Notification.permission === 'granted') {
            new Notification(title, { body });
          }
        }
      } catch (e) {}
      try {
        previewAlarmSound('Alerts', { durationMs: 3000 });
      } catch (e) {}
      try {
        Vibration.vibrate([200, 100, 200, 100, 400]);
      } catch (e) {}
    },
    [isWeb],
  );

  // Ring watch: fire once at <=75s ETA or <=250m, then clear.
  useEffect(() => {
    if (!nearbyAlarm || !visible) return;
    const svc = services.find((s) => String(s?.no || '') === nearbyAlarm.no);
    if (!svc) return;
    if (busIsArriving(svc.next, selectedCoords)) {
      const no = nearbyAlarm.no;
      const stopLabel = selectedStop?.label || selectedCode || 'your stop';
      setNearbyAlarm(null);
      setAlarmBanner(`Bus ${no} is reaching ${stopLabel}!`);
      fireNearbyRing(no, stopLabel);
    }
  }, [
    fireNearbyRing,
    nearbyAlarm,
    selectedCode,
    selectedCoords,
    selectedStop,
    services,
    visible,
  ]);

  useEffect(() => {
    if (!alarmBanner) return undefined;
    const t = setTimeout(() => setAlarmBanner(null), 6000);
    return () => clearTimeout(t);
  }, [alarmBanner]);

  // ---- Leaflet iframe bridge (web only) ----
  useEffect(() => {
    mapReadyRef.current = false;
  }, [visible]);

  useEffect(() => {
    if (!visible || !isWeb || typeof window === 'undefined') return undefined;
    const handler = (event) => {
      const data = event?.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'bus-map-ready') {
        mapReadyRef.current = true;
        setMapReadyTick((t) => t + 1);
      } else if (data.type === 'bus-stop-pick' && typeof data.code === 'string') {
        pickStop(data.code);
      } else if (data.type === 'bus-map-center') {
        const lat = finiteNumber(data.center?.lat);
        const lng = finiteNumber(data.center?.lng);
        if (lat != null && lng != null) {
          setMapCenterCoords((prev) =>
            prev &&
            Math.abs(prev.lat - lat) <= 1e-5 &&
            Math.abs(prev.lng - lng) <= 1e-5
              ? prev
              : { lat, lng },
          );
        }
      } else if (data.type === 'bus-map-bounds') {
        const b = data.bounds || {};
        const north = finiteNumber(b.north);
        const south = finiteNumber(b.south);
        const east = finiteNumber(b.east);
        const west = finiteNumber(b.west);
        const zoom = finiteNumber(b.zoom);
        if (
          north != null &&
          south != null &&
          east != null &&
          west != null &&
          zoom != null
        ) {
          setMapBounds((prev) =>
            prev &&
            Math.abs(prev.north - north) <= 1e-5 &&
            Math.abs(prev.south - south) <= 1e-5 &&
            Math.abs(prev.east - east) <= 1e-5 &&
            Math.abs(prev.west - west) <= 1e-5 &&
            prev.zoom === zoom
              ? prev
              : { north, south, east, west, zoom, center: data.center || null },
          );
        }
        const clat = finiteNumber(data.center?.lat);
        const clng = finiteNumber(data.center?.lng);
        if (clat != null && clng != null) {
          setMapCenterCoords((prev) =>
            prev &&
            Math.abs(prev.lat - clat) <= 1e-5 &&
            Math.abs(prev.lng - clng) <= 1e-5
              ? prev
              : { lat: clat, lng: clng },
          );
        }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [isWeb, pickStop, visible]);

  // sw289: map pins no longer derive from nearbyStops (the
  // 1500m-radius Nearby-tab list) - mapStops below filters the
  // entire directory by the visible bounds instead.

  // sw274: badges must appear immediately on open, before the
  // stops directory finishes downloading - always merge saved
  // stops (incl. selected stop + default seeds) into mapStops.
  const mapStops = useMemo(() => {
    const byCode = new Map();
    const put = (entry) => {
      if (entry && entry.code && !byCode.has(entry.code)) {
        byCode.set(entry.code, entry);
      }
    };
    const addStop = (stop) => {
      if (!stop || !stop.code) return;
      const coords =
        stopCoords(directoryByCode.get(stop.code)) || stopCoords(stop);
      if (!coords) return;
      put({
        code: stop.code,
        label: stop.label || stop.code,
        road: stop.road || '',
        lat: coords.lat,
        lng: coords.lng,
        selected: stop.code === selectedCode,
        favorite: savedCodes.has(stop.code),
      });
    };
    (stops || []).forEach(addStop);
    if (selectedStop) addStop(selectedStop);
    for (const code of ['12099', '12101', '42059', '67009']) {
      addStop(stops.find((entry) => entry.code === code) || directoryByCode.get(code));
    }
    const all = [...byCode.values()];
    // sw277/sw289/sw290: viewport-based rendering (Singabus-style).
    // sw289/sw290: filter the ENTIRE directory by mapBounds - not
    // the 1500m nearbyStops radius - so panning anywhere in
    // Singapore renders its badges at once; zoom < 12.5 hides
    // clutter but keeps the selected stop.
    if (!mapBounds) return all;
    if (mapBounds.zoom < 12.5) {
      return all.filter((stop) => stop.code === selectedCode);
    }
    const viewportCenter = mapBounds.center || mapCenterCoords || center;
    const inBoundsOf = (stop) =>
      stop &&
      stop.lat >= mapBounds.south &&
      stop.lat <= mapBounds.north &&
      stop.lng >= mapBounds.west &&
      stop.lng <= mapBounds.east;
    const candidates = [];
    const seen = new Set();
    const consider = (entry) => {
      if (!entry || !entry.code || seen.has(entry.code)) return;
      seen.add(entry.code);
      candidates.push(entry);
    };
    if (directory) {
      for (const entry of directory) {
        const coords = stopCoords(entry);
        if (!coords || !inBoundsOf(coords)) continue;
        consider({
          code: entry.code,
          label: entry.label || entry.code,
          road: entry.road || '',
          lat: coords.lat,
          lng: coords.lng,
          selected: entry.code === selectedCode,
          favorite: savedCodes.has(entry.code),
        });
      }
    }
    // Saved stops not in the directory still show when on screen.
    for (const stop of all) {
      if (inBoundsOf(stop)) consider(stop);
    }
    if (viewportCenter) {
      candidates.sort(
        (a, b) =>
          haversineMeters(viewportCenter, a) -
          haversineMeters(viewportCenter, b),
      );
    }
    const capped = candidates.slice(0, 100);
    if (selectedCode && !capped.some((stop) => stop.code === selectedCode)) {
      const selected = all.find((stop) => stop.code === selectedCode);
      if (selected) capped.push(selected);
    }
    return capped;
  }, [
    center,
    directoryByCode,
    mapBounds,
    directory,
    mapCenterCoords,
    savedCodes,
    selectedCode,
    selectedStop,
    stops,
  ]);

  const mapStateKey = useMemo(
    () =>
      JSON.stringify({
        center,
        pins: mapStops,
        buses: plottedBuses,
        routeLines,
        tracked: trackedState,
        fitBounds: routeFit?.bounds || null,
        fitKey: routeFit?.key || null,
        userLocation: nearMe ? userLocation : null,
      }),
    [center, mapStops, nearMe, plottedBuses, routeFit, routeLines, trackedState, userLocation],
  );

  // sw274: single posting path - also invoked from the iframe's
  // onLoad so the initial bus-map-state is never missed.
  const postStateToMap = useCallback(() => {
    if (!visible || !isWeb) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      {
        type: 'bus-map-state',
        center,
        stops: mapStops,
        buses: plottedBuses,
        routeLines,
        tracked: trackedState,
        fitBounds: routeFit?.bounds || null,
        fitKey: routeFit?.key || null,
        userLocation: nearMe ? userLocation : null,
      },
      '*',
    );
  }, [
    center,
    isWeb,
    mapStops,
    nearMe,
    plottedBuses,
    routeFit,
    routeLines,
    trackedState,
    userLocation,
    visible,
  ]);

  useEffect(() => {
    if (!visible || !isWeb || !mapReadyRef.current) return;
    postStateToMap();
  }, [isWeb, mapReadyTick, mapStateKey, postStateToMap, visible]);

  const renderHeartButton = (stopLike, size = 22) => {
    const isFav = savedCodes.has(stopLike.code);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          isFav
            ? `Remove ${stopLike.label || stopLike.code} from favorites`
            : `Favorite ${stopLike.label || stopLike.code}`
        }
        accessibilityState={{ selected: isFav }}
        hitSlop={8}
        onPress={() => toggleFavorite(stopLike)}
        style={styles.heartBtn}
      >
        <Ionicons
          name={isFav ? 'heart' : 'heart-outline'}
          size={size}
          color={isFav ? ACCENT : TX_FAINT}
        />
      </Pressable>
    );
  };

  const renderStopListRow = (stop, subtitle) => {
    const isSelected = stop.code === selectedCode;
    return (
      <View key={stop.code} style={styles.stopListRow}>
        <View style={styles.initialsBadgeSmall}>
          <Text style={styles.initialsBadgeSmallText}>
            {initialsForStop(stop.label)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Show stop ${stop.label}, code ${stop.code}`}
          accessibilityState={{ selected: isSelected }}
          onPress={() => pickStop(stop.code)}
          style={({ pressed }) => [
            styles.stopListMain,
            pressed && styles.pressed,
          ]}
        >
          {/* sw293: stop number inline with the name word */}
          <View style={styles.stopListNameRow}>
            <Text
              style={[
                styles.stopListName,
                isSelected && styles.stopListNameSelected,
              ]}
              numberOfLines={1}
            >
              {stop.label}
            </Text>
            <Text style={styles.stopListCode}>{stop.code}</Text>
          </View>
          <Text style={styles.stopListSub} numberOfLines={1}>
            {subtitle}
          </Text>
        </Pressable>
        {renderHeartButton(stop, 20)}
      </View>
    );
  };

  const renderServiceRow = (service, serviceIndex) => {
    const buses = [service?.next, service?.next2, service?.next3];
    const isPlotted =
      plottedKey &&
      plottedKey.no === String(service?.no || '') &&
      plottedKey.index === serviceIndex;
    return (
      <Pressable
        key={`${service?.no || 'svc'}-${serviceIndex}`}
        accessibilityRole="button"
        accessibilityLabel={`Service ${service?.no || ''}. Tap for bus actions`}
        accessibilityState={{ selected: Boolean(isPlotted) }}
        onPress={() => openServicePopup(service, serviceIndex)}
        style={({ pressed }) => [
          styles.serviceRow,
          isPlotted && styles.serviceRowPlotted,
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.serviceNoCell}>
          <Text style={styles.serviceNoText}>{service?.no || '—'}</Text>
        </View>
        <View style={styles.arrivalsCell}>
          {buses.map((bus, busIndex) => {
            const color = loadColorFor(bus);
            const scheduled = isScheduledBus(bus);
            return (
              <View key={busIndex} style={styles.arrivalSlot}>
                <View style={styles.arrivalTopLine}>
                  <Ionicons
                    name="person"
                    size={14}
                    color={color || TX_FAINT}
                  />
                  <Text
                    style={[
                      styles.arrivalNumber,
                      scheduled && styles.arrivalNumberScheduled,
                    ]}
                    numberOfLines={1}
                  >
                    {arrivalCompactLabel(bus, nowTick)}
                  </Text>
                </View>
                <Text style={styles.deckLabel} numberOfLines={1}>
                  {deckLabelFor(bus) || ' '}
                </Text>
              </View>
            );
          })}
        </View>
      </Pressable>
    );
  };

  const renderArrivalsContent = () => (
    <>
      {alarmBanner ? (
        <View style={[styles.errorBanner, styles.alarmBanner]}>
          <Ionicons
            name="notifications"
            size={16}
            color="#FFFFFF"
            style={styles.errorIcon}
          />
          <Text style={[styles.errorText, styles.alarmBannerText]}>
            {alarmBanner}
          </Text>
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorBanner}>
          <Ionicons
            name="alert-circle-outline"
            size={16}
            color={palette.danger}
            style={styles.errorIcon}
          />
          <Text style={styles.errorText}>
            Couldn’t refresh arrivals: {error}
          </Text>
        </View>
      ) : null}
      {loading && !services.length ? (
        <View style={styles.centerRow}>
          <ActivityIndicator size="small" color={ACCENT_BRIGHT} />
          <Text style={styles.loadingTextInline}>Loading arrivals…</Text>
        </View>
      ) : services.length ? (
        services.map(renderServiceRow)
      ) : selectedCode && !error ? (
        <Text style={styles.emptyArrivals}>No buses scheduled right now.</Text>
      ) : null}
      {lastUpdated ? (
        <Text style={styles.updatedText}>
          Updated {formatClock(lastUpdated)} · refreshes every 12s · LTA
          DataMall
        </Text>
      ) : null}
    </>
  );

  const renderNearbyContent = () => {
    if (!center) {
      return (
        <Text style={styles.listHint}>
          {directoryStatus === 'ready'
            ? 'Select a stop or tap the compass on the map to center here.'
            : 'Loading nearby stops…'}
        </Text>
      );
    }
    if (!nearbyStops.length) {
      return (
        <Text style={styles.listHint}>
          No stops within {NEARBY_RADIUS_M} m of the map centre. Tap the
          compass to use your location.
        </Text>
      );
    }
    return nearbyStops
      .slice(0, 20)
      .map((stop) =>
        renderStopListRow(
          stop,
          [stop.road, formatDistance(stop.distance)].filter(Boolean).join(' · '),
        ),
      );
  };

  const renderFavoritesContent = () => {
    if (!stops.length) {
      return (
        <Text style={styles.listHint}>
          No favorites yet. Tap the heart on any stop to pin it here.
        </Text>
      );
    }
    return stops.map((stop) => renderStopListRow(stop, stop.road || ''));
  };

  const renderSearchContent = () => {
    if (!query.trim()) {
      return (
        <Text style={styles.listHint}>
          Search any Singapore bus stop by name, road, or 5-digit code.
        </Text>
      );
    }
    // sw291: never block on the directory download - local/seed
    // matches (and live results) render immediately above; the
    // hints below only show when nothing loaded matches yet.
    if (searchResults.length) {
      return searchResults.map((stop) =>
        renderStopListRow(stop, stop.road || ''),
      );
    }
    if (directoryStatus === 'error') {
      return (
        <View style={styles.searchStatusRow}>
          <Text style={styles.searchError}>
            Could not load the stop directory.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry stop directory"
            hitSlop={6}
            onPress={() => setDirectoryStatus('idle')}
            style={styles.retryBtn}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      );
    }
    const stillLoading =
      directoryStatus === 'loading' || directoryStatus === 'idle';
    return (
      <Text style={styles.listHint}>
        {stillLoading
          ? `No loaded stops match “${query.trim()}” yet.`
          : `No stops match “${query.trim()}”.`}
      </Text>
    );
  };

  const renderContent = () => {
    if (contentView === 'nearby') return renderNearbyContent();
    if (contentView === 'favorites') return renderFavoritesContent();
    if (contentView === 'search') return renderSearchContent();
    return renderArrivalsContent();
  };

  const plottedStatusText = plottedKey
    ? routeStatus === 'loading'
      ? `Service ${plottedKey.no} · plotting route…`
      : routeStatus === 'ready'
        ? `Service ${plottedKey.no} · route + live buses`
        : `Service ${plottedKey.no} · route unavailable`
    : null;

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close bus timings"
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[
            styles.sheetWrap,
            Platform.OS === 'web' ? { paddingBottom: keyboardHeight } : null,
          ]}
          pointerEvents="box-none"
        >
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.sheetAnimated,
              {
                transform: [
                  {
                    translateY: Animated.add(
                      panY,
                      enter.interpolate({
                        inputRange: [0, 1],
                        outputRange: [24, 0],
                      }),
                    ),
                  },
                  {
                    scale: enter.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.94, 1],
                    }),
                  },
                ],
                opacity: enter.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.5, 1],
                }),
                transformOrigin: '100% 100%',
              },
            ]}
          >
            <View style={[styles.sheet, { height: '100%', width: '100%' }]}>
              {!stopsLoaded ? (
                <View style={styles.loadingWrap}>
                  <ActivityIndicator size="large" color={ACCENT_BRIGHT} />
                  <Text style={styles.loadingText}>Loading stops…</Text>
                </View>
              ) : (
                <>
                  <View
                    {...panHandlers}
                    style={[
                      styles.headerBar,
                      // sw258: sheet bleeds under the Dynamic Island;
                      // header content pads by the real inset.
                      { paddingTop: insets.top + spacing.md },
                    ]}
                  >
                    <Text style={styles.headerTitle}>SG BUS</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Close bus timings"
                      hitSlop={8}
                      onPress={onClose}
                      style={styles.closeBtn}
                    >
                      <Ionicons name="close" size={21} color={TX_DIM} />
                    </Pressable>
                  </View>

                  {/* sw276: swipe-dismiss (panHandlers) lives only on
                      the header bar above; the map frame below never
                      intercepts wheel/trackpad/pointer-drag events. */}
                  <View style={styles.mapWrap} dataSet={{ mapFrame: true }}>
                    {isWeb ? (
                      React.createElement('iframe', {
                        ref: (el) => {
                          iframeRef.current = el;
                        },
                        srcDoc: MAP_HTML,
                        onLoad: () => postStateToMap(),
                        title: 'Bus stop map',
                        style: {
                          border: '0',
                          width: '100%',
                          height: '100%',
                          display: 'block',
                        },
                      })
                    ) : (
                      <View style={styles.mapFallback}>
                        <Ionicons
                          name="map-outline"
                          size={36}
                          color={TX_FAINT}
                        />
                        <Text style={styles.mapFallbackText}>
                          Map is available in the web app.
                        </Text>
                      </View>
                    )}
                    {plottedStatusText ? (
                      <View pointerEvents="none" style={styles.mapChip}>
                        <Text style={styles.mapChipText} numberOfLines={1}>
                          {plottedStatusText}
                          {gpsMissing ? ' · GPS not active' : ''}
                        </Text>
                      </View>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Center map on my location"
                      disabled={locating}
                      onPress={handleNearMe}
                      style={({ pressed }) => [
                        styles.nearMeFab,
                        pressed && styles.pressed,
                      ]}
                    >
                      {locating ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Ionicons
                          name="locate-outline"
                          size={21}
                          color="#FFFFFF"
                        />
                      )}
                    </Pressable>
                  </View>

                  {servicePopup ? (
                    <View style={styles.popupBackdrop} pointerEvents="box-none">
                      <Pressable
                        style={styles.popupScrim}
                        accessibilityRole="button"
                        accessibilityLabel="Close bus actions"
                        onPress={closeServicePopup}
                      />
                      <Animated.View
                        style={[
                          styles.servicePopup,
                          {
                            opacity: popupAnim,
                            transform: [
                              {
                                scale: popupAnim.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [0.82, 1],
                                }),
                              },
                              {
                                translateY: popupAnim.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [14, 0],
                                }),
                              },
                            ],
                          },
                        ]}
                      >
                        <View style={styles.popupHeader}>
                          <Text style={styles.popupTitle} numberOfLines={1}>
                            Bus {servicePopup.service?.no || ''}
                            {selectedStop?.label || selectedCode
                              ? ` · ${selectedStop?.label || selectedCode}`
                              : ''}
                          </Text>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Close bus actions"
                            hitSlop={8}
                            onPress={closeServicePopup}
                            style={styles.popupClose}
                          >
                            <Ionicons name="close" size={18} color={palette.text} />
                          </Pressable>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Track bus"
                          onPress={handleTrackBus}
                          style={({ pressed }) => [
                            styles.popupBtn,
                            styles.popupBtnPrimary,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Ionicons name="bus-outline" size={19} color="#FFFFFF" />
                          <Text style={[styles.popupBtnText, styles.popupBtnTextPrimary]}>
                            Track bus
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Bus route"
                          onPress={handleShowRoute}
                          style={({ pressed }) => [
                            styles.popupBtn,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Ionicons
                            name="map-outline"
                            size={19}
                            color={palette.accentText}
                          />
                          <Text style={styles.popupBtnText}>Bus route</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            nearbyAlarm?.no ===
                            String(servicePopup.service?.no || '')
                              ? 'Cancel alarm'
                              : 'Ring when nearby'
                          }
                          onPress={handleToggleRing}
                          style={({ pressed }) => [
                            styles.popupBtn,
                            nearbyAlarm?.no ===
                              String(servicePopup.service?.no || '') &&
                              styles.popupBtnActive,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Ionicons
                            name={
                              nearbyAlarm?.no ===
                              String(servicePopup.service?.no || '')
                                ? 'notifications'
                                : 'notifications-outline'
                            }
                            size={19}
                            color={
                              nearbyAlarm?.no ===
                              String(servicePopup.service?.no || '')
                                ? palette.danger
                                : palette.accentText
                            }
                          />
                          <Text
                            style={[
                              styles.popupBtnText,
                              nearbyAlarm?.no ===
                                String(servicePopup.service?.no || '') &&
                                styles.popupBtnTextActive,
                            ]}
                          >
                            {nearbyAlarm?.no ===
                            String(servicePopup.service?.no || '')
                              ? 'Cancel alarm'
                              : 'Ring when nearby'}
                          </Text>
                        </Pressable>
                      </Animated.View>
                    </View>
                  ) : null}

                  <View style={styles.panel}>
                    <View style={styles.tabBar}>
                      {TABS.map((tab) => {
                        const isActive = activeTab === tab.id;
                        return (
                          <Pressable
                            key={tab.id}
                            accessibilityRole="button"
                            accessibilityLabel={`${tab.label} tab`}
                            accessibilityState={{ selected: isActive }}
                            onPress={() => handleTabPress(tab.id)}
                            style={[
                              styles.tabBtn,
                              isActive
                                ? styles.tabBtnActive
                                : styles.tabBtnInactive,
                            ]}
                          >
                            <Ionicons
                              name={
                                isActive ? tab.icon : tab.iconOutline
                              }
                              size={19}
                              color={isActive ? ACCENT : TX_FAINT}
                            />
                            <Text
                              style={[
                                styles.tabLabel,
                                isActive && styles.tabLabelActive,
                              ]}
                            >
                              {tab.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={styles.searchBar}>
                      <Ionicons
                        name="search-outline"
                        size={18}
                        color={TX_FAINT}
                        style={styles.searchIcon}
                      />
                      <TextInput
                        ref={searchInputRef}
                        keyboardAppearance="dark"
                        inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                        placeholder="Search stop name, road, or code"
                        placeholderTextColor={TX_FAINT}
                        value={query}
                        onChangeText={setQuery}
                        onFocus={() => {
                          setActiveTab('search');
                          setContentView('search');
                        }}
                        style={styles.searchInput}
                        accessibilityLabel="Search bus stops"
                        returnKeyType="search"
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                      {query ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Clear search"
                          hitSlop={6}
                          onPress={() => setQuery('')}
                          style={styles.searchClear}
                        >
                          <Ionicons name="close" size={13} color={TX_DIM} />
                        </Pressable>
                      ) : null}
                    </View>

                    {locationError ? (
                      <Text style={styles.locationError}>{locationError}</Text>
                    ) : null}

                    {locationToast ? (
                      <View style={styles.locationToast}>
                        <Text style={styles.locationToastText}>{locationToast}</Text>
                      </View>
                    ) : null}

                    {selectedStop ? (
                      <View style={styles.stopHeader}>
                        <View style={styles.initialsBadge}>
                          <Text style={styles.initialsBadgeText}>
                            {initialsForStop(selectedStop.label)}
                          </Text>
                        </View>
                        <View style={styles.stopHeaderMain}>
                          {/* sw293: stop number shares the name line */}
                          <View style={styles.stopHeaderNameRow}>
                            <Text style={styles.stopHeaderName} numberOfLines={1}>
                              {selectedStop.label}
                            </Text>
                            <Text style={styles.stopHeaderCode}>{selectedStop.code}</Text>
                          </View>
                          {selectedStop.road ? (
                            <Text style={styles.stopHeaderSub} numberOfLines={1}>
                              {selectedStop.road}
                            </Text>
                          ) : null}
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Refresh bus arrivals"
                          disabled={loading}
                          hitSlop={6}
                          onPress={() => fetchArrivals(selectedCode)}
                          style={styles.headerRefreshBtn}
                        >
                          {loading ? (
                            <ActivityIndicator size="small" color={ACCENT_BRIGHT} />
                          ) : (
                            <Ionicons
                              name="refresh-outline"
                              size={18}
                              color={ACCENT_BRIGHT}
                            />
                          )}
                        </Pressable>
                        <View style={styles.livePill}>
                          <View style={styles.liveDot} />
                          <Text style={styles.liveText}>LIVE</Text>
                        </View>
                        {dataSource ? (
                          <View style={styles.sourcePill}>
                            <Text
                              style={[
                                styles.sourceText,
                                dataSource === 'LTA DIRECT' &&
                                  styles.sourceTextDirect,
                              ]}
                              numberOfLines={1}
                            >
                              {dataSource}
                            </Text>
                          </View>
                        ) : null}
                        {renderHeartButton(selectedStop, 23)}
                      </View>
                    ) : selectedCode ? (
                      <Text style={styles.stopHeaderFallback}>
                        Stop {selectedCode}
                      </Text>
                    ) : (
                      <Text style={styles.listHint}>
                        Search below or tap the compass to find stops near
                        you.
                      </Text>
                    )}

                    <ScrollView
                      dataSet={{ modalScroll: true }}
                      style={[styles.listScroll, MODAL_SCROLL_WEB_STYLE]}
                      contentContainerStyle={[
                        styles.listContent,
                        { paddingBottom: Math.max(insets.bottom, 12) + spacing.lg },
                      ]}
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator={false}
                    >
                      {renderContent()}
                    </ScrollView>
                  </View>
                </>
              )}
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
  // sw257: Singabus-style chrome is fixed dark in both themes.
  const isLight = palette === paletteLight;
  return StyleSheet.create({
    backdropWrap: {
      flex: 1,
      zIndex: 999,
      elevation: 999,
    },
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
      zIndex: 1,
    },
    sheetWrap: {
      flex: 1,
      justifyContent: 'flex-end',
      zIndex: 2,
    },
    sheetAnimated: {
      flex: 1,
    },
    sheet: {
      width: '100%',
      maxWidth: 640,
      alignSelf: 'center',
      flex: 1,
      flexShrink: 1,
      backgroundColor: isLight ? SHEET_BG : SHEET_BG,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      overflow: 'hidden',
    },
    loadingWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      backgroundColor: SHEET_BG,
    },
    loadingText: {
      fontSize: 14,
      color: TX_FAINT,
    },
    headerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
      backgroundColor: SHEET_BG,
    },
    headerTitle: {
      fontSize: 19,
      fontWeight: '800',
      letterSpacing: 0.8,
      color: ACCENT_BRIGHT,
    },
    closeBtn: {
      marginLeft: 'auto',
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: PANEL_SURFACE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mapWrap: {
      flex: 44,
      minHeight: 180,
      position: 'relative',
      backgroundColor: '#101114',
      overflow: 'hidden',
    },
    mapFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
    },
    mapFallbackText: {
      fontSize: 14,
      fontWeight: '600',
      color: TX_DIM,
      textAlign: 'center',
    },
    mapChip: {
      position: 'absolute',
      top: 12,
      left: 12,
      backgroundColor: 'rgba(17, 18, 21, 0.88)',
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      maxWidth: '70%',
    },
    mapChipText: {
      fontSize: 11,
      fontWeight: '600',
      color: ACCENT_BRIGHT,
    },
    nearMeFab: {
      position: 'absolute',
      right: 12,
      bottom: 14,
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: ACCENT,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.14)',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 6,
      zIndex: 5,
    },
    panel: {
      flex: 56,
      minHeight: 0,
      backgroundColor: PANEL_BG,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: HAIRLINE,
    },
    tabBar: {
      flexDirection: 'row',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: HAIRLINE,
    },
    tabBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 11,
      borderBottomWidth: 2.5,
    },
    tabBtnActive: {
      borderBottomColor: ACCENT,
    },
    tabBtnInactive: {
      borderBottomColor: 'transparent',
    },
    tabLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: TX_FAINT,
    },
    tabLabelActive: {
      color: ACCENT,
      fontWeight: '700',
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: PANEL_SURFACE,
      borderRadius: 12,
      marginHorizontal: spacing.lg,
      marginTop: spacing.md,
      paddingHorizontal: spacing.md,
      minHeight: 44,
    },
    searchIcon: {
      marginRight: spacing.sm,
    },
    searchInput: {
      flex: 1,
      fontSize: 15,
      color: TX,
      paddingVertical: spacing.sm,
    },
    searchClear: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: '#2C2C2E',
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: spacing.sm,
    },
    locationError: {
      fontSize: 12,
      color: palette.danger,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
    },
    locationToast: {
      marginHorizontal: spacing.lg,
      marginTop: spacing.sm,
      marginBottom: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.lg,
      backgroundColor: '#2C2C2E',
      alignSelf: 'flex-start',
    },
    locationToastText: {
      fontSize: 12,
      color: TX_DIM,
    },
    stopHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: HAIRLINE,
    },
    initialsBadge: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: ACCENT,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    initialsBadgeText: {
      fontSize: 16,
      fontWeight: '800',
      color: '#FFFFFF',
    },
    initialsBadgeSmall: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: PANEL_SURFACE,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    initialsBadgeSmallText: {
      fontSize: 12,
      fontWeight: '700',
      color: TX_DIM,
    },
    stopHeaderMain: {
      flex: 1,
      gap: 2,
    },
    stopHeaderName: {
      fontSize: 17,
      fontWeight: '700',
      color: TX,
      flexShrink: 1,
    },
    stopHeaderNameRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    stopHeaderCode: {
      fontSize: 13,
      fontWeight: '700',
      color: ACCENT_BRIGHT,
      flexShrink: 0,
    },
    stopHeaderSub: {
      fontSize: 12,
      color: TX_FAINT,
    },
    stopHeaderFallback: {
      fontSize: 15,
      fontWeight: '600',
      color: TX,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    headerRefreshBtn: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    livePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: 'rgba(48, 209, 88, 0.16)',
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    liveDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: '#30D158',
    },
    liveText: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.5,
      color: '#30D158',
    },
    sourcePill: {
      backgroundColor: PANEL_SURFACE,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    sourceText: {
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 0.5,
      color: TX_FAINT,
    },
    sourceTextDirect: {
      color: '#30D158',
    },
    heartBtn: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
    },
    listScroll: {
      flex: 1,
      flexShrink: 1,
    },
    listContent: {
      paddingBottom: spacing.lg,
    },
    listHint: {
      fontSize: 13,
      lineHeight: 18,
      color: TX_FAINT,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.lg,
    },
    stopListRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: HAIRLINE,
    },
    stopListMain: {
      flex: 1,
      gap: 2,
    },
    stopListName: {
      fontSize: 15,
      fontWeight: '600',
      color: TX,
      flexShrink: 1,
    },
    stopListNameRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: spacing.sm,
    },
    stopListNameSelected: {
      color: ACCENT_BRIGHT,
    },
    stopListSub: {
      fontSize: 12,
      color: TX_FAINT,
    },
    stopListCode: {
      fontSize: 12,
      fontWeight: '600',
      color: TX_FAINT,
      flexShrink: 0,
    },
    searchStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.lg,
    },
    searchError: {
      flex: 1,
      fontSize: 13,
      color: palette.danger,
    },
    retryBtn: {
      backgroundColor: PANEL_SURFACE,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
    },
    retryBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: ACCENT_BRIGHT,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: palette.dangerSoft,
      borderRadius: radius.lg,
      marginHorizontal: spacing.lg,
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    errorIcon: {
      marginRight: spacing.sm,
    },
    errorText: {
      flex: 1,
      fontSize: 13,
      fontWeight: '500',
      color: palette.danger,
    },
    centerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.lg,
    },
    loadingTextInline: {
      fontSize: 14,
      color: TX_FAINT,
    },
    emptyArrivals: {
      fontSize: 14,
      color: TX_FAINT,
      textAlign: 'center',
      paddingVertical: spacing.lg,
    },
    popupBackdrop: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 60,
      justifyContent: 'flex-end',
      paddingHorizontal: spacing.lg,
      paddingBottom: 88,
    },
    popupScrim: {
      ...StyleSheet.absoluteFillObject,
    },
    servicePopup: {
      backgroundColor: palette.surface3,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.xl,
      padding: spacing.md,
      gap: spacing.sm,
      shadowColor: '#000000',
      shadowOpacity: 0.5,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 12,
    },
    popupHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingBottom: spacing.xs,
    },
    popupTitle: {
      flex: 1,
      fontSize: 15,
      fontWeight: '700',
      color: palette.text,
    },
    popupClose: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    popupBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      paddingVertical: 12,
      paddingHorizontal: spacing.md,
    },
    popupBtnPrimary: {
      backgroundColor: ACCENT,
      borderColor: 'transparent',
    },
    popupBtnActive: {
      borderColor: palette.danger,
    },
    popupBtnText: {
      fontSize: 15,
      fontWeight: '600',
      color: palette.text,
    },
    popupBtnTextPrimary: {
      color: '#FFFFFF',
    },
    popupBtnTextActive: {
      color: palette.danger,
    },
    alarmBanner: {
      backgroundColor: '#FF3B30',
      borderColor: 'transparent',
    },
    alarmBannerText: {
      color: '#FFFFFF',
      fontWeight: '600',
    },
    serviceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 11,
      paddingLeft: spacing.md,
      paddingRight: spacing.lg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: HAIRLINE,
      borderLeftWidth: 3,
      borderLeftColor: 'transparent',
    },
    serviceRowPlotted: {
      borderLeftColor: ACCENT,
      backgroundColor: 'rgba(37, 99, 235, 0.10)',
    },
    serviceNoCell: {
      width: '26%',
      flexShrink: 0,
      paddingRight: spacing.sm,
    },
    serviceNoText: {
      fontSize: 22,
      fontWeight: '800',
      color: TX,
    },
    arrivalsCell: {
      flex: 1,
      flexDirection: 'row',
    },
    arrivalSlot: {
      flex: 1,
      gap: 3,
    },
    arrivalTopLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    arrivalNumber: {
      fontSize: 16,
      fontWeight: '700',
      color: TX,
    },
    arrivalNumberScheduled: {
      color: TX_FAINT,
      fontWeight: '600',
    },
    deckLabel: {
      fontSize: 11,
      color: TX_FAINT,
    },
    pressed: {
      opacity: 0.75,
    },
    updatedText: {
      fontSize: 11,
      color: TX_FAINT,
      textAlign: 'center',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
    },
  });
}

const stylesDark = createStyles(paletteDark);
const stylesLight = createStyles(paletteLight);
