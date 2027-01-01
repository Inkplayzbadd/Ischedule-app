import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colorFor, DEFAULT_TODO_COLOR, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { categoryKey } from '../data/todosRepository';
import { BlurView } from 'expo-blur';
import TodoCard from './TodoCard';
import { animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';
import { guardInstantPress } from '../utils/swipeGuard';

/**
 * Groups todos by category while preserving first-appearance order.
 * Inside each category, unchecked assignments come first and checked
 * ones are pushed to the bottom of the same group - checking an item
 * never moves it into a separate container. When `showCheckedBelow`
 * is off (Main Settings), items keep their order with checked ones
 * staying in place.
 */
export function groupTodos(todos, todoOrder = null, showCheckedBelow = true) {
  const groups = new Map();

  for (const todo of todos) {
    const key = categoryKey(todo.category);
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        category: todo.category,
        colorKey: todo.color,
        items: [],
      });
    }
    groups.get(key).items.push(todo);
  }

  return [...groups.values()].map((group) => {
    // Manual drag order first (ids saved for this category, in saved
    // order), then anything not saved yet in its natural order. The
    // unchecked/checked partition below keeps unchecked on top and
    // checked at the bottom, preserving manual order within each part.
    let ordered = group.items;
    const savedIds = todoOrder ? todoOrder[group.key] : null;
    if (Array.isArray(savedIds) && savedIds.length > 0) {
      const byId = new Map(group.items.map((todo) => [String(todo.id), todo]));
      const seen = new Set();
      const placed = [];
      for (const savedId of savedIds) {
        const todo = byId.get(String(savedId));
        if (todo && !seen.has(String(todo.id))) {
          seen.add(String(todo.id));
          placed.push(todo);
        }
      }
      for (const todo of group.items) {
        if (!seen.has(String(todo.id))) placed.push(todo);
      }
      ordered = placed;
    }
    return {
      ...group,
      items: showCheckedBelow
        ? [
            ...ordered.filter((todo) => !todo.completed),
            ...ordered.filter((todo) => todo.completed),
          ]
        : ordered,
    };
  });
}

/** Category boxes per grid row (Main Settings "Number of columns"). */
export const TODO_COLUMNS_PER_ROW = { one: 1, two: 2, three: 3 };

/** Chunks groups into rows of `perRow` in creation order: a newly created
 *  box always lands beside the previous one, or starts the next row when
 *  the current row is full. */
function chunkRows(groups, perRow = 2) {
  const size = Math.max(1, perRow || 2);
  const rows = [];
  for (let i = 0; i < groups.length; i += size) {
    rows.push(groups.slice(i, i + size));
  }
  return rows;
}

