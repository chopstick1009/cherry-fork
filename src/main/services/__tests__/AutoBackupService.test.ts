import { tmpdir } from 'node:os'

import { MockMainCacheServiceExport, MockMainCacheServiceUtils } from '@test-mocks/main/CacheService'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BaseService } from '@main/core/lifecycle/BaseService'
import { SchedulerService } from '@main/core/scheduler/SchedulerService'
import type * as LegacyFile from '@main/utils/legacyFile'

import { AutoBackupService } from '../AutoBackupService'
import type * as BackupModule from '../LegacyBackupManager'
import { BackupActiveWritersError, BackupOperationBusyError, legacyBackupManager } from '../LegacyBackupManager'

const mocks = vi.hoisted(() => ({
  BackupActiveWritersError: class extends Error {},
  BackupOperationBusyError: class extends Error {},
  applicationGet: vi.fn(),
  applicationGetPath: vi.fn((key: string) => (key === 'app.userdata' ? '/mock/userData' : '/mock/install')),
  broadcastToType: vi.fn(),
  hasWritePermission: vi.fn(async () => true),
  backupToLocalDir: vi
    .fn<
      (
        event: unknown,
        fileName: string | undefined,
        config: unknown,
        signal?: AbortSignal
      ) => Promise<{ result: string; cleanupError: Error | null }>
    >()
    .mockResolvedValue({ result: '/backups/test.zip', cleanupError: null })
}))

vi.mock('@application', () => ({ application: { get: mocks.applicationGet, getPath: mocks.applicationGetPath } }))

vi.mock('@logger', () => ({
  loggerService: {
    withContext: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() })
  }
}))

vi.mock('@main/utils/legacyFile', async (importOriginal) => ({
  ...(await importOriginal<typeof LegacyFile>()),
  hasWritePermission: mocks.hasWritePermission
}))

vi.mock('../LegacyBackupManager', async () => {
  const { classifyBackupFailure } = await vi.importActual<typeof BackupModule>('../LegacyBackupManager')
  return {
    classifyBackupFailure,
    BackupActiveWritersError: mocks.BackupActiveWritersError,
    BackupOperationBusyError: mocks.BackupOperationBusyError,
    legacyBackupManager: {
      backupToLocalDir: mocks.backupToLocalDir
    }
  }
})

const enabledPreferences: Record<string, unknown> = {
  'data.backup.local.auto_sync': true,
  'data.backup.local.dir': tmpdir(),
  'data.backup.local.max_backups': 0,
  'data.backup.local.skip_backup_file': false,
  'data.backup.local.sync_interval': 1
}

