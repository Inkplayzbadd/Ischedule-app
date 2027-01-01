import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import {
  colorFor,
  palette as paletteDark,
  paletteLight,
  radius,
  spacing,
  useTheme,
} from '../theme';
import SheetHeader from './SheetHeader';
import AccentGlossFill from './AccentGlossFill';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import { useSheetMaxHeight, MODAL_SCROLL_WEB_STYLE } from '../hooks/useKeyboardHeight';
import { readSavedTimetable, writeSavedTimetable } from '../data/localStore';
import {
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  formatTimeRange,
  weekdayIndex,
} from '../utils/date';

// sw249: persistent weekly timetable viewer. The class list saved
// by the scanner (see TimetableScannerSheet import flow) under
// @ischedule/timetable/v1 is shown grouped Mon-Sun with today's
// weekday highlighted; swipe down or tap outside to dismiss.
const WEEKDAYS = WEEKDAY_LONG;

function sanitizeSavedClasses(saved) {
  if (!Array.isArray(saved)) return [];
  const rows = [];
  for (const item of saved) {
    if (!item || typeof item !== 'object') continue;
    const day = Math.round(Number(item.dayOfWeek));
    if (!(day >= 1 && day <= 7)) continue;
    const title = String(item.title || '').trim();
    if (!title) continue;
    const startMin = Number(item.startMin);
    const endMin = Number(item.endMin);
    rows.push({
      id: item.id != null ? String(item.id) : `${day}-${rows.length}`,
      title,
      location: String(item.location || '').trim(),
      dayOfWeek: day,
      startMin: Number.isFinite(startMin)
        ? Math.max(0, Math.min(1439, Math.round(startMin)))
        : 0,
      endMin: Number.isFinite(endMin)
        ? Math.max(0, Math.min(1439, Math.round(endMin)))
        : 0,
      color: typeof item.color === 'string' ? item.color : 'blue',
    });
  }
  return rows;
}

