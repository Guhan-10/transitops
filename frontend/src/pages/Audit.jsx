// Stage 4.2: who changed what, and when. Read-only: entries can't be edited or deleted.
// Filter by kind of record, or search for a name or registration number, to answer
// "who changed this, and when?" in a few seconds.
import { useEffect, useState } from 'react';
import client from '../api/client';
import { roleLabel } from '../permissions';
import { localDateTime } from '../format';
import { changeLines } from '../audit';

const ENTITIES = [
  ['', 'Everything'], ['vehicle', 'Vehicles'], ['driver', 'Drivers'], ['trip', 'Trips'],
  ['maintenance', 'Maintenance'], ['fuel_log', 'Fuel logs'], ['expense', 'Expenses'],
  ['user', 'Team'], ['invite', 'Invites'], ['request', 'Requests'], ['report', 'Report exports'],
];
const PAGE = 100;

export default function Audit() {
  const [entity, setEntity] = useState('');
  const [q, setQ]           = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows]     = useState([]);
  const [more, setMore]     = useState(false);
  const [error, setError]   = useState('');

  function fetchPage(before) {
    const params = { limit: PAGE };
    if (entity) params.entity = entity;
    if (search) params.q = search;
    if (before) params.before = before;
    return client.get('/audit', { params }).then(r => {
      setMore(r.data.length === PAGE);
      return r.data;
    });
  }

  useEffect(() => {
    setError('');
    fetchPage().then(setRows).catch(() => setError('Could not load the audit log'));
  }, [entity, search]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search after a short pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900 mb-1">Audit Log</h1>
      <p className="text-sm text-gray-500 mb-6">
        Every change, who made it and when, with the old and new values. Entries can't be edited or deleted.
      </p>

      <div className="flex flex-wrap gap-3 mb-4">
        <select id="audit-entity" value={entity} onChange={e => setEntity(e.target.value)} aria-label="Kind of record"
          className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
          {ENTITIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input id="audit-search" type="search" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Search: a name, KA01AB1001, trip #12…"
          className="flex-1 min-w-56 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
      </div>

      {error && <p className="text-red-600 mb-4">{error}</p>}

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['When', 'Who', 'What happened', 'Changes'].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 align-top">
            {rows.length === 0 && (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">No entries match.</td></tr>
            )}
            {rows.map(e => (
              <tr key={e.id} id={`audit-${e.id}`}>
                <td className="px-4 py-3 whitespace-nowrap text-gray-600">{localDateTime(e.created_at)}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {e.user_name}
                  {e.user_role && <span className="block text-xs text-gray-400">{roleLabel(e.user_role)}</span>}
                </td>
                <td className="px-4 py-3">{e.summary}</td>
                <td className="px-4 py-3 text-xs text-gray-600 font-mono">
                  {changeLines(e.old_value, e.new_value).slice(0, 8).map(line => <div key={line} className="break-all">{line}</div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more && (
        <button id="btn-audit-more" onClick={() => fetchPage(rows[rows.length - 1].id).then(next => setRows(r => [...r, ...next]))}
          className="mt-4 text-sm text-blue-600 hover:underline">Show older entries</button>
      )}
    </div>
  );
}
