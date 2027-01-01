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
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  palette as paletteDark,
  paletteLight,
  radius,
  spacing,
  useTheme,
} from '../theme';
import SheetHeader from './SheetHeader';
import AccentGlossFill from './AccentGlossFill';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import useKeyboardHeight, {
  useSheetMaxHeight,
  MODAL_SCROLL_WEB_STYLE,
} from '../hooks/useKeyboardHeight';
import { readSavedBusStops, writeSavedBusStops } from '../data/localStore';

// sw253/sw255: full SG bus tracker. Favorite stops persist under
// @ischedule/busStops/v1; arrivals come from the BusRouter SG
// ArriveLa2 proxy (LTA DataMall); the searchable stop directory
// and per-service route polylines come from BusRouter's published
// data files. On web the dark map is a Leaflet iframe (srcDoc)
// fed over postMessage; pin taps post back the stop code.
const STOPS_DIRECTORY_URL = 'https://data.busrouter.sg/v1/stops.min.json';
const ROUTES_URL = 'https://data.busrouter.sg/v1/routes.min.json';
const arrivalsUrlFor = (code) =>
  `https://arrivelah2.busrouter.sg/?id=${encodeURIComponent(code)}`;
const REFRESH_INTERVAL_MS = 15000;
const NEARBY_RADIUS_M = 600;

