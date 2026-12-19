// Packs the app in the current folder into a standalone Rightcast.exe.
import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
await packager({
  dir: process.cwd(),
  out: path.resolve(process.argv[2]),
  name: 'Rightcast',
  platform: 'win32',
  arch: 'x64',
  overwrite: true,
  asar: false, // The media helper and koffi are run from disk.
  prune: true,
  icon: path.resolve('assets/icon.ico'),
  ignore: [/^\/package\.mjs$/, /^\/package-lock\.json$/],
  appVersion: version,
  win32metadata: { CompanyName: 'Rightcast', FileDescription: 'Rightcast', ProductName: 'Rightcast' },
});
