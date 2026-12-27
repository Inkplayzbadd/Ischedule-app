import { Capsule, HStack, Text, VStack } from '@expo/ui/swift-ui';
import {
  background,
  font,
  foregroundStyle,
  frame,
  padding,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget } from 'expo-widgets';

/**
 * iOS home-screen widget layout: your next upcoming event on black.
 * Runs in the widget extension's isolated runtime — pure function of
 * props, no hooks, no module-scope values (see the 'widget' rules).
 * Tapping anywhere opens the app at that event (ischedule://event/id).
 */
const NextEventWidgetLayout = (props) => {
  'widget';
  const hasEvent = Boolean(props && props.hasEvent);
  const kicker = (props && props.kicker) || 'SCHEDULE';
  const title = (props && props.title) || 'No upcoming events';
  const timeLabel = (props && props.timeLabel) || 'Tap to open Schedule';
  const colorHex = (props && props.colorHex) || '#3A3A3C';
  const url = (props && props.url) || 'ischedule://';

  return (
    <HStack
      spacing={10}
      modifiers={[background('#000000'), padding({ all: 14 }), widgetURL(url)]}
    >
      <Capsule modifiers={[frame({ width: 4, height: 40 }), foregroundStyle(colorHex)]} />
      <VStack alignment="leading" spacing={5}>
        <Text
          modifiers={[font({ size: 11, weight: 'bold' }), foregroundStyle('#8AB4FF')]}
        >
          {kicker}
        </Text>
        <Text
          modifiers={[font({ size: 16, weight: 'bold' }), foregroundStyle('#FFFFFF')]}
        >
          {title}
        </Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#C6CEDD')]}>
          {timeLabel}
        </Text>
      </VStack>
    </HStack>
  );
};

export default createWidget('NextEventWidget', NextEventWidgetLayout);
