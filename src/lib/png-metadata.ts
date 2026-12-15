import { crc32, deflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const COLOUR_CHUNKS = new Set(['iCCP', 'sRGB', 'gAMA', 'cHRM']);
const METRES_PER_INCH = 0.0254;

interface Chunk {
  type: string;
  data: Buffer;
}

export interface PngMetadata {
  /** Raw ICC profile to embed unchanged (iCCP chunk). */
  iccProfile?: Buffer;
  /** Resolution in dots per inch (pHYs chunk). */
  dpi?: number;
}

/** Rewrites colour profile and resolution chunks without touching the image data. */
export function writePngMetadata(png: Buffer, { iccProfile, dpi }: PngMetadata): Buffer {
  const chunks = readChunks(png).filter(
    ({ type }) => !(iccProfile && COLOUR_CHUNKS.has(type)) && !(dpi && type === 'pHYs'),
  );

  const inserted: Chunk[] = [];
  if (iccProfile) {
    const name = Buffer.from('ICC Profile\0', 'latin1');
    const compressionMethod = Buffer.from([0]);
    inserted.push({ type: 'iCCP', data: Buffer.concat([name, compressionMethod, deflateSync(iccProfile)]) });
  }
  if (dpi) {
    const pixelsPerMetre = Math.round(dpi / METRES_PER_INCH);
    const data = Buffer.alloc(9);
    data.writeUInt32BE(pixelsPerMetre, 0);
    data.writeUInt32BE(pixelsPerMetre, 4);
    data.writeUInt8(1, 8); // unit: metre
    inserted.push({ type: 'pHYs', data });
  }

  // Both chunks must precede the image data; directly after IHDR is always valid.
  const [header, ...rest] = chunks;
  if (header?.type !== 'IHDR') {
    throw new Error('Invalid PNG: IHDR chunk missing.');
  }
  return Buffer.concat([PNG_SIGNATURE, ...[header, ...inserted, ...rest].map(encodeChunk)]);
}

export function readChunks(png: Buffer): Chunk[] {
  if (!png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG signature.');
  }
  const chunks: Chunk[] = [];
  let offset = PNG_SIGNATURE.length;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('latin1', offset + 4, offset + 8);
    chunks.push({ type, data: png.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  return chunks;
}

function encodeChunk({ type, data }: Chunk): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const chunk = Buffer.alloc(8 + data.length + 4);
  chunk.writeUInt32BE(data.length, 0);
  typeAndData.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(typeAndData), 8 + data.length);
  return chunk;
}