function GroupGrid({ groups, columns = 'two', textScale = 1, deleteMode, editMode, editCategoryKey, deleteCategoryKey, onToggle, onRenameTodo, onEnterEditMode, onEnterDeleteMode, onDelete, onDeleteCategory, onRenameCategory, onDropTodoOnDate, onAddTodoToCategory, onReorderTodos, onMoveTodoToCategory, highlightedTodoId = null, highlightedCategoryKey = null, noTopMargin = false }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const perRow = TODO_COLUMNS_PER_ROW[columns] || 2;
  const rows = useMemo(() => chunkRows(groups, perRow), [groups, perRow]);

  return (
    <View style={[styles.grid, !noTopMargin && styles.gridTopMargin]}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.gridRow}>
          {row.map((group) => (
            <View key={group.key} style={styles.gridCell}>
              <TodoCard
                group={group}
                deleteMode={deleteMode || deleteCategoryKey === group.key}
                // Editing is global: entering edit mode from any
                // category's gear still lets you rename every
                // category and edit every list item. (Delete in
                // the gear menu removes the whole category.)
                editMode={editMode || Boolean(editCategoryKey)}
                onToggle={onToggle}
                onRenameTodo={onRenameTodo}
                onEnterEditMode={onEnterEditMode}
                onEnterDeleteMode={onEnterDeleteMode}
                onDelete={onDelete}
                onDeleteCategory={onDeleteCategory}
                onRenameCategory={onRenameCategory}
                onDropTodoOnDate={onDropTodoOnDate}
                onAddTodoToCategory={onAddTodoToCategory}
                onReorderTodos={onReorderTodos}
                onMoveTodoToCategory={onMoveTodoToCategory}
                highlightedTodoId={highlightedTodoId}
                highlighted={group.key === highlightedCategoryKey}
                textScale={textScale}
                fillSquare={columns !== 'one'}
              />
            </View>
          ))}
          {Array.from({ length: Math.max(0, perRow - row.length) }).map((_, fillerIndex) => (
            <View key={`filler-${fillerIndex}`} style={styles.gridCell} />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Reference-style to-do board: one card per category. Unchecked
 * assignments stay on top; checking one pushes it to the bottom of
 * that same card (there is no separate Checked section).
 */
export default function TodoBoard({
  todos,
  deleteMode = false,
  editMode = false,
  searchQuery = '',
  onToggle,
  onRenameTodo,
  onEnterEditMode,
  onEnterDeleteMode,
  onGlobalEditMode,
  onGlobalDeleteMode,
  editCategoryKey = null,
  deleteCategoryKey = null,
  emptyGroups = [],
  todoOrder = null,
  onReorderTodos,
  onMoveTodoToCategory,
  onDelete,
  onDeleteCategory,
  onRenameCategory,
  onDropTodoOnDate,
  onAdd,
  onAddTodoToCategory,
  highlightedTodoId = null,
  highlightedCategoryKey = null,
  showCheckedBelow = true,
  columns = 'two',
  textScale = 1,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  // Edit/delete mode bars render above the board (in App); when one
  // is showing, the board sits right under it with no extra top gap.
  const barActive = Boolean(
    deleteMode || editMode || editCategoryKey || deleteCategoryKey,
  );

  const allGroups = useMemo(
    () => groupTodos(todos, todoOrder, showCheckedBelow),
    [todos, todoOrder, showCheckedBelow],
  );

  // Empty-box settings (gear beside the + on top): sw228 horizontal
  // frosted icon pill like the category cards (red trash = global
  // Delete Mode, pencil = global Edit Mode), replacing the old
  // text AnchoredPopover. Gear rotates 90deg; picking an icon or
  // tapping outside collapses the pill back into the gear.
  const [emptyActionsOpen, setEmptyActionsOpen] = useState(false);
  const [emptyGearPillMounted, setEmptyGearPillMounted] = useState(false);
  const [emptyCardWidth, setEmptyCardWidth] = useState(0);
  const emptyGearRef = useRef(null);
  const [emptyAnchor, setEmptyAnchor] = useState(null);
  const { width: boardScreenWidth } = useWindowDimensions();
  const emptyGearAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (emptyActionsOpen) {
      setEmptyGearPillMounted(true);
      animateExpand(emptyGearAnim, 1).start();
    } else {
      animateExpand(emptyGearAnim, 0).start(({ finished }) => {
        if (finished) setEmptyGearPillMounted(false);
      });
    }
  }, [emptyActionsOpen, emptyGearAnim]);

  // Cached gear rect (kept fresh on layout) so the pill opens
  // on the press itself; the measure below then refines it.
  const emptyAnchorRef = useRef(null);
  const toggleEmptyActions = () => {
    if (emptyActionsOpen) {
      setEmptyActionsOpen(false);
      return;
    }
    if (emptyAnchorRef.current) setEmptyAnchor(emptyAnchorRef.current);
    setEmptyActionsOpen(true);
    emptyGearRef.current?.measureInWindow?.((px, py, w, h) => {
      const rect = { x: px, y: py, width: w, height: h };
      emptyAnchorRef.current = rect;
      setEmptyAnchor(rect);
    });
  };

  const handleGlobalEdit = () => {
    setEmptyActionsOpen(false);
    if (onGlobalEditMode) onGlobalEditMode();
  };

  const handleGlobalDelete = () => {
    setEmptyActionsOpen(false);
    if (onGlobalDeleteMode) onGlobalDeleteMode();
  };

  // Icon buttons fire on press-in (no release delay).
  const emptyGearPress = useInstantPress(toggleEmptyActions);
  const emptyAddPress = useInstantPress(() => onAdd && onAdd());
  const popEditPress = useInstantPress(handleGlobalEdit);
  const popDeletePress = useInstantPress(handleGlobalDelete);

  // Saved categories never disappear: their boxes render in saved
  // order, and a saved category with no assignments at all still gets
  // its (empty) box in its usual slot. A category whose assignments
  // are all checked keeps its box here too - the checked items sit
  // at the bottom of that same box.
  const groupByKey = new Map(allGroups.map((group) => [group.key, group]));
  const query = searchQuery.trim().toLowerCase();
  const groupsWithEmpty = [];
  const seenKeys = new Set();
  for (const saved of emptyGroups) {
    if (seenKeys.has(saved.key)) continue;
    seenKeys.add(saved.key);
    const real = groupByKey.get(saved.key);
    if (real) {
      groupsWithEmpty.push(real);
    } else if (!query || saved.category.toLowerCase().includes(query)) {
      groupsWithEmpty.push({
        key: saved.key,
        category: saved.category,
        colorKey: saved.colorKey,
        items: [],
      });
    }
  }
  for (const group of allGroups) {
    if (!seenKeys.has(group.key)) groupsWithEmpty.push(group);
  }

  const hasAny = groupsWithEmpty.length > 0;

  if (!hasAny) {
    // No assignments (or no search matches): one blank category-style
    // box — coloured dot + header row on top, empty body below. The
    // arrow opens a fresh assignment editor, like on a category card.
    return (
      <View style={[styles.gridRow, !barActive && styles.gridTopMargin]}>
        <View style={styles.gridCell}>
          <View
            style={[
              styles.emptyCard,
              emptyCardWidth > 0 && {
                // One-column: cap the square-tile height so the
                // blank box stays a small rectangle, not a banner.
                minHeight:
                  columns === 'one'
                    ? Math.min(emptyCardWidth, 200)
                    : Math.round(emptyCardWidth * 1.5),
              },
            ]}
            onLayout={(event) => {
              const w = event.nativeEvent.layout.width;
              if (Math.abs(w - emptyCardWidth) > 0.5) setEmptyCardWidth(w);
            }}
          >
        <View style={styles.emptyHeader}>
          <View style={styles.emptyHeaderLeft}>
            <View
              style={[
                styles.emptyDot,
                { backgroundColor: colorFor(DEFAULT_TODO_COLOR).hex },
              ]}
            />
            <Text
              style={[
                styles.emptyCategory,
                { fontSize: Math.round(16 * textScale) },
              ]}
              numberOfLines={1}
            >
              Assignments
            </Text>
          </View>
          {!deleteMode ? (
            <View style={styles.emptyHeaderActions}>
              <Pressable
                ref={emptyGearRef}
                {...guardInstantPress(emptyGearPress)}
                delayPressIn={65}
                onLayout={() => {
                  emptyGearRef.current?.measureInWindow?.(
                    (px, py, w, h) => {
                      if (w > 0 && h > 0) {
                        emptyAnchorRef.current = {
                          x: px,
                          y: py,
                          width: w,
                          height: h,
                        };
                      }
                    },
                  );
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={
                  emptyActionsOpen ? 'Close assignment settings' : 'Assignment settings'
                }
                accessibilityState={{ selected: emptyActionsOpen }}
                style={({ pressed }) => [
                  styles.emptyArrowButton,
                  pressed && styles.emptyArrowButtonPressed,
                ]}
              >
                <Animated.View
                  style={{
                    transform: [
                      {
                        rotate: emptyGearAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0deg', '90deg'],
                        }),
                      },
                    ],
                  }}
                >
                  <Ionicons
                    name="settings-outline"
                    size={24}
                    color={palette.textFaint}
                  />
                </Animated.View>
              </Pressable>
              <Pressable
                {...guardInstantPress(emptyAddPress)}
                delayPressIn={65}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Add assignment"
                style={({ pressed }) => [
                  styles.emptyArrowButton,
                  pressed && styles.emptyArrowButtonPressed,
                ]}
              >
                <Ionicons
                  name="add"
                  size={25}
                  color={palette.textFaint}
                />
              </Pressable>
            </View>
          ) : null}
        </View>
        {emptyGearPillMounted && emptyAnchor ? (
          <Modal
            transparent
            visible
            animationType="none"
            onRequestClose={() => setEmptyActionsOpen(false)}
          >
            <Pressable
              style={styles.gearPillBackdrop}
              onPressIn={() => setEmptyActionsOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close assignment settings"
            />
            <Animated.View
              pointerEvents="box-none"
              style={[
                styles.gearPill,
                {
                  // sw229/sw247: pill (116 wide) centered under the
                  // gear - the -58 offset is half the pill width, so
                  // it stays centered directly beneath the gear icon
                  // (the anchor rect keeps this 40px empty-board
                  // gear centered too); the 116 clamp keeps it on
                  // screen.
                  left: Math.max(
                    8,
                    Math.min(
                      emptyAnchor.x + emptyAnchor.width / 2 - 58,
                      boardScreenWidth - 116 - 8,
                    ),
                  ),
                  top: emptyAnchor.y + emptyAnchor.height + 6,
                  opacity: emptyGearAnim,
                  transform: [
                    {
                      translateY: emptyGearAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-6, 0],
                      }),
                    },
                    {
                      scaleX: emptyGearAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.55, 1],
                      }),
                    },
                  ],
                  transformOrigin: '50% 0%',
                  // sw228 pill frost on web (native via BlurView).
                  backdropFilter: 'blur(24px)',
                  WebkitBackdropFilter: 'blur(24px)',
                },
              ]}
            >
              <BlurView
                intensity={55}
                tint="dark"
                style={styles.gearPillBlur}
                pointerEvents="none"
              />
              <Pressable
                {...guardInstantPress(popDeletePress)}
                accessibilityRole="button"
                accessibilityLabel="Delete assignments"
                style={({ pressed }) => [
                  styles.gearPillButton,
                  pressed && styles.gearPillButtonPressed,
                ]}
              >
                <Ionicons name="trash-outline" size={25} color="#FF453A" />
              </Pressable>
              <Pressable
                {...guardInstantPress(popEditPress)}
                accessibilityRole="button"
                accessibilityLabel="Edit assignments"
                style={({ pressed }) => [
                  styles.gearPillButton,
                  pressed && styles.gearPillButtonPressed,
                ]}
              >
                <Ionicons name="pencil-outline" size={25} color="#FFFFFF" />
              </Pressable>
            </Animated.View>
          </Modal>
        ) : null}
        <View style={styles.emptyBody} />
          </View>
        </View>
        <View style={styles.gridCell} />
      </View>
    );
  }

  return (
    <GroupGrid
      groups={groupsWithEmpty}
      columns={columns}
      textScale={textScale}
      deleteMode={deleteMode}
      editMode={editMode}
      onToggle={onToggle}
      onRenameTodo={onRenameTodo}
      onEnterEditMode={onEnterEditMode}
      onEnterDeleteMode={onEnterDeleteMode}
      editCategoryKey={editCategoryKey}
      deleteCategoryKey={deleteCategoryKey}
      onDelete={onDelete}
      onDeleteCategory={onDeleteCategory}
      onRenameCategory={onRenameCategory}
      onDropTodoOnDate={onDropTodoOnDate}
      onAddTodoToCategory={onAddTodoToCategory}
      onReorderTodos={onReorderTodos}
      onMoveTodoToCategory={onMoveTodoToCategory}
      highlightedTodoId={highlightedTodoId}
      highlightedCategoryKey={highlightedCategoryKey}
      noTopMargin={barActive}
    />
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  grid: {
    gap: 6,
    // sw147/sw150: boxes shifted left and larger (4pt left /
    // 8pt right inset, 6pt row gap) with all four rounded
    // corners still visible (never clip). Cells stay flex:1, so
    // the box beside each one keeps an equal share of the row.
    paddingLeft: spacing.xs,
    paddingRight: spacing.sm,
  },
  // Pushes the category boxes down from the top of the Tasks page
  // (they sat flush under the header); skipped when a mode bar
  // already occupies that space. (sw147: 16pt instead of 24pt;
  // sw171: 8pt so the boxes sit closer under the Version line.)
  gridTopMargin: {
    marginTop: spacing.sm,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  gridCell: {
    flex: 1,
    minWidth: 0,
  },
  emptyCard: {
    borderRadius: 10,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  emptyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 24,
    marginBottom: spacing.sm,
  },
  emptyHeaderLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: spacing.sm,
  },
  emptyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  emptyCategory: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '500',
    color: palette.text,
  },
  emptyArrowButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyArrowButtonPressed: {
    backgroundColor: palette.glass,
    transform: [{ scale: 0.92 }],
  },
  emptyHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  // sw228: horizontal frosted gear pill (see emptyGearPillMounted).
  gearPillBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  gearPill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    width: 116,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(34, 34, 38, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 8,
    gap: 8,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  gearPillBlur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 28,
    overflow: 'hidden',
  },
  gearPillButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gearPillButtonPressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  emptyBody: {
    height: 44,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
