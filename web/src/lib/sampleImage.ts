/**
 * Reads a cover's pixels for its colours (ADR 0013): the image is drawn into
 * a small canvas and its RGBA data returned. Covers are served from our own
 * origin (`/api/covers/:id`), so the canvas is readable; when it is not (the
 * server redirected to a remote cover) or the image fails, the result is null
 * and the page falls back to the app's own colours.
 */

/** Size of the downscaled sample: enough for the colours, cheap to read. */
export const SAMPLE_WIDTH = 40;
export const SAMPLE_HEIGHT = 60;

export function sampleImage(src: string): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE_WIDTH;
        canvas.height = SAMPLE_HEIGHT;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(image, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
        resolve(context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data);
      } catch {
        // A cross-origin image taints the canvas and getImageData throws.
        resolve(null);
      }
    };
    image.onerror = () => {
      resolve(null);
    };
    image.src = src;
  });
}
