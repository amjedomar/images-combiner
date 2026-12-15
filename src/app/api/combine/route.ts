import { combineImages } from '@/lib/combine';
import { errorResponse, isSameOrigin, readForm, readImageFiles } from '@/lib/http';
import { ValidationError, parseCombineOptions } from '@/lib/options';

export const runtime = 'nodejs';

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return errorResponse(403, 'Cross-site requests are not allowed.');
  }

  try {
    const form = await readForm(request);
    const options = parseCombineOptions(parseJson(form.get('options')));
    const images = await readImageFiles(form, 'images');
    const result = await combineImages(images, options);

    return new Response(new Uint8Array(result.data), {
      headers: {
        'Content-Type': result.mimeType,
        'Content-Length': String(result.data.length),
        'Cache-Control': 'no-store',
        'X-Image-Width': String(result.width),
        'X-Image-Height': String(result.height),
        'X-Combine-Exact': String(result.exact),
        'X-Combine-Notes': encodeURIComponent(JSON.stringify(result.notes)),
      },
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      return errorResponse(400, error.message);
    }
    // Log the message only: never file names or image data.
    console.error('Combining images failed:', error instanceof Error ? error.message : 'unknown error');
    return errorResponse(500, 'Combining the images failed unexpectedly.');
  }
}

function parseJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== 'string') {
    throw new ValidationError('Options are missing.');
  }
  try {
    return JSON.parse(value);
  } catch {
    throw new ValidationError('Options are not valid JSON.');
  }
}
