import type { ImageItem } from '@/lib/client-images';
import type { Layout } from '@/lib/layout';
import type { CombineOptions } from '@/lib/options';

interface LayoutPreviewProps {
  items: readonly ImageItem[];
  layout: Layout | null;
  options: CombineOptions;
}

/** Scaled on-screen preview. The downloaded file is rendered by the local server from the original files. */
export function LayoutPreview({ items, layout, options }: LayoutPreviewProps) {
  if (!layout) {
    return (
      <div className="preview-empty">
        <p>Add two or more images to see the result here.</p>
      </div>
    );
  }

  const transparent = options.transparent && options.format === 'png';
  const percent = (value: number, total: number) => `${(value / total) * 100}%`;

  return (
    <div className="preview-frame">
      <div
        className={`preview-canvas${transparent ? ' checkerboard' : ''}`}
        style={{
          aspectRatio: `${layout.width} / ${layout.height}`,
          width: `min(100%, calc(var(--preview-max-height) * ${layout.width / layout.height}))`,
          backgroundColor: transparent ? undefined : options.background,
        }}
      >
        {layout.placements.map((placement, index) => {
          const item = items[index];
          if (!item) return null;
          return (
            <img
              key={item.id}
              src={item.previewUrl}
              alt={`Image ${index + 1}: ${item.file.name}`}
              style={{
                left: percent(placement.left, layout.width),
                top: percent(placement.top, layout.height),
                width: percent(placement.width, layout.width),
                height: percent(placement.height, layout.height),
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
