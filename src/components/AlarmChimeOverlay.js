import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { stopAlarmChime, subscribeAlarmChime } from '../utils/alarmKit';

/** Shown over every page and sheet while the chime is looping. */
export default function AlarmChimeOverlay() {
  const [label, setLabel] = useState(null);
  useEffect(() => subscribeAlarmChime(setLabel), []);
  if (!label) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={stopAlarmChime}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title} numberOfLines={2}>{label}</Text>
          <Text style={styles.body}>Time is up!</Text>
          <Pressable accessibilityRole="button" onPress={stopAlarmChime} style={styles.button}>
            <Text style={styles.buttonText}>Dismiss</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)', padding: 24 },
  card: { width: '100%', maxWidth: 320, alignItems: 'center', backgroundColor: '#1C1C1E', borderRadius: 20, padding: 24 },
  title: { color: '#FFFFFF', fontSize: 22, fontWeight: '600', textAlign: 'center' },
  body: { color: '#AEAEB2', fontSize: 15, marginTop: 6, marginBottom: 20 },
  button: { alignSelf: 'stretch', alignItems: 'center', backgroundColor: '#2F66E8', borderRadius: 24, paddingVertical: 14 },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
});
