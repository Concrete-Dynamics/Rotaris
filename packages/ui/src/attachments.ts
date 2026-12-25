import { t } from '@rotaris/i18n';
import type { ImageAttachmentInput } from '@rotaris/contracts';

export const IMAGE_SINGLE_LIMIT = 10 * 1024 * 1024;
export const IMAGE_TOTAL_LIMIT = 25 * 1024 * 1024;
export const IMAGE_COUNT_LIMIT = 10;

export function sniffImageMediaType(bytes: Uint8Array): ImageAttachmentInput['mediaType'] | null {
  const ascii = (from: number, length: number) => String.fromCharCode(...bytes.slice(from, from + length));
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  return null;
}

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(binary);
}

function limitError(current: readonly ImageAttachmentInput[], name: string, size: number): string | null {
  if (current.length >= IMAGE_COUNT_LIMIT) return t('ui.attachments.upToImagesCanBeAttached', { name, imageCountLimit: IMAGE_COUNT_LIMIT });
  if (size > IMAGE_SINGLE_LIMIT) return t('ui.attachments.eachImageMustBe10MiB', { name });
  const total = current.reduce((sum, file) => sum + file.size, size);
  return total > IMAGE_TOTAL_LIMIT ? t('ui.attachments.attachedImagesMustTotal25MiB', { name }) : null;
}

/** PD-CHAT-019 / REQ-CHAT-170: all three gestures use the same limits, before reading and on the actual bytes. */
export async function addImageFiles(current: readonly ImageAttachmentInput[], files: readonly File[]) {
  const images = [...current];
  const errors: string[] = [];
  for (const file of files) {
    const reason = limitError(images, file.name, file.size);
    if (reason !== null) { errors.push(reason); break; }
    let buffer: ArrayBuffer;
    try { buffer = await file.arrayBuffer(); }
    catch { errors.push(t('ui.attachments.theImageCouldNotBeRead', { name: file.name })); continue; }
    const added = addImageBytes(images, file.name, new Uint8Array(buffer));
    if (added.ok) images.push(added.value);
    else errors.push(added.reason);
  }
  return { images, error: errors.join(' ') || null };
}

export function addImageBytes(current: readonly ImageAttachmentInput[], name: string, bytes: Uint8Array): { ok: true; value: ImageAttachmentInput } | { ok: false; reason: string } {
  const reason = limitError(current, name, bytes.byteLength);
  if (reason !== null) return { ok: false, reason };
  const mediaType = sniffImageMediaType(bytes);
  if (mediaType === null) return { ok: false, reason: t('ui.attachments.supportedImageContentIsPNGJPEG', { name }) };
  return { ok: true, value: { name, mediaType, size: bytes.byteLength, base64: base64Of(bytes) } };
}

/** REQ-CHAT-174: image cost is unknown and non-zero until REQ-PROVIDER-150 supplies a costing rule. */
export function composerTokenEstimate(text: string, attachments: readonly ImageAttachmentInput[]): { tokens: number; lowerBound: boolean; label: string } {
  const tokens = Math.ceil(text.length / 4) + attachments.length;
  const lowerBound = attachments.length > 0;
  return { tokens, lowerBound, label: t('ui.attachments.tokLowerBound', { tokens, lowerBound: String(lowerBound) }) };
}
