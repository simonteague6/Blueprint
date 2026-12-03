import { readFileSync } from 'node:fs';
import path from 'node:path';
import { packageRoot } from './paths.js';
import { versionPlaceholder } from './shared/version-placeholder.js';

const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as {
  version: string;
};

export const version = manifest.version;

export { versionPlaceholder };

export function withVersion(text: string): string {
  return text.replaceAll(versionPlaceholder, version);
}
