/**
 * Shrink a photo on the phone before upload (R13b). A camera picture is 3-12 MB;
 * 1600 px on the long side as JPEG is ~200-400 KB and still shows the label clearly.
 * Drawing it on a canvas also turns HEIC into JPEG and applies the EXIF rotation.
 */
export const MAX_SIDE = 1600
const QUALITY = 0.85

/** Width and height that fit `MAX_SIDE` on the long side, never enlarged. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export async function shrinkPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const size = fitWithin(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    context.drawImage(bitmap, 0, 0, size.width, size.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the photo'))), 'image/jpeg', QUALITY),
    )
  } finally {
    bitmap.close()
  }
}
