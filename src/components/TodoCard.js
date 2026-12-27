import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colorFor, palette, radius, spacing } from '../theme';

/**
 * One category group card from the reference layout: coloured category dot,
 * circular arrow action, circular task check-offs, and a delete affordance
 * while delete mode is active.
 */
export default function TodoCard({
  group,
  deleteMode = false,
  editMode = false,
  onToggle,
  onEdit,
  onEnterEditMode,
  onEnterDeleteMode,
  onDelete,
  onDeleteCategory,
  onAdd,
  onReorderTodos,
}) {
  const color = colorFor(group.colorKey);

  // Square tile: the card is at least as tall as it is wide (measured from
  // its own layout). Content taller than that (many items, open settings
  // menu) still grows the box instead of overflowing.
  const [cardWidth, setCardWidth] = useState(0);
  const [expanded, setExpanded] = useState(false);

  // Header settings menu (gear beside the +): expands downward to reveal
  // Edit (pencil) and Delete (red trash) pills scoped to this category.
  const [actionsOpen, setActionsOpen] = useState(false);
  const [actionsMounted, setActionsMounted] = useState(false);
  const [actionsHeight, setActionsHeight] = useState(0);
  const actionsAnim = useRef(new Animated.Value(0)).current;
  const actionsTargetRef = useRef(0);

  const animateActions = (to) => {
    actionsTargetRef.current = to;
    Animated.timing(actionsAnim, {
      toValue: to,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && to === 0) setActionsMounted(false);
    });
  };

  const toggleActions = () => {
    if (actionsOpen) {
      setActionsOpen(false);
      animateActions(0);
    } else {
      setActionsOpen(true);
      setActionsMounted(true);
      if (actionsHeight > 0) animateActions(1);
    }
  };

  // Collapse long lists inside the square: show only as many rows as
  // fit above a white Show more button (edit/delete modes show all).
  const collapsedLimit = Math.max(2, Math.floor((cardWidth - 96) / 40));
  const showAll = expanded || editMode || deleteMode;
  const visibleItems =
    showAll || group.items.length <= collapsedLimit
      ? group.items
      : group.items.slice(0, collapsedLimit);
  const hasMore = !editMode && !deleteMode && group.items.length > collapsedLimit;

  // --- Drag-to-reorder via the hamburger handle at the end of each row ---
  // Grabbing a handle lifts its row so it can slide up/down among the
  // other rows of the same completion segment inside this box; dropping
  // commits the new order. Checked rows stay below unchecked ones, so
  // checking still pushes a row to the bottom of this same container.
  const [drag, setDrag] = useState(null); // { id, dy, fromIndex, toIndex, layouts }
  const rowLayoutsRef = useRef({}); // todo id -> last measured layout (height source)

  const getSegmentRange = (items, index) => {
    const completed = Boolean(items[index] && items[index].completed);
    let start = index;
    while (start > 0 && Boolean(items[start - 1].completed) === completed) start -= 1;
    let end = index;
    while (end < items.length - 1 && Boolean(items[end + 1].completed) === completed) end += 1;
    return { start, end };
  };

  // Rebuild every row's slot fresh from the CURRENT visible order and
  // the measured row heights. Cached onLayout positions can go stale
  // after a swap (a row that moved still reports its old slot), which
  // made the drag math treat the original first row as still being in
  // the first slot after the 2nd row was moved up into it. Deriving
  // slots from order + heights at drag start cannot go stale.
  const ITEM_GAP = 2; // matches styles.items gap
  const snapshotLayouts = (items) => {
    const layouts = {};
    let y = 0;
    for (const item of items) {
      const measured = rowLayoutsRef.current[item.id];
      const height = measured && measured.height > 0 ? measured.height : 38;
      layouts[item.id] = { y, height };
      y += height + ITEM_GAP;
    }
    return layouts;
  };

  const clampDragDy = (id, range, dy, layouts) => {
    const current = layouts[id];
    const first = visibleItems[range.start];
    const last = visibleItems[range.end];
    if (!current || !first || !last) return dy;
    let minDy = dy;
    let maxDy = dy;
    const firstLayout = layouts[first.id];
    const lastLayout = layouts[last.id];
    if (firstLayout) minDy = firstLayout.y - current.y;
    if (lastLayout) {
      maxDy = lastLayout.y + lastLayout.height - (current.y + current.height);
    }
    return Math.max(minDy, Math.min(maxDy, dy));
  };

  const dragTargetIndex = (id, fromIndex, range, dy, layouts) => {
    const current = layouts[id];
    if (!current) return fromIndex;
    // Compare the dragged row's LEADING edge with the other rows'
    // midpoints: its top edge when moving up, its bottom edge when
    // moving down. (Comparing centres instead breaks whenever rows
    // have different heights: a tall row dragged up to the clamp -
    // tops aligned - still has its centre below a short row's centre,
    // so it could never swap past it and snapped back on release.)
    const movingUp = dy < 0;
    const leadingEdge = movingUp
      ? current.y + dy
      : current.y + dy + current.height;
    let count = 0;
    for (let i = range.start; i <= range.end; i += 1) {
      if (i === fromIndex) continue;
      const layout = layouts[visibleItems[i].id];
      if (!layout) continue;
      const midpoint = layout.y + layout.height / 2;
      if (movingUp ? midpoint < leadingEdge : midpoint <= leadingEdge) count += 1;
    }
    return range.start + count;
  };

  const handleDragStart = (id) => {
    const fromIndex = visibleItems.findIndex((todo) => todo.id === id);
    if (fromIndex < 0) return;
    setDrag({
      id,
      dy: 0,
      fromIndex,
      toIndex: fromIndex,
      layouts: snapshotLayouts(visibleItems),
    });
  };

  const handleDragMove = (id, dy) => {
    setDrag((prev) => {
      if (!prev || prev.id !== id) return prev;
      const range = getSegmentRange(visibleItems, prev.fromIndex);
      const layouts = prev.layouts || snapshotLayouts(visibleItems);
      const clampedDy = clampDragDy(id, range, dy, layouts);
      const toIndex = dragTargetIndex(id, prev.fromIndex, range, clampedDy, layouts);
      if (clampedDy === prev.dy && toIndex === prev.toIndex) return prev;
      return { ...prev, dy: clampedDy, toIndex };
    });
  };

  const handleDragEnd = (id, dy) => {
    const current = drag;
    setDrag(null);
    if (!current || current.id !== id || !onReorderTodos) return;
    const fromIndex = current.fromIndex;
    if (fromIndex < 0 || fromIndex >= visibleItems.length) return;
    const range = getSegmentRange(visibleItems, fromIndex);
    const layouts = current.layouts || snapshotLayouts(visibleItems);
    const clampedDy = clampDragDy(id, range, dy, layouts);
    const toIndex = dragTargetIndex(id, fromIndex, range, clampedDy, layouts);
    if (toIndex === fromIndex) return;
    // Visible rows are a prefix of the full group when collapsed, so
    // visible indices map straight onto full-group indices.
    const nextFullIds = group.items.map((todo) => todo.id);
    const [movedId] = nextFullIds.splice(fromIndex, 1);
    nextFullIds.splice(toIndex, 0, movedId);
    onReorderTodos(group.key, nextFullIds);
  };

  const handleRowLayout = useCallback((id, layout) => {
    rowLayoutsRef.current[id] = layout;
  }, []);

  const rowStyleForIndex = (todo) => {
    if (!drag || todo.id !== drag.id) return undefined;
    // Held row grows noticeably (scale + lifted surface + shadow) so it
    // is obvious at a glance which item is being dragged.
    return {
      transform: [{ translateY: drag.dy }, { scale: 1.07 }],
      opacity: 0.95,
      backgroundColor: palette.surface2,
      borderRadius: radius.sm,
      shadowColor: '#000000',
      shadowOpacity: 0.45,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 5 },
      zIndex: 10,
      elevation: 12,
    };
  };

  // How far a non-dragged row should slide to open the gap (TodoRow
  // animates towards this number so rows glide instead of teleporting).
  const shiftForIndex = (todo, index) => {
    if (!drag || todo.id === drag.id) return 0;
    const draggedLayout =
      (drag.layouts && drag.layouts[drag.id]) || rowLayoutsRef.current[drag.id];
    const shift = draggedLayout ? draggedLayout.height + 2 : 40; // + gap between rows
    if (drag.toIndex > drag.fromIndex && index > drag.fromIndex && index <= drag.toIndex) {
      return -shift;
    }
    if (drag.toIndex < drag.fromIndex && index >= drag.toIndex && index < drag.fromIndex) {
      return shift;
    }
    return 0;
  };

  const handleEnterEdit = () => {
    setActionsOpen(false);
    animateActions(0);
    if (onEnterEditMode) onEnterEditMode(group.key);
  };

  const handleEnterDelete = () => {
    setActionsOpen(false);
    animateActions(0);
    if (onEnterDeleteMode) onEnterDeleteMode(group.key);
  };

  return (
    <View
      style={[styles.card, cardWidth > 0 && { minHeight: cardWidth }]}
      onLayout={(event) => {
        const w = event.nativeEvent.layout.width;
        if (Math.abs(w - cardWidth) > 0.5) setCardWidth(w);
      }}
    >
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={[styles.dot, { backgroundColor: color.hex }]} />
          <Text style={styles.category} numberOfLines={1}>
            {group.category}
          </Text>
        </View>

        {!deleteMode ? (
          <View style={styles.headerActions}>
            <Pressable
              onPress={toggleActions}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={
                actionsOpen
                  ? `Close settings for ${group.category}`
                  : `${group.category} settings`
              }
              accessibilityState={{ selected: actionsOpen }}
              style={({ pressed }) => [
                styles.arrowButton,
                pressed && styles.arrowButtonPressed,
              ]}
            >
              <Animated.View
                style={{
                  transform: [
                    {
                      rotate: actionsAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '90deg'],
                      }),
                    },
                  ],
                }}
              >
                <Ionicons
                  name="settings-outline"
                  size={20}
                  color={palette.textFaint}
                />
              </Animated.View>
            </Pressable>
            <Pressable
              onPress={() => onAdd(group)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Add task to ${group.category}`}
              style={({ pressed }) => [
                styles.arrowButton,
                pressed && styles.arrowButtonPressed,
              ]}
            >
              <Ionicons
                name="add"
                size={21}
                color={palette.textFaint}
              />
            </Pressable>
          </View>
        ) : null}
      </View>

      {actionsMounted ? (
        <Animated.View
          style={[
            styles.actionsExpand,
            {
              height: actionsAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0, actionsHeight],
              }),
              opacity: actionsAnim.interpolate({
                inputRange: [0, 0.5, 1],
                outputRange: [0, 1, 1],
              }),
            },
          ]}
        >
          <View
            style={styles.actionsRowWrap}
            onLayout={(event) => {
              const h = event.nativeEvent.layout.height;
              if (Math.abs(h - actionsHeight) > 0.5) {
                setActionsHeight(h);
                if (actionsOpen && actionsTargetRef.current !== 1) {
                  animateActions(1);
                }
              }
            }}
          >
            <View style={styles.actionsRow}>
              <Pressable
                onPress={handleEnterEdit}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${group.category} assignments`}
                style={({ pressed }) => [
                  styles.actionPill,
                  styles.actionPillEdit,
                  pressed && styles.actionPillPressed,
                ]}
              >
                <Ionicons name="pencil-outline" size={17} color={palette.text} />
                <Text style={styles.actionText}>Edit</Text>
              </Pressable>
              <Pressable
                onPress={handleEnterDelete}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${group.category} assignments`}
                style={({ pressed }) => [
                  styles.actionPill,
                  styles.actionPillDelete,
                  pressed && styles.actionPillPressed,
                ]}
              >
                <Ionicons name="trash-outline" size={17} color={palette.danger} />
                <Text style={[styles.actionText, styles.actionTextDanger]}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </Animated.View>
      ) : null}

      <View style={styles.items}>
        {visibleItems.map((todo, index) => (
          <TodoRow
            key={todo.id}
            todo={todo}
            colorHex={colorFor(todo.color).hex}
            deleteMode={deleteMode}
            editMode={editMode}
            onToggle={onToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            dragEnabled={!deleteMode && !editMode && Boolean(onReorderTodos)}
            rowStyle={rowStyleForIndex(todo)}
            shiftY={shiftForIndex(todo, index)}
            dragActive={Boolean(drag)}
            onRowLayout={handleRowLayout}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
          />
        ))}
      </View>

      {hasMore ? (
        <Pressable
          onPress={() => setExpanded((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less' : 'Show more'}
          accessibilityState={{ expanded }}
          style={({ pressed }) => [
            styles.showMoreButton,
            pressed && styles.showMoreButtonPressed,
          ]}
        >
          <Text style={styles.showMoreText}>
            {expanded ? 'Show less' : 'Show more'}
          </Text>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={palette.text}
          />
        </Pressable>
      ) : null}

      {group.items.length === 0 && deleteMode && onDeleteCategory ? (
        <Pressable
          onPress={() => onDeleteCategory(group)}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${group.category} category`}
          style={({ pressed }) => [
            styles.emptyDeleteButton,
            pressed && styles.emptyDeleteButtonPressed,
          ]}
        >
          <Ionicons name="trash-outline" size={20} color={palette.danger} />
        </Pressable>
      ) : null}
    </View>
  );
}

