'use client';

import { useState } from 'react';
import { formatBytes, type ImageItem } from '@/lib/client-images';
import type { Direction } from '@/lib/layout';

interface ImageListProps {
  items: readonly ImageItem[];
  direction: Direction;
  disabled: boolean;
  onMove: (from: number, to: number) => void;
  onRemove: (id: string) => void;
}

export function ImageList({ items, direction, disabled, onMove, onRemove }: ImageListProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [before, after] = direction === 'horizontal' ? ['left', 'right'] : ['up', 'down'];

  if (items.length === 0) {
    return null;
  }

  return (
    <ol className="image-list">
      {items.map((item, index) => (
        <li
          key={item.id}
          className={dragIndex === index ? 'is-dragging' : undefined}
          draggable={!disabled}
          onDragStart={(event) => {
            setDragIndex(index);
            event.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(event) => {
            if (dragIndex !== null) event.preventDefault();
          }}
          onDrop={(event) => {
            if (dragIndex === null) return;
            event.preventDefault();
            event.stopPropagation();
            onMove(dragIndex, index);
            setDragIndex(null);
          }}
          onDragEnd={() => setDragIndex(null)}
        >
          <span className="image-index" aria-hidden="true">
            {index + 1}
          </span>
          <img src={item.previewUrl} alt="" className="thumbnail" />
          <span className="image-meta">
            <span className="image-name" title={item.file.name}>
              {item.file.name}
            </span>
            <span className="muted">
              {item.width} × {item.height} px · {formatBytes(item.file.size)}
            </span>
          </span>
          <span className="image-actions">
            <button
              type="button"
              className="icon-button"
              onClick={() => onMove(index, index - 1)}
              disabled={disabled || index === 0}
              aria-label={`Move image ${index + 1} ${before}`}
            >
              {direction === 'horizontal' ? '←' : '↑'}
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={() => onMove(index, index + 1)}
              disabled={disabled || index === items.length - 1}
              aria-label={`Move image ${index + 1} ${after}`}
            >
              {direction === 'horizontal' ? '→' : '↓'}
            </button>
            <button
              type="button"
              className="icon-button danger"
              onClick={() => onRemove(item.id)}
              disabled={disabled}
              aria-label={`Remove image ${index + 1}`}
            >
              ×
            </button>
          </span>
        </li>
      ))}
    </ol>
  );
}
