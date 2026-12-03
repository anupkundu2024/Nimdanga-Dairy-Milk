import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { api, errorText } from '../api';
import { Header, Info } from './Common';

export default function MemberImport({ back, complete }) {
  const [csv, setCsv] = useState(''),
    [preview, setPreview] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  function change(value) {
    setCsv(value);
    setPreview(null);
    setError('');
  }
  async function loadFile(file) {
    if (!file) return;
    setPreview(null);
    if (file.size > 400000) {
      setError('Choose a CSV file under 400 KB.');
      return;
    }
    setBusy(true);
    try {
      change(await file.text());
    } catch {
      setError('The file could not be read.');
    } finally {
      setBusy(false);
    }
  }
  async function submit(e) {
    e.preventDefault();
    const save = preview?.valid === true;
    if (
      save &&
      !window.confirm('Add all ' + preview.total + ' members to the directory?')
    )
      return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(
        save ? '/members/import' : '/members/import/preview',
        { csv },
      );
      if (save)
        complete(
          data.count +
            (data.count === 1 ? ' member imported.' : ' members imported.'),
        );
      else setPreview(data);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header
        title="Import members"
        subtitle="Check the details before adding members."
        back={{ onClick: back, label: 'Members' }}
      />
      <section className="panel directory-section">
        <h2>Member CSV</h2>
        <p className="muted">
          Include name and mobile in the first row. You can also include
          address, joinedOn and notes. Use YYYY-MM-DD for dates. Import up to
          200 members at a time.
        </p>
        <form onSubmit={submit}>
          <fieldset disabled={busy} className="directory-fieldset">
            <label className="field">
              Choose a CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => loadFile(e.target.files[0])}
              />
            </label>
            <label className="field">
              CSV contents
              <textarea
                rows="7"
                maxLength="400000"
                required
                value={csv}
                onChange={(e) => change(e.target.value)}
                placeholder="name,mobile,address,joinedOn,notes"
              />
            </label>
            <Info error>{error}</Info>
            {preview && (
              <>
                <h3>Import preview · {preview.total} members</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Name</th>
                        <th>Mobile</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((row) => (
                        <tr key={row.line}>
                          <td>{row.line}</td>
                          <td>{row.name}</td>
                          <td>{row.mobile}</td>
                          <td>
                            {row.errors.length ? row.errors.join(' ') : 'Ready'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!preview.valid && (
                  <Info error>Correct the marked rows and preview again.</Info>
                )}
              </>
            )}
            <button className="btn primary" disabled={!csv.trim() || busy}>
              <Upload size={16} />
              {busy
                ? 'Please wait…'
                : preview?.valid
                  ? 'Import members'
                  : 'Preview members'}
            </button>
          </fieldset>
        </form>
      </section>
    </>
  );
}
