import { AppRegistry } from 'react-native';
import ShareExtension from './src/components/ShareExtension';

// iOS share extension entry point (bundled from index.share.js by
// expo-share-extension's metro wrapper + Xcode build phase). The
// first argument must be exactly "shareExtension".
AppRegistry.registerComponent('shareExtension', () => ShareExtension);
