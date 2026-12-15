# Image Combiner

A local web app that combines two or more images into one, side by side (horizontal) or stacked (vertical). You can set the padding around the edges and the gap between images separately. Each image keeps its exact size and pixels.

A typical use: an upload form accepts only one file, but you need to submit the front and back of a document.

## Privacy

Everything runs on your machine:

- The server listens on `127.0.0.1` only, so it can't be reached from your network.
- Images are processed in memory by [sharp](https://sharp.pixelplumbing.com/) (libvips). They are never written to disk, logged, or sent anywhere. No AI or third-party service is involved.
- A Content-Security-Policy stops the page from loading or sending anything to any host other than the local server.
- Next.js telemetry is disabled in all npm scripts.
- The result contains no EXIF/XMP metadata (camera, GPS, …). Only the colour profile and DPI are kept.
- `.gitignore` excludes image files, so documents don't end up in the repository by accident.

## Exactness

With **PNG** output (the default), every image's pixels are copied byte for byte. The tests check this against random-noise images. When all images share the same colour profile (for example the same scanner or phone), that profile is embedded unchanged, so pixels and appearance both stay identical. DPI is kept when all images share it. The app tells you after each run whether the result is pixel-exact.

Cases where the result is not pixel-exact (the app tells you when it happens):

- **JPEG output** is lossy. Use it only if the form requires JPEG; quality defaults to 95 with no chroma subsampling.
- **Different colour profiles** across images: they're converted to sRGB. They look the same, but pixel values change slightly.
- **16-bit images** are reduced to 8 bits per channel.

Images with an EXIF rotation flag (photos from phones) are rotated upright, as every image viewer shows them. No pixels are changed in the process.

Not supported: **HEIC** (iPhone photos: export as JPEG first, or set the iPhone camera to "Most Compatible") and PDF.

## Requirements

- Node.js 22.18 or newer (the tests run TypeScript directly through Node)

## Usage

```bash
npm install
npm run dev            # development: http://127.0.0.1:3000
```

Or as a faster production build:

```bash
npm run build
npm start              # http://127.0.0.1:3000
```

Add images by choosing them, dragging them anywhere onto the page, or pasting with ⌘V. Reorder them with the arrow buttons or by dragging, pick your options, click **Combine**, then **Download**.

## Scripts

| Script              | Purpose                                     |
| ------------------- | ------------------------------------------- |
| `npm run dev`       | Development server on 127.0.0.1:3000        |
| `npm run build`     | Production build                            |
| `npm start`         | Production server on 127.0.0.1:3000         |
| `npm test`          | Layout and pixel-exactness tests            |
| `npm run typecheck` | TypeScript check                            |

## Limits

2–50 images, max. 50 MB per file and 512 MB in total, padding up to 2000 px, result up to 200 megapixels (JPEG: max. 65,535 px per side). The limits are in [src/lib/options.ts](src/lib/options.ts).

## Structure

```
src/
  app/
    api/combine/route.ts   POST: combines images, returns the file
    api/preview/route.ts   POST: thumbnail for formats the browser can't display (e.g. TIFF in Chrome)
    page.tsx, layout.tsx, globals.css
  components/              UI (React client components)
  lib/
    layout.ts              Pure layout calculation, shared by preview and server
    combine.ts             Pixel-exact compositing with sharp
    png-metadata.ts        Writes the ICC profile and DPI into the PNG
    options.ts             Options, defaults, limits, validation
```
