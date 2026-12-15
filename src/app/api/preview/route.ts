import sharp, { type Metadata } from 'sharp';
import { errorResponse, isSameOrigin, readForm, readImageFiles } from '@/lib/http';
import { ValidationError } from '@/lib/options';

export const runtime = 'nodejs';

const PREVIEW_MAX_SIDE = 1200;

/**
 * Fallback thumbnail for formats the browser cannot display (e.g. TIFF in Chrome).
 * Only used for the on-screen preview: the combined result is always built from the original file.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return errorResponse(403, 'Cross-site requests are not allowed.');
  }

  try {
    const [image] = await readImageFiles(await readForm(request), 'image');
    if (!image) {
      throw new ValidationError('No image received.');
    }

    let metadata: Metadata;
    try {
      metadata = await sharp(image).metadata();
    } catch {
      throw new ValidationError('This file is not a readable image.');
    }
    if (metadata.format === 'heif' && metadata.compression === 'hevc') {
      throw new ValidationError('HEIC photos are not supported. Export them as JPEG or PNG first.');
    }

    const preview = await sharp(image, { autoOrient: true })
      .resize({ width: PREVIEW_MAX_SIDE, height: PREVIEW_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();

    return new Response(new Uint8Array(preview), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store',
        'X-Image-Width': String(metadata.autoOrient.width),
        'X-Image-Height': String(metadata.autoOrient.height),
      },
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(400, error.message);
    }
    console.error('Preview failed:', error instanceof Error ? error.message : 'unknown error');
    return errorResponse(500, 'Creating the preview failed.');
  }
}
