import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { defaultDataDir } from '../src/data-dir.js';

describe('default data directory', () => {
  it('uses Application Support on macOS', () => {
    expect(defaultDataDir({ platform: 'darwin', home: '/Users/ada', env: {} })).toBe(
      '/Users/ada/Library/Application Support/Blueprint',
    );
  });

  it('uses XDG_DATA_HOME on Linux', () => {
    expect(
      defaultDataDir({
        platform: 'linux',
        home: '/home/ada',
        env: { XDG_DATA_HOME: '/home/ada/.xdg-data' },
      }),
    ).toBe('/home/ada/.xdg-data/blueprint');
  });

  it('falls back to ~/.local/share on Linux', () => {
    expect(defaultDataDir({ platform: 'linux', home: '/home/ada', env: {} })).toBe(
      '/home/ada/.local/share/blueprint',
    );
  });

  it('treats an empty XDG_DATA_HOME as unset', () => {
    expect(
      defaultDataDir({ platform: 'linux', home: '/home/ada', env: { XDG_DATA_HOME: '' } }),
    ).toBe('/home/ada/.local/share/blueprint');
  });

  it('uses APPDATA on Windows', () => {
    expect(
      defaultDataDir({
        platform: 'win32',
        home: 'C:\\Users\\Ada',
        env: { APPDATA: 'C:\\Users\\Ada\\AppData\\Roaming' },
      }),
    ).toBe(path.win32.join('C:\\Users\\Ada\\AppData\\Roaming', 'Blueprint'));
  });

  it('falls back to the roaming profile on Windows', () => {
    expect(defaultDataDir({ platform: 'win32', home: 'C:\\Users\\Ada', env: {} })).toBe(
      path.win32.join('C:\\Users\\Ada', 'AppData', 'Roaming', 'Blueprint'),
    );
  });
});