const LOAD_COLORS = {
  SEA: '#30D158',
  SDA: '#FF9F0A',
  LSD: '#FF453A',
};
const LOAD_LABELS = {
  SEA: 'Seats available',
  SDA: 'Standing available',
  LSD: 'Limited standing',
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

// data.busrouter.sg stops format: { code: [lng, lat, name, road] }
function normalizeDirectory(json) {
  if (!json || typeof json !== 'object') return [];
  const list = [];
  for (const [code, entry] of Object.entries(json)) {
    if (!Array.isArray(entry)) continue;
    const label = String(entry[2] || '').trim();
    const road = String(entry[3] || '').trim();
    if (!label && !road) continue;
    list.push({
      code: String(code),
      label: label || String(code),
      road,
      lat: finiteNumber(entry[1]),
      lng: finiteNumber(entry[0]),
    });
  }
  return list;
}

let directoryCache = null;
let directoryPromise = null;

async function loadStopsDirectory() {
  if (directoryCache) return directoryCache;
  if (!directoryPromise) {
    directoryPromise = fetch(STOPS_DIRECTORY_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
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

function rankDirectoryResults(list, query, savedCodes) {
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
      a.label.localeCompare(b.label) ||
      a.code.localeCompare(b.code),
  );
  return scored.slice(0, 15).map((entry) => entry.stop);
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

// sw256: countdown strictly from the ISO arrival timestamp
// (never the proxy's static duration_ms, which drifts as its
// cache ages). "Arr" while arrival is within
// [-45000ms, 60000ms] (bus at the bay, slightly overdue ok);
// older than -45000ms or no timestamp reads "-".
const ARR_DUE_EARLY_MS = -45000;
const ARR_DUE_LATE_MS = 60000;

function arrivalInfo(bus, nowMs) {
  const dash = { label: '—', mins: null, arrivalMs: null };
  if (!bus || typeof bus !== 'object') return dash;
  const rawTime = bus.time || bus.estimatedArrival || bus.EstimatedArrival;
  const arrivalMs = rawTime ? Date.parse(rawTime) : NaN;
  if (!Number.isFinite(arrivalMs)) return dash;
  const diff = arrivalMs - nowMs;
  if (diff < ARR_DUE_EARLY_MS) return dash;
  if (diff <= ARR_DUE_LATE_MS) return { label: 'Arr', mins: 0, arrivalMs };
  const mins = Math.floor(diff / 60000);
  return { label: `${mins} min`, mins, arrivalMs };
}

// monitored === 0 means the bus has not left the interchange yet
// (static schedule estimate, no live GPS) - prefix with "~".
function isScheduledBus(bus) {
  return Number(bus?.monitored) === 0;
}

function arrivalLabel(bus, nowMs) {
  const { label } = arrivalInfo(bus, nowMs);
  if (label === '—') return label;
  return isScheduledBus(bus) ? `~${label}` : label;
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
  html, body, #map { height: 100%; margin: 0; background: #101114; }
  .stop-pin {
    width: 14px; height: 14px; border-radius: 50%;
    background: #FFFFFF; border: 2px solid #2563EB;
    box-shadow: 0 1px 4px rgba(0,0,0,0.6);
  }
  .stop-pin.selected { background: #2563EB; border-color: #FFFFFF; width: 17px; height: 17px; }
  .stop-pin.fav { background: #FFD60A; border-color: #8a6d00; }
  .bus-pin {
    width: 30px; height: 30px; border-radius: 50%;
    background: rgba(37, 99, 235, 0.92); border: 2px solid #FFFFFF;
    display: flex; align-items: center; justify-content: center;
    font-size: 16px; line-height: 1;
    box-shadow: 0 0 0 0 rgba(94, 147, 255, 0.7);
    animation: pulse 1.6s infinite;
  }
  @keyframes pulse {
    0% { box-shadow: 0 0 0 0 rgba(94, 147, 255, 0.55); }
    70% { box-shadow: 0 0 0 12px rgba(94, 147, 255, 0); }
    100% { box-shadow: 0 0 0 0 rgba(94, 147, 255, 0); }
  }
  .leaflet-popup-content { font-family: -apple-system, system-ui, sans-serif; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', {
    zoomControl: true,
    scrollWheelZoom: false,
    attributionControl: true
  }).setView([1.3521, 103.8198], 12);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: 'abcd',
    maxZoom: 19
  }).addTo(map);

  var primaryTiles = L.tileLayer('https://onemap.gov.sg/maps/tiles/Night/{z}/{x}/{y}.png', {
    attribution: 'OneMap &copy; SLA',
    maxZoom: 19
  }).addTo(map);
  var fallbackShown = false;
  primaryTiles.on('tileerror', function () {
    if (!fallbackShown) { fallbackShown = true; primaryTiles.remove(); }
  });

  var stopsLayer = L.layerGroup().addTo(map);
  var routesLayer = L.layerGroup().addTo(map);
  var busesLayer = L.layerGroup().addTo(map);
  var userLayer = L.layerGroup().addTo(map);
  var lastCenterKey = '';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderState(state) {
    if (!state) return;

    routesLayer.clearLayers();
    (state.routeLines || []).forEach(function (line) {
      if (line && line.length > 1) {
        L.polyline(line, { color: '#5E93FF', weight: 4, opacity: 0.85 }).addTo(routesLayer);
      }
    });

    stopsLayer.clearLayers();
    (state.stops || []).forEach(function (stop) {
      var cls = 'stop-pin' + (stop.selected ? ' selected' : '') + (!stop.selected && stop.favorite ? ' fav' : '');
      var icon = L.divIcon({ className: '', html: '<div class="' + cls + '"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });
      var marker = L.marker([stop.lat, stop.lng], { icon: icon }).addTo(stopsLayer);
      marker.bindPopup('<b>' + esc(stop.label) + '</b><br>' + esc(stop.road) + ' &middot; Stop ' + esc(stop.code));
      marker.on('click', function () {
        window.parent.postMessage({ type: 'bus-stop-pick', code: String(stop.code) }, '*');
      });
    });

    busesLayer.clearLayers();
    (state.buses || []).forEach(function (bus) {
      var icon = L.divIcon({ className: '', html: '<div class="bus-pin">\\u{1F68C}</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
      var marker = L.marker([bus.lat, bus.lng], { icon: icon }).addTo(busesLayer);
      if (bus.label) marker.bindPopup('<b>' + esc(bus.label) + '</b>');
    });

    userLayer.clearLayers();
    if (state.userLocation) {
      L.circleMarker([state.userLocation.lat, state.userLocation.lng], {
        radius: 8, color: '#FFFFFF', weight: 2, fillColor: '#30D158', fillOpacity: 1
      }).addTo(userLayer);
    }

    if (state.center) {
      var key = state.center.lat.toFixed(5) + ',' + state.center.lng.toFixed(5);
      if (key !== lastCenterKey) {
        lastCenterKey = key;
        map.setView([state.center.lat, state.center.lng], 17, { animate: true });
      }
    }
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'bus-map-state') renderState(data);
  });

  window.parent.postMessage({ type: 'bus-map-ready' }, '*');
</script>
</body>
</html>`;

export default function BusTimingsSheet({ visible, onClose }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const sheetMaxHeight = useSheetMaxHeight();
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);
  const isWeb = Platform.OS === 'web';

  const [stops, setStops] = useState([]);
  const [stopsLoaded, setStopsLoaded] = useState(false);
  const [selectedCode, setSelectedCode] = useState(null);
  const [editMode, setEditMode] = useState(false);

  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const fetchSeqRef = useRef(0);

  const [query, setQuery] = useState('');
  const [directory, setDirectory] = useState(null);
  const [directoryStatus, setDirectoryStatus] = useState('idle'); // idle|loading|ready|error

  const [userLocation, setUserLocation] = useState(null);
  const [nearMe, setNearMe] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState(null);

  const [plottedKey, setPlottedKey] = useState(null); // { no, index }
  const [routeLines, setRouteLines] = useState([]);
  const [routeStatus, setRouteStatus] = useState('idle'); // idle|loading|ready|none

  const scrollRef = useRef(null);
  const iframeRef = useRef(null);
  const mapReadyRef = useRef(false);
  const [mapReadyTick, setMapReadyTick] = useState(0);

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

  // Simpler selection default: keep any previous selection, else
  // fall back to the first favorite once stops load.
  useEffect(() => {
    if (!visible || !stopsLoaded) return;
    setSelectedCode((prev) => {
      if (prev) return prev;
      return stops[0]?.code || null;
    });
  }, [visible, stopsLoaded, stops]);

  // Fresh sheet state on open: no edit mode, no leftover search.
  useEffect(() => {
    if (!visible) return;
    setEditMode(false);
    setQuery('');
    setNearMe(false);
    setPlottedKey(null);
    setRouteLines([]);
    setRouteStatus('idle');
  }, [visible]);

  const fetchArrivals = useCallback(async (code) => {
    if (!code) return;
    const seq = (fetchSeqRef.current += 1);
    setLoading(true);
    try {
      let data = null;
      // sw256: on web, prefer the direct LTA DataMall proxy
      // (api/bus-arrival.js; needs LTA_API_KEY server-side). Any
      // failure - not configured, 4xx/5xx, offline preview -
      // falls back automatically to the BusRouter ArriveLa2 proxy.
      if (Platform.OS === 'web') {
        try {
          const proxied = await fetch(
            `/api/bus-arrival?code=${encodeURIComponent(code)}&_t=${Date.now()}`,
            { cache: 'no-store' },
          );
          if (proxied.ok) {
            const parsed = await proxied.json();
            if (Array.isArray(parsed?.services)) data = parsed;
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

  // Fetch on selection/open, then auto-refresh every 15s while open.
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
  // down smoothly between polls instead of jumping every 15s.
  useEffect(() => {
    if (!visible) return undefined;
    const ticker = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(ticker);
  }, [visible]);

  // Directory loads lazily on first open/search and is then cached
  // for the session (module-level), powering search + map pins.
  useEffect(() => {
    if (!visible || directoryStatus !== 'idle') return undefined;
    let cancelled = false;
    setDirectoryStatus('loading');
    loadStopsDirectory()
      .then((list) => {
        if (cancelled) return;
        setDirectory(list);
        setDirectoryStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setDirectoryStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [visible, directoryStatus]);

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
      // Saved entries may predate coords; enrich from directory.
      const fromDirectory = directoryByCode.get(selectedCode);
      const coords = stopCoords(saved) || stopCoords(fromDirectory);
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

  const center = useMemo(() => {
    if (nearMe && userLocation) return userLocation;
    return selectedCoords;
  }, [nearMe, selectedCoords, userLocation]);

  const nearbyStops = useMemo(() => {
    if (!center || !directory) return [];
    return directory
      .map((entry) => {
        const coords = stopCoords(entry);
        if (!coords) return null;
        const distance = haversineMeters(center, coords);
        return distance <= NEARBY_RADIUS_M ? { ...entry, distance } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 20);
  }, [center, directory]);

  const searchResults = useMemo(
    () =>
      directory && query.trim()
        ? rankDirectoryResults(directory, query, savedCodes)
        : [],
    [directory, query, savedCodes],
  );

  const plottedService = useMemo(() => {
    if (!plottedKey) return null;
    const direct = services[plottedKey.index];
    if (direct && String(direct?.no) === plottedKey.no) return direct;
    return services.find((s) => String(s?.no) === plottedKey.no) || null;
  }, [plottedKey, services]);

  const plottedBuses = useMemo(() => {
    if (!plottedService) return [];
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
      .filter(Boolean);
  }, [nowTick, plottedService]);

  const gpsMissing = Boolean(
    plottedKey && plottedService && plottedBuses.length === 0,
  );

  const hasScheduledEstimate = useMemo(
    () =>
      services.some((service) =>
        [service?.next, service?.next2, service?.next3].some((bus) =>
          isScheduledBus(bus),
        ),
      ),
    [services],
  );

  const selectStop = useCallback((code) => {
    if (!code) return;
    setSelectedCode(code);
    setNearMe(false);
    setPlottedKey(null);
    setRouteLines([]);
    setRouteStatus('idle');
  }, []);

  const persistStops = useCallback(async (next) => {
    setStops(next);
    await writeSavedBusStops(next);
  }, []);

  const toggleFavorite = useCallback(
    async (stopLike) => {
      const code = String(stopLike?.code || '').trim();
      if (!code) return;
      if (savedCodes.has(code)) {
        await persistStops(stops.filter((stop) => stop.code !== code));
      } else {
        const fromDirectory = directoryByCode.get(code);
        const source = { ...fromDirectory, ...stopLike };
        const lat = finiteNumber(source.lat);
        const lng = finiteNumber(source.lng);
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

  const handleRemoveStop = useCallback(
    async (code) => {
      await persistStops(stops.filter((stop) => stop.code !== code));
      if (!stops.filter((stop) => stop.code !== code).length) {
        setEditMode(false);
      }
    },
    [persistStops, stops],
  );

  const handleSelectSearchResult = useCallback(
    (entry) => {
      selectStop(entry.code);
      setQuery('');
    },
    [selectStop],
  );

  const handleNearMe = useCallback(() => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation
    ) {
      setLocationError("Location isn't available on this device.");
      return;
    }
    setLocating(true);
    setLocationError(null);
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
        setLocationError(geoError?.message || 'Could not get your location.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, []);

  const handleTapService = useCallback(
    async (service, index) => {
      const no = String(service?.no || '');
      setPlottedKey({ no, index });
      setRouteLines([]);
      setRouteStatus('loading');
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      try {
        const lines = await loadRouteLines(no);
        setRouteLines(lines);
        setRouteStatus(lines.length ? 'ready' : 'none');
      } catch (e) {
        setRouteLines([]);
        setRouteStatus('none');
      }
    },
    [],
  );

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
        selectStop(data.code);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [isWeb, selectStop, visible]);

  const mapPins = useMemo(
    () =>
      nearbyStops.map((stop) => ({
        code: stop.code,
        label: stop.label,
        road: stop.road,
        lat: stop.lat,
        lng: stop.lng,
        selected: stop.code === selectedCode,
        favorite: savedCodes.has(stop.code),
      })),
    [nearbyStops, savedCodes, selectedCode],
  );

  const mapStateKey = useMemo(
    () =>
      JSON.stringify({
        center,
        pins: mapPins,
        buses: plottedBuses,
        routeLines,
        userLocation: nearMe ? userLocation : null,
      }),
    [center, mapPins, nearMe, plottedBuses, routeLines, userLocation],
  );

  useEffect(() => {
    if (!visible || !isWeb || !mapReadyRef.current) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      {
        type: 'bus-map-state',
        center,
        stops: mapPins,
        buses: plottedBuses,
        routeLines,
        userLocation: nearMe ? userLocation : null,
      },
      '*',
    );
  }, [
    center,
    isWeb,
    mapPins,
    mapReadyTick,
    mapStateKey,
    nearMe,
    plottedBuses,
    routeLines,
    userLocation,
    visible,
  ]);

  const renderStarButton = (stopLike, size = 20) => {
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
        style={styles.starBtn}
      >
        <Ionicons
          name={isFav ? 'star' : 'star-outline'}
          size={size}
          color={isFav ? '#FFD60A' : palette.textFaint}
        />
      </Pressable>
    );
  };

  const renderServiceCard = (service, serviceIndex) => {
    const buses = [service?.next, service?.next2, service?.next3];
    const nextLoad = String(service?.next?.load || '').toUpperCase();
    const deck = String(service?.next?.type || '').toUpperCase();
    const isPlotted =
      plottedKey &&
      plottedKey.no === String(service?.no || '') &&
      plottedKey.index === serviceIndex;
    return (
      <Pressable
        key={`${service?.no || 'svc'}-${serviceIndex}`}
        accessibilityRole="button"
        accessibilityLabel={`Service ${service?.no || ''}. Tap to show live buses and route on the map`}
        accessibilityState={{ selected: Boolean(isPlotted) }}
        onPress={() => handleTapService(service, serviceIndex)}
        style={({ pressed }) => [
          styles.serviceCard,
          isPlotted && styles.serviceCardPlotted,
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.serviceHeader}>
          <View style={styles.serviceBadge}>
            <Text style={styles.serviceBadgeText}>{service?.no || '—'}</Text>
          </View>
          {deck === 'DD' || deck === 'SD' || deck === 'BD' ? (
            <View style={styles.deckBadge}>
              <Text style={styles.deckBadgeText}>{deck}</Text>
            </View>
          ) : null}
          {LOAD_COLORS[nextLoad] ? (
            <View style={styles.loadSummary}>
              <View
                style={[
                  styles.loadDot,
                  styles.loadDotLarge,
                  { backgroundColor: LOAD_COLORS[nextLoad] },
                ]}
              />
              <Text style={styles.loadSummaryText}>
                {LOAD_LABELS[nextLoad] || nextLoad}
              </Text>
            </View>
          ) : null}
          <Ionicons
            name="locate-outline"
            size={16}
            color={isPlotted ? palette.accentText : palette.textFaint}
            style={styles.serviceLocateIcon}
          />
        </View>
        <View style={styles.arrivalsRow}>
          {buses.map((bus, busIndex) => {
            const color = loadColorFor(bus);
            return (
              <View key={busIndex} style={styles.arrivalSlot}>
                <Text
                  style={[
                    styles.arrivalLabel,
                    busIndex === 0 && styles.arrivalLabelNext,
                    isScheduledBus(bus) && styles.arrivalLabelScheduled,
                  ]}
                  numberOfLines={1}
                >
                  {arrivalLabel(bus, nowTick)}
                </Text>
                <View style={styles.arrivalSlotMeta}>
                  <View
                    style={[
                      styles.loadDot,
                      { backgroundColor: color || palette.borderStrong },
                    ]}
                  />
                  <Text style={styles.arrivalSlotCaption}>
                    {busIndex === 0 ? 'Next' : busIndex === 1 ? 'After' : 'Later'}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      </Pressable>
    );
  };

  const renderMap = () => {
    if (isWeb) {
      return (
        <View style={styles.mapCard}>
          {React.createElement('iframe', {
            ref: (el) => {
              iframeRef.current = el;
            },
            srcDoc: MAP_HTML,
            title: 'Bus stop map',
            style: {
              border: '0',
              width: '100%',
              height: '100%',
              display: 'block',
            },
          })}
        </View>
      );
    }
    return (
      <View style={[styles.mapCard, styles.mapFallback]}>
        <Ionicons name="map-outline" size={36} color={palette.textFaint} />
        <Text style={styles.mapFallbackText}>Map is available in the web app.</Text>
        <Text style={styles.mapFallbackSub}>
          Nearby stops are listed below.
        </Text>
      </View>
    );
  };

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
            <View style={[styles.sheet, { maxHeight: sheetMaxHeight }]}>
              <BlurView
                intensity={55}
                tint={palette === paletteLight ? 'light' : 'dark'}
                style={styles.sheetBlur}
                pointerEvents="none"
              />
              <View {...panHandlers} style={styles.handleWrap}>
                <View style={styles.handle} />
              </View>
              <SheetHeader
                title="Live SG Bus Timings"
                onCancel={onClose}
                cancelAccessibilityLabel="Close bus timings"
              />
              <ScrollView
                ref={scrollRef}
                dataSet={{ modalScroll: true }}
                style={[styles.scroll, MODAL_SCROLL_WEB_STYLE]}
                contentContainerStyle={[
                  styles.scrollContent,
                  { paddingBottom: spacing.xl + insets.bottom },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {!stopsLoaded ? (
                  <Text style={styles.loadingText}>Loading stops…</Text>
                ) : (
                  <>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.pillsContent}
                    >
                      {stops.map((stop) => {
                        const isSelected = stop.code === selectedCode;
                        return (
                          <View
                            key={stop.code}
                            style={[
                              styles.stopPill,
                              isSelected && styles.stopPillSelected,
                            ]}
                          >
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`${stop.label}, stop ${stop.code}`}
                              accessibilityState={{ selected: isSelected }}
                              delayLongPress={350}
                              onLongPress={() => setEditMode(true)}
                              onPress={() => selectStop(stop.code)}
                              style={styles.stopPillMain}
                            >
                              <Text
                                style={[
                                  styles.stopPillCode,
                                  isSelected && styles.stopPillCodeSelected,
                                ]}
                              >
                                {stop.code}
                              </Text>
                              <Text
                                style={[
                                  styles.stopPillLabel,
                                  isSelected && styles.stopPillLabelSelected,
                                ]}
                                numberOfLines={1}
                              >
                                {stop.label}
                              </Text>
                            </Pressable>
                            {editMode ? (
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Remove stop ${stop.label}`}
                                hitSlop={6}
                                onPress={() => handleRemoveStop(stop.code)}
                                style={styles.stopPillRemove}
                              >
                                <Ionicons name="close" size={11} color={palette.danger} />
                              </Pressable>
                            ) : null}
                          </View>
                        );
                      })}
                      {!stops.length ? (
                        <Text style={styles.noStopsText}>
                          No favorite stops yet — search below to add one.
                        </Text>
                      ) : null}
                    </ScrollView>

                    <View style={styles.actionsRow}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Refresh bus arrivals"
                        disabled={loading || !selectedCode}
                        onPress={() => fetchArrivals(selectedCode)}
                        style={({ pressed }) => [
                          styles.refreshBtn,
                          styles.actionFlex,
                          pressed && styles.pressed,
                          (loading || !selectedCode) && styles.disabled,
                        ]}
                      >
                        <AccentGlossFill />
                        {loading ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Ionicons name="refresh-outline" size={18} color="#FFFFFF" />
                        )}
                        <Text style={styles.refreshBtnText}>
                          {loading ? 'Refreshing…' : 'Refresh'}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Center map on my location"
                        disabled={locating}
                        onPress={handleNearMe}
                        style={({ pressed }) => [
                          styles.nearMeBtn,
                          pressed && styles.pressed,
                          locating && styles.disabled,
                        ]}
                      >
                        {locating ? (
                          <ActivityIndicator size="small" color={palette.accentText} />
                        ) : (
                          <Ionicons
                            name="locate-outline"
                            size={18}
                            color={nearMe ? palette.accentText : palette.textDim}
                          />
                        )}
                        <Text
                          style={[
                            styles.nearMeBtnText,
                            nearMe && styles.nearMeBtnTextActive,
                          ]}
                        >
                          Near Me
                        </Text>
                      </Pressable>
                      {stops.length ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={editMode ? 'Done editing stops' : 'Edit favorite stops'}
                          onPress={() => setEditMode((v) => !v)}
                          style={({ pressed }) => [
                            styles.editBtn,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text style={styles.editBtnText}>
                            {editMode ? 'Done' : 'Edit'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {locationError ? (
                      <Text style={styles.locationError}>{locationError}</Text>
                    ) : null}
                    {editMode && stops.length ? (
                      <Text style={styles.editHint}>
                        Tap the × on a stop to remove it.
                      </Text>
                    ) : null}

                    <View style={styles.searchCard}>
                      <View style={styles.searchRow}>
                        <Ionicons
                          name="search-outline"
                          size={18}
                          color={palette.textFaint}
                          style={styles.searchIcon}
                        />
                        <TextInput
                          keyboardAppearance="dark"
                          inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                          placeholder="+ Add Stop — name, road or 5-digit code"
                          placeholderTextColor={palette.textFaint}
                          value={query}
                          onChangeText={setQuery}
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
                            hitSlop={8}
                            onPress={() => setQuery('')}
                            style={styles.searchClear}
                          >
                            <Ionicons name="close" size={18} color={palette.textFaint} />
                          </Pressable>
                        ) : null}
                      </View>
                      {query.trim() ? (
                        directoryStatus === 'loading' ||
                        directoryStatus === 'idle' ? (
                          <Text style={styles.searchStatus}>
                            Loading stop directory…
                          </Text>
                        ) : directoryStatus === 'error' ? (
                          <View style={styles.searchStatusRow}>
                            <Text style={styles.searchError}>
                              Could not load the stop directory.
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Retry loading stop directory"
                              hitSlop={6}
                              onPress={() => setDirectoryStatus('idle')}
                              style={styles.retryBtn}
                            >
                              <Text style={styles.retryBtnText}>Retry</Text>
                            </Pressable>
                          </View>
                        ) : searchResults.length ? (
                          searchResults.map((entry) => (
                            <View key={entry.code} style={styles.resultRow}>
                              <View style={styles.resultCodeBadge}>
                                <Text style={styles.resultCodeText}>{entry.code}</Text>
                              </View>
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`Show stop ${entry.label}, code ${entry.code}`}
                                onPress={() => handleSelectSearchResult(entry)}
                                style={({ pressed }) => [
                                  styles.resultMainPress,
                                  pressed && styles.pressed,
                                ]}
                              >
                                <Text style={styles.resultName} numberOfLines={1}>
                                  {entry.label}
                                </Text>
                                {entry.road ? (
                                  <Text style={styles.resultRoad} numberOfLines={1}>
                                    {entry.road}
                                  </Text>
                                ) : null}
                              </Pressable>
                              {renderStarButton(entry, 20)}
                            </View>
                          ))
                        ) : (
                          <Text style={styles.searchStatus}>
                            No stops match “{query.trim()}”.
                          </Text>
                        )
                      ) : null}
                    </View>

                    {renderMap()}

                    {plottedKey ? (
                      <Text style={styles.mapStatusText}>
                        {routeStatus === 'loading'
                          ? `Plotting service ${plottedKey.no}…`
                          : routeStatus === 'ready'
                            ? `Service ${plottedKey.no} route and live buses on the map.`
                            : `Service ${plottedKey.no} route unavailable right now.`}
                        {gpsMissing
                          ? ` Live GPS isn't available for ${plottedKey.no} right now.`
                          : ''}
                      </Text>
                    ) : null}

                    {center && directory ? (
                      <View style={styles.nearbySection}>
                        <Text style={styles.sectionHeading}>
                          {nearMe ? 'Stops near you' : 'Nearby stops'}
                        </Text>
                        {nearbyStops.length ? (
                          nearbyStops.slice(0, 12).map((stop) => {
                            const isSelected = stop.code === selectedCode;
                            return (
                              <View key={stop.code} style={styles.nearbyRow}>
                                <View style={styles.resultCodeBadge}>
                                  <Text style={styles.resultCodeText}>
                                    {stop.code}
                                  </Text>
                                </View>
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel={`Show stop ${stop.label}, code ${stop.code}`}
                                  accessibilityState={{ selected: isSelected }}
                                  onPress={() => selectStop(stop.code)}
                                  style={({ pressed }) => [
                                    styles.resultMainPress,
                                    pressed && styles.pressed,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.resultName,
                                      isSelected && styles.resultNameSelected,
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {stop.label}
                                  </Text>
                                  <Text style={styles.resultRoad} numberOfLines={1}>
                                    {stop.road ? `${stop.road} · ` : ''}
                                    {formatDistance(stop.distance)}
                                  </Text>
                                </Pressable>
                                {renderStarButton(stop, 20)}
                              </View>
                            );
                          })
                        ) : (
                          <Text style={styles.searchStatus}>
                            No stops within 600 m of the map centre.
                          </Text>
                        )}
                      </View>
                    ) : null}

                    {selectedStop ? (
                      <View style={styles.selectedStopRow}>
                        <Text style={styles.selectedStopLabel} numberOfLines={1}>
                          {selectedStop.label}
                        </Text>
                        <View style={styles.selectedStopCode}>
                          <Text style={styles.selectedStopCodeText}>
                            {selectedStop.code}
                          </Text>
                        </View>
                        {renderStarButton(selectedStop, 22)}
                      </View>
                    ) : selectedCode ? (
                      <Text style={styles.selectedStopLabel}>
                        Stop {selectedCode}
                      </Text>
                    ) : null}

                    {hasScheduledEstimate ? (
                      <Text style={styles.scheduledLegend}>
                        ~ Scheduled estimate (GPS not yet active)
                      </Text>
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
                        <ActivityIndicator size="small" color={palette.accentText} />
                        <Text style={styles.loadingTextInline}>
                          Loading arrivals…
                        </Text>
                      </View>
                    ) : services.length ? (
                      services.map(renderServiceCard)
                    ) : selectedCode && !error ? (
                      <Text style={styles.emptyArrivals}>
                        No buses scheduled right now.
                      </Text>
                    ) : null}

                    {lastUpdated ? (
                      <Text style={styles.updatedText}>
                        Updated {formatClock(lastUpdated)} · refreshes every 15s ·
                        LTA DataMall via BusRouter SG
                      </Text>
                    ) : null}
                  </>
                )}
              </ScrollView>
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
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
      backgroundColor: palette.materialStrong,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.separator,
      overflow: 'hidden',
    },
    sheetBlur: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      overflow: 'hidden',
    },
    handleWrap: {
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
    handle: {
      alignSelf: 'center',
      width: 42,
      height: 4,
      borderRadius: 2,
      backgroundColor: palette.separator,
      marginBottom: spacing.md,
    },
    scroll: {
      flex: 1,
      flexShrink: 1,
    },
    scrollContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
      gap: spacing.md,
    },
    loadingText: {
      fontSize: 14,
      color: palette.textFaint,
      textAlign: 'center',
      paddingVertical: spacing.xxl,
    },
    pillsContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingRight: spacing.sm,
    },
    stopPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.pill,
      paddingLeft: spacing.md,
      paddingRight: spacing.sm,
      paddingVertical: 7,
      maxWidth: 240,
    },
    stopPillSelected: {
      backgroundColor: palette.accent,
      borderColor: palette.accent,
    },
    stopPillMain: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      flexShrink: 1,
    },
    stopPillCode: {
      fontSize: 14,
      fontWeight: '700',
      color: palette.text,
    },
    stopPillCodeSelected: {
      color: '#FFFFFF',
    },
    stopPillLabel: {
      fontSize: 12,
      fontWeight: '500',
      color: palette.textDim,
      flexShrink: 1,
    },
    stopPillLabelSelected: {
      color: 'rgba(255, 255, 255, 0.85)',
    },
    stopPillRemove: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: palette.dangerSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: spacing.sm,
    },
    noStopsText: {
      fontSize: 13,
      color: palette.textFaint,
      paddingVertical: spacing.sm,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: spacing.md,
      alignItems: 'stretch',
    },
    actionFlex: {
      flex: 1,
    },
    refreshBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: palette.accent,
      borderRadius: radius.lg,
      paddingVertical: 12,
      paddingHorizontal: spacing.md,
      overflow: 'hidden',
      shadowColor: palette.accent,
      shadowOpacity: 0.45,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 2 },
      elevation: 6,
    },
    refreshBtnText: {
      fontSize: 15,
      fontWeight: '600',
      color: '#FFFFFF',
    },
    nearMeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
    },
    nearMeBtnText: {
      fontSize: 14,
      fontWeight: '600',
      color: palette.textDim,
    },
    nearMeBtnTextActive: {
      color: palette.accentText,
    },
    editBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingVertical: 12,
    },
    editBtnText: {
      fontSize: 15,
      fontWeight: '600',
      color: palette.textDim,
    },
    disabled: {
      opacity: 0.55,
    },
    pressed: {
      opacity: 0.75,
    },
    locationError: {
      fontSize: 13,
      color: palette.danger,
    },
    editHint: {
      fontSize: 12,
      color: palette.textFaint,
    },
    searchCard: {
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.xs,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: palette.surface3,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      minHeight: 44,
    },
    searchIcon: {
      marginRight: spacing.sm,
    },
    searchInput: {
      flex: 1,
      fontSize: 15,
      color: palette.text,
      paddingVertical: spacing.sm,
    },
    searchClear: {
      marginLeft: spacing.sm,
      padding: 2,
    },
    searchStatus: {
      fontSize: 13,
      color: palette.textFaint,
      paddingTop: spacing.sm,
    },
    searchStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.sm,
    },
    searchError: {
      flex: 1,
      fontSize: 13,
      color: palette.danger,
    },
    retryBtn: {
      backgroundColor: palette.surface3,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
    },
    retryBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: palette.accentText,
    },
    resultRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.separator,
      marginTop: spacing.xs,
    },
    resultCodeBadge: {
      minWidth: 56,
      alignItems: 'center',
      backgroundColor: palette.surface3,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 5,
    },
    resultCodeText: {
      fontSize: 13,
      fontWeight: '700',
      color: palette.text,
    },
    resultMainPress: {
      flex: 1,
      gap: 1,
    },
    resultName: {
      fontSize: 14,
      fontWeight: '500',
      color: palette.text,
    },
    resultNameSelected: {
      color: palette.accentText,
    },
    resultRoad: {
      fontSize: 12,
      color: palette.textFaint,
    },
    starBtn: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mapCard: {
      height: 300,
      borderRadius: radius.lg,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
    },
    mapFallback: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
    },
    mapFallbackText: {
      fontSize: 14,
      fontWeight: '600',
      color: palette.textDim,
      textAlign: 'center',
    },
    mapFallbackSub: {
      fontSize: 12,
      color: palette.textFaint,
      textAlign: 'center',
    },
    mapStatusText: {
      fontSize: 12,
      color: palette.accentText,
    },
    nearbySection: {
      gap: spacing.xs,
    },
    sectionHeading: {
      fontSize: 13,
      fontWeight: '700',
      color: palette.textFaint,
      paddingBottom: spacing.xs,
    },
    nearbyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.separator,
    },
    selectedStopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    selectedStopLabel: {
      flex: 1,
      fontSize: 16,
      fontWeight: '600',
      color: palette.text,
    },
    selectedStopCode: {
      backgroundColor: palette.surface3,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 4,
    },
    selectedStopCodeText: {
      fontSize: 12,
      fontWeight: '700',
      color: palette.textDim,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: palette.dangerSoft,
      borderRadius: radius.lg,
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
      color: palette.textFaint,
    },
    emptyArrivals: {
      fontSize: 14,
      color: palette.textFaint,
      textAlign: 'center',
      paddingVertical: spacing.lg,
    },
    serviceCard: {
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.md,
    },
    serviceCardPlotted: {
      borderColor: palette.accent,
    },
    serviceHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    serviceBadge: {
      backgroundColor: palette.accent,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      minWidth: 56,
      alignItems: 'center',
    },
    serviceBadgeText: {
      fontSize: 17,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    deckBadge: {
      backgroundColor: palette.surface3,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    deckBadgeText: {
      fontSize: 11,
      fontWeight: '700',
      color: palette.textDim,
    },
    loadSummary: {
      marginLeft: 'auto',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    loadSummaryText: {
      fontSize: 11,
      fontWeight: '500',
      color: palette.textFaint,
    },
    serviceLocateIcon: {
      marginLeft: spacing.xs,
    },
    loadDot: {
      width: 9,
      height: 9,
      borderRadius: 5,
    },
    loadDotLarge: {
      width: 11,
      height: 11,
      borderRadius: 6,
    },
    arrivalsRow: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    arrivalSlot: {
      flex: 1,
      alignItems: 'center',
      gap: 4,
      backgroundColor: palette.surface,
      borderRadius: radius.md,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xs,
    },
    arrivalLabel: {
      fontSize: 18,
      fontWeight: '700',
      color: palette.textDim,
    },
    arrivalLabelNext: {
      color: palette.accentText,
    },
    arrivalLabelScheduled: {
      color: palette.textFaint,
    },
    arrivalSlotMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    arrivalSlotCaption: {
      fontSize: 11,
      fontWeight: '500',
      color: palette.textFaint,
    },
    scheduledLegend: {
      fontSize: 11,
      fontWeight: '500',
      color: palette.textFaint,
    },
    updatedText: {
      fontSize: 11,
      color: palette.textFaint,
      textAlign: 'center',
    },
  });
}

const stylesDark = createStyles(paletteDark);
const stylesLight = createStyles(paletteLight);
