import { Platform } from 'react-native';
import { buildWidgetTimeline } from '../utils/nextEvent';

/**
 * Pushes the next-event timeline into the iOS widget. The widget
 * module touches native code the moment it's created, so it's only
 * required on iOS — on web/Android this is a no-op and the web bundle
 * never executes it.
 */
let widget = null;
if (Platform.OS === 'ios') {
  try {
    // eslint-disable-next-line global-require
    widget = require('./NextEventWidget').default;
  } catch {
    widget = null;
  }
}

export function syncNextEventWidget(events) {
  if (!widget) return;
  try {
    widget.updateTimeline(buildWidgetTimeline(events || []));
  } catch {
    // Widget extension not present (e.g. Expo Go) — app continues fine.
  }
}
