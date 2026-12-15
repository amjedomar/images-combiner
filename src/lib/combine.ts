import sharp, { type Metadata, type Sharp } from 'sharp';
import { computeLayout, type Layout, type Placement, type Size } from './layout.ts';
import { LIMITS, ValidationError, type CombineOptions } from './options.ts';
import { writePngMetadata } from './png-metadata.ts';

const SUPPORTED_INPUT_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif', 'tiff', 'heif']);

export interface CombineResult {
  data: Buffer;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/jpeg';
  /** True when every image's pixels were copied without any modification. */
  exact: boolean;
  notes: string[];
}

interface ImageHeader extends Size {
  gray: boolean;
  cmyk: boolean;
  hasAlpha: boolean;
  highBitDepth: boolean;
  icc: Buffer | undefined;
  dpi: number | undefined;
}

interface Canvas extends Size {
  channels: 1 | 3 | 4;
  pixels: Buffer;
}

export async function combineImages(
  inputs: readonly Buffer[],
  options: CombineOptions,
): Promise<CombineResult> {
  if (inputs.length < LIMITS.minImages || inputs.length > LIMITS.maxImages) {
    throw new ValidationError(`Please provide between ${LIMITS.minImages} and ${LIMITS.maxImages} images.`);
  }

  // Headers are cheap to read: validate formats and the output size before decoding any pixels.
  const headers = await Promise.all(inputs.map((input, index) => readHeader(input, index)));
  const layout = computeLayout(headers, options);
  assertOutputSize(layout, options);

  const isPng = options.format === 'png';
  const background = parseHex(options.background);
  const alpha = isPng && (options.transparent || headers.some((header) => header.hasAlpha));
  const gray = !alpha && headers.every((header) => header.gray) && background.r === background.g && background.g === background.b;

  // PNG keeps the stored pixel values and the shared colour profile. Otherwise everything becomes sRGB.
  const sharedIcc = findSharedProfile(headers, gray);
  const keepColours = isPng && sharedIcc !== null;

  const canvas = createCanvas(layout, gray ? 1 : alpha ? 4 : 3, background, options.transparent && isPng);
  // Sequential on purpose: only one decoded image is held in memory next to the canvas.
  for (const [index, placement] of layout.placements.entries()) {
    const pixels = await decode(inputs[index]!, index, { keepColours, gray, alpha, background: options.background });
    paste(canvas, pixels, placement);
  }

  const dpi = sharedDpi(headers);
  const data = isPng
    ? await encodePng(canvas, { iccProfile: keepColours ? (sharedIcc ?? undefined) : undefined, dpi })
    : await encodeJpeg(canvas, options.jpegQuality, dpi);

  const notes = describeChanges(headers, { isPng, keepColours });
  return {
    data,
    width: layout.width,
    height: layout.height,
    mimeType: isPng ? 'image/png' : 'image/jpeg',
    exact: isPng && notes.length === 0,
    notes,
  };
}

async function readHeader(input: Buffer, index: number): Promise<ImageHeader> {
  const label = `Image ${index + 1}`;
  let metadata: Metadata;
  try {
    metadata = await sharp(input).metadata();
  } catch {
    throw new ValidationError(`${label} is not a readable image.`);
  }

  if (metadata.format === 'heif' && metadata.compression === 'hevc') {
    throw new ValidationError(`${label} is a HEIC photo, which is not supported. Export it as JPEG or PNG first.`);
  }
  if (!SUPPORTED_INPUT_FORMATS.has(metadata.format)) {
    throw new ValidationError(`${label} has an unsupported format (${metadata.format}).`);
  }

  return {
    width: metadata.autoOrient.width,
    height: metadata.autoOrient.height,
    gray: metadata.space === 'b-w' || metadata.space === 'grey16',
    cmyk: metadata.space === 'cmyk',
    hasAlpha: metadata.hasAlpha,
    highBitDepth: metadata.depth !== undefined && metadata.depth !== 'uchar' && metadata.depth !== 'char',
    icc: metadata.icc,
    dpi: metadata.density,
  };
}

/**
 * Returns the profile all images share (`undefined` if none has one),
 * or `null` if they differ or the profile cannot describe the output canvas.
 */
function findSharedProfile(headers: readonly ImageHeader[], grayCanvas: boolean): Buffer | undefined | null {
  if (headers.some((header) => header.cmyk)) {
    return null;
  }
  const first = headers[0]?.icc;
  const allEqual = headers.every(({ icc }) => (icc && first ? icc.equals(first) : icc === first));
  if (!allEqual) {
    return null;
  }
  if (first && iccColourSpace(first) !== (grayCanvas ? 'GRAY' : 'RGB ')) {
    return null;
  }
  return first;
}

/** Data colour space signature from the ICC header, e.g. 'RGB ' or 'GRAY'. */
function iccColourSpace(icc: Buffer): string {
  return icc.toString('latin1', 16, 20);
}

function sharedDpi(headers: readonly ImageHeader[]): number | undefined {
  const first = headers[0]?.dpi;
  return first && headers.every(({ dpi }) => dpi === first) ? first : undefined;
}

