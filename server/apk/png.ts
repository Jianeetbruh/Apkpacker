import zlib from 'node:zlib';

function writePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(crcInput) >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

export function isPngBuffer(buf: Buffer): boolean {
  if (buf.length < 8) return false;
  return (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

/**
 * Generates a crisp 144x144 RGBA launcher icon PNG (xxhdpi) with a squircle
 * silhouette and clean geometric emblem derived from the app's initials.
 */
export function generateDefaultLauncherIcon(appName: string): Buffer {
  const size = 144;
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);

  // Hash appName slightly to vary secondary highlight while staying in emerald/slate family
  let hash = 0;
  for (let i = 0; i < appName.length; i++) {
    hash = (hash * 31 + appName.charCodeAt(i)) >>> 0;
  }

  const palettes = [
    { top: [15, 23, 42], bottom: [22, 163, 74], accent: [248, 250, 252] },
    { top: [6, 78, 59], bottom: [16, 185, 129], accent: [248, 250, 252] },
    { top: [30, 41, 59], bottom: [5, 150, 105], accent: [241, 245, 249] },
  ];
  const palette = palettes[hash % palettes.length];

  const cx = size / 2;
  const cy = size / 2;
  const half = 62; // squircle radius
  const corner = 24;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // PNG filter type 0 (None)

    for (let x = 0; x < size; x++) {
      const px = rowOffset + 1 + x * 4;
      const dx = Math.abs(x + 0.5 - cx);
      const dy = Math.abs(y + 0.5 - cy);

      // Signed distance to rounded square
      const qx = Math.max(dx - (half - corner), 0);
      const qy = Math.max(dy - (half - corner), 0);
      const dist = Math.hypot(qx, qy) + Math.min(Math.max(dx - (half - corner), dy - (half - corner)), 0) - corner;

      if (dist > 0.75) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      const alpha = dist > -0.75 ? Math.round(((0.75 - dist) / 1.5) * 255) : 255;
      const t = y / size;
      let r = Math.round(palette.top[0] * (1 - t) + palette.bottom[0] * t);
      let g = Math.round(palette.top[1] * (1 - t) + palette.bottom[1] * t);
      let b = Math.round(palette.top[2] * (1 - t) + palette.bottom[2] * t);

      // Draw clean isometric box / package emblem in center
      const rx = x + 0.5 - cx;
      const ry = y + 0.5 - cy;

      // Outer hexagon / package contour
      const inOuterHex =
        Math.abs(rx) <= 28 &&
        Math.abs(ry) <= 32 &&
        Math.abs(rx) * 0.577 + Math.abs(ry) <= 32;

      const inInnerHex =
        Math.abs(rx) <= 20 &&
        Math.abs(ry) <= 23 &&
        Math.abs(rx) * 0.577 + Math.abs(ry) <= 23;

      // Center vertical seam + top V fold of package
      const onSeam =
        (Math.abs(rx) < 1.8 && ry >= 0 && ry <= 23) ||
        (Math.abs(ry - Math.abs(rx) * 0.577) < 1.8 && Math.abs(rx) <= 20 && ry >= -2 && ry <= 14);

      if ((inOuterHex && !inInnerHex) || onSeam) {
        r = palette.accent[0];
        g = palette.accent[1];
        b = palette.accent[2];
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    writePngChunk('IHDR', ihdr),
    writePngChunk('IDAT', idat),
    writePngChunk('IEND', Buffer.alloc(0)),
  ]);
}
