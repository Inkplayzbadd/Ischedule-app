import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';

/**
 * Photo sources for Restore Data: camera, photo library, or the system
 * file picker. Each returns `{ uri, mimeType, fileName }`, `null` when
 * the user cancels, and throws a friendly Error when access is denied.
 */

const EXTENSION_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  heif: 'image/heif',
  webp: 'image/webp',
  gif: 'image/gif',
};

function mimeTypeFor(asset) {
  if (asset?.mimeType) return asset.mimeType;
  const name = String(asset?.fileName || asset?.name || asset?.uri || '');
  const ext = name.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
  return EXTENSION_MIME[ext] || 'image/jpeg';
}

function toImageAsset(asset) {
  return {
    uri: asset.uri,
    mimeType: mimeTypeFor(asset),
    fileName: asset.fileName || asset.name || null,
  };
}

export async function pickFromCamera() {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Camera access is off. Turn it on in Settings to photograph a list.');
  }
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 0.75,
    exif: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  return toImageAsset(result.assets[0]);
}

export async function pickFromLibrary() {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Photo access is off. Turn it on in Settings to choose a photo.');
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.75,
    exif: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  return toImageAsset(result.assets[0]);
}

export async function pickFromFiles() {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'image/*',
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  return toImageAsset(result.assets[0]);
}