describe('AutoBackupService', () => {
  let service: AutoBackupService
  let scheduler: SchedulerService
  let preferences: Record<string, unknown>
  let preferenceListener: ((key: string, newValue: unknown, oldValue: unknown) => void) | undefined

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    MockMainCacheServiceUtils.resetMocks()
    BaseService.resetInstances()
    preferences = { ...enabledPreferences }

    const preferenceService = {
      get: vi.fn((key: string) => preferences[key]),
      subscribeMultipleChanges: vi.fn((_keys, listener) => {
        preferenceListener = listener
        return vi.fn()
      })
    }

    scheduler = new SchedulerService()
    service = new AutoBackupService()
    mocks.applicationGet.mockImplementation((name: string) => {
      if (name === 'PreferenceService') return preferenceService
      if (name === 'SchedulerService') return scheduler
      if (name === 'CacheService') return MockMainCacheServiceExport.cacheService
      if (name === 'IpcApiService') return { broadcastToType: mocks.broadcastToType }
      throw new Error(`Unexpected service: ${name}`)
    })

    await scheduler._doInit()
    await service._doInit()
    await service._doAllReady()
  })

  afterEach(async () => {
    await service._doStop()
    await scheduler._doStop()
    vi.useRealTimers()
    BaseService.resetInstances()
  })

  const setPreference = (key: string, value: unknown) => {
    const oldValue = preferences[key]
    preferences[key] = value
    preferenceListener?.(key, value, oldValue)
  }

  const setLastAttemptTimes = (value: Record<string, number | null>) => {
    MockMainCacheServiceExport.cacheService.setPersist('backup.auto_sync.last_attempt_times', value)
  }

  const recreateService = async () => {
    await service._doStop()
    await scheduler._doStop()
    BaseService.resetInstances()

    scheduler = new SchedulerService()
    service = new AutoBackupService()
    await scheduler._doInit()
    await service._doInit()
    await service._doAllReady()
  }

  it('waits one full interval before the first automatic backup after application startup', async () => {
    await vi.advanceTimersByTimeAsync(59_000)
    expect(legacyBackupManager.backupToLocalDir).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(legacyBackupManager.backupToLocalDir).toHaveBeenCalledOnce()
  })

  it('preserves a remaining interval that is longer than the startup grace period', async () => {
    setPreference('data.backup.local.sync_interval', 5)
    setLastAttemptTimes({ local: Date.now() - 3.5 * 60_000 })
    await recreateService()

    await vi.advanceTimersByTimeAsync(89_999)
    expect(legacyBackupManager.backupToLocalDir).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(legacyBackupManager.backupToLocalDir).toHaveBeenCalledOnce()
  })

  it('schedules from a manual completion when automatic backup is enabled later', async () => {
    setPreference('data.backup.local.auto_sync', false)

    service.recordManualBackupCompletion('local')
    await vi.advanceTimersByTimeAsync(30_000)
    await recreateService()
    setPreference('data.backup.local.auto_sync', true)

    await vi.advanceTimersByTimeAsync(29_000)
    expect(legacyBackupManager.backupToLocalDir).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(legacyBackupManager.backupToLocalDir).toHaveBeenCalledOnce()
  })

  it('does not reschedule after automatic backup is disabled during an upload', async () => {
    let finishBackup: (() => void) | undefined
    mocks.backupToLocalDir.mockImplementationOnce(
      () =>
        new Promise<{ result: string; cleanupError: null }>((resolve) => {
          finishBackup = () => resolve({ result: '/backups/test.zip', cleanupError: null })
        })
    )

    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.backupToLocalDir).toHaveBeenCalledOnce()

    setPreference('data.backup.local.auto_sync', false)
    finishBackup?.()
    vi.runAllTicks()
    await vi.advanceTimersByTimeAsync(5 * 60_000)

    expect(mocks.backupToLocalDir).toHaveBeenCalledOnce()
    expect(scheduler.has('auto-backup:local')).toBe(false)
  })

  it('rejects a local backup directory inside application data before creating a backup', async () => {
    setPreference('data.backup.local.dir', '/mock/userData/partial-path')

    await vi.advanceTimersByTimeAsync(60_000)

    expect(legacyBackupManager.backupToLocalDir).not.toHaveBeenCalled()
  })

  it.each([
    '/mock/userData',
    '/mock/userData/..backup',
    ...(process.platform === 'darwin' || process.platform === 'win32' ? ['/MOCK/USERDATA/backups'] : [])
  ])('rejects %s as a local backup directory', async (directory) => {
    setPreference('data.backup.local.dir', directory)

    await vi.advanceTimersByTimeAsync(60_000)

    expect(legacyBackupManager.backupToLocalDir).not.toHaveBeenCalled()
  })

  it('warns without uploading again when old backup cleanup fails', async () => {
    preferences['data.backup.local.max_backups'] = 1
    mocks.backupToLocalDir.mockResolvedValueOnce({
      result: '/backups/test.zip',
      cleanupError: new Error('delete denied')
    })

    await vi.advanceTimersByTimeAsync(60_000)
    await vi.advanceTimersByTimeAsync(7_000)

    expect(legacyBackupManager.backupToLocalDir).toHaveBeenCalledOnce()
    expect(mocks.broadcastToType).toHaveBeenCalledWith(
      expect.anything(),
      'backup.auto_sync_state_changed',
      expect.objectContaining({ type: 'local', status: 'warning', reason: 'cleanup_failed' })
    )
    expect(mocks.broadcastToType).not.toHaveBeenCalledWith(
      expect.anything(),
      'backup.auto_sync_state_changed',
      expect.objectContaining({ type: 'local', status: 'succeeded' })
    )
  })

  it('aborts an active automatic backup while stopping', async () => {
    let uploadSignal: AbortSignal | undefined
    mocks.backupToLocalDir.mockImplementationOnce(
      (_event, _fileName, _config, signal) =>
        new Promise<{ result: string; cleanupError: null }>((_resolve, reject) => {
          uploadSignal = signal
          signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
    )

    await vi.advanceTimersByTimeAsync(60_000)
    await service._doStop()

    expect(uploadSignal?.aborted).toBe(true)
  })

  it('preserves a busy-operation postponement after the service is recreated', async () => {
    mocks.backupToLocalDir.mockRejectedValueOnce(new BackupOperationBusyError())

    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.backupToLocalDir).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(30_000)
    await recreateService()
    await vi.advanceTimersByTimeAsync(59_000)
    expect(mocks.backupToLocalDir).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(mocks.backupToLocalDir).toHaveBeenCalledTimes(2)
  })

  it('postpones automatic backup while data writers are active without exhausting retries', async () => {
    mocks.backupToLocalDir.mockRejectedValue(new BackupActiveWritersError())

    await vi.advanceTimersByTimeAsync(60_000 + 30_000 + 30_000 + 30_000)

    expect(mocks.backupToLocalDir).toHaveBeenCalledTimes(4)
    expect(mocks.broadcastToType).not.toHaveBeenCalledWith(
      expect.anything(),
      'backup.auto_sync_state_changed',
      expect.objectContaining({ type: 'local', status: 'failed' })
    )
    expect(service.getStateSnapshot().pendingNotifications).toEqual([])
  })

  it('preserves ordinary retry count when alternating with active writer blocks', async () => {
    const backupError = new Error('Local automatic backup failed')
    mocks.backupToLocalDir
      .mockRejectedValueOnce(backupError)
      .mockRejectedValueOnce(new BackupActiveWritersError())
      .mockRejectedValueOnce(backupError)
      .mockRejectedValueOnce(new BackupActiveWritersError())
      .mockRejectedValueOnce(backupError)
      .mockRejectedValueOnce(new BackupActiveWritersError())
      .mockRejectedValueOnce(backupError)

    await vi.advanceTimersByTimeAsync(211_000)

    expect(mocks.backupToLocalDir).toHaveBeenCalledTimes(7)
    expect(mocks.broadcastToType).toHaveBeenCalledWith(
      expect.anything(),
      'backup.auto_sync_state_changed',
      expect.objectContaining({ type: 'local', status: 'failed', errorMessage: 'Local automatic backup failed' })
    )
  })

  it('starts automatic backup after active data writers clear', async () => {
    mocks.backupToLocalDir
      .mockRejectedValueOnce(new BackupActiveWritersError())
      .mockRejectedValueOnce(new BackupActiveWritersError())
      .mockResolvedValueOnce({ result: '/backups/test.zip', cleanupError: null })

    await vi.advanceTimersByTimeAsync(60_000 + 30_000 + 30_000)

    expect(mocks.backupToLocalDir).toHaveBeenCalledTimes(3)
    expect(mocks.broadcastToType).toHaveBeenCalledWith(
      expect.anything(),
      'backup.auto_sync_state_changed',
      expect.objectContaining({ type: 'local', status: 'succeeded' })
    )
    expect(mocks.broadcastToType).not.toHaveBeenCalledWith(
      expect.anything(),
      'backup.auto_sync_state_changed',
      expect.objectContaining({ type: 'local', status: 'failed' })
    )
  })

  it('emits one failure after the retry budget is exhausted for non-transient errors', async () => {
    mocks.backupToLocalDir.mockRejectedValue(new Error('Local automatic backup failed'))

    await vi.advanceTimersByTimeAsync(60_000 + 7_000 + 17_000 + 37_000)

    expect(mocks.backupToLocalDir).toHaveBeenCalledTimes(4)
    expect(mocks.broadcastToType).toHaveBeenCalledWith(
      expect.anything(),
      'backup.auto_sync_state_changed',
      expect.objectContaining({ type: 'local', status: 'failed', errorMessage: 'Local automatic backup failed' })
    )

    const failure = service.getStateSnapshot().pendingNotifications[0]
    expect(failure).toMatchObject({ type: 'local', status: 'failed' })
    service.acknowledgeNotification(failure.type, failure.id)
    expect(service.getStateSnapshot().pendingNotifications).toEqual([])
  })

  it('publishes the latest state for local backup', () => {
    ;(service as any).emit({ type: 'local', status: 'succeeded', timestamp: 123 })
    ;(service as any).emit({ type: 'local', status: 'running' })

    expect(MockMainCacheServiceExport.cacheService.getShared('backup.auto_sync.state.local')).toMatchObject({
      type: 'local',
      status: 'running'
    })
  })
})
