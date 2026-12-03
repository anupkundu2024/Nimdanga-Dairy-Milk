import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Search, ShieldCheck } from 'lucide-react';
import { api, errorText } from '../api';

export function useLoad(path, revision = 0) {
  const [state, setState] = useState({ loading: true });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setState({ loading: true });
    api
      .get(path)
      .then(({ data }) => {
        if (current) setState({ data });
      })
      .catch((err) => {
        if (current) setState({ error: errorText(err) });
      });
    return () => {
      current = false;
    };
  }, [path, revision, retry]);
  return { ...state, retry: () => setRetry((n) => n + 1) };
}

export function LoadState({ resource, children }) {
  if (resource.loading)
    return (
      <p className="panel empty" role="status">
        Loading records…
      </p>
    );
  if (resource.error)
    return (
      <div className="notice error" role="alert">
        {resource.error}{' '}
        <button className="text-button" onClick={resource.retry}>
          Try again
        </button>
      </div>
    );
  return children(resource.data);
}

export function Header({ title, subtitle, children, back }) {
  return (
    <div className="page-head">
      <div>
        {back && (
          <button
            type="button"
            className="directory-back"
            onClick={back.onClick}
          >
            <ArrowLeft size={15} />
            {back.label}
          </button>
        )}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="directory-actions">{children}</div>}
    </div>
  );
}

export function Info({ error, children }) {
  return children ? (
    <div
      className={'notice' + (error ? ' error' : '')}
      role={error ? 'alert' : 'status'}
    >
      {children}
    </div>
  ) : null;
}

export function Field({ label, name, value, type = 'text', ...props }) {
  return (
    <label className="field">
      {label}
      <input name={name} defaultValue={value ?? ''} type={type} {...props} />
    </label>
  );
}

export function Toggle({ name, checked, children }) {
  return (
    <label className="directory-toggle">
      <input type="checkbox" name={name} defaultChecked={checked} />
      <span>{children}</span>
    </label>
  );
}

export function ImageField({ label, value, onChange }) {
  const [error, setError] = useState(''),
    [reading, setReading] = useState(false);
  async function choose(file) {
    setError('');
    if (!file) return;
    if (
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
      file.size > 130000
    ) {
      setError('Choose a PNG, JPEG, or WebP image under 130 KB.');
      return;
    }
    setReading(true);
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () =>
          reject(new Error('The image could not be read.'));
        reader.readAsDataURL(file);
      });
      onChange(data);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setReading(false);
    }
  }
  return (
    <div className="directory-image-field">
      <label className="field">
        {label}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => choose(e.target.files[0])}
        />
      </label>
      <small>PNG, JPEG, or WebP · Up to 130 KB</small>
      {reading && <p role="status">Reading image…</p>}
      {value && (
        <div className="image-preview">
          <img src={value} alt={label} />
          <button
            type="button"
            className="text-button"
            onClick={() => onChange('')}
          >
            Remove image
          </button>
        </div>
      )}
      <Info error>{error}</Info>
    </div>
  );
}

export function Status({ value }) {
  return (
    <span className={'directory-badge status-' + value.toLowerCase()}>
      {value}
    </span>
  );
}
export function SearchBox({ value, change, placeholder }) {
  return (
    <label className="directory-search">
      <Search size={17} />
      <input
        type="search"
        value={value}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
export function Details({ rows }) {
  return (
    <dl className="directory-details">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ResetAccess({ id, name }) {
  const [code, setCode] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function issue() {
    if (
      !window.confirm('Give ' + name + ' a new one-time password reset code?')
    )
      return;
    setBusy(true);
    setError('');
    try {
      const res = await api.post('/users/' + id + '/reset-token');
      setCode(res.data);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel directory-section">
      <h2>
        <KeyRound size={19} />
        Account access
      </h2>
      <p className="muted">
        Give the code to {name} in person or through a private message. They can
        enter it under “Forgot password?” on the sign-in page.
      </p>
      <Info error>{error}</Info>
      {code && (
        <div className="directory-code" role="status">
          <label className="field">
            One-time reset code
            <input
              readOnly
              value={code.token}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <small>
            Expires at{' '}
            {new Date(code.expiresAt).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'Asia/Kolkata',
            })}{' '}
            IST.
          </small>
        </div>
      )}
      <button
        type="button"
        className="btn secondary"
        disabled={busy}
        onClick={issue}
      >
        <ShieldCheck size={16} />
        {busy ? 'Creating code…' : 'Create reset code'}
      </button>
    </section>
  );
}
