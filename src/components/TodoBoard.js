import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
          ) : null}
        </View>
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
  emptyBody: {
    height: 44,
  },
});
