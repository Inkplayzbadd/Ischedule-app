import React, { useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colorFor, DEFAULT_TODO_COLOR, palette, spacing } from '../theme';
import { categoryKey } from '../data/todosRepository';
import TodoCard from './TodoCard';

/** Groups todos by category while preserving first-appearance order. */
export function groupTodos(todos) {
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

  return [...groups.values()];
}

/** Balances group cards across two columns, like the reference masonry. */
function distributeGroups(groups) {
  const columns = [[], []];
  const heights = [0, 0];

  for (const group of groups) {
    const estimated = 62 + group.items.length * 44;
    const column = heights[0] <= heights[1] ? 0 : 1;
    columns[column].push(group);
    heights[column] += estimated + spacing.md;
  }

  return columns;
}

function GroupColumns({ groups, deleteMode, editMode, editCategoryKey, deleteCategoryKey, onToggle, onEdit, onEnterEditMode, onEnterDeleteMode, onDelete, onAdd }) {
  const columns = useMemo(() => distributeGroups(groups), [groups]);

  return (
    <View style={styles.columns}>
      {columns.map((column, columnIndex) => (
        <View key={columnIndex} style={styles.column}>
          {column.map((group) => (
            <TodoCard
              key={group.key}
              group={group}
              deleteMode={deleteMode || deleteCategoryKey === group.key}
              editMode={editMode || editCategoryKey === group.key}
              onToggle={onToggle}
              onEdit={onEdit}
              onEnterEditMode={onEnterEditMode}
              onEnterDeleteMode={onEnterDeleteMode}
              onDelete={onDelete}
              onAdd={onAdd}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Reference-style to-do board: pending category cards first, then a Checked
 * section with completed groups.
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
  onDelete,
  onAdd,
}) {
  const pendingGroups = useMemo(
    () => groupTodos(todos.filter((todo) => !todo.completed)),
    [todos],
  );
  const checkedGroups = useMemo(
    () => groupTodos(todos.filter((todo) => todo.completed)),
    [todos],
  );

  // Empty-box settings menu (gear beside the + on top): same expanding
  // Edit/Delete pills as the category cards, driving the global modes.
  const [emptyActionsOpen, setEmptyActionsOpen] = useState(false);
  const [emptyActionsMounted, setEmptyActionsMounted] = useState(false);
  const [emptyActionsHeight, setEmptyActionsHeight] = useState(0);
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

  const hasAny = pendingGroups.length > 0 || checkedGroups.length > 0;

  if (!hasAny) {
    // No assignments (or no search matches): one blank category-style
    // box — coloured dot + header row on top, empty body below. The
    // arrow opens a fresh assignment editor, like on a category card.
    return (
      <View style={styles.emptyCard}>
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
    );
  }

  return (
    <View>
      {pendingGroups.length > 0 ? (
        <GroupColumns
          groups={pendingGroups}
          deleteMode={deleteMode}
          editMode={editMode}
          onToggle={onToggle}
          onEdit={onEdit}
          onEnterEditMode={onEnterEditMode}
          onEnterDeleteMode={onEnterDeleteMode}
          editCategoryKey={editCategoryKey}
          deleteCategoryKey={deleteCategoryKey}
          onDelete={onDelete}
          onAdd={onAdd}
        />
      ) : null}

      {checkedGroups.length > 0 ? (
        <>
          <Text style={styles.checkedHeading}>Checked</Text>
          <GroupColumns
            groups={checkedGroups}
            deleteMode={deleteMode}
            editMode={editMode}
            onToggle={onToggle}
            onEdit={onEdit}
            onEnterEditMode={onEnterEditMode}
            onEnterDeleteMode={onEnterDeleteMode}
            editCategoryKey={editCategoryKey}
            deleteCategoryKey={deleteCategoryKey}
            onDelete={onDelete}
            onAdd={onAdd}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  columns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  column: {
    flex: 1,
    minWidth: 0,
    gap: spacing.md,
  },
  checkedHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.textDim,
    marginTop: spacing.xl,
    marginBottom: spacing.md,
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
    gap: 7,
    paddingRight: spacing.sm,
  },
  emptyDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  emptyCategory: {
    flexShrink: 1,
    fontSize: 13,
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
    gap: 6,
    height: 40,
    paddingHorizontal: spacing.md,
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
