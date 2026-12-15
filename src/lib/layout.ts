export type Direction = 'horizontal' | 'vertical';
export type Alignment = 'start' | 'center' | 'end';

export interface Size {
  width: number;
  height: number;
}

export interface Placement extends Size {
  left: number;
  top: number;
}

export interface Layout extends Size {
  placements: Placement[];
}

export interface LayoutOptions {
  direction: Direction;
  alignment: Alignment;
  edgePadding: number;
  gap: number;
}

/**
 * Places images in a single row or column at their original size.
 * Images smaller than the largest one on the cross axis are positioned by `alignment`.
 */
export function computeLayout(sizes: readonly Size[], options: LayoutOptions): Layout {
  if (sizes.length === 0) {
    throw new RangeError('At least one image is required.');
  }

  const { direction, alignment, edgePadding, gap } = options;
  const horizontal = direction === 'horizontal';
  const crossExtent = Math.max(...sizes.map((size) => (horizontal ? size.height : size.width)));

  let cursor = edgePadding;
  const placements = sizes.map(({ width, height }): Placement => {
    const crossOffset = edgePadding + alignOffset(crossExtent - (horizontal ? height : width), alignment);
    const placement = horizontal
      ? { left: cursor, top: crossOffset, width, height }
      : { left: crossOffset, top: cursor, width, height };
    cursor += (horizontal ? width : height) + gap;
    return placement;
  });

  const mainTotal = cursor - gap + edgePadding;
  const crossTotal = crossExtent + 2 * edgePadding;

  return {
    width: horizontal ? mainTotal : crossTotal,
    height: horizontal ? crossTotal : mainTotal,
    placements,
  };
}

function alignOffset(freeSpace: number, alignment: Alignment): number {
  switch (alignment) {
    case 'start':
      return 0;
    case 'center':
      return Math.floor(freeSpace / 2);
    case 'end':
      return freeSpace;
  }
}
