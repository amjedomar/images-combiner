import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import sharp, { type Sharp } from 'sharp';
import { combineImages } from './combine.ts';
import { computeLayout, type Placement } from './layout.ts';
import { DEFAULT_OPTIONS, ValidationError, type CombineOptions } from './options.ts';

type Channels = 1 | 3 | 4;

/** Random pixels make any blending, resampling or rounding visible. */
function noise(width: number, height: number, channels: Channels): Sharp {
  const image = sharp(randomBytes(width * height * channels), { raw: { width, height, channels } });
  return channels === 1 ? image.toColourspace('b-w') : image;
}

async function rawPixels(input: Buffer) {
  return sharp(input, { autoOrient: true }).keepIccProfile().raw().toBuffer({ resolveWithObject: true });
}

function region(pixels: Buffer, imageWidth: number, channels: number, { left, top, width, height }: Placement) {
  const rows: Buffer[] = [];
  for (let row = 0; row < height; row++) {
    const start = ((top + row) * imageWidth + left) * channels;
    rows.push(pixels.subarray(start, start + width * channels));
  }
  return Buffer.concat(rows);
}

async function assertPixelExact(inputs: Buffer[], output: Buffer, options: CombineOptions) {
  const out = await rawPixels(output);
  const sources = await Promise.all(inputs.map(rawPixels));
  const layout = computeLayout(sources.map(({ info }) => info), options);
  assert.equal(out.info.width, layout.width);
  assert.equal(out.info.height, layout.height);

  sources.forEach((source, index) => {
    assert.equal(out.info.channels, source.info.channels, `channel count of image ${index + 1}`);
    const actual = region(out.data, out.info.width, out.info.channels, layout.placements[index]!);
    assert.ok(actual.equals(source.data), `image ${index + 1} must be pixel-identical`);
  });
  return { out, layout };
}

const options = (overrides: Partial<CombineOptions> = {}): CombineOptions => ({ ...DEFAULT_OPTIONS, ...overrides });

