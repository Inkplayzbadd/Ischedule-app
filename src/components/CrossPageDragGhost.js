import React, { useEffect, useReducer } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { palette, paletteLight, useTheme } from '../theme';
import { formatDayHeading } from '../utils/date';
import {
  getTodoDragSession,
  subscribeTodoDragPointer,
  subscribeTodoDragSession,
} from '../utils/todoDragSession';

/**
 * Floating label that follows the finger while an assignment row is
 * being dragged across pages: the row itself lives on the Assignments
 * page (which slides away when the page switches to Schedule), so this
 * ghost at the root keeps the dragged item visible over the calendar.
 * Shows the hovered date while the pointer is over a day cell.
 */
export default function CrossPageDragGhost() {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const [, bump] = useReducer((c) => c + 1, 0);

  useEffect(() => subscribeTodoDragSession(bump), []);
  useEffect(() => subscribeTodoDragPointer(bump), []);

  const session = getTodoDragSession();
  if (
    !session.active ||
    session.crossedPage !== 'schedule' ||
    session.pointerX == null ||
    session.pointerY == null
  ) {
    return null;
  }

  const hoverISO = session.hoverFab && session.fabDateISO
    ? session.fabDateISO
    : session.hoverDateISO;
  const dateLabel = hoverISO ? formatDayHeading(hoverISO) : null;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.ghost,
        {
          left: session.pointerX - 90,
          top: session.pointerY - 72,
          borderColor: hoverISO ? palette.accent : palette.separator,
        },
      ]}
    >
      <View
        style={[
          styles.dot,
          { backgroundColor: session.colorHex || palette.accent },
        ]}
      />
      <View style={styles.textWrap}>
        <Text style={styles.title} numberOfLines={1}>
          {session.title || 'Assignment'}
        </Text>
        {dateLabel ? (
          <Text style={styles.date} numberOfLines={1}>
            {session.hoverFab && hoverISO === session.fabDateISO
              ? `Add event · ${dateLabel}`
              : dateLabel}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  ghost: {
    position: 'absolute',
    width: 180,
    zIndex: 999,
    elevation: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: palette.materialStrong,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    flexShrink: 0,
  },
  textWrap: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
    color: palette.text,
  },
  date: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.accentText,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
