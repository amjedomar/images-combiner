import type { Alignment, Direction } from './layout.ts';

export type OutputFormat = 'png' | 'jpeg';

export interface CombineOptions {
  direction: Direction;
  alignment: Alignment;
  edgePadding: number;
  gap: number;
  /** Hex colour in the form #rrggbb. */
  background: string;
  /** Only honoured for PNG output. */
  transparent: boolean;
  format: OutputFormat;
  jpegQuality: number;
}

export const DEFAULT_OPTIONS: CombineOptions = {
  direction: 'horizontal',
  alignment: 'start',
  edgePadding: 20,
  gap: 20,
  background: '#ffffff',
  transparent: false,
  format: 'png',
  jpegQuality: 95,
};

export const LIMITS = {
  minImages: 2,
  maxImages: 50,
  maxFileBytes: 50 * 1024 * 1024,
  maxTotalBytes: 512 * 1024 * 1024,
  maxPadding: 2000,
  /** JPEG cannot encode images wider or taller than this. */
  maxJpegSide: 65_535,
  /** Bounds memory: the canvas is held as raw pixels (up to ~800 MB at this limit). */
  maxOutputPixels: 200_000_000,
} as const;

export const ACCEPTED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/tiff',
] as const;

export class ValidationError extends Error {}

export function parseCombineOptions(raw: unknown): CombineOptions {
  if (typeof raw !== 'object' || raw === null) {
    throw new ValidationError('Options are missing.');
  }
  const input = raw as Record<string, unknown>;

  return {
    direction: oneOf(input.direction, ['horizontal', 'vertical'], 'direction'),
    alignment: oneOf(input.alignment, ['start', 'center', 'end'], 'alignment'),
    edgePadding: integerInRange(input.edgePadding, 0, LIMITS.maxPadding, 'edgePadding'),
    gap: integerInRange(input.gap, 0, LIMITS.maxPadding, 'gap'),
    background: hexColor(input.background, 'background'),
    transparent: boolean(input.transparent, 'transparent'),
    format: oneOf(input.format, ['png', 'jpeg'], 'format'),
    jpegQuality: integerInRange(input.jpegQuality, 1, 100, 'jpegQuality'),
  };
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], name: string): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new ValidationError(`"${name}" must be one of: ${allowed.join(', ')}.`);
}

function integerInRange(value: unknown, min: number, max: number, name: string): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) {
    return value;
  }
  throw new ValidationError(`"${name}" must be a whole number between ${min} and ${max}.`);
}

function hexColor(value: unknown, name: string): string {
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) {
    return value.toLowerCase();
  }
  throw new ValidationError(`"${name}" must be a colour like #ffffff.`);
}

function boolean(value: unknown, name: string): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  throw new ValidationError(`"${name}" must be true or false.`);
}