describe('combineImages', () => {
  it('copies RGB images pixel for pixel and fills the padding', async () => {
    const inputs = await Promise.all([noise(120, 40, 3).png().toBuffer(), noise(30, 90, 3).png().toBuffer()]);
    const opts = options({ alignment: 'center', edgePadding: 7, gap: 3, background: '#ff8800' });
    const result = await combineImages(inputs, opts);

    assert.equal(result.mimeType, 'image/png');
    assert.equal(result.exact, true);
    assert.deepEqual(result.notes, []);

    const { out } = await assertPixelExact(inputs, result.data, opts);
    assert.deepEqual([...out.data.subarray(0, 3)], [0xff, 0x88, 0x00], 'top-left corner is padding');
  });

  it('stacks vertically and keeps alpha with a transparent background', async () => {
    const inputs = await Promise.all([noise(50, 20, 4).png().toBuffer(), noise(80, 30, 3).png().toBuffer()]);
    const opts = options({ direction: 'vertical', alignment: 'end', transparent: true });
    const result = await combineImages(inputs, opts);
    assert.equal(result.exact, true);

    // The RGB source gains an opaque alpha channel; compare its colour channels separately.
    const out = await rawPixels(result.data);
    const layout = computeLayout([{ width: 50, height: 20 }, { width: 80, height: 30 }], opts);
    const first = region(out.data, out.info.width, 4, layout.placements[0]!);
    assert.ok(first.equals((await rawPixels(inputs[0]!)).data));

    const second = region(out.data, out.info.width, 4, layout.placements[1]!);
    const secondSource = (await rawPixels(inputs[1]!)).data;
    for (let pixel = 0; pixel < 80 * 30; pixel++) {
      assert.ok(second.subarray(pixel * 4, pixel * 4 + 3).equals(secondSource.subarray(pixel * 3, pixel * 3 + 3)));
      assert.equal(second[pixel * 4 + 3], 255);
    }
    assert.equal(out.data[3], 0, 'padding is fully transparent');
  });

  it('keeps a shared colour profile and the original pixel values', async () => {
    const inputs = await Promise.all([
      noise(40, 40, 3).withIccProfile('p3').png().toBuffer(),
      noise(40, 60, 3).withIccProfile('p3').png().toBuffer(),
    ]);
    const result = await combineImages(inputs, options());
    assert.equal(result.exact, true);

    await assertPixelExact(inputs, result.data, options());
    const [inputMeta, outputMeta] = await Promise.all([sharp(inputs[0]).metadata(), sharp(result.data).metadata()]);
    assert.ok(outputMeta.icc && inputMeta.icc && outputMeta.icc.equals(inputMeta.icc), 'ICC profile is embedded unchanged');
  });

  it('converts to sRGB and says so when colour profiles differ', async () => {
    const inputs = await Promise.all([
      noise(20, 20, 3).withIccProfile('p3').png().toBuffer(),
      noise(20, 20, 3).png().toBuffer(),
    ]);
    const result = await combineImages(inputs, options());
    assert.equal(result.exact, false);
    assert.match(result.notes.join(' '), /Image 1 had an embedded colour profile/);
    assert.equal((await sharp(result.data).metadata()).hasProfile, false);
  });

  it('applies EXIF orientation like image viewers do', async () => {
    const rotated = await noise(60, 20, 3).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const inputs = [rotated, await noise(20, 20, 3).png().toBuffer()];
    const result = await combineImages(inputs, options({ edgePadding: 0, gap: 0 }));

    assert.equal(result.width, 20 + 20);
    assert.equal(result.height, 60);
    await assertPixelExact(inputs, result.data, options({ edgePadding: 0, gap: 0 }));
  });

  it('keeps grayscale scans grayscale', async () => {
    const inputs = await Promise.all([noise(30, 30, 1).png().toBuffer(), noise(30, 30, 1).jpeg().toBuffer()]);
    const result = await combineImages(inputs, options());
    assert.equal(result.exact, true);
    assert.equal((await sharp(result.data).metadata()).channels, 1);
    await assertPixelExact(inputs, result.data, options());
  });

  it('places grayscale images into an RGBA canvas', async () => {
    const inputs = await Promise.all([noise(30, 30, 1).png().toBuffer(), noise(30, 30, 4).png().toBuffer()]);
    const result = await combineImages(inputs, options());
    assert.equal((await sharp(result.data).metadata()).channels, 4);
  });

  it('preserves a shared resolution', async () => {
    const inputs = await Promise.all([
      noise(10, 10, 3).withDensity(300).png().toBuffer(),
      noise(10, 10, 3).withDensity(300).png().toBuffer(),
    ]);
    const result = await combineImages(inputs, options());
    assert.equal(Math.round((await sharp(result.data).metadata()).density ?? 0), 300);
  });

  it('reports 16-bit images being reduced to 8 bits', async () => {
    const inputs = await Promise.all([
      noise(10, 10, 3).toColourspace('rgb16').png().toBuffer(),
      noise(10, 10, 3).png().toBuffer(),
    ]);
    const result = await combineImages(inputs, options());
    assert.equal(result.exact, false);
    assert.match(result.notes.join(' '), /Image 1 had 16 bits per channel/);
  });

  it('encodes JPEG on request and flags it as lossy', async () => {
    const inputs = await Promise.all([noise(30, 20, 4).png().toBuffer(), noise(30, 20, 3).png().toBuffer()]);
    const result = await combineImages(inputs, options({ format: 'jpeg', transparent: true }));
    const meta = await sharp(result.data).metadata();

    assert.equal(result.mimeType, 'image/jpeg');
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.chromaSubsampling, '4:4:4');
    assert.equal(result.exact, false);
    assert.equal(result.notes.length, 1);
  });

  it('rejects invalid input', async () => {
    const image = await noise(10, 10, 3).png().toBuffer();
    await assert.rejects(combineImages([image], options()), ValidationError);
    await assert.rejects(combineImages([image, Buffer.from('not an image')], options()), /Image 2 is not a readable image/);
  });

  it('rejects JPEG output above 65535 px per side but allows it as PNG', async () => {
    const tall = await noise(1, 40_000, 3).png().toBuffer();
    const vertical = { direction: 'vertical' } as const;
    await assert.rejects(combineImages([tall, tall], options({ ...vertical, format: 'jpeg' })), /JPEG supports at most/);
    assert.equal((await combineImages([tall, tall], options(vertical))).height, 80_060);
  });
});
