import React, { useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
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
        {visibleItems.map((todo) => (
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
            color="#000000"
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
    justifyContent: 'center',
    gap: 4,
    height: 36,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  showMoreButtonPressed: {
    opacity: 0.85,
  },
  showMoreText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000000',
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