function TodoRow({
  todo,
  colorHex,
  deleteMode,
  editMode = false,
  onToggle,
  onEdit,
  onDelete,
  dragEnabled = false,
  rowStyle,
  shiftY = 0,
  dragActive = false,
  onRowLayout,
  onDragStart,
  onDragMove,
  onDragEnd,
}) {
  const completed = Boolean(todo.completed);

  // A press that started on the drag handle must never toggle/edit/delete
  // the row: grabbing the handle sets this flag, and the row's own press
  // handler below ignores (and clears) it. Cleared on a short timer after
  // release in case the row press never fires at all (native responder
  // claim), so the next genuine tap still works.
  const grabbedRef = useRef(false);
  const releaseTimerRef = useRef(null);
  useEffect(
    () => () => {
      if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
    },
    [],
  );

  const handlePress = () => {
    if (grabbedRef.current) {
      grabbedRef.current = false;
      if (releaseTimerRef.current) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
      return;
    }
    if (deleteMode) {
      onDelete(todo);
    } else if (editMode) {
      if (onEdit) onEdit(todo);
    } else {
      onToggle(todo);
    }
  };

  // Grab feedback on the hamburger handle: it expands slightly and goes
  // slightly translucent while held. The callbacks live in a ref that is
  // refreshed every render so the once-created PanResponder always calls
  // the latest drag handlers.
  const handleAnim = useRef(new Animated.Value(0)).current;
  const dragCallbacksRef = useRef({});
  useEffect(() => {
    dragCallbacksRef.current = { onDragStart, onDragMove, onDragEnd };
  });
  const animateHandle = (toValue) => {
    Animated.timing(handleAnim, {
      toValue,
      duration: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  };
  const handleScale = handleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.3],
  });
  const handleOpacity = handleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.7],
  });

  // Slide smoothly towards the shift target while a drag is live
  // (rows gliding out of the way instead of jumping); snap back to
  // zero when the drag ends, since the committed order has already
  // placed every row in its final slot by then.
  const shiftAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!dragActive) {
      shiftAnim.setValue(0);
      return undefined;
    }
    const animation = Animated.timing(shiftAnim, {
      toValue: shiftY,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [shiftY, dragActive, shiftAnim]);

  const endGrab = (gesture) => {
    animateHandle(0);
    dragCallbacksRef.current.onDragEnd?.(todo.id, gesture.dy);
    if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
    releaseTimerRef.current = setTimeout(() => {
      grabbedRef.current = false;
      releaseTimerRef.current = null;
    }, 120);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => dragEnabled,
        onStartShouldSetPanResponderCapture: () => dragEnabled,
        onMoveShouldSetPanResponder: () => dragEnabled,
        onMoveShouldSetPanResponderCapture: () => dragEnabled,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (_event, gesture) => {
          grabbedRef.current = true;
          if (releaseTimerRef.current) {
            clearTimeout(releaseTimerRef.current);
            releaseTimerRef.current = null;
          }
          animateHandle(1);
          dragCallbacksRef.current.onDragStart?.(todo.id);
        },
        onPanResponderMove: (_event, gesture) => {
          dragCallbacksRef.current.onDragMove?.(todo.id, gesture.dy);
        },
        onPanResponderRelease: (event, gesture) => {
          endGrab(gesture);
        },
        onPanResponderTerminate: (event, gesture) => {
          endGrab(gesture);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dragEnabled, todo.id],
  );

  const pressLabel = deleteMode
    ? `Delete ${todo.title}`
    : editMode
      ? `Edit ${todo.title}`
      : completed
        ? `Mark ${todo.title} as not done`
        : `Mark ${todo.title} as done`;

  const titleText = (
    <Text
      style={[
        styles.title,
        completed && styles.titleCompleted,
        todo._pending && styles.titlePending,
      ]}
    >
      {todo.title}
    </Text>
  );

  // Only the leading circle is pressable in normal mode: pressing
  // anywhere else inside the box (title, row body) does not check the
  // task off - you have to tap the empty circle itself. Edit/delete
  // modes keep their tap-anywhere behaviour via the title pressable.
  return (
    <Animated.View
      onLayout={(event) => {
        if (onRowLayout) onRowLayout(todo.id, event.nativeEvent.layout);
      }}
      style={[
        styles.row,
        rowStyle,
        !rowStyle && { transform: [{ translateY: shiftAnim }] },
      ]}
    >
      <Pressable
        onPress={handlePress}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={pressLabel}
        accessibilityState={{ checked: completed, disabled: Boolean(todo._pending) }}
        style={({ pressed }) => [pressed && styles.rowPressed]}
      >
        {deleteMode ? (
          <View style={styles.deleteCircle}>
            <Ionicons name="trash-outline" size={13} color={palette.danger} />
          </View>
        ) : editMode ? (
          <View style={styles.editCircle}>
            <Ionicons name="pencil-outline" size={13} color={palette.text} />
          </View>
        ) : (
          <View
            style={[
              styles.checkbox,
              { borderColor: colorHex },
              completed && { backgroundColor: colorHex },
              todo._pending && styles.checkboxPending,
            ]}
          >
            {completed ? (
              <Ionicons name="checkmark" size={14} color="#FFFFFF" />
            ) : null}
          </View>
        )}
      </Pressable>

      {deleteMode || editMode ? (
        <Pressable
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityLabel={pressLabel}
          accessibilityState={{ checked: completed, disabled: Boolean(todo._pending) }}
          style={({ pressed }) => [
            styles.titleButton,
            pressed && styles.rowPressed,
          ]}
        >
          {titleText}
        </Pressable>
      ) : (
        titleText
      )}

      <View
        {...panResponder.panHandlers}
        style={styles.dragHandle}
        accessibilityRole="button"
        accessibilityLabel={`Drag to reorder ${todo.title}`}
      >
        <Animated.View
          style={{
            opacity: handleOpacity,
            transform: [{ scale: handleScale }],
          }}
        >
          <Ionicons name="menu" size={20} color={palette.textFaint} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 10,
    backgroundColor: palette.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 24,
    marginBottom: spacing.xs,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingRight: spacing.sm,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    flexShrink: 0,
  },
  category: {
    flexShrink: 1,
    fontSize: 13,
    marginTop: 2,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: palette.text,
  },
  arrowButton: {
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowButtonPressed: {
    backgroundColor: palette.glass,
    transform: [{ scale: 0.92 }],
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  actionsExpand: {
    overflow: 'hidden',
  },
  actionsRowWrap: {
    paddingBottom: spacing.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  actionPillEdit: {
    backgroundColor: palette.surface2,
  },
  actionPillDelete: {
    backgroundColor: palette.dangerSoft,
  },
  actionPillPressed: {
    opacity: 0.8,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.text,
  },
  actionTextDanger: {
    color: palette.danger,
  },
  items: {
    gap: 2,
  },
  showMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: spacing.sm,
    paddingVertical: 6,
    paddingRight: spacing.sm,
  },
  showMoreButtonPressed: {
    opacity: 0.85,
  },
  showMoreText: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.text,
  },
  titleButton: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  dragHandle: {
    width: 32,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyDeleteButton: {
    alignSelf: 'center',
    width: 44,
    height: 44,
    borderRadius: 22,
    marginTop: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.dangerSoft,
    overflow: 'hidden',
  },
  emptyDeleteButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.94 }],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 38,
    paddingVertical: 6,
    paddingRight: 2,
    borderRadius: radius.sm,
  },
  rowPressed: {
    opacity: 0.72,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxPending: {
    opacity: 0.45,
  },
  deleteCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: palette.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  editCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: palette.surface3,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    letterSpacing: 0.1,
    color: palette.text,
  },
  titleCompleted: {
    color: palette.textDim,
    textDecorationLine: 'line-through',
  },
  titlePending: {
    opacity: 0.55,
  },
});
