import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet } from 'react-native';
import {
  Text,
  View,
  clearAppGroupContainer,
  close,
  openHostApp,
} from 'expo-share-extension';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';

/**
 * iOS share extension sheet: shown when Schedule is picked from
 * another app's share sheet (e.g. sharing text/a note from Notes or
 * a URL from Safari). Confirms the shared content, then hands it to
 * the main app over the ischedule:// deep link, where AppShell
 * imports each line as an assignment. Text is sent through the URL,
 * so it is capped (~3.5k chars covers realistic shared lists).
 *
 * Text/View come from expo-share-extension (the stock RN ones
 * mis-scale fonts inside share extensions).
 */
const MAX_SHARED_CHARS = 3500;

export default function ShareExtension({ text, url, images }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const [busy, setBusy] = useState(false);
  const payload = (text || url || '').trim();
  const truncated = payload.slice(0, MAX_SHARED_CHARS);
  const sharedImage = Array.isArray(images) && images.length > 0 ? String(images[0]) : '';
  const imageUri = !sharedImage
    ? ''
    : sharedImage.startsWith('file://') || sharedImage.startsWith('http')
      ? sharedImage
      : sharedImage.startsWith('/')
        ? `file://${sharedImage}`
        : sharedImage;

  const handleAdd = () => {
    if (busy) return;
    if (imageUri) {
      setBusy(true);
      // The photo file stays in the app-group container; the main
      // app opens the Restore review sheet on it, reads the list,
      // and deletes the temp file when done.
      openHostApp(`share?image=${encodeURIComponent(sharedImage)}`);
      return;
    }
    if (!payload) return;
    setBusy(true);
    openHostApp(`share?text=${encodeURIComponent(truncated)}`);
    // openHostApp closes the extension from native; nothing else to do.
  };

  const handleCancel = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await clearAppGroupContainer();
    } catch (e) {
      // Nothing shared to clean up (text shares store no files).
    }
    close();
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Add to Schedule</Text>
      {imageUri ? (
        <>
          <Image
            source={{ uri: imageUri }}
            style={styles.previewImage}
            resizeMode="contain"
            accessibilityLabel="Shared photo preview"
          />
          <Text style={styles.hint}>
            We will read the list in this photo and add its categories and items to Tasks.
          </Text>
        </>
      ) : payload ? (
        <ScrollView style={styles.preview} contentContainerStyle={styles.previewContent}>
          <Text style={styles.previewText}>{payload}</Text>
        </ScrollView>
      ) : (
        <Text style={styles.emptyText}>Nothing was shared.</Text>
      )}
      <View style={styles.actions}>
        <Pressable
          onPress={handleCancel}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Cancel share"
          style={({ pressed }) => [styles.cancelButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={handleAdd}
          disabled={(!payload && !imageUri) || busy}
          accessibilityRole="button"
          accessibilityLabel="Add shared text to Schedule"
          style={({ pressed }) => [
            styles.addButton,
            (!payload || busy) && styles.addButtonDisabled,
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.addButtonText}>Add to Tasks</Text>
        </Pressable>
      </View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.bg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: palette.text,
    marginBottom: spacing.md,
  },
  preview: {
    flex: 1,
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    marginBottom: spacing.lg,
  },
  previewContent: {
    padding: spacing.md,
  },
  previewImage: {
    flex: 1,
    width: '100%',
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    marginBottom: spacing.md,
  },
  hint: {
    fontSize: 14,
    lineHeight: 19,
    color: palette.textDim,
    marginBottom: spacing.lg,
  },
  previewText: {
    fontSize: 15,
    lineHeight: 21,
    color: palette.text,
  },
  emptyText: {
    flex: 1,
    fontSize: 15,
    color: palette.textFaint,
    marginBottom: spacing.lg,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  cancelButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface3,
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '600',
    color: palette.text,
  },
  addButton: {
    flex: 1.6,
    minHeight: 48,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.accent,
  },
  addButtonDisabled: {
    opacity: 0.45,
  },
  addButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: palette.onAccent,
  },
  buttonPressed: {
    opacity: 0.8,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
