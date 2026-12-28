import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  StyleSheet,
  Text,
  useWindowDimensions,
} from 'react-native';
import { addMonths, MONTHS_SHORT } from '../utils/date';
import { palette, spacing } from '../theme';

/**
 * The "Dec 2026" label as one horizontal scroller: a strip of month
 * labels centred on the displayed month. Scrolling left/right pages
 * months — when the strip settles, the centred month is reported
 * via onMonthDelta(±n) and becomes the displayed month (the
 * neighbour items peek in at the edges so it invites scrolling).
 *
 * Reveal animation (staggered scroll reveal): each month item starts
 * shifted 40px to the side it enters from, at opacity 0 and scale
 * 0.95. When it first enters the viewport it springs in over ~200ms;
 * items entering together stagger by 80ms each. Once revealed an
 * item stays put — scrolling back never replays its entrance.
 * External month changes (chevrons, search jumps) re-centre the
 * strip on the new month, rebuilding the window when it falls
 * outside the current one.
 */

const ITEM_WIDTH = 132;
const WINDOW_HALF = 6; // months shown on each side of the centre
const ENTER_OFFSET = 40;
const STAGGER_MS = 80;

function monthKeyOf(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function anchorFromKey(key) {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, (month || 1) - 1, 1);
}

function buildWindow(anchorDate) {
  const months = [];
  for (let delta = -WINDOW_HALF; delta <= WINDOW_HALF; delta += 1) {
    const date = addMonths(anchorDate, delta);
    months.push({
      key: monthKeyOf(date),
      label: `${MONTHS_SHORT[date.getMonth()]} ${date.getFullYear()}`,
    });
  }
  return { months, centerIndex: WINDOW_HALF };
}

const MonthItem = memo(function MonthItem({ label, active, reveal }) {
  const progress = useRef(new Animated.Value(0)).current;
  const startedRef = useRef(false);

  useEffect(() => {
    if (!reveal || startedRef.current) return;
    startedRef.current = true;
    progress.setValue(0);
    Animated.spring(progress, {
      toValue: 1,
      stiffness: 420,
      damping: 30,
      mass: 0.8,
      delay: reveal.delay,
      useNativeDriver: true,
    }).start();
  }, [reveal, progress]);

  const sign = reveal?.sign || 1;

  return (
    <Animated.View
      style={[
        styles.item,
        {
          opacity: progress,
          transform: [
            {
              translateX: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [sign * ENTER_OFFSET, 0],
              }),
            },
            {
              scale: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [0.95, 1],
              }),
            },
          ],
        },
      ]}
    >
      <Text
        style={[styles.label, active && styles.labelActive]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Animated.View>
  );
});

export default function MonthStrip({ currentMonthKey, onMonthDelta }) {
  const { width } = useWindowDimensions();
  // Match the header layout: chevrons take 44px each side of the
  // centred column, so the strip viewport is what remains between
  // them. Side padding centres the current month in that viewport
  // (scroll offset for index i is then exactly i * ITEM_WIDTH).
  const pageInnerWidth = Math.max(0, Math.min(width, 640) - spacing.lg * 2);
  const viewportWidth = Math.max(ITEM_WIDTH, pageInnerWidth - 88);
  const sidePad = Math.max(0, (viewportWidth - ITEM_WIDTH) / 2);

  const [data, setData] = useState(() =>
    buildWindow(anchorFromKey(currentMonthKey)),
  );
  const dataRef = useRef(data);
  dataRef.current = data;
  const listRef = useRef(null);
  const syncedKeyRef = useRef(currentMonthKey);
  const directionRef = useRef(1);
  const lastOffsetRef = useRef(0);
  // key -> { delay, sign } for items that have enter-revealed. Keys
  // stay in revealedRef forever (this mount), so nothing replays.
  const revealedRef = useRef(new Set());
  const [revealInfo, setRevealInfo] = useState(() => new Map());
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 55,
  }).current;

  // Keep the strip centred on the displayed month when it changes
  // from outside (chevrons, week paging across a boundary, search).
  useEffect(() => {
    if (currentMonthKey === syncedKeyRef.current) return;
    syncedKeyRef.current = currentMonthKey;
    const idx = dataRef.current.months.findIndex(
      (m) => m.key === currentMonthKey,
    );
    if (idx >= 0) {
      listRef.current?.scrollToIndex({ index: idx, animated: true });
    } else {
      const next = buildWindow(anchorFromKey(currentMonthKey));
      dataRef.current = next;
      setData(next);
      requestAnimationFrame(() => {
        listRef.current?.scrollToIndex({
          index: next.centerIndex,
          animated: false,
        });
      });
    }
  }, [currentMonthKey]);

  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    const fresh = viewableItems
      .filter((v) => v.isViewable && !revealedRef.current.has(v.item.key))
      .sort((a, b) => a.index - b.index);
    if (fresh.length === 0) return;
    const sign = directionRef.current;
    setRevealInfo((prev) => {
      const next = new Map(prev);
      fresh.forEach((v, i) => {
        revealedRef.current.add(v.item.key);
        next.set(v.item.key, { delay: i * STAGGER_MS, sign });
      });
      return next;
    });
  }, []);

  const handleScroll = useCallback((event) => {
    const x = event.nativeEvent.contentOffset.x;
    if (x > lastOffsetRef.current + 2) directionRef.current = 1;
    else if (x < lastOffsetRef.current - 2) directionRef.current = -1;
    lastOffsetRef.current = x;
  }, []);

  const handleSettle = useCallback(
    (event) => {
      const offset = event.nativeEvent.contentOffset.x;
      const { months, centerIndex } = dataRef.current;
      const idx = Math.max(
        0,
        Math.min(months.length - 1, Math.round(offset / ITEM_WIDTH)),
      );
      const delta = idx - centerIndex;
      if (delta !== 0) onMonthDelta(delta);
    },
    [onMonthDelta],
  );

  const renderItem = useCallback(
    ({ item }) => (
      <MonthItem
        label={item.label}
        active={item.key === currentMonthKey}
        reveal={revealInfo.get(item.key) || null}
      />
    ),
    [currentMonthKey, revealInfo],
  );

  return (
    <FlatList
      ref={listRef}
      style={styles.strip}
      contentContainerStyle={{
        paddingHorizontal: sidePad,
        alignItems: 'center',
      }}
      data={data.months}
      keyExtractor={(item) => item.key}
      getItemLayout={(_data, index) => ({
        length: ITEM_WIDTH,
        offset: ITEM_WIDTH * index,
        index,
      })}
      initialScrollIndex={WINDOW_HALF}
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator={false}
      snapToInterval={ITEM_WIDTH}
      decelerationRate="fast"
      scrollEventThrottle={16}
      onScroll={handleScroll}
      onMomentumScrollEnd={handleSettle}
      onScrollEndDrag={handleSettle}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={viewabilityConfig}
      onScrollToIndexFailed={({ index }) => {
        listRef.current?.scrollToOffset({
          offset: index * ITEM_WIDTH,
          animated: false,
        });
      }}
      renderItem={renderItem}
      extraData={`${currentMonthKey}|${revealInfo.size}`}
    />
  );
}

const styles = StyleSheet.create({
  strip: {
    width: '100%',
    height: 44,
    flexGrow: 0,
  },
  item: {
    width: ITEM_WIDTH,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: palette.textFaint,
  },
  labelActive: {
    color: palette.text,
  },
});
