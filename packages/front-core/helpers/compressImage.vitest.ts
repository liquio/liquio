import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import compressImage from 'helpers/compressImage';

// jsdom cannot decode or encode images, so the browser primitives are stubbed
// and the real compressorjs runs on top of them.
describe('compressImage', () => {
  let encodedSize = 0;
  let encodedQuality: number | undefined;

  beforeEach(() => {
    encodedSize = 4;
    encodedQuality = undefined;
    vi.stubGlobal(
      'Image',
      function FakeImage() {
        const image = document.createElement('img');
        Object.defineProperties(image, {
          naturalWidth: { value: 20 },
          naturalHeight: { value: 10 },
          src: {
            set: () => setTimeout(() => image.onload?.(new Event('load'))),
            get: () => ''
          }
        });
        return image;
      }
    );
    URL.createObjectURL = vi.fn(() => 'blob:image');
    URL.revokeObjectURL = vi.fn();
    // Reads pixels back as written: the library returns the original image otherwise.
    let pixels = new Uint8ClampedArray();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4)
      }),
      putImageData: (image: ImageData) => {
        pixels = image.data;
      },
      getImageData: () => ({ data: pixels })
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type, quality) => {
      encodedQuality = quality as number;
      callback(new Blob([new Uint8Array(encodedSize)], { type }));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const source = () => new File([new Uint8Array(100)], 'photo.png', { type: 'image/png' });

  it('resolves with a smaller blob that keeps the name and type', async () => {
    const result = (await compressImage({ attach: source(), outputQuality: 0.8 })) as File;

    expect(result).toBeInstanceOf(Blob);
    expect(result.size).toBe(4);
    expect(result.type).toBe('image/png');
    expect(result.name).toBe('photo.png');
    expect(encodedQuality).toBe(0.8);
  });

  it('keeps the original file when the output would be larger', async () => {
    encodedSize = 500;
    const attach = source();

    const result = await compressImage({ attach, outputQuality: 0.8 });

    expect(result).toBe(attach);
  });

  it('logs the error and stays pending for a non-image', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const settled = vi.fn();

    compressImage({ attach: new Blob(['data'], { type: 'text/plain' }) }).then(settled);

    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(settled).not.toHaveBeenCalled();
  });
});
