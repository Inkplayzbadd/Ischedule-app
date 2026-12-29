import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';

/**
 * Photo -> structured list extraction.
 *
 * The selected image is sent to a vision model (OpenAI chat completions
 * by default) with a strict extraction prompt; the model must reply with
 * only `{ "categories": [{ "name": "", "items": [] }] }` JSON, which is
 * parsed and normalised here.
 *
 * Configuration (set in the build environment, e.g. Codemagic vars):
 *   EXPO_PUBLIC_OPENAI_API_KEY  API key (required)
 *   EXPO_PUBLIC_VISION_MODEL    override model (default 'gpt-4o-mini')
 *   EXPO_PUBLIC_VISION_API_URL  override endpoint (OpenAI-compatible)
 *
 * Note: EXPO_PUBLIC_* values are embedded in the app binary, so this key
 * ships with the app — use a restricted/spend-capped key. A server-side
 * proxy (e.g. a Supabase Edge Function holding the key) can replace the
 * direct call later without touching callers.
 */

export const VISION_SYSTEM_PROMPT =
  'You are a data extraction tool. Identify every category in this image. For each category, extract the items under it. If an item has no clear category, use \'Uncategorized\'. Return ONLY valid JSON: `{ "categories": [{ "name": "", "items": [] }] }`';

const API_URL =
  process.env.EXPO_PUBLIC_VISION_API_URL || 'https://api.openai.com/v1/chat/completions';
const API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY || '';
const MODEL = process.env.EXPO_PUBLIC_VISION_MODEL || 'gpt-4o-mini';

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** Read a local/blob image URI as base64 (FileSystem first, fetch fallback). */
async function imageUriToBase64(uri) {
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (base64) return base64;
  } catch (e) {
    // Fall through to the fetch path (e.g. web blob URLs).
  }
  const response = await fetch(uri);
  return arrayBufferToBase64(await response.arrayBuffer());
}


/**
 * Transcode/resize the photo to a vision-friendly JPEG (<=1600px).
 * iPhone photos are often HEIC (rejected by vision APIs) and/or
 * multi-megapixel (huge base64 payloads that time out). Falls back
 * to the original bytes when manipulation is unavailable.
 */
async function imageToBase64ForVision(uri, mimeType) {
  try {
    const manipulated = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1600 } }],
      { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG },
    );
    if (manipulated?.uri) {
      const base64 = await imageUriToBase64(manipulated.uri);
      if (base64) return { base64, mimeType: 'image/jpeg' };
    }
  } catch (e) {
    // Fall through to the original image.
  }
  const base64 = await imageUriToBase64(uri);
  return { base64, mimeType: mimeType || 'image/jpeg' };
}

function itemToText(item) {
  if (item == null) return '';
  if (typeof item === 'string') return item.trim();
  if (typeof item === 'object') {
    return String(item.title || item.name || item.text || item.label || '').trim();
  }
  return String(item).trim();
}

/**
 * Parse the model's reply into `[{ name, items: [string] }]`: tolerates
 * code fences / surrounding prose, merges duplicate category names, and
 * drops empty categories/items.
 */
export function parseCategories(content) {
  const raw = String(content || '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    // Last resort: slice out the outermost JSON object.
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new Error('The model returned something unreadable. Try a clearer photo.');
    }
    parsed = JSON.parse(raw.slice(start, end + 1));
  }

  const list = Array.isArray(parsed?.categories) ? parsed.categories : [];
  const byKey = new Map();
  for (const entry of list) {
    const name = String(entry?.name || '').replace(/\s+/g, ' ').trim() || 'Uncategorized';
    const items = (Array.isArray(entry?.items) ? entry.items : [])
      .map(itemToText)
      .filter(Boolean);
    if (items.length === 0) continue;
    const key = name.toUpperCase();
    if (!byKey.has(key)) byKey.set(key, { name, items: [] });
    const bucket = byKey.get(key);
    for (const item of items) {
      if (!bucket.items.some((existing) => existing.toLowerCase() === item.toLowerCase())) {
        bucket.items.push(item);
      }
    }
  }
  return [...byKey.values()];
}

/** Send an image to the vision model and return the extracted categories. */
export async function extractStructuredList({ uri, mimeType }, { signal } = {}) {
  if (!API_KEY) {
    throw new Error(
      "Photo restore isn't set up yet — add EXPO_PUBLIC_OPENAI_API_KEY to the build environment.",
    );
  }
  const { base64, mimeType: preparedMimeType } = await imageToBase64ForVision(uri, mimeType);
  // 45s ceiling: a hung request used to leave the sheet's skeleton
  // spinning forever. The caller's abort (sheet closed) still wins;
  // a timeout surfaces as a readable error instead of AbortError
  // (which the sheet treats as a deliberate cancel and swallows).
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 45000);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener?.('abort', forwardAbort, { once: true });
  }
  let response;
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: VISION_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Extract the structured list from this image.' },
              {
                type: 'image_url',
                image_url: { url: `data:${preparedMimeType || 'image/jpeg'};base64,${base64}` },
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut) {
      const timeoutError = new Error(
        'Reading that photo took too long. Check your connection and try again.',
      );
      timeoutError.name = 'TimeoutError';
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', forwardAbort);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      detail = body?.error?.message || '';
    } catch (e) {
      // Non-JSON error body — fall back to the status line below.
    }
    throw new Error(detail || `Vision request failed (${response.status}). Try again.`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('The model returned an empty response. Try a clearer photo.');
  }
  const categories = parseCategories(content);
  if (categories.length === 0) {
    throw new Error('No lists were found in that photo.');
  }
  return categories;
}
