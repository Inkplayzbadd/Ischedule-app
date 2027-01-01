/**
 * Shared drum-wheel column (sw185: extracted verbatim from
 * TimerPage so the Timers wheel, the Add/Edit Alarm wheel and
 * TimeWheel.js's clock wheels all share the exact same feel):
 * items tilt on a rotateX cylinder curve around the centre row,
 * drags throw with momentum and spring to the nearest item
 * (stiffness 160-170), taps scroll an off-centre item to the
 * centre, and the mouse wheel steps strictly 1 item per
 * 45px of accumulated deltaY (sw216 accumulator - a browser
 * tick fans out into several sub-ticks, and proportional
 * stepping jumped 3-6 numbers at once). The selection pill
 * itself is drawn by
 * the wrapping row (TimerPage wheelWrap/alarmWheelWrap,
 * TimeWheelFields wheels), not here. The unit label sits fixed
 * beside the number (Timers countdown); clock wheels pass
 * unit="" for clean columns.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';

const WHEEL_ITEM_H = 36;
const WHEEL_H = WHEEL_ITEM_H * 5;
// Centre-row geometry: the scrolling number lives in a fixed-width
// slot (text right-aligned), then a gap, then the static unit
// label's slot. Items and the unit overlay build the identical
// centred row, so number + label stay registered at all times and
// the whole group sits centred in its column.
const WHEEL_NUMBER_SLOT_W = 38;
const WHEEL_UNIT_GAP = 4;

const wheelStyles = StyleSheet.create({
  item: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: WHEEL_ITEM_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberSlot: {
    width: WHEEL_NUMBER_SLOT_W,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  text: {
    // sw186: sleek iOS sizing — the centred row renders at 20;
    // the drum scale (0.87 at +/-1 row) puts neighbours at ~17.
    fontSize: 20,
    fontWeight: '600',
  },
  unitWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: WHEEL_ITEM_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // sw204: unit labels render at 15px beside the 20px numbers so
  // "hours" fits its column in full instead of truncating.
  unit: {
    fontSize: 15,
    fontWeight: '600',
  },
});

// One drum-wheel column of the Timers picker. The offset (in items,
// float) lives in an Animated.Value; each rendered item tilts back
// (rotateX), scales down, greys out and fades with its distance
// from the centre, like a cylinder wrapped around the pill row.
// The rendered window follows the offset so the column loops
// forever. Dragging throws with momentum and springs to the
// nearest whole item; tapping an off-centre item scrolls it to
// the centre. The unit label stays fixed next to the number.
export default function WheelColumn({ count, value, unit, unitBoxW, centerColor, sideColor, onChange, onInteractionChange, labelOffset = 0, pad = false, labels = null, clamp = false, slotW = WHEEL_NUMBER_SLOT_W, flex = 1 }) {
  const offset = useRef(new Animated.Value(value)).current;
  const offsetValueRef = useRef(value);
  const lastReportedRef = useRef(value);
  const propValueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onInteractionRef = useRef(onInteractionChange);
  onChangeRef.current = onChange;
  onInteractionRef.current = onInteractionChange;

  // Never leave the page locked if this column unmounts mid-gesture.
  useEffect(() => () => {
    onInteractionRef.current?.(false);
  }, []);
  const [winStart, setWinStart] = useState(() =>
    clamp ? Math.max(0, Math.min(Math.max(0, count - 25), value - 12)) : value - 8,
  );
  const dragRef = useRef({ startY: 0, startOffset: value, lastY: 0, lastT: 0, velocity: 0, moved: 0, grantY: null, active: false });
  const busyRef = useRef(false);
  const wheelTargetRef = useRef(null);
  // sw216: deltaY accumulator for the mouse/trackpad wheel.
  const wheelAccumRef = useRef(0);
  const columnRef = useRef(null);

  const mod = (n) => ((n % count) + count) % count;
  const clampIndex = (n) => Math.max(0, Math.min(count - 1, n));
  const clampOffset = (v) => (clamp ? Math.max(-0.45, Math.min(count - 1 + 0.45, v)) : v);

  useEffect(() => {
    const id = offset.addListener(({ value: v }) => {
      offsetValueRef.current = v;
      const center = Math.round(v);
      setWinStart((ws) => {
        if (clamp) {
          const maxStart = Math.max(0, count - 25);
          if (center < ws + 6 || center > ws + 18) {
            return Math.min(maxStart, Math.max(0, center - 12));
          }
          return ws;
        }
        return center < ws + 5 || center > ws + 11 ? center - 8 : ws;
      });
      const m = clamp ? clampIndex(center) : mod(center);
      if (m !== lastReportedRef.current) {
        lastReportedRef.current = m;
        onChangeRef.current?.(m);
      }
    });
    return () => offset.removeListener(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset, count]);

  // External changes (recent replay, X reset): spring to the
  // nearest position congruent to the new value.
  useEffect(() => {
    if (propValueRef.current === value) return;
    propValueRef.current = value;
    if (dragRef.current.active || busyRef.current) return;
    const currentAbs = Math.round(offsetValueRef.current);
    if (clamp) {
      if (clampIndex(currentAbs) === value) return;
      offset.stopAnimation();
      busyRef.current = true;
      Animated.spring(offset, {
        toValue: value,
        stiffness: 170,
        damping: 22,
        mass: 0.7,
        useNativeDriver: false,
      }).start(() => {
        busyRef.current = false;
      });
      return;
    }
    const currentMod = mod(currentAbs);
    if (currentMod === value) return;
    let delta = value - currentMod;
    if (delta > count / 2) delta -= count;
    if (delta < -count / 2) delta += count;
    offset.stopAnimation();
    busyRef.current = true;
    Animated.spring(offset, {
      toValue: currentAbs + delta,
      stiffness: 170,
      damping: 22,
      mass: 0.7,
      useNativeDriver: false,
    }).start(() => {
      busyRef.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, count, offset]);

  const scrollByWheelStep = (step) => {
    if (!step) return;
    // Two-stop columns (AM/PM): scrolling either way toggles to
    // the other stop. Bounded rounding otherwise dead-ends half
    // the scrolls — wheel-down from AM (index 0) clamps back to
    // AM and wheel-up from PM clamps back to PM, so the picker
    // feels stuck. One toggle per animation (busy guard) keeps
    // trackpad bursts to a single flip.
    if (clamp && count === 2) {
      if (busyRef.current) return;
      const target = 1 - clampIndex(Math.round(offsetValueRef.current));
      wheelTargetRef.current = target;
      busyRef.current = true;
      onInteractionRef.current?.(true);
      offset.stopAnimation();
      Animated.spring(offset, {
        toValue: target,
        stiffness: 170,
        damping: 22,
        mass: 0.7,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) {
          busyRef.current = false;
          wheelTargetRef.current = null;
          onInteractionRef.current?.(false);
        }
      });
      return;
    }
    const start = wheelTargetRef.current ?? offsetValueRef.current;
    // sw191: the handler sizes the step (1 per gentle notch, up
    // to 6 for a fast spin). Accumulating from the in-flight
    // target (not the still-animating offset) lets rapid ticks
    // register immediately instead of restarting the spring.
    let next = Math.round(start) + step;
    if (clamp) next = clampIndex(next);
    const target = next;
    wheelTargetRef.current = next;
    busyRef.current = true;
    onInteractionRef.current?.(true);
    offset.stopAnimation();
    Animated.spring(offset, {
      toValue: target,
      stiffness: 170,
      damping: 22,
      mass: 0.7,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        busyRef.current = false;
        wheelTargetRef.current = null;
        onInteractionRef.current?.(false);
      }
    });
  };

  // Web: non-passive native wheel listener on the column node so
  // wheeling over a column moves only this wheel — the page behind
  // it cannot scroll (preventDefault on a passive listener would
  // be ignored by the browser).
  useEffect(() => {
    const node = columnRef.current;
    if (!node || typeof node.addEventListener !== 'function') return undefined;
    const handler = (nativeEvent) => {
      if (!nativeEvent.deltaY) return;
      nativeEvent.preventDefault();
      nativeEvent.stopPropagation();
      // sw216: accumulate deltaY and advance strictly ONE step
      // each time the total crosses 45px (supersedes sw191
      // proportional stepping, which jumped 3-6 numbers per
      // tick). Sub-threshold trackpad trickle accumulates
      // until it earns a step; the remainder resets to 0 so a
      // single fast spin tick can never skip numbers. Fast
      // continuous scrolling still walks 1 number per 45px.
      wheelAccumRef.current += nativeEvent.deltaY;
      if (Math.abs(wheelAccumRef.current) >= 45) {
        const dir = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        scrollByWheelStep(dir);
      }
    };
    node.addEventListener('wheel', handler, { passive: false });
    return () => node.removeEventListener('wheel', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => true,
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          Math.abs(gestureState.dy) > 5 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
        onPanResponderGrant: (event, gestureState) => {
          busyRef.current = false;
          wheelTargetRef.current = null;
          onInteractionRef.current?.(true);
          offset.stopAnimation();
          const startY = event?.nativeEvent?.pageY ?? gestureState.moveY;
          dragRef.current = {
            startY,
            startOffset: offsetValueRef.current,
            lastY: startY,
            lastT: Date.now(),
            velocity: 0,
            moved: 0,
            active: true,
            grantY: event?.nativeEvent?.locationY ?? null,
          };
        },
        onPanResponderMove: (event, gestureState) => {
          const d = dragRef.current;
          const now = Date.now();
          // Content follows the finger 1:1: drag up (dy < 0) moves
          // the numbers up and the value increases; drag down does
          // the reverse.
          const dyTotal = gestureState.dy;
          d.moved = Math.max(d.moved, Math.abs(dyTotal));
          const currentY = event?.nativeEvent?.pageY ?? gestureState.moveY;
          const dt = (now - d.lastT) / 1000;
          if (dt > 0.016 && currentY != null && d.lastY != null) {
            const instVel = -((currentY - d.lastY) / dt) / WHEEL_ITEM_H;
            d.velocity = d.velocity * 0.7 + instVel * 0.3;
            d.lastY = currentY;
            d.lastT = now;
          }
          offset.setValue(clampOffset(d.startOffset - dyTotal / WHEEL_ITEM_H));
        },
        onPanResponderRelease: () => {
          // Release the interaction immediately (not only when the
          // settle spring lands): a tab switch unmounting this
          // column mid-settle must never strand the page lock.
          // The spring callback below re-releases as a backstop.
          onInteractionRef.current?.(false);
          const d = dragRef.current;
          const current = offsetValueRef.current;
          let target;
          if (d.moved < 8 && d.grantY != null) {
            target = Math.round(current + (d.grantY - WHEEL_H / 2) / WHEEL_ITEM_H);
          } else if (clamp && count === 2 && (d.moved >= 20 || Math.abs(d.velocity) > 2.5)) {
            // AM/PM: any decisive swipe toggles to the other stop
            // (see scrollByWheelStep) instead of snapping back to
            // the bound the swipe started from.
            target = 1 - clampIndex(Math.round(d.startOffset));
          } else {
            target = Math.round(current + Math.max(-40, Math.min(40, d.velocity * 0.22)));
          }
          if (clamp) target = clampIndex(target);
          d.active = false;
          busyRef.current = true;
          Animated.spring(offset, {
            toValue: target,
            stiffness: 160,
            damping: 21,
            mass: 0.55,
            useNativeDriver: false,
          }).start(({ finished }) => {
            if (finished) busyRef.current = false;
            // Always release the interaction (even if the settle
            // spring was cut short): leaving it held would keep
            // the page swipe locked forever.
            onInteractionRef.current?.(false);
          });
        },
        onPanResponderTerminate: () => {
          onInteractionRef.current?.(false);
          dragRef.current.active = false;
          busyRef.current = true;
          Animated.spring(offset, {
            toValue: clamp ? clampIndex(Math.round(offsetValueRef.current)) : Math.round(offsetValueRef.current),
            stiffness: 160,
            damping: 21,
            mass: 0.55,
            useNativeDriver: false,
          }).start(({ finished }) => {
            if (finished) busyRef.current = false;
            onInteractionRef.current?.(false);
          });
        },
      }),
    [offset],
  );

  const items = [];
  const windowEnd = clamp ? Math.min(count, winStart + 25) : winStart + 17;
  for (let k = clamp ? Math.max(0, winStart) : winStart; k < windowEnd; k++) items.push(k);

  return (
    <View ref={columnRef} style={{ flex, height: WHEEL_H }} {...panResponder.panHandlers}>
      {items.map((k) => {
        const translateY = offset.interpolate({
          inputRange: [k - 1, k, k + 1],
          outputRange: [WHEEL_ITEM_H, 0, -WHEEL_ITEM_H],
        });
        const rotateX = offset.interpolate({
          inputRange: [k - 2.5, k - 1, k, k + 1, k + 2.5],
          outputRange: ['-30deg', '-12deg', '0deg', '12deg', '30deg'],
        });
        const scale = offset.interpolate({
          inputRange: [k - 2, k, k + 2],
          outputRange: [0.74, 1, 0.74],
        });
        const opacity = offset.interpolate({
          inputRange: [k - 2.6, k - 1.4, k, k + 1.4, k + 2.6],
          outputRange: [0, 0.55, 1, 0.55, 0],
        });
        const color = offset.interpolate({
          inputRange: [k - 1, k, k + 1],
          outputRange: [sideColor, centerColor, sideColor],
        });
        return (
          <Animated.View
            key={k}
            pointerEvents="none"
            style={[
              wheelStyles.item,
              {
                top: WHEEL_H / 2 - WHEEL_ITEM_H / 2,
                transform: [{ perspective: 700 }, { translateY }, { rotateX }, { scale }],
              },
            ]}
          >
            <View style={[wheelStyles.numberSlot, { width: slotW, alignItems: labels ? 'center' : 'flex-end' }]}>
              <Animated.Text style={[wheelStyles.text, { color, opacity }]}>
                {clamp && (k < 0 || k >= count) ? '' : labels ? labels[clamp ? k : mod(k)] : pad ? String(mod(k) + labelOffset).padStart(2, '0') : mod(k) + labelOffset}
              </Animated.Text>
            </View>
            <View style={{ width: WHEEL_UNIT_GAP + unitBoxW }} />
          </Animated.View>
        );
      })}
      <View pointerEvents="none" style={[wheelStyles.unitWrap, { top: WHEEL_H / 2 - WHEEL_ITEM_H / 2 }]}>
        <View style={{ width: slotW }} />
        <Text numberOfLines={1} style={[wheelStyles.unit, { color: centerColor, width: unitBoxW, marginLeft: WHEEL_UNIT_GAP }]}>
          {unit}
        </Text>
      </View>
    </View>
  );
}