function createCanvas(layout: Layout, channels: Canvas['channels'], background: Rgb, transparent: boolean): Canvas {
  const pixels = Buffer.alloc(layout.width * layout.height * channels);
  if (!transparent) {
    const pattern = [background.r, background.g, background.b, 255].slice(0, channels);
    pixels.fill(Buffer.from(channels === 1 ? [background.r] : pattern));
  }
  return { width: layout.width, height: layout.height, channels, pixels };
}

async function decode(
  input: Buffer,
  index: number,
  { keepColours, gray, alpha, background }: { keepColours: boolean; gray: boolean; alpha: boolean; background: string },
): Promise<Buffer> {
  let pipeline = sharp(input, { autoOrient: true });
  if (keepColours) {
    pipeline = pipeline.keepIccProfile();
  }
  pipeline = pipeline.toColourspace(gray ? 'b-w' : 'srgb');
  pipeline = alpha ? pipeline.ensureAlpha() : pipeline.flatten({ background });

  try {
    const { data, info } = await pipeline.raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
    const expectedChannels = gray ? 1 : alpha ? 4 : 3;
    if (info.channels !== expectedChannels) {
      throw new Error(`Expected ${expectedChannels} channels, got ${info.channels}.`);
    }
    return data;
  } catch (error) {
    const tooLarge = error instanceof Error && error.message.includes('pixel limit');
    throw new ValidationError(`Image ${index + 1} ${tooLarge ? 'is too large' : 'could not be decoded'}.`);
  }
}

/** Copies pixel rows byte for byte: no blending, no resampling. */
function paste(canvas: Canvas, pixels: Buffer, { left, top, width, height }: Placement): void {
  const rowBytes = width * canvas.channels;
  if (pixels.length !== rowBytes * height) {
    throw new Error('Decoded image does not match its expected dimensions.');
  }
  for (let row = 0; row < height; row++) {
    const target = ((top + row) * canvas.width + left) * canvas.channels;
    pixels.copy(canvas.pixels, target, row * rowBytes, (row + 1) * rowBytes);
  }
}

function rawCanvas(canvas: Canvas): Sharp {
  const pipeline = sharp(canvas.pixels, {
    raw: { width: canvas.width, height: canvas.height, channels: canvas.channels },
    limitInputPixels: false,
  });
  return canvas.channels === 1 ? pipeline.toColourspace('b-w') : pipeline;
}

async function encodePng(canvas: Canvas, metadata: { iccProfile: Buffer | undefined; dpi: number | undefined }) {
  const png = await rawCanvas(canvas).png().toBuffer();
  return writePngMetadata(png, metadata);
}

async function encodeJpeg(canvas: Canvas, quality: number, dpi: number | undefined) {
  const pipeline = rawCanvas(canvas);
  return (dpi ? pipeline.withDensity(dpi) : pipeline)
    .jpeg({ quality, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toBuffer();
}

function describeChanges(headers: readonly ImageHeader[], { isPng, keepColours }: { isPng: boolean; keepColours: boolean }) {
  const notes: string[] = [];
  if (!isPng) {
    notes.push('JPEG is a lossy format: the images look the same but are not pixel-identical. Choose PNG for an exact copy.');
  }

  const converted = indicesWhere(headers, (header) => header.icc !== undefined || header.cmyk);
  if (isPng && !keepColours && converted.length > 0) {
    notes.push(
      `${imageList(converted)} had an embedded colour profile that could not be shared with the other images, so ${verb(converted, 'it was', 'they were')} converted to sRGB. Colours look the same, but pixel values changed slightly.`,
    );
  }

  const reduced = indicesWhere(headers, (header) => header.highBitDepth);
  if (reduced.length > 0) {
    notes.push(`${imageList(reduced)} had 16 bits per channel and ${verb(reduced, 'was', 'were')} reduced to 8 bits.`);
  }
  return notes;
}

function indicesWhere(headers: readonly ImageHeader[], predicate: (header: ImageHeader) => boolean): number[] {
  return headers.flatMap((header, index) => (predicate(header) ? [index + 1] : []));
}

function imageList(numbers: readonly number[]): string {
  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(numbers.map(String));
  return `${numbers.length === 1 ? 'Image' : 'Images'} ${list}`;
}

function verb(items: readonly unknown[], singular: string, plural: string): string {
  return items.length === 1 ? singular : plural;
}

function assertOutputSize({ width, height }: Layout, options: CombineOptions): void {
  if (width * height > LIMITS.maxOutputPixels) {
    throw new ValidationError(
      `The combined image would be ${width} x ${height} px, above the limit of ${LIMITS.maxOutputPixels / 1_000_000} megapixels.`,
    );
  }
  if (options.format === 'jpeg' && Math.max(width, height) > LIMITS.maxJpegSide) {
    throw new ValidationError(
      `JPEG supports at most ${LIMITS.maxJpegSide} px per side (result would be ${width} x ${height} px). Use PNG instead.`,
    );
  }
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseHex(hex: string): Rgb {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}
