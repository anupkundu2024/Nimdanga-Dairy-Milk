import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
export const dataRoot = resolve('.local');
export function mongoBinaryOptions() {
  const filename = process.platform === 'win32' ? 'mongod.exe' : 'mongod';
  const binary =
    process.env.MONGOMS_SYSTEM_BINARY || resolve(dataRoot, 'bin', filename);
  const downloadDir = resolve(dataRoot, 'mongodb-binaries');
  mkdirSync(downloadDir, { recursive: true });
  return {
    downloadDir,
    version: process.env.MONGOMS_VERSION || '8.2.6',
    ...(existsSync(binary) ? { systemBinary: binary } : {}),
  };
}
