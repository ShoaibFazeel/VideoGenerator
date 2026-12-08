import {open} from 'node:fs/promises';
import path from 'node:path';

export async function validateMp4(filePath: string): Promise<void> {
  const file = await open(filePath, 'r');
  try {
    const info = await file.stat();
    if (info.size < 12) {
      throw new Error(`Rendered MP4 is empty or truncated: ${filePath}`);
    }
    const header = Buffer.alloc(12);
    const {bytesRead} = await file.read(header, 0, header.length, 0);
    if (bytesRead < 12 || header.toString('ascii', 4, 8) !== 'ftyp') {
      throw new Error(`Rendered file does not have a valid MP4 ftyp header: ${path.resolve(filePath)}`);
    }
  } finally {
    await file.close();
  }
}