export default function TimetableViewSheet({ visible, onClose, onScanNew = null }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const sheetMaxHeight = useSheetMaxHeight();
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);

  const [classes, setClasses] = useState([]);
  const [loaded, setLoaded] = useState(false);

  // Reload from storage every time the sheet opens, so a fresh
  // scan/import (or a clear) is reflected immediately.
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

  // sw249: clearing writes an empty list (never removeItem on a
  // registered key - see src/data/storageKeys.js pattern notes).
  const handleClear = useCallback(async () => {
    await writeSavedTimetable([]);
    setClasses([]);
  }, []);

  const todayDay = weekdayIndex(new Date()) + 1; // Mon=1 .. Sun=7

  const grouped = useMemo(
    () =>
      WEEKDAYS.map((name, index) => ({
        day: index + 1,
        name,
        short: WEEKDAY_SHORT[index],
        rows: classes
          .filter((row) => row.dayOfWeek === index + 1)
          .slice()
          .sort((a, b) => a.startMin - b.startMin),
      })),
    [classes],
  );

  const hasClasses = classes.length > 0;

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
        <Animated.View pointerEvents="box-none" style={styles.sheetWrap}>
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
                title="Weekly Timetable"
                onCancel={onClose}
                cancelAccessibilityLabel="Close timetable"
              />
              <ScrollView
                dataSet={{ modalScroll: true }}
                style={[styles.scroll, MODAL_SCROLL_WEB_STYLE]}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
              >
                {loaded && !hasClasses ? (
                  <View style={styles.emptyState}>
                    <Ionicons
                      name="calendar-outline"
                      size={44}
                      color={palette.textFaint}
                    />
                    <Text style={styles.emptyTitle}>No timetable scanned yet</Text>
                    <Text style={styles.emptyText}>
                      Scan a photo of your weekly timetable and it will appear
                      here, organized by day.
                    </Text>
                    {onScanNew ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Scan New Timetable"
                        onPress={onScanNew}
                        style={({ pressed }) => [
                          styles.scanBtn,
                          pressed && styles.pressed,
                        ]}
                      >
                        <AccentGlossFill />
                        <Ionicons name="scan-outline" size={18} color="#FFFFFF" />
                        <Text style={styles.scanBtnText}>Scan New Timetable</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <>
                    <View style={styles.actionsRow}>
                      {onScanNew ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Scan New Timetable"
                          onPress={onScanNew}
                          style={({ pressed }) => [
                            styles.scanBtn,
                            styles.actionFlex,
                            pressed && styles.pressed,
                          ]}
                        >
                          <AccentGlossFill />
                          <Ionicons name="scan-outline" size={18} color="#FFFFFF" />
                          <Text style={styles.scanBtnText}>Scan New Timetable</Text>
                        </Pressable>
                      ) : null}
                      {hasClasses ? (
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
                          <Text style={styles.clearBtnText}>Clear Timetable</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {grouped.map((group) => {
                      const isToday = group.day === todayDay;
                      return (
                        <View key={group.day} style={styles.dayGroup}>
                          <View style={styles.dayHeadingRow}>
                            <Text
                              style={[
                                styles.dayHeading,
                                isToday && styles.dayHeadingToday,
                              ]}
                            >
                              {isToday ? `${group.short}` : group.name}
                            </Text>
                            {isToday ? (
                              <View style={styles.todayChip}>
                                <Text style={styles.todayChipText}>Today</Text>
                              </View>
                            ) : null}
                            <Text style={styles.dayCount}>
                              {group.rows.length
                                ? `${group.rows.length} class${group.rows.length === 1 ? '' : 'es'}`
                                : ''}
                            </Text>
                          </View>
                          {group.rows.length ? (
                            group.rows.map((row) => (
                              <View key={row.id} style={styles.classRow}>
                                <View
                                  style={[
                                    styles.accentBar,
                                    { backgroundColor: colorFor(row.color).hex },
                                  ]}
                                />
                                <View style={styles.classMain}>
                                  <Text style={styles.classTime} numberOfLines={1}>
                                    {formatTimeRange(row.startMin, row.endMin)}
                                  </Text>
                                  <Text style={styles.classTitle} numberOfLines={2}>
                                    {row.title}
                                  </Text>
                                </View>
                                {row.location ? (
                                  <View style={styles.locationBadge}>
                                    <Text style={styles.locationText} numberOfLines={1}>
                                      {row.location}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                            ))
                          ) : (
                            <Text style={styles.noClasses}>No classes</Text>
                          )}
                        </View>
                      );
                    })}
                  </>
                )}
              </ScrollView>
            </View>
          </Animated.View>
        </Animated.View>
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
      gap: spacing.lg,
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
    dayGroup: {
      gap: spacing.sm,
    },
    dayHeadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    dayHeading: {
      fontSize: 16,
      fontWeight: '600',
      color: palette.text,
    },
    dayHeadingToday: {
      color: palette.accentText,
    },
    todayChip: {
      backgroundColor: palette.accent,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
    },
    todayChipText: {
      fontSize: 11,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    dayCount: {
      fontSize: 12,
      color: palette.textFaint,
      marginLeft: 'auto',
    },
    noClasses: {
      fontSize: 13,
      color: palette.textFaint,
      paddingLeft: spacing.xs,
    },
    classRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      paddingVertical: spacing.md,
      paddingRight: spacing.md,
      paddingLeft: spacing.sm,
    },
    accentBar: {
      width: 4,
      alignSelf: 'stretch',
      borderRadius: 2,
    },
    classMain: {
      flex: 1,
      gap: 2,
    },
    classTime: {
      fontSize: 13,
      fontWeight: '600',
      color: palette.accentText,
    },
    classTitle: {
      fontSize: 15,
      fontWeight: '500',
      color: palette.text,
    },
    locationBadge: {
      backgroundColor: palette.surface3,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      flexShrink: 1,
    },
    locationText: {
      fontSize: 12,
      fontWeight: '500',
      color: palette.textDim,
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
