import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

/**
 * Catches render/effect errors anywhere in the tree and shows the
 * error on screen instead of unmounting to a black root view
 * (what a Release build otherwise does with a fatal JS error).
 * On a physical device with no console attached this on-screen
 * message is the only visible diagnostic channel; the same error
 * is also reported via console.error for attached log capture.
 */
export default class StartupErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(
      '[StartupErrorBoundary]',
      error,
      info && info.componentStack ? info.componentStack : '',
    );
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>Schedule failed to start</Text>
          <Text style={styles.message}>
            {String((error && error.message) || error)}
          </Text>
          {!!(error && error.stack) && (
            <Text style={styles.stack}>{String(error.stack)}</Text>
          )}
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  content: {
    padding: 20,
    paddingTop: 60,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 12,
  },
  message: {
    color: '#FF7A7A',
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 16,
  },
  stack: {
    color: '#AAAAAA',
    fontSize: 12,
    lineHeight: 17,
  },
});
