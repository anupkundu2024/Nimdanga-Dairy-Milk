import React, { useState } from 'react';
import {
  Milk,
  MapPin,
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
} from 'lucide-react';
import { useAuth } from './auth';
import { api, errorText } from './api';
export function Brand({ name = 'Nimdanga Dairy Society', logo }) {
  const parts = name.endsWith(' Society')
    ? [name.slice(0, -8), 'Society']
    : [name, ''];
  return (
    <div className="brand">
      <span className="brand-icon">
        {logo ? (
          <img alt="" src={logo} />
        ) : (
          <Milk size={26} strokeWidth={1.7} />
        )}
      </span>
      <span>
        {parts[0]}
        {parts[1] && <small>{parts[1]}</small>}
      </span>
    </div>
  );
}
export default function Login() {
  const { login, offline, restore } = useAuth();
  const [mode, setMode] = useState(
      new URLSearchParams(location.search).has('reset') ? 'reset' : 'login',
    ),
    [token, setToken] = useState(
      new URLSearchParams(location.search).get('reset') || '',
    ),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  async function submit(e) {
    e?.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      {
        const d = new FormData(e.target);
        if (mode === 'login')
          await login({ login: d.get('login'), password: d.get('password') });
        else {
          await api.post('/auth/reset-password', {
            token,
            newPassword: d.get('password'),
          });
          setMode('login');
          setToken('');
          setNotice('Password changed. You can sign in now.');
          history.replaceState({}, '', location.pathname);
        }
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-screen">
      <section className="login-main">
        <Brand />
        <div className="login-form">
          <div className="eyeline">
            <span className="short-line" /> Society workspace
          </div>
          <h1>{mode === 'login' ? 'Welcome back' : 'Reset password'}</h1>
          <p>
            {mode === 'login'
              ? 'Sign in to your dairy account.'
              : 'Ask the society owner for a reset code, then enter a new password.'}
          </p>
          {offline && (
            <div className="notice error" role="alert">
              The dairy server is unavailable.{' '}
              <button type="button" onClick={restore}>
                Try again
              </button>
            </div>
          )}
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="notice">
              {notice}
            </div>
          )}
          <form key={mode} onSubmit={submit}>
            {mode === 'login' ? (
              <label className="field">
                Login ID or mobile number
                <span className="input-icon">
                  <UserRound size={18} />
                  <input
                    name="login"
                    autoComplete="username"
                    placeholder="Enter your login ID"
                    required
                  />
                </span>
              </label>
            ) : (
              <label className="field">
                Reset code
                <input
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  required
                  autoComplete="off"
                />
              </label>
            )}
            <label className="field">
              {mode === 'login' ? 'Password' : 'New password'}
              <span className="input-icon">
                <LockKeyhole size={18} />
                <input
                  type={visible ? 'text' : 'password'}
                  name="password"
                  minLength={mode === 'reset' ? 10 : undefined}
                  required
                  placeholder="Enter your password"
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                />
                <button
                  className="peek"
                  type="button"
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>
            <button
              type="button"
              className="text-button reset-link"
              onClick={() => {
                setError('');
                setMode(mode === 'login' ? 'reset' : 'login');
              }}
            >
              {mode === 'login' ? 'Forgot password?' : 'Back to sign in'}
            </button>
            <button className="btn primary wide" disabled={busy}>
              {busy
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Save new password'}
            </button>
          </form>
        </div>
        <div className="login-foot">
          <MapPin size={15} /> Nimdanga, West Bengal
        </div>
        <footer className="credit-footer">
          Created by Anup Kundu using React and MongoDB
        </footer>
      </section>
      <section
        className="login-art"
        aria-label="Illustration of the dairy countryside"
      >
        <div className="art-caption">
          <Milk size={24} />
          <span>Nimdanga Dairy Society</span>
        </div>
        <img
          src="/pasture.jpg"
          alt="Engraved illustration of grazing dairy cattle in green pasture"
        />
      </section>
    </main>
  );
}
