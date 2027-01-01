import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
  EVENT_COLORS,
  colorFor,
  palette as paletteDark,
  paletteLight,
  radius,
  softHex,
  spacing,
  useTheme,
} from '../theme';
import SheetHeader from './SheetHeader';
import AccentGlossFill from './AccentGlossFill';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import useKeyboardHeight, {
  MODAL_SCROLL_WEB_STYLE,
} from '../hooks/useKeyboardHeight';
import { readSavedTimetable, writeSavedTimetable } from '../data/localStore';
import {
  WEEKDAY_SHORT,
  formatMinutesShort,
  formatTimeRange,
  weekdayIndex,
} from '../utils/date';

// sw249/sw250: persistent weekly timetable viewer. The class list
// saved by the scanner under @ischedule/timetable/v1 renders as a
// clean weekly table: time slots down the left axis, Mon-Fri day
// columns across (plus Sat/Sun columns only when classes exist
// there), today highlighted. The grid scrolls horizontally (and
// with the sheet vertically) so nothing is squished on mobile.
// Tapping a class block opens a compact detail card to edit or
// delete it; edits persist back to the same storage key. Swipe
// down or tap outside to dismiss.
const BASE_DAYS = [1, 2, 3, 4, 5]; // Mon-Fri always shown
const GRID_HEADER_H = 36;
const SLOT_ROW_H = 64;
const TIME_AXIS_W = 54;
const WEEK_COL_W = 132;
const DAY_COL_W = 280;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatHHMM(minutes) {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes || 0)));
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

