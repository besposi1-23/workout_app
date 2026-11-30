import { useState } from 'react';
import { sb } from '../lib/supabase';
import { btnBase, cardClass, inputClass } from '../components/ui';
import { DumbbellIcon } from '../components/Icons';

export default function LoginView() {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { error } = await sb.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        setNotice('Account created! Check your email to confirm if required, then sign in.');
        setMode('signin');
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        setNotice('Password reset link sent. Check your inbox.');
        setMode('signin');
      }
    } catch (e2) {
      setErr(e2.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-16 space-y-6">
      <div className="flex flex-col items-center text-center space-y-2">
        <div className="h-14 w-14 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-600/25">
          <DumbbellIcon className="w-7 h-7" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight">Lift Log</h1>
        <p className="text-sm text-zinc-500">Double-progression workout tracker</p>
      </div>

      <form onSubmit={handleSubmit} className={`${cardClass} space-y-3`}>
        <input
          className={`${inputClass} text-left px-4 text-base`}
          type="email"
          required
          autoComplete="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {mode !== 'reset' && (
          <input
            className={`${inputClass} text-left px-4 text-base`}
            type="password"
            required
            minLength={6}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}

        {err && <p className="text-red-500 text-sm">{err}</p>}
        {notice && <p className="text-emerald-600 dark:text-emerald-400 text-sm">{notice}</p>}

        <button
          type="submit"
          disabled={busy}
          className={`${btnBase} w-full h-14 bg-blue-600 text-white text-base`}
        >
          {busy
            ? 'Please wait…'
            : mode === 'signin'
              ? 'Sign in'
              : mode === 'signup'
                ? 'Create account'
                : 'Send reset link'}
        </button>

        <div className="flex items-center justify-between pt-2 text-xs text-zinc-500">
          {mode === 'signin' ? (
            <>
              <button type="button" className="py-1 hover:text-zinc-900 dark:hover:text-zinc-200" onClick={() => { setMode('signup'); setErr(''); }}>
                Create account
              </button>
              <button type="button" className="py-1 hover:text-zinc-900 dark:hover:text-zinc-200" onClick={() => { setMode('reset'); setErr(''); }}>
                Forgot password?
              </button>
            </>
          ) : (
            <button type="button" className="py-1 hover:text-zinc-900 dark:hover:text-zinc-200" onClick={() => { setMode('signin'); setErr(''); }}>
              ← Back to sign in
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
