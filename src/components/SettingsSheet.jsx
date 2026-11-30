import { useState } from 'react';
import { sb } from '../lib/supabase';
import { exportWorkoutData } from '../lib/exportData';
import { BottomSheet, btnBase } from './ui';
import { DownloadIcon, MoonIcon, SunIcon } from './Icons';

const COMPOUND_OPTS = [90, 120, 150, 180];
const ISOLATION_OPTS = [60, 75, 90, 120];

export default function SettingsSheet({ open, onClose, settings, onUpdateSettings, userEmail }) {
  const [exporting, setExporting] = useState(null);
  const [status, setStatus] = useState('');

  async function handleExport(format) {
    setExporting(format);
    setStatus('');
    try {
      const { setsCount, bwCount } = await exportWorkoutData(sb, format);
      setStatus(`Exported ${setsCount} sets and ${bwCount} bodyweight logs (${format.toUpperCase()}).`);
    } catch (e) {
      setStatus(e.message || 'Export failed');
    } finally {
      setExporting(null);
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Settings" subtitle={userEmail || 'Signed in'}>
      <div className="space-y-5">
        {/* Appearance */}
        <div className="flex items-center justify-between">
          <div>
            <p className="font-semibold text-sm">Appearance</p>
            <p className="text-xs text-zinc-500">Switch between light and dark mode</p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, dark: !settings.dark })}
            className={`${btnBase} h-10 px-4 text-sm flex items-center gap-2 bg-zinc-100 dark:bg-zinc-800`}
          >
            {settings.dark ? <SunIcon /> : <MoonIcon />}
            {settings.dark ? 'Light' : 'Dark'}
          </button>
        </div>

        {/* Rest timer defaults */}
        <div className="space-y-3 border-t border-zinc-200/70 dark:border-zinc-800 pt-4">
          <p className="font-semibold text-sm">Rest timer defaults</p>
          <div className="space-y-2">
            <p className="text-xs text-zinc-500">Compound exercises (≤10 reps)</p>
            <div className="grid grid-cols-4 gap-2">
              {COMPOUND_OPTS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, compoundRest: sec })}
                  className={`${btnBase} h-10 text-sm tabular-nums ${
                    settings.compoundRest === sec
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-zinc-500">Isolation exercises (&gt;10 reps)</p>
            <div className="grid grid-cols-4 gap-2">
              {ISOLATION_OPTS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, isolationRest: sec })}
                  className={`${btnBase} h-10 text-sm tabular-nums ${
                    settings.isolationRest === sec
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div>
              <p className="text-sm font-medium">Timer chime</p>
              <p className="text-xs text-zinc-500">Play sound & vibrate when rest ends</p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, sound: !settings.sound })}
              className={`${btnBase} h-9 px-3.5 text-xs ${
                settings.sound ? 'bg-emerald-600 text-white' : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
              }`}
            >
              {settings.sound ? 'On' : 'Muted'}
            </button>
          </div>
        </div>

        {/* Data Export */}
        <div className="space-y-2.5 border-t border-zinc-200/70 dark:border-zinc-800 pt-4">
          <div>
            <p className="font-semibold text-sm">Export training data</p>
            <p className="text-xs text-zinc-500">Download your full set history and bodyweight logs</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => handleExport('csv')}
              className={`${btnBase} h-11 text-sm flex items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-800`}
            >
              <DownloadIcon />
              {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => handleExport('json')}
              className={`${btnBase} h-11 text-sm flex items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-800`}
            >
              <DownloadIcon />
              {exporting === 'json' ? 'Exporting…' : 'Export JSON'}
            </button>
          </div>
          {status && <p className="text-xs text-zinc-500">{status}</p>}
        </div>

        {/* Sign out */}
        <div className="border-t border-zinc-200/70 dark:border-zinc-800 pt-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              sb.auth.signOut();
            }}
            className={`${btnBase} w-full h-12 text-sm bg-red-500/10 text-red-600 dark:text-red-400`}
          >
            Sign out
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
