// 1.8.0: the profile photo is cropped square, 128×128, and compressed under 24 000 characters.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { squareThumbnail } from '../social/photo';

const image = { width: 400, height: 300 } as unknown as CanvasImageSource & { width: number; height: number };
const load = async () => image;

afterEach(() => vi.restoreAllMocks());

function canvasMock(sizes: (quality: number, type: string) => number) {
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  const toDataURL = vi
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockImplementation((type?: string, quality?: unknown) => {
      const head = `data:${type};base64,`;
      return head + 'A'.repeat(Math.max(0, sizes(Number(quality), String(type)) - head.length));
    });
  return { drawImage, toDataURL };
}

describe('profile photo (1.8.0)', () => {
  it('crops the centre square into 128×128 WebP', async () => {
    const { drawImage } = canvasMock(() => 9000);
    const url = await squareThumbnail(new Blob(['x']), 128, 24000, load);
    expect(url.startsWith('data:image/webp;base64,')).toBe(true);
    expect(drawImage).toHaveBeenCalledWith(image, 50, 0, 300, 300, 0, 0, 128, 128);
  });

  it('lowers the quality until it fits', async () => {
    const { toDataURL } = canvasMock((q) => (q > 0.6 ? 30000 : 20000));
    const url = await squareThumbnail(new Blob(['x']), 128, 24000, load);
    expect(url.length).toBeLessThanOrEqual(24000);
    expect(toDataURL.mock.calls.length).toBeGreaterThan(1);
  });

  it('falls back to JPEG when the browser has no WebP', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((type?: string) =>
      type === 'image/webp' ? 'data:image/png;base64,AAAA' : 'data:image/jpeg;base64,AAAA',
    );
    expect(await squareThumbnail(new Blob(['x']), 128, 24000, load)).toBe('data:image/jpeg;base64,AAAA');
  });

  it('refuses a photo that never fits', async () => {
    canvasMock(() => 50000);
    await expect(squareThumbnail(new Blob(['x']), 128, 24000, load)).rejects.toThrow('Photo trop lourde.');
  });
});
