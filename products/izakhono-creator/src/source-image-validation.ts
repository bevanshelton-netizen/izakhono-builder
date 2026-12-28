const MAX_SOURCE_IMAGE_CHARS = 16_000_000;
const MAX_SOURCE_IMAGE_BYTES = 12_000_000;

/** Validate a base64 image data URI and its decoded file signature before worker submission. */
export function isValidSourceImage(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_SOURCE_IMAGE_CHARS) return false;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const [, mime, encoded] = match;
  if (encoded.length % 4 !== 0) return false;
  try {
    const binary = atob(encoded);
    if (binary.length === 0 || binary.length > MAX_SOURCE_IMAGE_BYTES) return false;
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    if (mime === 'png') {
      return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
        bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d &&
        bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    }
    if (mime === 'jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    return bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 &&
      bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 &&
      bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  } catch {
    return false;
  }
}
