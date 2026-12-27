import React, { useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colorFor, DEFAULT_TODO_COLOR, palette, spacing } from '../theme';
import { categoryKey } from '../data/todosRepository';
import TodoCard from './TodoCard';

/**
 * Groups todos by category while preserving first-appearance order.
 * Inside each category, unchecked assignments come first and checked
 * ones are pushed to the bottom of the same group - checking an item
 * never moves it into a separate container.
 */
export function groupTodos(todos, todoOrder = null) {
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
      items: [
        ...ordered.filter((todo) => !todo.completed),
        ...ordered.filter((todo) => todo.completed),
      ],
    };
  });
}

/** Chunks groups into rows of two in creation order: a newly created
 *  box always lands beside the previous one, or starts the next row when
 *  the current row is full. */
function chunkRows(groups) {
  const rows = [];
  for (let i = 0; i < groups.length; i += 2) {
    rows.push(groups.slice(i, i + 2));
  }
  return rows;
}

function GroupGrid({ groups, deleteMode, editMode, editCategoryKey, deleteCategoryKey, onToggle, onEdit, onEnterEditMode, onEnterDeleteMode, onDelete, onDeleteCategory, onAdd, onReorderTodos, onMoveTodoToCategory }) {
  const rows = useMemo(() => chunkRows(groups), [groups]);

  return (
    <View style={styles.grid}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.gridRow}>
          {row.map((group) => (
            <View key={group.key} style={styles.gridCell}>
              <TodoCard
                group={group}
                deleteMode={deleteMode || deleteCategoryKey === group.key}
                editMode={editMode || editCategoryKey === group.key}
                onToggle={onToggle}
                onEdit={onEdit}
                onEnterEditMode={onEnterEditMode}
                onEnterDeleteMode={onEnterDeleteMode}
                onDelete={onDelete}
                onDeleteCategory={onDeleteCategory}
                onAdd={onAdd}
                onReorderTodos={onReorderTodos}
                onMoveTodoToCategory={onMoveTodoToCategory}
              />
            </View>
          ))}
          {row.length === 1 ? <View style={styles.gridCell} /> : null}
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
  onEdit,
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
  onAdd,
}) {
  const allGroups = useMemo(
    () => groupTodos(todos, todoOrder),
    [todos, todoOrder],
  );

  // Empty-box settings menu (gear beside the + on top): same expanding
  // Edit/Delete pills as the category cards, driving the global modes.
  const [emptyActionsOpen, setEmptyActionsOpen] = useState(false);
  const [emptyActionsMounted, setEmptyActionsMounted] = useState(false);
  const [emptyActionsHeight, setEmptyActionsHeight] = useState(0);
  const [emptyCardWidth, setEmptyCardWidth] = useState(0);
  const emptyActionsAnim = useRef(new Animated.Value(0)).current;
  const emptyActionsTargetRef = useRef(0);

  const animateEmptyActions = (to) => {
    emptyActionsTargetRef.current = to;
    Animated.timing(emptyActionsAnim, {
      toValue: to,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && to === 0) setEmptyActionsMounted(false);
    });
  };

  const toggleEmptyActions = () => {
    if (emptyActionsOpen) {
      setEmptyActionsOpen(false);
      animateEmptyActions(0);
    } else {
      setEmptyActionsOpen(true);
      setEmptyActionsMounted(true);
      if (emptyActionsHeight > 0) animateEmptyActions(1);
    }
  };

  const handleGlobalEdit = () => {
    setEmptyActionsOpen(false);
    animateEmptyActions(0);
    if (onGlobalEditMode) onGlobalEditMode();
  };

  const handleGlobalDelete = () => {
    setEmptyActionsOpen(false);
    animateEmptyActions(0);
    if (onGlobalDeleteMode) onGlobalDeleteMode();
  };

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
      <View style={styles.gridRow}>
        <View style={styles.gridCell}>
          <View
            style={[
              styles.emptyCard,
              emptyCardWidth > 0 && { minHeight: emptyCardWidth },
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
            <Text style={styles.emptyCategory} numberOfLines={1}>
              Assignments
            </Text>
          </View>
          {!deleteMode ? (
            <View style={styles.emptyHeaderActions}>
              <Pressable
                onPress={toggleEmptyActions}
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
                        rotate: emptyActionsAnim.interpolate({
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
                onPress={() => onAdd && onAdd()}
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
                  size={21}
                  color={palette.textFaint}
                />
              </Pressable>
            </View>
          ) : null}
        </View>
        {emptyActionsMounted ? (
          <Animated.View
            style={[
              styles.actionsExpand,
              {
                height: emptyActionsAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, emptyActionsHeight],
                }),
                opacity: emptyActionsAnim.interpolate({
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
                if (Math.abs(h - emptyActionsHeight) > 0.5) {
                  setEmptyActionsHeight(h);
                  if (emptyActionsOpen && emptyActionsTargetRef.current !== 1) {
                    animateEmptyActions(1);
                  }
                }
              }}
            >
              <View style={styles.actionsRow}>
                <Pressable
                  onPress={handleGlobalEdit}
                  accessibilityRole="button"
                  accessibilityLabel="Edit assignments"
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
                  onPress={handleGlobalDelete}
                  accessibilityRole="button"
                  accessibilityLabel="Delete assignments"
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
      deleteMode={deleteMode}
      editMode={editMode}
      onToggle={onToggle}
      onEdit={onEdit}
      onEnterEditMode={onEnterEditMode}
      onEnterDeleteMode={onEnterDeleteMode}
      editCategoryKey={editCategoryKey}
      deleteCategoryKey={deleteCategoryKey}
      onDelete={onDelete}
      onDeleteCategory={onDeleteCategory}
      onAdd={onAdd}
      onReorderTodos={onReorderTodos}
      onMoveTodoToCategory={onMoveTodoToCategory}
    />
  );
}

const styles = StyleSheet.create({
  grid: {
    gap: spacing.md,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  gridCell: {
    flex: 1,
    minWidth: 0,
  },
  emptyCard: {
    borderRadius: 10,
    backgroundColor: palette.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  emptyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 24,
    marginBottom: spacing.xs,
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
    width: 10,
    height: 10,
    borderRadius: 5,
    flexShrink: 0,
  },
  emptyCategory: {
    flexShrink: 1,
    fontSize: 13,
    marginTop: 2,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: palette.text,
  },
  emptyArrowButton: {
    width: 28,
    height: 28,
    borderRadius: 10,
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
    gap: 8,
    height: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: 999,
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
  emptyBody: {
    height: 44,
  },
});
