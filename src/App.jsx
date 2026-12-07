import { useCallback, useEffect, useState } from 'react';
import { loadSettings, saveSettings } from './lib/settings';
import { getPendingCount } from './lib/offlineQueue';
import { syncOfflineQueue } from './lib/workouts';
import TabBar from './components/TabBar';
import SettingsSheet from './components/SettingsSheet';
import HomeView from './views/HomeView';
import RehabView from './views/RehabView';
import WorkoutView from './views/WorkoutView';
import HistoryView from './views/HistoryView';
import ProgressView from './views/ProgressView';
import PRsView from './views/PRsView';

export default function App() {
  const [settings, setSettings] = useState(() => loadSettings());
  const [view, setView] = useState({ name: 'home' });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [offline, setOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));
  const [pendingSync, setPendingSync] = useState(() => getPendingCount());

  const refreshQueueCount = useCallback(() => setPendingSync(getPendingCount()), []);

  const updateSettings = useCallback((next) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  // Theme & iOS status bar color
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.dark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.dark ? '#09090b' : '#fafafa');
  }, [settings.dark]);

  // Network listeners + automatic offline queue flush
  useEffect(() => {
    const flush = async () => {
      try {
        await syncOfflineQueue();
      } finally {
        refreshQueueCount();
      }
    };
    const onOnline = () => { setOffline(false); flush(); };
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (navigator.onLine && getPendingCount() > 0) flush();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshQueueCount]);

  const inWorkout = view.name === 'workout';

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-[max(env(safe-area-inset-bottom),0.75rem)]">
      <div className="mx-auto max-w-md">
        {inWorkout ? (
          <WorkoutView
            day={view.day}
            resumeSession={view.resumeSession ?? null}
            settings={settings}
            offline={offline}
            pendingSync={pendingSync}
            onQueueChange={refreshQueueCount}
            onExit={() => setView({ name: 'home' })}
          />
        ) : (
          <>
            {view.name === 'home' && (
              <HomeView
                offline={offline}
                pendingSync={pendingSync}
                onStartWorkout={(day, resumeSession = null) => setView({ name: 'workout', day, resumeSession })}
                onOpenSettings={() => setSettingsOpen(true)}
              />
            )}
            {view.name === 'rehab' && (
              <RehabView settings={settings} onOpenSettings={() => setSettingsOpen(true)} />
            )}
            {view.name === 'history' && <HistoryView onOpenSettings={() => setSettingsOpen(true)} />}
            {view.name === 'progress' && <ProgressView onOpenSettings={() => setSettingsOpen(true)} />}
            {view.name === 'prs' && <PRsView onOpenSettings={() => setSettingsOpen(true)} />}

            <TabBar active={view.name} onChange={(tab) => setView({ name: tab })} />
            <SettingsSheet
              open={settingsOpen}
              onClose={() => setSettingsOpen(false)}
              settings={settings}
              onUpdateSettings={updateSettings}
            />
          </>
        )}
      </div>
    </div>
  );
}
