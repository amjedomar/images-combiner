'use client';

import { useEffect, useEffectEvent, useRef, useState, type DragEvent } from 'react';
import { formatBytes, loadImageItem, readError, type ImageItem } from '@/lib/client-images';
import { computeLayout } from '@/lib/layout';
import { ACCEPTED_MIME_TYPES, DEFAULT_OPTIONS, LIMITS, type CombineOptions } from '@/lib/options';
import { ImageList } from './ImageList';
import { LayoutPreview } from './LayoutPreview';
import { OptionsPanel } from './OptionsPanel';

interface CombinedFile {
  url: string;
  fileName: string;
  width: number;
  height: number;
  bytes: number;
  exact: boolean;
  notes: string[];
}

type Busy = 'loading' | 'combining' | null;

export function ImageCombiner() {
  const [items, setItems] = useState<ImageItem[]>([]);
  const [options, setOptions] = useState<CombineOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<CombinedFile | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Release preview memory when the page goes away.
  useEffect(() => () => itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl)), []);

  // Release the previous result whenever a new one replaces it.
  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  // Any change makes an earlier result stale.
  function updateItems(update: (previous: ImageItem[]) => ImageItem[]) {
    setItems(update);
    setResult(null);
  }

  function updateOptions(patch: Partial<CombineOptions>) {
    setOptions((previous) => ({ ...previous, ...patch }));
    setResult(null);
  }

  async function addFiles(files: readonly File[]) {
    if (files.length === 0) return;
    setBusy('loading');
    setErrors([]);

    const settled = await Promise.allSettled(files.map(loadImageItem));
    const loaded = settled.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []));
    const problems = settled.flatMap((entry) =>
      entry.status === 'rejected' ? [entry.reason instanceof Error ? entry.reason.message : String(entry.reason)] : [],
    );

    const room = LIMITS.maxImages - itemsRef.current.length;
    const accepted = loaded.slice(0, Math.max(0, room));
    const dropped = loaded.slice(accepted.length);
    dropped.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    if (dropped.length > 0) {
      problems.push(`Only ${LIMITS.maxImages} images can be combined at once; ${dropped.length} were not added.`);
    }

    updateItems((previous) => [...previous, ...accepted]);
    setErrors(problems);
    setBusy(null);
  }

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length > 0) {
      event.preventDefault();
      void addFiles(files);
    }
  });

  useEffect(() => {
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  function removeItem(id: string) {
    const item = items.find((candidate) => candidate.id === id);
    if (item) URL.revokeObjectURL(item.previewUrl);
    updateItems((previous) => previous.filter((candidate) => candidate.id !== id));
  }

  function moveItem(from: number, to: number) {
    updateItems((previous) => {
      if (to < 0 || to >= previous.length || from === to) return previous;
      const next = [...previous];
      const [moved] = next.splice(from, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });
  }

  function clearAll() {
    items.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    updateItems(() => []);
    setErrors([]);
  }

  async function combine() {
    setBusy('combining');
    setErrors([]);
    const body = new FormData();
    body.append('options', JSON.stringify(options));
    items.forEach((item) => body.append('images', item.file));

    try {
      const response = await fetch('/api/combine', { method: 'POST', body });
      if (!response.ok) {
        throw new Error(await readError(response));
      }
      const blob = await response.blob();
      setResult({
        url: URL.createObjectURL(blob),
        fileName: buildFileName(options.format),
        width: Number(response.headers.get('X-Image-Width')),
        height: Number(response.headers.get('X-Image-Height')),
        bytes: blob.size,
        exact: response.headers.get('X-Combine-Exact') === 'true',
        notes: parseNotes(response.headers.get('X-Combine-Notes')),
      });
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'Combining failed.']);
    } finally {
      setBusy(null);
    }
  }

  function onDragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDraggingFiles(true);
  }

  function onDrop(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDraggingFiles(false);
    void addFiles([...event.dataTransfer.files]);
  }

  const layout = items.length > 0 ? computeLayout(items, options) : null;
  const canCombine = items.length >= LIMITS.minImages && busy === null;

  return (
    <main
      className="app"
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDraggingFiles(false);
      }}
      onDrop={onDrop}
    >
      <header className="app-header">
        <h1>Image Combiner</h1>
        <p>
          Combine two or more images into one, side by side or stacked. Images keep their exact pixels and size.
          Everything runs on this computer; nothing is sent to the internet.
        </p>
      </header>

      <div className="workspace">
        <div className="sidebar">
          <section className="card" aria-labelledby="images-heading">
            <div className="card-heading">
              <h2 id="images-heading">Images</h2>
              {items.length > 0 && (
                <button type="button" className="link-button" onClick={clearAll} disabled={busy !== null}>
                  Remove all
                </button>
              )}
            </div>

            <label className={`dropzone${draggingFiles ? ' is-active' : ''}`}>
              <input
                type="file"
                className="visually-hidden"
                multiple
                accept={[...ACCEPTED_MIME_TYPES, '.tif', '.tiff'].join(',')}
                onChange={(event) => {
                  void addFiles([...(event.target.files ?? [])]);
                  event.target.value = '';
                }}
              />
              <strong>Choose images</strong>
              <span>or drop them anywhere, or paste with ⌘V</span>
            </label>

            <ImageList items={items} direction={options.direction} disabled={busy !== null} onMove={moveItem} onRemove={removeItem} />
          </section>

          <OptionsPanel options={options} onChange={updateOptions} />
        </div>

        <section className="card preview-card" aria-labelledby="preview-heading">
          <div className="card-heading">
            <h2 id="preview-heading">Preview</h2>
            {layout && (
              <span className="muted">
                {layout.width.toLocaleString('en-US')} × {layout.height.toLocaleString('en-US')} px
              </span>
            )}
          </div>

          <LayoutPreview items={items} layout={layout} options={options} />

          <div className="actions">
            <button type="button" className="button primary" onClick={combine} disabled={!canCombine}>
              {busy === 'combining' ? 'Combining…' : `Combine ${items.length >= 2 ? `${items.length} images` : 'images'}`}
            </button>
            {result && (
              <a className="button" href={result.url} download={result.fileName}>
                Download {options.format.toUpperCase()} ({formatBytes(result.bytes)})
              </a>
            )}
          </div>

          <div className="status" role="status" aria-live="polite">
            {busy === 'loading' && <p className="muted">Reading images…</p>}
            {items.length === 1 && busy === null && <p className="muted">Add at least one more image.</p>}
            {result && (
              <div className={`notice ${result.exact ? 'success' : 'warning'}`}>
                <p>
                  <strong>{result.exact ? 'Done: pixel-exact.' : 'Done.'}</strong>{' '}
                  {result.width.toLocaleString('en-US')} × {result.height.toLocaleString('en-US')} px.
                  {result.exact && ' Every image was copied without any change.'}
                </p>
                {result.notes.length > 0 && (
                  <ul>
                    {result.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          {errors.length > 0 && (
            <div className="notice error" role="alert">
              <ul>
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function buildFileName(format: CombineOptions['format']): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `combined-${date}-${time}.${format === 'jpeg' ? 'jpg' : 'png'}`;
}

function parseNotes(header: string | null): string[] {
  if (!header) return [];
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(header));
    return Array.isArray(parsed) ? parsed.filter((note): note is string => typeof note === 'string') : [];
  } catch {
    return [];
  }
}
