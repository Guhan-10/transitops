// Stage 4.3: requests and approvals. A Safety Officer asks to archive a driver, a Driver asks to
// cancel a trip (RequestDialog, opened from the Drivers and Trips pages). The Fleet Manager
// approves or rejects on the dashboard; the person who asked sees the outcome there.
import { useEffect, useState } from 'react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { REQUEST_TYPES, can, roleLabel } from '../permissions';
import { localDateTime } from '../format';
import { StatusBadge } from './Dashboard';
import { Modal, Notice } from './Vehicles';

/** Asks for `type` on record `target` ({ id, label }). onDone(message) after it is sent. */
export function RequestDialog({ type, target, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [error, setError]   = useState('');
  const [busy, setBusy]     = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await client.post('/requests', { type, target_id: target.id, reason });
      onDone(`Request #${data.id} sent. The Fleet Manager will see it on their dashboard; the outcome shows on yours.`);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not send the request');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={REQUEST_TYPES[type].ask} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-gray-700"><strong>{target.label}</strong></p>
        <div>
          <label htmlFor="request-reason" className="block text-xs font-medium text-gray-600 mb-1">Reason</label>
          <textarea id="request-reason" required maxLength={500} rows={3} value={reason}
            onChange={e => { setReason(e.target.value); setError(''); }}
            placeholder="What happened? The Fleet Manager reads this before deciding."
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
          <button id="btn-send-request" type="submit" disabled={busy}
            className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg">
            {busy ? 'Sending…' : 'Send request'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RequestRow({ r, manager, onDecide }) {
  const [note, setNote] = useState('');
  return (
    <li id={`request-${r.id}`} className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm text-gray-900">
            <span className="text-gray-400">#{r.id}</span>{' '}
            <strong>{REQUEST_TYPES[r.type]?.label}</strong>: {r.target_label ?? `record #${r.target_id}`}
            {r.target_status && <span className="text-xs text-gray-400"> ({r.target_status})</span>}
          </p>
          <p className="text-sm text-gray-600 mt-0.5">“{r.reason}”</p>
          <p className="text-xs text-gray-400 mt-0.5">
            {manager ? `${r.requested_by_name} (${roleLabel(r.requested_by_role)}), ` : 'You asked '}
            {localDateTime(r.created_at)}
          </p>
          {r.status !== 'Pending' && (
            <p className="text-xs text-gray-500 mt-1">
              {r.status} by {r.decided_by_name} · {localDateTime(r.decided_at)}
              {r.decision_note && <> · “{r.decision_note}”</>}
            </p>
          )}
        </div>
        <StatusBadge status={r.status} />
      </div>
      {manager && r.status === 'Pending' && (
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <input id={`request-note-${r.id}`} value={note} maxLength={500} onChange={e => setNote(e.target.value)}
            placeholder="Note for them (optional)"
            className="flex-1 min-w-40 border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <button id={`btn-approve-${r.id}`} onClick={() => onDecide(r, 'approve', note)}
            className="text-xs bg-green-600 text-white px-3 py-1.5 rounded hover:bg-green-700">Approve</button>
          <button id={`btn-reject-${r.id}`} onClick={() => onDecide(r, 'reject', note)}
            className="text-xs bg-white border border-red-300 text-red-600 px-3 py-1.5 rounded hover:bg-red-50">Reject</button>
        </div>
      )}
    </li>
  );
}

/** Dashboard panel: the Fleet Manager's queue, or the requester's own requests and their outcome. */
export function RequestsPanel({ onDecided }) {
  const { user } = useAuth();
  const [rows, setRows]     = useState(null);
  const [notice, setNotice] = useState(null);
  const visible = Boolean(user) && can(user.role, 'GET /api/requests');
  const manager = visible && can(user.role, 'POST /api/requests/:id/approve');

  function load() {
    if (visible) client.get('/requests').then(r => setRows(r.data)).catch(() => setRows([]));
  }
  useEffect(load, [visible]);
  if (!visible) return null;

  async function decide(r, verdict, note) {
    setNotice(null);
    try {
      const { data } = await client.post(`/requests/${r.id}/${verdict}`, note ? { note } : {});
      setNotice({ kind: 'ok', text: data.message || `Request #${r.id} ${verdict === 'approve' ? 'approved' : 'rejected'}.` });
    } catch (err) {
      setNotice({ kind: 'error', text: err.response?.data?.error || 'Something went wrong' });
    }
    load();
    onDecided?.(); // an approval may change the dashboard's numbers (a cancelled trip …)
  }

  const pending = (rows || []).filter(r => r.status === 'Pending');
  const shown = manager ? [...pending, ...(rows || []).filter(r => r.status !== 'Pending').slice(0, 5)] : (rows || []).slice(0, 10);

  return (
    <section id="requests-panel" className="bg-white rounded-xl border border-gray-200 mb-8">
      <header className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
        <h2 className="text-sm font-semibold text-gray-900">
          {manager ? 'Requests waiting for you' : 'Your requests'}
          {manager && pending.length > 0 && (
            <span className="ml-2 inline-flex items-center rounded-full bg-yellow-100 text-yellow-800 px-2 py-0.5 text-xs">{pending.length}</span>
          )}
        </h2>
        {!manager && <span className="text-xs text-gray-400">Ask from the {user.role === 'Driver' ? 'Trips' : 'Drivers'} page</span>}
      </header>
      <div className="px-4 pt-3 empty:hidden"><Notice notice={notice} onClose={() => setNotice(null)} /></div>
      {rows === null ? (
        <p className="px-4 py-4 text-sm text-gray-400">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="px-4 py-4 text-sm text-gray-400">
          {manager ? 'Nothing waiting. Requests from drivers and safety officers show up here.' : 'No requests yet.'}
        </p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {shown.map(r => <RequestRow key={r.id} r={r} manager={manager} onDecide={decide} />)}
        </ul>
      )}
    </section>
  );
}
