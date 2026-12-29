import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MENU_POPOVER, colorFor, DEFAULT_TODO_COLOR, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { categoryKey } from '../data/todosRepository';
import TodoCard from './TodoCard';
import AnchoredPopover from './AnchoredPopover';
import { animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';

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
        <View key={rowIndex} style={[styles.gridRow, columns !== 'one' && styles.gridRowFill]}>
          {row.map((group) => (
            <View key={group.key} style={styles.gridCell}>
              <TodoCard
                group={group}
                deleteMode={deleteMode || deleteCategoryKey === group.key}
                // Editing is global: entering edit mode from any
                // category's gear still lets you rename every
                // category and edit every list item. (Delete stays
                // scoped per category.)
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

  // Empty-box settings (gear beside the + on top): anchored Edit/Delete
  // popover like the category cards, driving the global modes.
  const [emptyActionsOpen, setEmptyActionsOpen] = useState(false);
  const [emptyCardWidth, setEmptyCardWidth] = useState(0);
  const emptyGearRef = useRef(null);
  const [emptyAnchor, setEmptyAnchor] = useState(null);
  const emptyGearAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    animateExpand(emptyGearAnim, emptyActionsOpen ? 1 : 0).start();
  }, [emptyActionsOpen, emptyGearAnim]);

  // Cached gear rect (kept fresh on layout) so the popover opens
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
      <View style={[styles.gridRow, !barActive && styles.gridTopMargin, columns !== 'one' && styles.gridRowFill]}>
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
                    : emptyCardWidth,
              },
              columns !== 'one' && styles.emptyCardFill,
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
                {...emptyGearPress}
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
                {...emptyAddPress}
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
        <AnchoredPopover
          open={emptyActionsOpen}
          anchorRect={emptyAnchor}
          onClose={() => setEmptyActionsOpen(false)}
          width={MENU_POPOVER.gearWidth}
          borderRadius={MENU_POPOVER.gearBorderRadius}
          contentStyle={styles.popContent}
          solid
        >
          <Pressable
            {...popEditPress}
            accessibilityRole="button"
            accessibilityLabel="Edit assignments"
            style={({ pressed }) => [
              styles.popRow,
              pressed && styles.popRowPressed,
            ]}
          >
            <Ionicons name="pencil-outline" size={MENU_POPOVER.iconSize} color={palette.text} />
            <Text style={styles.actionText}>Edit</Text>
          </Pressable>
          <Pressable
            {...popDeletePress}
            accessibilityRole="button"
            accessibilityLabel="Delete assignments"
            style={({ pressed }) => [
              styles.popRow,
              pressed && styles.popRowPressed,
            ]}
          >
            <Ionicons name="trash-outline" size={MENU_POPOVER.iconSize} color={palette.danger} />
            <Text style={[styles.actionText, styles.actionTextDanger]}>Delete</Text>
          </Pressable>
        </AnchoredPopover>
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
    flex: 1,
    gap: 10,
  },
  // Pushes the category boxes down from the top of the Tasks page
  // (they sat flush under the header); skipped when a mode bar
  // already occupies that space.
  gridTopMargin: {
    marginTop: spacing.xl,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    // Bleed 6pt into the page padding each side so boxes land at
    // ~202pt wide with ~9pt screen insets / 10pt gaps (reference).
    marginHorizontal: -6,
  },
  // Multi-column rows share the board height so category boxes
  // fill the page instead of ending as width-sized squares.
  gridRowFill: {
    flex: 1,
    alignItems: 'stretch',
  },
  emptyCardFill: {
    flex: 1,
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
  popContent: {
    paddingVertical: spacing.xs,
    paddingHorizontal: 0,
  },
  popRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: MENU_POPOVER.rowMinHeight,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: MENU_POPOVER.gearRowBorderRadius,
  },
  popRowPressed: {
    backgroundColor: palette.surface3,
  },
  actionText: {
    fontSize: MENU_POPOVER.textSize,
    fontWeight: MENU_POPOVER.textWeight,
    color: palette.text,
  },
  actionTextDanger: {
    color: palette.danger,
  },
  emptyBody: {
    height: 44,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
