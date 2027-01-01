import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

// sw253: Live SG bus arrivals. Saved stops live under
// @ischedule/busStops/v1; arrivals come from the BusRouter SG
// ArriveLa2 proxy (LTA DataMall) and the searchable stop
// directory from BusRouter's published stops file. The directory
// is fetched once on first search and cached for the session.
const STOPS_DIRECTORY_URL = 'https://data.busrouter.sg/v1/stops.min.json';
const arrivalsUrlFor = (code) =>
  `https://arrivelah2.busrouter.sg/?id=${encodeURIComponent(code)}`;
const REFRESH_INTERVAL_MS = 30000;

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

// data.busrouter.sg stops format: { code: [lng, lat, name, road] }
function normalizeDirectory(json) {
  if (!json || typeof json !== 'object') return [];
  const list = [];
  for (const [code, entry] of Object.entries(json)) {
    if (!Array.isArray(entry)) continue;
    const name = String(entry[2] || '').trim();
    const road = String(entry[3] || '').trim();
    if (!name && !road) continue;
    list.push({ code: String(code), name: name || String(code), road });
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

function rankDirectoryResults(list, query, savedCodes) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored = [];
  for (const stop of list) {
    if (savedCodes.has(stop.code)) continue;
    const name = stop.name.toLowerCase();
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
      a.stop.name.localeCompare(b.stop.name) ||
      a.stop.code.localeCompare(b.stop.code),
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

// Live minutes from the ISO `time` when present, else the proxy's
// duration_ms. <= 1 min reads "Arr"; nothing scheduled reads "-".
function arrivalMinutes(bus, now) {
  if (!bus || typeof bus !== 'object') return null;
  if (typeof bus.duration_ms === 'number' && Number.isFinite(bus.duration_ms)) {
    return Math.floor(bus.duration_ms / 60000);
  }
  const rawTime = bus.time || bus.estimatedArrival || bus.EstimatedArrival;
  const parsed = rawTime ? Date.parse(rawTime) : NaN;
  if (Number.isFinite(parsed)) {
    return Math.floor((parsed - now) / 60000);
  }
  return null;
}

function arrivalLabel(bus, now) {
  const mins = arrivalMinutes(bus, now);
  if (mins == null) return '—';
  return mins <= 1 ? 'Arr' : `${mins} min`;
}

function loadColorFor(bus) {
  const load = String(bus?.load || '').toUpperCase();
  return LOAD_COLORS[load] || null;
}

export default function BusTimingsSheet({ visible, onClose }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const sheetMaxHeight = useSheetMaxHeight();
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);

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

  // Load saved stops on every open (fresh seeds on first ever run).
  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    (async () => {
      const saved = await readSavedBusStops();
      if (cancelled) return;
      setStops(saved);
      setStopsLoaded(true);
      setSelectedCode((prev) =>
        saved.some((stop) => stop.code === prev)
          ? prev
          : saved[0]?.code || null,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  // Fresh sheet state on open: no edit mode, no leftover search.
  useEffect(() => {
    if (!visible) return;
    setEditMode(false);
    setQuery('');
  }, [visible]);

  const fetchArrivals = useCallback(async (code) => {
    if (!code) return;
    const seq = (fetchSeqRef.current += 1);
    setLoading(true);
    try {
      const response = await fetch(arrivalsUrlFor(code));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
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

  // Fetch on selection/open, then auto-refresh every 30s while open.
  useEffect(() => {
    if (!visible || !selectedCode) return undefined;
    fetchArrivals(selectedCode);
    const timer = setInterval(() => fetchArrivals(selectedCode), REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [visible, selectedCode, fetchArrivals]);

  // Stop directory loads lazily on the first non-empty search.
  useEffect(() => {
    if (!visible || !query.trim() || directoryStatus !== 'idle') return;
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
  }, [visible, query, directoryStatus]);

  const savedCodes = useMemo(
    () => new Set(stops.map((stop) => stop.code)),
    [stops],
  );

  const searchResults = useMemo(
    () =>
      directory && query.trim()
        ? rankDirectoryResults(directory, query, savedCodes)
        : [],
    [directory, query, savedCodes],
  );

  const persistStops = useCallback(async (next) => {
    setStops(next);
    await writeSavedBusStops(next);
  }, []);

  const handleRemoveStop = useCallback(
    async (code) => {
      const next = stops.filter((stop) => stop.code !== code);
      await persistStops(next);
      if (code === selectedCode) {
        setSelectedCode(next[0]?.code || null);
        setServices([]);
        setError(null);
        setLastUpdated(null);
      }
      if (!next.length) setEditMode(false);
    },
    [persistStops, selectedCode, stops],
  );

  const handleAddStop = useCallback(
    async (entry) => {
      if (savedCodes.has(entry.code)) return;
      const next = [
        ...stops,
        { code: entry.code, label: entry.name || entry.code },
      ];
      await persistStops(next);
      setSelectedCode(entry.code);
      setQuery('');
    },
    [persistStops, savedCodes, stops],
  );

  const selectedStop = useMemo(
    () => stops.find((stop) => stop.code === selectedCode) || null,
    [stops, selectedCode],
  );

  const renderServiceCard = (service, serviceIndex) => {
    const buses = [service?.next, service?.next2, service?.next3];
    const nextLoad = String(service?.next?.load || '').toUpperCase();
    const deck = String(service?.next?.type || '').toUpperCase();
    return (
      <View key={`${service?.no || 'svc'}-${serviceIndex}`} style={styles.serviceCard}>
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
                              onPress={() => setSelectedCode(stop.code)}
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
                          No saved stops yet — search below to add one.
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
                      {stops.length ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={editMode ? 'Done editing stops' : 'Edit saved stops'}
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
                            <Pressable
                              key={entry.code}
                              accessibilityRole="button"
                              accessibilityLabel={`Add stop ${entry.name}, code ${entry.code}`}
                              onPress={() => handleAddStop(entry)}
                              style={({ pressed }) => [
                                styles.resultRow,
                                pressed && styles.pressed,
                              ]}
                            >
                              <View style={styles.resultCodeBadge}>
                                <Text style={styles.resultCodeText}>{entry.code}</Text>
                              </View>
                              <View style={styles.resultMain}>
                                <Text style={styles.resultName} numberOfLines={1}>
                                  {entry.name}
                                </Text>
                                {entry.road ? (
                                  <Text style={styles.resultRoad} numberOfLines={1}>
                                    {entry.road}
                                  </Text>
                                ) : null}
                              </View>
                              <Ionicons name="add" size={20} color={palette.accentText} />
                            </Pressable>
                          ))
                        ) : (
                          <Text style={styles.searchStatus}>
                            No stops match “{query.trim()}”.
                          </Text>
                        )
                      ) : null}
                    </View>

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
                        Updated {formatClock(lastUpdated)} · refreshes every 30s ·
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
      flexShrink: 1,
    },
    sheet: {
      width: '100%',
      maxWidth: 640,
      alignSelf: 'center',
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
    resultMain: {
      flex: 1,
      gap: 1,
    },
    resultName: {
      fontSize: 14,
      fontWeight: '500',
      color: palette.text,
    },
    resultRoad: {
      fontSize: 12,
      color: palette.textFaint,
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
    updatedText: {
      fontSize: 11,
      color: palette.textFaint,
      textAlign: 'center',
    },
  });
}

const stylesDark = createStyles(paletteDark);
const stylesLight = createStyles(paletteLight);