function parseHHMM(text) {
  const match = String(text || '')
    .trim()
    .match(/^(\d{1,2})[:.](\d{2})\s*([AaPp][Mm])?$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59) return null;
  const period = match[3]?.toUpperCase();
  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === 'PM' && hour !== 12) hour += 12;
    if (period === 'AM' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

function sanitizeSavedClasses(saved) {
  if (!Array.isArray(saved)) return [];
  const rows = [];
  for (const item of saved) {
    if (!item || typeof item !== 'object') continue;
    const day = Math.round(Number(item.dayOfWeek));
    if (!(day >= 1 && day <= 7)) continue;
    const title = String(item.title || '').trim();
    if (!title) continue;
    const startRaw = Number(item.startMin);
    const endRaw = Number(item.endMin);
    const startMin = Number.isFinite(startRaw)
      ? Math.max(0, Math.min(1439, Math.round(startRaw)))
      : 0;
    let endMin = Number.isFinite(endRaw)
      ? Math.max(0, Math.min(1439, Math.round(endRaw)))
      : 0;
    if (endMin <= startMin) {
      endMin = Math.min(1439, startMin + 60);
    }
    rows.push({
      id: item.id != null ? String(item.id) : `${day}-${rows.length}`,
      title,
      location: String(item.location || '').trim(),
      dayOfWeek: day,
      startMin,
      endMin,
      color: typeof item.color === 'string' ? item.color : 'blue',
    });
  }
  return rows;
}

// Default axis 8:00-22:00, widened when a class sits outside it.
function computeGridRange(rows) {
  let startMin = 8 * 60;
  let endMin = 22 * 60;
  for (const row of rows) {
    const slotStart = Math.floor(row.startMin / 60) * 60 - 60;
    startMin = Math.min(startMin, Math.max(0, slotStart));
    const slotEnd = Math.ceil(row.endMin / 60) * 60 + 60;
    endMin = Math.max(endMin, Math.min(24 * 60, slotEnd));
  }
  if (endMin <= startMin) endMin = Math.min(24 * 60, startMin + 60);
  return { startMin, endMin };
}

export default function TimetableViewSheet({ visible, onClose, onScanNew = null }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);

  const [classes, setClasses] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [viewMode, setViewMode] = useState('week'); // 'week' | 'day'
  const [selectedDay, setSelectedDay] = useState(() => weekdayIndex(new Date()) + 1);
  const [selectedClassId, setSelectedClassId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [detailError, setDetailError] = useState(null);

  // Reload from storage every time the sheet opens, so a fresh
  // scan/save (or a clear) is reflected immediately.
  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    (async () => {
      const saved = await readSavedTimetable();
      if (cancelled) return;
      setClasses(sanitizeSavedClasses(saved));
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  // Fresh view state every open: full-week grid, no detail card.
  useEffect(() => {
    if (!visible) return;
    setViewMode('week');
    setSelectedDay(weekdayIndex(new Date()) + 1);
    setSelectedClassId(null);
    setDraft(null);
    setDetailError(null);
  }, [visible]);

  const persistClasses = useCallback(async (next) => {
    await writeSavedTimetable(next);
    setClasses(next);
  }, []);

  // Clearing writes an empty list (never removeItem on a
  // registered key - see src/data/storageKeys.js pattern notes).
  const handleClear = useCallback(async () => {
    await persistClasses([]);
    setSelectedClassId(null);
    setDraft(null);
    setDetailError(null);
  }, [persistClasses]);

  const todayDay = weekdayIndex(new Date()) + 1; // Mon=1 .. Sun=7
  const hasClasses = classes.length > 0;

  // Mon-Fri always; Sat (and Sun) columns join only when a class
  // exists there, so weekend lessons are never hidden.
  const displayedDays = useMemo(() => {
    const days = [...BASE_DAYS];
    if (classes.some((row) => row.dayOfWeek === 6)) days.push(6);
    if (classes.some((row) => row.dayOfWeek === 7)) days.push(7);
    return days;
  }, [classes]);

  const effectiveDay = displayedDays.includes(selectedDay)
    ? selectedDay
    : displayedDays.includes(todayDay)
      ? todayDay
      : displayedDays[0] || 1;

  const columns = viewMode === 'week' ? displayedDays : [effectiveDay];
  const colWidth = viewMode === 'week' ? WEEK_COL_W : DAY_COL_W;
  const gridWidth = columns.length * colWidth;

  const { startMin: gridStart, endMin: gridEnd } = useMemo(
    () => computeGridRange(classes),
    [classes],
  );
  const slotStarts = useMemo(() => {
    const slots = [];
    for (let m = gridStart; m < gridEnd; m += 60) slots.push(m);
    return slots;
  }, [gridStart, gridEnd]);
  const gridBodyHeight = slotStarts.length * SLOT_ROW_H;

  const selectedClass = useMemo(
    () => classes.find((row) => row.id === selectedClassId) || null,
    [classes, selectedClassId],
  );

  const openClass = useCallback((row) => {
    setSelectedClassId(row.id);
    setDraft({
      title: row.title,
      location: row.location,
      dayOfWeek: row.dayOfWeek,
      startText: formatHHMM(row.startMin),
      endText: formatHHMM(row.endMin),
      color: row.color,
    });
    setDetailError(null);
  }, []);

  const closeDetail = useCallback(() => {
    setSelectedClassId(null);
    setDraft(null);
    setDetailError(null);
  }, []);

  const updateDraft = useCallback((patch) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDetailError(null);
  }, []);

  const cycleDraftDay = useCallback(() => {
    setDraft((prev) => {
      if (!prev) return prev;
      const idx = displayedDays.indexOf(prev.dayOfWeek);
      const next = displayedDays[(idx + 1) % displayedDays.length];
      return { ...prev, dayOfWeek: next };
    });
  }, [displayedDays]);

  const handleSaveClass = useCallback(async () => {
    if (!selectedClass || !draft) return;
    const title = draft.title.trim();
    if (!title) {
      setDetailError('Enter a module title.');
      return;
    }
    const startMin = parseHHMM(draft.startText);
    const endMin = parseHHMM(draft.endText);
    if (startMin == null || endMin == null) {
      setDetailError('Times use HH:MM (e.g. 09:00).');
      return;
    }
    if (endMin <= startMin) {
      setDetailError('End time must be after the start time.');
      return;
    }
    const updated = classes.map((row) =>
      row.id === selectedClass.id
        ? {
            ...row,
            title,
            location: draft.location.trim(),
            dayOfWeek: draft.dayOfWeek,
            startMin,
            endMin,
            color: draft.color,
          }
        : row,
    );
    await persistClasses(updated);
    setDraft({
      ...draft,
      title,
      location: draft.location.trim(),
      startText: formatHHMM(startMin),
      endText: formatHHMM(endMin),
    });
    setDetailError(null);
  }, [classes, draft, persistClasses, selectedClass]);

  const handleDeleteClass = useCallback(async () => {
    if (!selectedClass) return;
    await persistClasses(classes.filter((row) => row.id !== selectedClass.id));
    closeDetail();
  }, [classes, closeDetail, persistClasses, selectedClass]);

  const handleDayChipPress = useCallback((day) => {
    setSelectedDay(day);
    setViewMode('day');
  }, []);

  const renderClassBlock = (row) => {
    const colIndex = columns.indexOf(row.dayOfWeek);
    if (colIndex < 0) return null;
    const hex = colorFor(row.color).hex;
    const top =
      ((row.startMin - gridStart) / 60) * SLOT_ROW_H + 3;
    const height = Math.max(((row.endMin - row.startMin) / 60) * SLOT_ROW_H - 6, 42);
    const isSelected = row.id === selectedClassId;
    return (
      <Pressable
        key={row.id}
        accessibilityRole="button"
        accessibilityLabel={`${row.title}, ${formatTimeRange(row.startMin, row.endMin)}${row.location ? `, ${row.location}` : ''}. Tap to edit`}
        onPress={() => openClass(row)}
        style={[
          styles.classBlock,
          {
            left: colIndex * colWidth + 4,
            top,
            width: colWidth - 8,
            height,
            backgroundColor: softHex(hex, 0.22),
            borderLeftColor: hex,
          },
          isSelected && styles.classBlockSelected,
        ]}
      >
        <Text style={styles.blockTitle} numberOfLines={2}>
          {row.title}
        </Text>
        <Text style={styles.blockTime} numberOfLines={1}>
          {formatMinutesShort(row.startMin)}–{formatMinutesShort(row.endMin)}
        </Text>
        {row.location ? (
          <Text style={styles.blockLocation} numberOfLines={1}>
            {row.location}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close timetable"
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
            <View
              style={[
                styles.sheet,
                {
                  // sw296: clear of Dynamic Island/status bar.
                  paddingTop: Math.max(insets.top, Platform.OS === 'web' ? 54 : 16),
                  paddingBottom: Math.max(insets.bottom, 16),
                },
              ]}
            >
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
                title="Weekly Timetable"
                onCancel={onClose}
                cancelAccessibilityLabel="Close timetable"
              />
              <ScrollView
                dataSet={{ modalScroll: true }}
                style={[styles.scroll, MODAL_SCROLL_WEB_STYLE]}
                contentContainerStyle={[
                  styles.scrollContent,
                  { paddingBottom: Math.max(insets.bottom, 12) + spacing.xl },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {!loaded ? (
                  <Text style={styles.loadingText}>Loading timetable…</Text>
                ) : !hasClasses ? (
                  <View style={styles.emptyState}>
                    <Ionicons
                      name="calendar-outline"
                      size={44}
                      color={palette.textFaint}
                    />
                    <Text style={styles.emptyTitle}>No timetable scanned yet</Text>
                    <Text style={styles.emptyText}>
                      Scan a photo of your weekly timetable and it will appear
                      here as a weekly table.
                    </Text>
                    {onScanNew ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Scan Timetable"
                        onPress={onScanNew}
                        style={({ pressed }) => [
                          styles.scanBtn,
                          pressed && styles.pressed,
                        ]}
                      >
                        <AccentGlossFill />
                        <Ionicons name="scan-outline" size={18} color="#FFFFFF" />
                        <Text style={styles.scanBtnText}>Scan Timetable</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <>
                    <View style={styles.actionsRow}>
                      {onScanNew ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Scan Timetable"
                          onPress={onScanNew}
                          style={({ pressed }) => [
                            styles.scanBtn,
                            styles.actionFlex,
                            pressed && styles.pressed,
                          ]}
                        >
                          <AccentGlossFill />
                          <Ionicons name="scan-outline" size={18} color="#FFFFFF" />
                          <Text style={styles.scanBtnText}>Scan Timetable</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Clear Timetable"
                        onPress={handleClear}
                        style={({ pressed }) => [
                          styles.clearBtn,
                          styles.actionFlex,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Ionicons name="trash-outline" size={18} color={palette.danger} />
                        <Text style={styles.clearBtnText}>Clear</Text>
                      </Pressable>
                    </View>

                    <View style={styles.controlsRow}>
                      <View style={styles.segmented}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Full Week Grid"
                          accessibilityState={{ selected: viewMode === 'week' }}
                          onPress={() => setViewMode('week')}
                          style={[
                            styles.segmentBtn,
                            viewMode === 'week' && styles.segmentBtnActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              viewMode === 'week' && styles.segmentTextActive,
                            ]}
                          >
                            Full Week Grid
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Day View"
                          accessibilityState={{ selected: viewMode === 'day' }}
                          onPress={() => setViewMode('day')}
                          style={[
                            styles.segmentBtn,
                            viewMode === 'day' && styles.segmentBtnActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.segmentText,
                              viewMode === 'day' && styles.segmentTextActive,
                            ]}
                          >
                            Day View
                          </Text>
                        </Pressable>
                      </View>
                    </View>

                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.dayChipsContent}
                    >
                      {displayedDays.map((day) => {
                        const isToday = day === todayDay;
                        const isActive = viewMode === 'day' && day === effectiveDay;
                        return (
                          <Pressable
                            key={day}
                            accessibilityRole="button"
                            accessibilityLabel={`${WEEKDAY_SHORT[day - 1]}${isToday ? ', today' : ''}`}
                            accessibilityState={{ selected: isActive }}
                            onPress={() => handleDayChipPress(day)}
                            style={[
                              styles.dayChip,
                              isActive && styles.dayChipActive,
                              isToday && !isActive && styles.dayChipToday,
                            ]}
                          >
                            <Text
                              style={[
                                styles.dayChipText,
                                isActive && styles.dayChipTextActive,
                              ]}
                            >
                              {WEEKDAY_SHORT[day - 1]}
                            </Text>
                            {isToday ? (
                              <View
                                style={[
                                  styles.todayDot,
                                  isActive && styles.todayDotActive,
                                ]}
                              />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    {selectedClass && draft ? (
                      <View style={styles.detailCard}>
                        <View style={styles.detailTopRow}>
                          <Text style={styles.detailHeading} numberOfLines={1}>
                            {selectedClass.title}
                          </Text>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Close class details"
                            hitSlop={8}
                            onPress={closeDetail}
                            style={styles.detailClose}
                          >
                            <Ionicons name="close" size={18} color={palette.textDim} />
                          </Pressable>
                        </View>
                        <TextInput
                          keyboardAppearance="dark"
                          inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                          placeholder="Module code / name (e.g. MAD LEC)"
                          placeholderTextColor={palette.textFaint}
                          value={draft.title}
                          onChangeText={(text) => updateDraft({ title: text })}
                          style={styles.detailInput}
                          accessibilityLabel="Class title"
                          returnKeyType="next"
                        />
                        <TextInput
                          keyboardAppearance="dark"
                          inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                          placeholder="Room / location (e.g. Blk 22 #04-03)"
                          placeholderTextColor={palette.textFaint}
                          value={draft.location}
                          onChangeText={(text) => updateDraft({ location: text })}
                          style={styles.detailInput}
                          accessibilityLabel="Class location"
                          returnKeyType="next"
                        />
                        <View style={styles.detailMetaRow}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Day ${WEEKDAY_SHORT[draft.dayOfWeek - 1]}. Tap to change day`}
                            hitSlop={6}
                            onPress={cycleDraftDay}
                            style={styles.detailDayChip}
                          >
                            <Text style={styles.detailDayChipText}>
                              {WEEKDAY_SHORT[draft.dayOfWeek - 1]}
                            </Text>
                            <Ionicons name="chevron-down" size={12} color={palette.accentText} />
                          </Pressable>
                          <View style={styles.detailTimeField}>
                            <Text style={styles.detailTimeLabel}>Start</Text>
                            <TextInput
                              keyboardAppearance="dark"
                              inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                              placeholder="09:00"
                              placeholderTextColor={palette.textFaint}
                              value={draft.startText}
                              onChangeText={(text) => updateDraft({ startText: text })}
                              style={styles.detailTimeInput}
                              accessibilityLabel="Start time"
                              keyboardType="numbers-and-punctuation"
                              returnKeyType="done"
                            />
                          </View>
                          <Text style={styles.detailTimeDash}>–</Text>
                          <View style={styles.detailTimeField}>
                            <Text style={styles.detailTimeLabel}>End</Text>
                            <TextInput
                              keyboardAppearance="dark"
                              inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                              placeholder="11:00"
                              placeholderTextColor={palette.textFaint}
                              value={draft.endText}
                              onChangeText={(text) => updateDraft({ endText: text })}
                              style={styles.detailTimeInput}
                              accessibilityLabel="End time"
                              keyboardType="numbers-and-punctuation"
                              returnKeyType="done"
                            />
                          </View>
                        </View>
                        <View style={styles.detailSwatches}>
                          {EVENT_COLORS.map((preset) => {
                            const selected = draft.color === preset.key;
                            return (
                              <Pressable
                                key={preset.key}
                                accessibilityRole="button"
                                accessibilityLabel={`${preset.label} color`}
                                accessibilityState={{ selected }}
                                hitSlop={4}
                                onPress={() => updateDraft({ color: preset.key })}
                                style={[
                                  styles.detailSwatch,
                                  {
                                    backgroundColor: preset.hex,
                                    borderColor: selected ? palette.text : 'transparent',
                                  },
                                ]}
                              />
                            );
                          })}
                        </View>
                        {detailError ? (
                          <Text style={styles.detailError}>{detailError}</Text>
                        ) : null}
                        <View style={styles.detailActions}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Delete class"
                            onPress={handleDeleteClass}
                            style={({ pressed }) => [
                              styles.deleteBtn,
                              pressed && styles.pressed,
                            ]}
                          >
                            <Ionicons name="trash-outline" size={17} color={palette.danger} />
                            <Text style={styles.deleteBtnText}>Delete</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Save class"
                            onPress={handleSaveClass}
                            style={({ pressed }) => [
                              styles.detailSaveBtn,
                              pressed && styles.pressed,
                            ]}
                          >
                            <AccentGlossFill />
                            <Text style={styles.detailSaveText}>Save changes</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.gridCard}>
                      <View style={styles.gridRow}>
                        <View style={styles.timeAxis}>
                          <View style={[styles.gridHeaderCell, styles.timeAxisHeader]}>
                            <Text style={styles.timeAxisHeaderText}>Time</Text>
                          </View>
                          {slotStarts.map((slot) => (
                            <View key={slot} style={styles.timeSlotCell}>
                              <Text style={styles.timeSlotText}>
                                {formatMinutesShort(slot)}
                              </Text>
                            </View>
                          ))}
                        </View>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          style={styles.gridHScroll}
                        >
                          <View style={{ width: gridWidth }}>
                            <View style={styles.gridHeaderRow}>
                              {columns.map((day) => {
                                const isToday = day === todayDay;
                                return (
                                  <View
                                    key={day}
                                    style={[
                                      styles.gridHeaderCell,
                                      { width: colWidth },
                                      isToday && styles.gridHeaderCellToday,
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.gridHeaderText,
                                        isToday && styles.gridHeaderTextToday,
                                      ]}
                                    >
                                      {WEEKDAY_SHORT[day - 1]}
                                    </Text>
                                  </View>
                                );
                              })}
                            </View>
                            <View
                              style={[
                                styles.gridBody,
                                { width: gridWidth, height: gridBodyHeight },
                              ]}
                            >
                              {slotStarts.map((slot, slotIndex) => (
                                <View
                                  key={slot}
                                  style={[
                                    styles.slotLine,
                                    { top: slotIndex * SLOT_ROW_H },
                                  ]}
                                />
                              ))}
                              {columns.map((day, colIndex) => (
                                <View
                                  key={day}
                                  style={[
                                    styles.colLine,
                                    { left: colIndex * colWidth },
                                  ]}
                                />
                              ))}
                              {classes.map(renderClassBlock)}
                            </View>
                          </View>
                        </ScrollView>
                      </View>
                    </View>

                    <Text style={styles.gridHint}>
                      Tap a class block to edit or delete it.
                    </Text>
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
      flexShrink: 1,
    },
    sheet: {
      width: '100%',
      height: '100%',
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
      flexShrink: 1,
    },
    scrollContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
      gap: spacing.lg,
    },
    loadingText: {
      fontSize: 14,
      color: palette.textFaint,
      textAlign: 'center',
      paddingVertical: spacing.xxl,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    actionFlex: {
      flex: 1,
    },
    scanBtn: {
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
    scanBtnText: {
      fontSize: 15,
      fontWeight: '600',
      color: '#FFFFFF',
    },
    clearBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      paddingVertical: 12,
      paddingHorizontal: spacing.md,
    },
    clearBtnText: {
      fontSize: 15,
      fontWeight: '600',
      color: palette.danger,
    },
    pressed: {
      opacity: 0.75,
    },
    controlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    segmented: {
      flexDirection: 'row',
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.pill,
      padding: 3,
      gap: 3,
    },
    segmentBtn: {
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 7,
    },
    segmentBtnActive: {
      backgroundColor: palette.accent,
    },
    segmentText: {
      fontSize: 13,
      fontWeight: '600',
      color: palette.textDim,
    },
    segmentTextActive: {
      color: '#FFFFFF',
    },
    dayChipsContent: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingRight: spacing.sm,
    },
    dayChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 7,
    },
    dayChipActive: {
      backgroundColor: palette.accent,
      borderColor: palette.accent,
    },
    dayChipToday: {
      borderColor: palette.accent,
    },
    dayChipText: {
      fontSize: 13,
      fontWeight: '600',
      color: palette.textDim,
    },
    dayChipTextActive: {
      color: '#FFFFFF',
    },
    todayDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: palette.accentText,
    },
    todayDotActive: {
      backgroundColor: '#FFFFFF',
    },
    detailCard: {
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    detailTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    detailHeading: {
      flex: 1,
      fontSize: 15,
      fontWeight: '600',
      color: palette.text,
    },
    detailClose: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    detailInput: {
      minHeight: 42,
      backgroundColor: palette.surface3,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      fontSize: 15,
      color: palette.text,
    },
    detailMetaRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
    },
    detailDayChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      backgroundColor: palette.surface3,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: 9,
      marginBottom: 2,
    },
    detailDayChipText: {
      fontSize: 13,
      fontWeight: '700',
      color: palette.accentText,
    },
    detailTimeField: {
      flex: 1,
      gap: 4,
    },
    detailTimeLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: palette.textFaint,
    },
    detailTimeInput: {
      minHeight: 40,
      backgroundColor: palette.surface3,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm,
      fontSize: 15,
      fontWeight: '500',
      color: palette.text,
      textAlign: 'center',
    },
    detailTimeDash: {
      fontSize: 15,
      color: palette.textFaint,
      paddingBottom: 11,
    },
    detailSwatches: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    detailSwatch: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 2,
    },
    detailError: {
      fontSize: 13,
      color: palette.danger,
    },
    detailActions: {
      flexDirection: 'row',
      gap: spacing.md,
      marginTop: spacing.xs,
    },
    deleteBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: palette.dangerSoft,
      borderRadius: radius.lg,
      paddingVertical: 11,
      paddingHorizontal: spacing.md,
    },
    deleteBtnText: {
      fontSize: 14,
      fontWeight: '600',
      color: palette.danger,
    },
    detailSaveBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: palette.accent,
      borderRadius: radius.lg,
      paddingVertical: 11,
      paddingHorizontal: spacing.md,
      overflow: 'hidden',
    },
    detailSaveText: {
      fontSize: 14,
      fontWeight: '600',
      color: '#FFFFFF',
    },
    gridCard: {
      backgroundColor: palette.surface,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      overflow: 'hidden',
    },
    gridRow: {
      flexDirection: 'row',
    },
    timeAxis: {
      width: TIME_AXIS_W,
      flexShrink: 0,
      backgroundColor: palette.surface2,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderRightColor: palette.separator,
    },
    gridHeaderCell: {
      height: GRID_HEADER_H,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: palette.surface3,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: palette.separator,
    },
    timeAxisHeader: {
      width: TIME_AXIS_W,
    },
    timeAxisHeaderText: {
      fontSize: 11,
      fontWeight: '600',
      color: palette.textFaint,
    },
    timeSlotCell: {
      height: SLOT_ROW_H,
      alignItems: 'flex-end',
      justifyContent: 'flex-start',
      paddingTop: 4,
      paddingRight: spacing.sm,
    },
    timeSlotText: {
      fontSize: 11,
      fontWeight: '500',
      color: palette.textFaint,
    },
    gridHScroll: {
      flex: 1,
    },
    gridHeaderRow: {
      flexDirection: 'row',
    },
    gridHeaderCellToday: {
      backgroundColor: softHex(palette.accent, 0.28),
    },
    gridHeaderText: {
      fontSize: 13,
      fontWeight: '600',
      color: palette.textDim,
    },
    gridHeaderTextToday: {
      color: palette.accentText,
    },
    gridBody: {
      position: 'relative',
      backgroundColor: palette.surface,
    },
    slotLine: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: SLOT_ROW_H,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.separator,
    },
    colLine: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: StyleSheet.hairlineWidth,
      backgroundColor: palette.separator,
    },
    classBlock: {
      position: 'absolute',
      borderRadius: 8,
      borderLeftWidth: 3,
      paddingHorizontal: 7,
      paddingVertical: 5,
      gap: 1,
      overflow: 'hidden',
    },
    classBlockSelected: {
      shadowColor: '#000000',
      shadowOpacity: 0.35,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 4,
    },
    blockTitle: {
      fontSize: 12,
      lineHeight: 15,
      fontWeight: '700',
      color: palette.text,
    },
    blockTime: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '600',
      color: palette.textDim,
    },
    blockLocation: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '500',
      color: palette.textFaint,
    },
    gridHint: {
      fontSize: 12,
      color: palette.textFaint,
      textAlign: 'center',
    },
    emptyState: {
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.xxl,
      paddingHorizontal: spacing.lg,
    },
    emptyTitle: {
      fontSize: 17,
      fontWeight: '600',
      color: palette.text,
      textAlign: 'center',
    },
    emptyText: {
      fontSize: 14,
      lineHeight: 19,
      color: palette.textFaint,
      textAlign: 'center',
    },
  });
}

const stylesDark = createStyles(paletteDark);
const stylesLight = createStyles(paletteLight);
