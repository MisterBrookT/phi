// Pictures for the big page tests, made here so that no big file is in the repo.
import { crc32, deflateSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';

const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
/** A valid one-colour PNG with `pad` bytes of noise in a chunk that decoders skip: big to send, quick to make. */
export function png(w, h, rgb, pad = 0) {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from(rgb))]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), ...(pad ? [chunk('noIs', randomBytes(pad))] : []), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
export const dataUrl = (data, type = 'image/png') => `data:${type};base64,${data.toString('base64')}`;
