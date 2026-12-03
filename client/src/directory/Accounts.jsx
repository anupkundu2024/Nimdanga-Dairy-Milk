import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Pencil,
  Plus,
  Upload,
  UserRound,
  UserRoundCog,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../auth';
import { api, dateText, errorText, today } from '../api';
import {
  Details,
  Field,
  Header,
  ImageField,
  Info,
  LoadState,
  ResetAccess,
  SearchBox,
  Status,
  Toggle,
  useLoad,
} from './Common';
import MemberImport from './MemberImport';

export function memberDetails(row, privateView) {
  return [
    ['Member ID', row.memberCode],
    ['Account status', <Status value={row.status} />],
    ['Joining date', dateText(row.joinedOn)],
    [
      'Last collection',
      row.lastMilkDate ? dateText(row.lastMilkDate) : 'No collections yet',
    ],
    ...(privateView
      ? [
          ['Mobile number', row.mobile],
          ['Village or address', row.address],
          ['Payment details', row.paymentDetails],
          ['Notes', row.notes],
        ]
      : []),
  ];
}

function AccountForm({ staff, row, back, complete }) {
  const [photo, setPhoto] = useState(row?.photo || ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const editing = !!row;
  const label = staff ? 'staff account' : 'member';
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const values = new FormData(e.currentTarget);
    const input = Object.fromEntries(values);
    if (staff) {
      input.canSell = values.has('canSell');
      input.canWaste = values.has('canWaste');
      if (editing) input.active = values.has('active');
    } else {
      input.photo = photo;
      if (editing) input.suspended = values.has('suspended');
      if (!input.password) delete input.password;
    }
    const sensitive =
      editing &&
      (staff ||
        row.mobile !== input.mobile ||
        row.suspended !== input.suspended);
    if (
      sensitive &&
      !window.confirm('Save these account changes for ' + row.name + '?')
    )
      return;
    setBusy(true);
    setError('');
    const path = staff ? '/staff' : '/members';
    try {
      const { data } = editing
        ? await api.patch(path + '/' + row._id, input)
        : await api.post(path, input);
      complete(
        data,
        (staff ? 'Staff account' : 'Member') +
          (editing ? ' updated.' : ' added.'),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header
        title={(editing ? 'Edit ' : 'Add ') + label}
        subtitle={editing ? row.name : undefined}
        back={{ label: staff ? 'Staff' : 'Members', onClick: back }}
      />
      <form className="panel directory-section" onSubmit={submit}>
        <fieldset className="directory-fieldset" disabled={busy}>
          <h2>{staff ? 'Staff details' : 'Member details'}</h2>
          <div className="form-grid">
            <Field
              label="Full name"
              name="name"
              value={row?.name}
              required
              minLength="2"
              maxLength="100"
              autoComplete="off"
            />
            {staff ? (
              <Field
                label="Login ID"
                name="login"
                value={row?.login}
                required
                minLength="3"
                maxLength="80"
                autoComplete="off"
              />
            ) : (
              <>
                <Field
                  label="Mobile number"
                  name="mobile"
                  value={row?.mobile}
                  type="tel"
                  required
                  minLength="10"
                  maxLength="25"
                />
                <Field
                  label="Village or address"
                  name="address"
                  value={row?.address}
                  maxLength="350"
                />
                <Field
                  label="Joining date"
                  name="joinedOn"
                  type="date"
                  value={row?.joinedOn || today()}
                  required
                  max={today()}
                />
              </>
            )}
            {!editing && (
              <Field
                label={staff ? 'Password' : 'Initial password (optional)'}
                name="password"
                type="password"
                required={staff}
                minLength="10"
                maxLength="72"
                autoComplete="new-password"
                placeholder="At least 10 characters"
              />
            )}
          </div>
          {staff ? (
            <div className="directory-permissions">
              <h3>Permissions</h3>
              <p className="muted">
                Staff can search members and record milk collections.
              </p>
              <Toggle name="canSell" checked={row?.canSell}>
                Record milk sales and buyer payments
              </Toggle>
              <Toggle name="canWaste" checked={row?.canWaste}>
                Record milk waste
              </Toggle>
              {editing && (
                <Toggle name="active" checked={row.active}>
                  Allow this staff member to sign in
                </Toggle>
              )}
            </div>
          ) : (
            <>
              <div className="form-grid">
                <label className="field">
                  Payment details (optional)
                  <textarea
                    name="paymentDetails"
                    defaultValue={row?.paymentDetails}
                    rows="2"
                    maxLength="500"
                  />
                </label>
                <label className="field">
                  Notes (optional)
                  <textarea
                    name="notes"
                    defaultValue={row?.notes}
                    rows="2"
                    maxLength="1000"
                  />
                </label>
              </div>
              <ImageField
                label="Profile photo (optional)"
                value={photo}
                onChange={setPhoto}
              />
              {editing && (
                <Toggle name="suspended" checked={row.suspended}>
                  Suspend new milk deliveries from this member
                </Toggle>
              )}
              {!editing && (
                <p className="muted">
                  You can give the member a one-time reset code after saving
                  their details.
                </p>
              )}
            </>
          )}
          <Info error>{error}</Info>
          <div className="directory-actions">
            <button className="btn primary" disabled={busy}>
              {busy
                ? 'Saving…'
                : editing
                  ? 'Save changes'
                  : staff
                    ? 'Add staff account'
                    : 'Add member'}
            </button>
            <button type="button" className="btn secondary" onClick={back}>
              Cancel
            </button>
          </div>
        </fieldset>
      </form>
    </>
  );
}

function AccountView({ staff, row, admin, back, edit, message }) {
  const details = staff
    ? [
        ['Login ID', row.login],
        [
          'Account status',
          <Status value={row.active ? 'Active' : 'Disabled'} />,
        ],
        ['Record sales', row.canSell ? 'Allowed' : 'Off'],
        ['Record waste', row.canWaste ? 'Allowed' : 'Off'],
      ]
    : memberDetails(row, admin);
  return (
    <>
      <Header
        title={row.name}
        subtitle={staff ? 'Staff account' : row.memberCode}
        back={{ label: staff ? 'Staff' : 'Members', onClick: back }}
      >
        {admin && (
          <button className="btn primary" onClick={edit}>
            <Pencil size={16} />
            Edit {staff ? 'staff' : 'member'}
          </button>
        )}
      </Header>
      <Info>{message}</Info>
      <section className="panel directory-section">
        <h2>
          {row.photo ? (
            <img className="directory-photo" src={row.photo} alt="" />
          ) : (
            <UserRound size={19} />
          )}{' '}
          {staff ? 'Staff details' : 'Member details'}
        </h2>
        <Details rows={details} />
      </section>
      {admin && (!staff || row.active) && (
        <ResetAccess
          key={row._id}
          id={staff ? row._id : row.userId}
          name={row.name}
        />
      )}
    </>
  );
}

export default function Accounts({ staff = false }) {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const [params, setParams] = useSearchParams();
  const id = params.get('id');
  const create = params.has('new');
  const [revision, setRevision] = useState(0),
    [message, setMessage] = useState('');
  const [search, setSearch] = useState(''),
    [status, setStatus] = useState('');
  const resource = useLoad(staff ? '/staff' : '/members', revision);
  const title = staff ? 'Staff' : 'Members';
  function go(args) {
    setParams(args);
    setMessage('');
  }
  function saved(row, note) {
    setRevision((n) => n + 1);
    setParams({ id: row._id });
    setMessage(note);
  }
  if (admin && create)
    return <AccountForm staff={staff} back={() => go({})} complete={saved} />;
  if (admin && !staff && params.has('import'))
    return (
      <MemberImport
        back={() => go({})}
        complete={(note) => {
          setRevision((n) => n + 1);
          setParams({});
          setMessage(note);
        }}
      />
    );
  if (id)
    return (
      <LoadState resource={resource}>
        {(items) => {
          const row = items.find((m) => m._id === id);
          if (!row)
            return (
              <>
                <Header
                  title={title}
                  back={{ label: 'Back to list', onClick: () => go({}) }}
                />
                <Info error>The account could not be found.</Info>
              </>
            );
          if (admin && params.has('edit'))
            return (
              <AccountForm
                key={id}
                row={row}
                staff={staff}
                back={() => go({ id })}
                complete={saved}
              />
            );
          return (
            <AccountView
              key={id}
              staff={staff}
              row={row}
              admin={admin}
              back={() => go({})}
              edit={() => go({ id, edit: '1' })}
              message={message}
            />
          );
        }}
      </LoadState>
    );
  return (
    <>
      <Header
        title={title}
        subtitle={
          staff
            ? 'Manage staff accounts and permissions.'
            : 'Find members and check their collection status.'
        }
      >
        {!staff && admin && (
          <button className="btn secondary" onClick={() => go({ import: '1' })}>
            <Upload size={16} />
            Import CSV
          </button>
        )}
        {admin && (
          <button className="btn primary" onClick={() => go({ new: '1' })}>
            <Plus size={17} />
            Add {staff ? 'staff' : 'member'}
          </button>
        )}
      </Header>
      <Info>{message}</Info>
      <section className="panel directory-section directory-list">
        <div className="directory-list-head">
          <h2>
            {staff ? <UserRoundCog size={20} /> : <UsersRound size={20} />}{' '}
            {staff ? 'Staff directory' : 'Member directory'}
          </h2>
          <div className="toolbar">
            <SearchBox
              placeholder={staff ? 'Search staff' : 'Search members'}
              value={search}
              change={setSearch}
            />
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              {(staff
                ? ['Active', 'Disabled']
                : ['Active', 'Inactive', 'Suspended']
              ).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>
        <LoadState resource={resource}>
          {(items) => {
            const q = search.trim().toLowerCase();
            const filtered = items.filter(
              (row) =>
                (!status ||
                  (staff
                    ? row.active
                      ? 'Active'
                      : 'Disabled'
                    : row.status) === status) &&
                [
                  row.name,
                  row.memberCode,
                  row.mobile,
                  row.address,
                  row.login,
                ].some((v) =>
                  String(v || '')
                    .toLowerCase()
                    .includes(q),
                ),
            );
            if (!filtered.length)
              return (
                <p className="empty">
                  {items.length
                    ? 'No accounts match these filters.'
                    : staff
                      ? 'No staff accounts yet.'
                      : 'No members yet.'}
                </p>
              );
            return (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>{staff ? 'Login ID' : 'Member ID'}</th>
                      {!staff && admin && <th>Mobile</th>}
                      <th>Status</th>
                      <th>{staff ? 'Permissions' : 'Last collection'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((row) => (
                      <tr key={row._id}>
                        <td>
                          <button
                            className="directory-row-link"
                            onClick={() => go({ id: row._id })}
                          >
                            {row.name}
                          </button>
                        </td>
                        <td>{staff ? row.login : row.memberCode}</td>
                        {!staff && admin && <td>{row.mobile}</td>}
                        <td>
                          <Status
                            value={
                              staff
                                ? row.active
                                  ? 'Active'
                                  : 'Disabled'
                                : row.status
                            }
                          />
                        </td>
                        <td>
                          {staff
                            ? [
                                'Collection',
                                ...(row.canSell ? ['Sales'] : []),
                                ...(row.canWaste ? ['Waste'] : []),
                              ].join(', ')
                            : dateText(row.lastMilkDate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </LoadState>
      </section>
    </>
  );
}
