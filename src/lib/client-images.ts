import type { Size } from './layout.ts';
import { ACCEPTED_MIME_TYPES, LIMITS } from './options.ts';

export interface ImageItem extends Size {
  id: string;
  file: File;
  /** Object URL for the on-screen preview only; the original file is what gets combined. */
  previewUrl: string;
}

const HEIC_PATTERN = /\.(heic|heif)$/i;

export async function loadImageItem(file: File): Promise<ImageItem> {
  if (file.type === 'image/heic' || file.type === 'image/heif' || HEIC_PATTERN.test(file.name)) {
    throw new Error(`"${file.name}" is a HEIC photo, which is not supported. Export it as JPEG or PNG first.`);
  }
  if (file.type && !(ACCEPTED_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error(`"${file.name}" is not a supported image (PNG, JPEG, WebP, GIF, AVIF or TIFF).`);
  }
  if (file.size > LIMITS.maxFileBytes) {
    throw new Error(`"${file.name}" is larger than ${LIMITS.maxFileBytes / 1024 / 1024} MB.`);
  }

  const previewUrl = URL.createObjectURL(file);
  try {
    return { id: crypto.randomUUID(), file, previewUrl, ...(await decodeSize(previewUrl)) };
  } catch {
    URL.revokeObjectURL(previewUrl);
    // The browser cannot display this format (e.g. TIFF in Chrome): let the local server render a preview.
    return loadPreviewFromServer(file);
  }
}

async function decodeSize(url: string): Promise<Size> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return { width: image.naturalWidth, height: image.naturalHeight };
}

async function loadPreviewFromServer(file: File): Promise<ImageItem> {
  const body = new FormData();
  body.append('image', file);
  const response = await fetch('/api/preview', { method: 'POST', body });
  if (!response.ok) {
    throw new Error(`"${file.name}": ${await readError(response)}`);
  }
  return {
    id: crypto.randomUUID(),
    file,
    previewUrl: URL.createObjectURL(await response.blob()),
    width: Number(response.headers.get('X-Image-Width')),
    height: Number(response.headers.get('X-Image-Height')),
  };
}

export async function readError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  } catch {
    // Fall through to the generic message.
  }
  return `Request failed (HTTP ${response.status}).`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
