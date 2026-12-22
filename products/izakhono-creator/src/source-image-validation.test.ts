import assert from 'node:assert/strict';
import { isValidSourceImage } from './source-image-validation';

const dataUri = (mime: string, bytes: number[]) =>
  `data:image/${mime};base64,${Buffer.from(bytes).toString('base64')}`;

const png = dataUri('png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpeg = dataUri('jpeg', [0xff, 0xd8, 0xff, 0xd9]);
const webp = dataUri('webp', [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

assert.equal(isValidSourceImage(png), true, 'accepts a PNG signature');
assert.equal(isValidSourceImage(jpeg), true, 'accepts a JPEG signature');
assert.equal(isValidSourceImage(webp), true, 'accepts a WebP signature');
assert.equal(isValidSourceImage('data:image/png;base64,not-base64!'), false, 'rejects invalid base64');
assert.equal(isValidSourceImage('data:image/gif;base64,R0lGODlh'), false, 'rejects unsupported MIME types');
assert.equal(isValidSourceImage(dataUri('png', [0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07])), false, 'rejects a MIME/signature mismatch');
assert.equal(isValidSourceImage('data:image/png;base64,'), false, 'rejects empty image data');
assert.equal(isValidSourceImage(null), false, 'rejects non-string input');
assert.equal(isValidSourceImage(42), false, 'rejects non-string input');

const oversized = Buffer.alloc(12_000_001, 0x41);
assert.equal(
  isValidSourceImage(`data:image/png;base64,${oversized.toString('base64')}`),
  false,
  'rejects decoded payloads above 12 MB',
);

console.log('Creator source image validation tests passed.');
