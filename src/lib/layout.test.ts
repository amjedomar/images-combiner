import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeLayout, type LayoutOptions } from './layout.ts';

const sizes = [
  { width: 100, height: 50 },
  { width: 60, height: 80 },
];
const base: LayoutOptions = { direction: 'horizontal', alignment: 'start', edgePadding: 10, gap: 5 };

describe('computeLayout', () => {
  it('places images in a row with edge padding and gaps', () => {
    const layout = computeLayout(sizes, base);
    assert.equal(layout.width, 10 + 100 + 5 + 60 + 10);
    assert.equal(layout.height, 10 + 80 + 10);
    assert.deepEqual(layout.placements, [
      { left: 10, top: 10, width: 100, height: 50 },
      { left: 115, top: 10, width: 60, height: 80 },
    ]);
  });

  it('aligns smaller images on the cross axis', () => {
    assert.equal(computeLayout(sizes, { ...base, alignment: 'center' }).placements[0]?.top, 10 + 15);
    assert.equal(computeLayout(sizes, { ...base, alignment: 'end' }).placements[0]?.top, 10 + 30);
  });

  it('places images in a column', () => {
    const layout = computeLayout(sizes, { ...base, direction: 'vertical', alignment: 'end' });
    assert.equal(layout.width, 10 + 100 + 10);
    assert.equal(layout.height, 10 + 50 + 5 + 80 + 10);
    assert.deepEqual(layout.placements, [
      { left: 10, top: 10, width: 100, height: 50 },
      { left: 10 + 40, top: 65, width: 60, height: 80 },
    ]);
  });

  it('supports zero padding', () => {
    const layout = computeLayout(sizes, { ...base, edgePadding: 0, gap: 0 });
    assert.equal(layout.width, 160);
    assert.equal(layout.height, 80);
    assert.equal(layout.placements[1]?.left, 100);
  });

  it('rejects an empty list', () => {
    assert.throws(() => computeLayout([], base), RangeError);
  });
});
