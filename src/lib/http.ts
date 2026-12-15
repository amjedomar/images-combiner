import { LIMITS, ValidationError } from './options.ts';

export function errorResponse(status: number, message: string): Response {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

/** Blocks other websites open in the browser from posting to this local server. */
export function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  return fetchSite === null || fetchSite === 'same-origin';
}

export async function readImageFiles(form: FormData, field: string): Promise<Buffer[]> {
  const files = form.getAll(field);
  let totalBytes = 0;
  for (const [index, file] of files.entries()) {
    if (!(file instanceof File)) {
      throw new ValidationError(`Entry ${index + 1} is not a file.`);
    }
    if (file.size > LIMITS.maxFileBytes) {
      throw new ValidationError(`Image ${index + 1} is larger than ${LIMITS.maxFileBytes / 1024 / 1024} MB.`);
    }
    totalBytes += file.size;
  }
  if (totalBytes > LIMITS.maxTotalBytes) {
    throw new ValidationError(`All images together must not exceed ${LIMITS.maxTotalBytes / 1024 / 1024} MB.`);
  }
  return Promise.all(files.map(async (file) => Buffer.from(await (file as File).arrayBuffer())));
}

export async function readForm(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new ValidationError('Expected a multipart form upload.');
  }
}
