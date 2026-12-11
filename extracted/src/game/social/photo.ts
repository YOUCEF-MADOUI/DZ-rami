/**
 * 1.8.0: profile photo, taken with the camera or picked in the gallery.
 * Cropped to the centre square, reduced to 128×128 and compressed (WebP, JPEG
 * when the browser has no WebP) until it fits the server limit.
 */
export const PHOTO_SIZE = 128;
export const PHOTO_MAX_CHARS = 24_000;

type Drawable = CanvasImageSource & { width: number; height: number };

/** Decodes an image file (the browser does it; tests inject their own). */
export function loadImage(file: Blob): Promise<Drawable> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Photo illisible."));
    };
    img.src = url;
  });
}

export async function squareThumbnail(
  file: Blob,
  size = PHOTO_SIZE,
  maxChars = PHOTO_MAX_CHARS,
  load: (file: Blob) => Promise<Drawable> = loadImage,
): Promise<string> {
  const img = await load(file);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Photo illisible.");
  const side = Math.min(img.width, img.height);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  for (let step = 0; step < 7; step++) {
    const quality = Math.round((0.85 - step * 0.1) * 100) / 100;
    let url = canvas.toDataURL("image/webp", quality);
    if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= maxChars) return url;
  }
  throw new Error("Photo trop lourde.");
}
