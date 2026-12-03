import React, { useState } from 'react';
import {
  CalendarDays,
  History,
  Building2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../auth';
import { api, dateText, errorText } from '../api';
import {
  Field,
  Header,
  ImageField,
  Info,
  LoadState,
  Toggle,
  useLoad,
} from './Common';

function AuditLog() {
  const limit = 25;
  const [page, setPage] = useState(1);
  const resource = useLoad('/audit?page=' + page + '&limit=' + limit);
  return (
    <section className="panel directory-section">
      <h2>
        <History size={20} />
        Activity history
      </h2>
      <LoadState resource={resource}>
        {(rows) => (
          <>
            {rows.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>When (IST)</th>
                      <th>Who</th>
                      <th>Action</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row._id}>
                        <td>
                          {new Intl.DateTimeFormat('en-GB', {
                            timeZone: 'Asia/Kolkata',
                            year: 'numeric',
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          }).format(new Date(row.createdAt))}
                        </td>
                        <td>{row.actorName}</td>
                        <td>{row.action}</td>
                        <td>{row.details || row.entity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty">No more activity to show.</p>
            )}
            <div className="directory-pager">
              <button
                className="btn secondary"
                disabled={page === 1}
                onClick={() => setPage((n) => n - 1)}
              >
                <ChevronLeft size={15} />
                Previous
              </button>
              <span>Page {page}</span>
              <button
                className="btn secondary"
                disabled={rows.length < limit}
                onClick={() => setPage((n) => n + 1)}
              >
                Next
                <ChevronRight size={15} />
              </button>
            </div>
          </>
        )}
      </LoadState>
    </section>
  );
}

function SettingsForm({ rules, initialSettings }) {
  const { settings: sharedSettings, loadSettings } = useAuth();
  const [savedSettings, setSavedSettings] = useState(null);
  const settings = savedSettings ?? initialSettings ?? sharedSettings;
  const cycleStart = settings.cycleEditStart ?? settings.cycleStart;
  const cycleDays = settings.cycleEditDays ?? settings.cycleDays;
  const [logo, setLogo] = useState(settings.logo || ''),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    const form = new FormData(e.currentTarget);
    const values = Object.fromEntries(form);
    if (rules) {
      values.cycleDays = Number(values.cycleDays);
      values.inactivityDays = Number(values.inactivityDays);
      values.enableSnf = form.has('enableSnf');
      values.enableMilkType = form.has('enableMilkType');
    } else values.logo = logo;
    const original = { ...settings, cycleStart, cycleDays };
    const updates = Object.fromEntries(
      Object.entries(values).filter(([key, value]) => value !== original[key]),
    );
    if (
      settings.cycleInUse &&
      ('cycleStart' in updates || 'cycleDays' in updates)
    ) {
      updates.cycleStart = values.cycleStart;
      updates.cycleDays = values.cycleDays;
    }
    if (!Object.keys(updates).length) {
      setMessage('Your settings are up to date.');
      return;
    }
    if (
      ('cycleStart' in updates || 'cycleDays' in updates) &&
      !window.confirm(
        'Use ' +
          values.cycleDays +
          '-day payment cycles from ' +
          dateText(values.cycleStart) +
          '?',
      )
    )
      return;
    setBusy(true);
    try {
      const { data } = await api.patch('/settings', updates);
      if (rules) setSavedSettings(data);
      await loadSettings();
      setMessage('Settings saved.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel directory-section" onSubmit={save}>
      <fieldset className="directory-fieldset" disabled={busy}>
        {rules ? (
          <>
            <h2>
              <CalendarDays size={20} />
              Collection and payments
            </h2>
            <p className="muted">
              {settings.cycleInUse
                ? 'The current payment cycle lasts ' +
                  settings.activeCycleDays +
                  ' days. Start a new cycle length on the first day of a future cycle.'
                : 'Choose the starting date and length of the society’s payment cycle.'}
            </p>
            <div className="form-grid">
              <Field
                key={cycleStart}
                label={
                  settings.cycleInUse
                    ? 'Start date for new cycle length'
                    : 'Cycle start date'
                }
                name="cycleStart"
                type="date"
                value={cycleStart}
                min={settings.cycleInUse ? cycleStart : undefined}
                required
              />
              <Field
                key={cycleDays}
                label="Days per payment cycle"
                name="cycleDays"
                type="number"
                value={cycleDays}
                min="1"
                max="366"
                required
              />
              <Field
                label="Days without milk before a member is inactive"
                name="inactivityDays"
                type="number"
                value={settings.inactivityDays}
                min="1"
                max="3650"
                required
              />
            </div>
            {settings.cycleSchedule?.length > 0 && (
              <div>
                <h3>Payment cycle changes</h3>
                <ul>
                  {settings.cycleSchedule.map((rule) => (
                    <li key={rule.cycleStart}>
                      {dateText(rule.cycleStart)} · {rule.cycleDays} days per
                      cycle
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <h3>Optional collection fields</h3>
            <Toggle name="enableSnf" checked={settings.enableSnf}>
              Record SNF percentage
            </Toggle>
            <Toggle name="enableMilkType" checked={settings.enableMilkType}>
              Record milk type
            </Toggle>
          </>
        ) : (
          <>
            <h2>
              <Building2 size={20} />
              Society details
            </h2>
            <div className="form-grid">
              <Field
                label="Society name"
                name="societyName"
                value={settings.societyName}
                required
                minLength="2"
                maxLength="100"
              />
              <Field
                label="Phone number"
                name="phone"
                type="tel"
                value={settings.phone}
                maxLength="30"
              />
              <Field
                label="Address"
                name="address"
                value={settings.address}
                maxLength="350"
              />
              <Field
                label="Receipt footer"
                name="receiptFooter"
                value={settings.receiptFooter}
                maxLength="350"
              />
            </div>
            <ImageField label="Society logo" value={logo} onChange={setLogo} />
          </>
        )}
        <Info error>{error}</Info>
        <Info>{message}</Info>
        <div>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
export default function Settings() {
  const [tab, setTab] = useState('Society');
  return (
    <>
      <Header
        title="Settings"
        subtitle="Manage the society’s details, collection rules and activity history."
      />
      <div className="tabs directory-tabs" aria-label="Settings sections">
        {['Society', 'Collection and payments', 'Activity history'].map(
          (name) => (
            <button
              key={name}
              type="button"
              aria-pressed={tab === name}
              className={tab === name ? 'active' : ''}
              onClick={() => setTab(name)}
            >
              {name}
            </button>
          ),
        )}
      </div>
      {tab === 'Activity history' && <AuditLog />}
      {tab === 'Collection and payments' && <PaymentSettings />}
      {tab === 'Society' && <SettingsForm />}
    </>
  );
}

function PaymentSettings() {
  const resource = useLoad('/settings');
  return (
    <LoadState resource={resource}>
      {(settings) => <SettingsForm rules initialSettings={settings} />}
    </LoadState>
  );
}
