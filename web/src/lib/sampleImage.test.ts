import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_HEIGHT, SAMPLE_WIDTH, sampleImage } from './sampleImage.ts';

/** An Image stand-in that loads (or fails) as soon as its src is set. */
function stubImage(outcome: 'load' | 'error') {
  class FakeImage {
    decoding = '';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_value: string) {
      queueMicrotask(() => {
        if (outcome === 'load') this.onload?.();
        else this.onerror?.();
      });
    }
  }
  vi.stubGlobal('Image', FakeImage);
}

function stubContext(context: Partial<CanvasRenderingContext2D> | null) {
  return vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(context as CanvasRenderingContext2D | null);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('sampleImage', () => {
  it('draws the image small and returns its pixels', async () => {
    stubImage('load');
    const data = new Uint8ClampedArray(SAMPLE_WIDTH * SAMPLE_HEIGHT * 4).fill(7);
    const drawImage = vi.fn();
    const getContext = stubContext({
      drawImage,
      getImageData: () => ({ data }) as ImageData,
    });
    await expect(sampleImage('/api/covers/x?v=1')).resolves.toBe(data);
    expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  });

  it('returns null when the image fails, there is no canvas, or the canvas is tainted', async () => {
    stubImage('error');
    await expect(sampleImage('/missing')).resolves.toBeNull();

    stubImage('load');
    stubContext(null);
    await expect(sampleImage('/api/covers/x')).resolves.toBeNull();

    stubContext({
      drawImage: vi.fn(),
      getImageData: () => {
        throw new DOMException('Tainted canvas', 'SecurityError');
      },
    });
    await expect(sampleImage('/api/covers/x')).resolves.toBeNull();
  });
});
