import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '../logger';

const electron = vi.hoisted(() => ({
  app: {
    isPackaged: true,
    getName: vi.fn(),
    getPath: vi.fn(),
    getVersion: () => '3.0.0-grl',
  },
  dialog: { showMessageBox: vi.fn() },
  updater: {
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn(),
    setFeedURL: vi.fn(),
  },
}));

const updater = Object.assign(new EventEmitter(), electron.updater);

vi.mock('electron', () => ({
  app: electron.app,
  autoUpdater: updater,
  dialog: electron.dialog,
}));
vi.mock('../logger', () => ({ default: { warn: vi.fn() } }));

const { createAppUpdates } = await import('./appUpdates');

describe('app updates', () => {
  const platform = process.platform;
  let dir: string;
  let updates: Awaited<ReturnType<typeof createAppUpdates>> | undefined;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    dir = await mkdtemp(path.join(os.tmpdir(), 'irdashies-updates-'));
    Object.defineProperty(process, 'platform', { value: 'win32' });
    electron.app.getName.mockReturnValue('irdashies');
    electron.app.getPath.mockReturnValue(dir);
  });

  afterEach(async () => {
    updates?.stop();
    await updates?.flush();
    updates = undefined;
    updater.removeAllListeners();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(process, 'platform', { value: platform });
    await rm(dir, { recursive: true, force: true });
  });

  it('honors a saved opt-out and looks up the latest version without downloading', async () => {
    await writeFile(path.join(dir, 'auto-update.json'), 'false');
    const fetch = vi
      .fn()
      .mockResolvedValue(Response.json([{ tag_name: 'v3.1.2-grl' }]));
    vi.stubGlobal('fetch', fetch);
    updates = await createAppUpdates(vi.fn());
    await updates.checkLatest();
    vi.advanceTimersByTime(20 * 60 * 1000);

    expect(updates.snapshot()).toMatchObject({
      autoUpdate: false,
      canUpdate: true,
      currentVersion: '3.0.0-grl',
      latestVersion: '3.1.2-grl',
      newerVersionAvailable: true,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      'https://api.github.com/repos/brandonlyn/irdashies/releases?per_page=30',
      expect.any(Object)
    );
    expect(updater.setFeedURL).toHaveBeenCalledWith({
      url: `https://update.electronjs.org/brandonlyn/irdashies/win32-${process.arch}/3.0.0-grl`,
      headers: { 'User-Agent': 'irdashies/3.0.0-grl' },
    });
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });

  it('stops scheduled checks immediately and persists the new preference', async () => {
    updates = await createAppUpdates(vi.fn());
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    updater.emit('update-not-available');
    updates.setAutoUpdate(false);
    vi.advanceTimersByTime(10 * 60 * 1000);
    await updates.flush();

    expect(updates.snapshot().autoUpdate).toBe(false);
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    expect(await readFile(path.join(dir, 'auto-update.json'), 'utf8')).toBe(
      'false'
    );
  });

  it('allows one manual download at a time and restarts only when requested', async () => {
    await writeFile(path.join(dir, 'auto-update.json'), 'false');
    updates = await createAppUpdates(vi.fn());

    updates.install('download');
    updates.install('download');
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    updater.emit('update-available');
    expect(updates.snapshot().phase).toBe('downloading');
    updater.emit('update-downloaded', {}, '', '3.1.2-grl');
    expect(updates.snapshot()).toMatchObject({
      phase: 'ready',
      latestVersion: '3.1.2-grl',
      restartNotice: false,
    });

    updates.install('download');
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(updates.snapshot().phase).toBe('ready');

    updates.install('restart');
    updates.install('restart');
    expect(updater.quitAndInstall).toHaveBeenCalledOnce();
    expect(updates.snapshot().phase).toBe('restarting');
  });

  it('suppresses the background restart prompt when automatic updates are turned off during a download', async () => {
    updates = await createAppUpdates(vi.fn());
    updater.emit('update-available');
    updates.setAutoUpdate(false);
    updater.emit('update-downloaded', {}, '', '3.1.2-grl');

    expect(updates.snapshot()).toMatchObject({
      phase: 'ready',
      restartNotice: false,
    });
  });

  it('starts checking again when automatic updates are enabled', async () => {
    await writeFile(path.join(dir, 'auto-update.json'), 'false');
    updates = await createAppUpdates(vi.fn());

    updates.setAutoUpdate(true);
    expect(updater.checkForUpdates).toHaveBeenCalledOnce();
    updater.emit('update-not-available');
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('publishes a notice without opening a dialog or restarting for an automatic download', async () => {
    await writeFile(path.join(dir, 'auto-update.json'), 'false');
    const publish = vi.fn();
    updates = await createAppUpdates(publish);

    updates.install('download');
    updater.emit('update-not-available');
    updates.setAutoUpdate(true);
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
    updater.emit('update-available');
    updater.emit('update-downloaded', {}, '', '3.1.2-grl');

    expect(publish).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: 'ready', restartNotice: true })
    );
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled();
    expect(updater.quitAndInstall).not.toHaveBeenCalled();

    updates.setAutoUpdate(false);
    expect(updates.snapshot()).toMatchObject({
      phase: 'ready',
      restartNotice: false,
    });
  });

  it('uses the default and logs safe diagnostics for a corrupt preference', async () => {
    await writeFile(path.join(dir, 'auto-update.json'), 'unexpected content');

    updates = await createAppUpdates(vi.fn());

    expect(updates.snapshot().autoUpdate).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(
      '[Updates] Could not read the automatic update preference',
      'auto-update.json',
      'Invalid JSON'
    );
  });

  it('keeps the last known version visible when the release lookup fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json([{ tag_name: 'v3.1.2-grl' }]))
        .mockRejectedValueOnce(new Error('Offline'))
    );
    updates = await createAppUpdates(vi.fn());
    await updates.checkLatest();
    await updates.checkLatest();

    expect(updates.snapshot()).toMatchObject({
      checkingLatest: false,
      latestVersion: '3.1.2-grl',
      latestCheckFailed: true,
    });
  });

  it('keeps a newer downloaded version when the release lookup returns an older one', async () => {
    const response = Promise.withResolvers<Response>();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockReturnValueOnce(response.promise)
        .mockResolvedValueOnce(Response.json([{ tag_name: 'v3.1.0-grl' }]))
    );
    updates = await createAppUpdates(vi.fn());

    const lookup = updates.checkLatest();
    updater.emit('update-available');
    updater.emit('update-downloaded', {}, '', '3.2.0-grl');
    response.resolve(Response.json([{ tag_name: 'v3.1.0-grl' }]));
    await lookup;

    expect(updates.snapshot()).toMatchObject({
      checkingLatest: false,
      latestVersion: '3.2.0-grl',
      phase: 'ready',
    });
    await updates.checkLatest();
    expect(updates.snapshot().latestVersion).toBe('3.2.0-grl');
  });

  it('considers only non-draft -grl releases when checking for updates', async () => {
    await writeFile(path.join(dir, 'auto-update.json'), 'false');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json([
            { tag_name: 'v3.3.0-grl', draft: true },
            { tag_name: 'v3.2.0' },
            { tag_name: 'v3.2.0-beta.1' },
            { tag_name: 'v3.1.1-grl', prerelease: true },
            { tag_name: 'v3.1.2-grl', prerelease: true },
          ])
        )
    );
    updates = await createAppUpdates(vi.fn());
    await updates.checkLatest();

    expect(updates.snapshot()).toMatchObject({
      latestVersion: '3.1.2-grl',
      newerVersionAvailable: true,
      latestCheckFailed: false,
    });
  });

  it('ignores non-grl releases emitted by the native updater', async () => {
    updates = await createAppUpdates(vi.fn());
    updater.emit('update-available');
    updater.emit('update-downloaded', {}, '', '3.1.1');

    expect(updates.snapshot()).toMatchObject({
      phase: 'no-update',
      latestVersion: null,
      restartNotice: false,
    });
    expect(logger.warn).toHaveBeenCalledWith(
      '[Updates] Ignoring downloaded non-GRL release',
      '3.1.1'
    );
  });

  it('keeps side-by-side builds off the production update feed', async () => {
    electron.app.getName.mockReturnValue('irdashies-beta');
    updates = await createAppUpdates(vi.fn());
    updates.install('download');

    expect(updates.snapshot().canUpdate).toBe(false);
    expect(updater.setFeedURL).not.toHaveBeenCalled();
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
  });
});
