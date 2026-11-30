// Local user preferences persisted in localStorage.
const KEYS = {
  dark: 'dark',
  compoundRest: 'liftlog_rest_compound',
  isolationRest: 'liftlog_rest_isolation',
  sound: 'liftlog_rest_sound',
};

export function loadSettings() {
  const num = (k, fallback) => {
    const v = parseInt(localStorage.getItem(k) ?? '', 10);
    return Number.isFinite(v) && v >= 15 && v <= 600 ? v : fallback;
  };
  return {
    dark: localStorage.getItem(KEYS.dark) === '1',
    compoundRest: num(KEYS.compoundRest, 120),
    isolationRest: num(KEYS.isolationRest, 90),
    sound: localStorage.getItem(KEYS.sound) !== '0',
  };
}

export function saveSettings(next) {
  try {
    localStorage.setItem(KEYS.dark, next.dark ? '1' : '0');
    localStorage.setItem(KEYS.compoundRest, String(next.compoundRest));
    localStorage.setItem(KEYS.isolationRest, String(next.isolationRest));
    localStorage.setItem(KEYS.sound, next.sound ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}
