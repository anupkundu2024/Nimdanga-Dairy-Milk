import React, { useState } from 'react';
import { KeyRound, UserRound } from 'lucide-react';
import { api, errorText, setCsrf } from '../api';
import { memberDetails } from './Accounts';
import { Details, Field, Header, Info, LoadState, useLoad } from './Common';

export default function Profile() {
  const resource = useLoad('/profile');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  async function change(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setMessage('');
    const form = e.currentTarget,
      values = new FormData(form);
    const currentPassword = values.get('currentPassword'),
      newPassword = values.get('newPassword');
    if (newPassword !== values.get('repeat')) {
      setError('Enter the same new password twice.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post('/auth/change-password', {
        currentPassword,
        newPassword,
      });
      setCsrf(data.csrfToken);
      form.reset();
      setMessage('Your password has been changed.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header
        title="My profile"
        subtitle="Your account details and password."
      />
      <LoadState resource={resource}>
        {({ user, member }) => (
          <section className="panel directory-section">
            <h2>
              {member?.photo ? (
                <img src={member.photo} alt="" className="directory-photo" />
              ) : (
                <UserRound size={20} />
              )}{' '}
              {user.name}
            </h2>
            <Details
              rows={
                member
                  ? memberDetails(member, true)
                  : [
                      ['Login ID', user.login],
                      [
                        'Role',
                        user.role === 'admin' ? 'Administrator' : 'Staff',
                      ],
                    ]
              }
            />
          </section>
        )}
      </LoadState>
      <form className="panel directory-section" onSubmit={change}>
        <fieldset disabled={busy} className="directory-fieldset">
          <h2>
            <KeyRound size={19} />
            Change password
          </h2>
          <div className="form-grid">
            <Field
              label="Current password"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
            <Field
              label="New password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength="10"
              maxLength="72"
              placeholder="At least 10 characters"
            />
            <Field
              label="Confirm new password"
              name="repeat"
              type="password"
              autoComplete="new-password"
              required
              minLength="10"
              maxLength="72"
            />
          </div>
          <Info error>{error}</Info>
          <Info>{message}</Info>
          <div>
            <button className="btn primary" disabled={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </fieldset>
      </form>
    </>
  );
}
