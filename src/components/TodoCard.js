import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
  onDelete,
  onAdd,
}) {
  const color = colorFor(group.colorKey);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={[styles.dot, { backgroundColor: color.hex }]} />
          <Text style={styles.category} numberOfLines={1}>
            {group.category}
          </Text>
        </View>

        {!deleteMode ? (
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
        ) : null}
      </View>

      <View style={styles.items}>
        {group.items.map((todo) => (
          <TodoRow
            key={todo.id}
            todo={todo}
            colorHex={colorFor(todo.color).hex}
            deleteMode={deleteMode}
            editMode={editMode}
            onToggle={onToggle}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
      </View>
    </View>
  );
}

function TodoRow({ todo, colorHex, deleteMode, editMode = false, onToggle, onEdit, onDelete }) {
  const completed = Boolean(todo.completed);

  const handlePress = () => {
    if (deleteMode) {
      onDelete(todo);
    } else if (editMode) {
      if (onEdit) onEdit(todo);
    } else {
      onToggle(todo);
    }
  };

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={
        deleteMode
          ? `Delete ${todo.title}`
          : editMode
            ? `Edit ${todo.title}`
            : completed
              ? `Mark ${todo.title} as not done`
              : `Mark ${todo.title} as done`
      }
      accessibilityState={{ checked: completed, disabled: Boolean(todo._pending) }}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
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

      <Text
        style={[
          styles.title,
          completed && styles.titleCompleted,
          todo._pending && styles.titlePending,
        ]}
      >
        {todo.title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 10,
    backgroundColor: palette.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 24,
    marginBottom: spacing.sm,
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
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  category: {
    flexShrink: 1,
    fontSize: 13,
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
  items: {
    gap: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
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
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  checkboxPending: {
    opacity: 0.45,
  },
  deleteCircle: {
    width: 24,
    height: 24,
    borderRadius: 10,
    backgroundColor: palette.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  editCircle: {
    width: 24,
    height: 24,
    borderRadius: 10,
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
