const { getDefaultConfig } = require('expo/metro-config');
const { withShareExtension } = require('expo-share-extension/metro');

// Adds the `*.share.js` extension entry (index.share.js) that the iOS
// share extension bundles from. Main/web bundles are unaffected.
module.exports = withShareExtension(getDefaultConfig(__dirname));
