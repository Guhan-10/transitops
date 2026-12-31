// Stage 4.1: the Fleet Manager sets up the team. Invite by email with a role (the link is shown
// once, to send yourself), change roles, deactivate and reactivate. Changes apply at once:
// the server checks the account on every request.
import { useEffect, useState } from 'react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../permissions';
import { localDate, localDateTime } from '../format';
import { StatusBadge } from './Dashboard';
import { ActionButton, Notice } from './Vehicles';

const ROLES = Object.keys(ROLE_LABELS);
const EMPTY = { name: '', email: '', role: 'Driver' };

/** The link the invited person opens. The token sits after #, so it never reaches a server log. */
export const inviteLink = token => `${window.location.origin}${import.meta.env.BASE_URL}accept-invite#${token}`;

function NewInviteLink({ invite, onClose }) {
  const link = inviteLink(invite.token);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
  }
  return (
    <div id="invite-link-box" className="mb-6 rounded-xl border border-green-200 bg-green-50 p-4">
      <p className="text-sm text-green-900">
        Invite for <strong>{invite.name}</strong> ({invite.email}) as <strong>{ROLE_LABELS[invite.role]}</strong> is ready.
        Send them this link yourself (email, WhatsApp). It works once and expires on {localDate(invite.expires_at)}.
      </p>
      <div className="flex flex-wrap gap-2 mt-3">
        <input id="invite-link" readOnly value={link} onFocus={e => e.target.select()}
          className="flex-1 min-w-60 border border-green-300 bg-white rounded-lg px-3 py-2 text-xs font-mono" />
        <button id="btn-copy-invite" onClick={copy} className="px-3 py-2 text-sm bg-green-700 hover:bg-green-800 text-white rounded-lg">
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <button onClick={onClose} className="px-3 py-2 text-sm border border-green-300 rounded-lg hover:bg-green-100">Done</button>
      </div>
      <p className="text-xs text-green-800 mt-2">This is the only time the link is shown. If it is lost, revoke the invite and send a new one.</p>
    </div>
  );
}

export default function Team() {
  const { user: me } = useAuth();
  const [users, setUsers]     = useState([]);
  const [invites, setInvites] = useState([]);
  const [form, setForm]       = useState(EMPTY);
  const [formError, setFormError] = useState('');
  const [created, setCreated] = useState(null);
  const [notice, setNotice]   = useState(null);
  const [busy, setBusy]       = useState(false);

  function load() {
    client.get('/users').then(r => setUsers(r.data)).catch(() => {});
    client.get('/invites').then(r => setInvites(r.data)).catch(() => {});
  }
  useEffect(load, []);

  async function act(request, okText) {
    setNotice(null);
    try {
      const { data } = await request();
      setNotice({ kind: 'ok', text: okText(data) });
    } catch (err) {
      setNotice({ kind: 'error', text: err.response?.data?.error || 'Something went wrong' });
    }
    load();
  }

  async function sendInvite(e) {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const { data } = await client.post('/invites', form);
      setCreated(data);
      setForm(EMPTY);
      load();
    } catch (err) {
      setFormError(err.response?.data?.error || 'Could not create the invite');
    } finally {
      setBusy(false);
    }
  }

  function changeRole(u, role) {
    if (role === u.role) return;
    if (!window.confirm(`Make ${u.name} a ${ROLE_LABELS[role]}? It applies on their next click.`)) return;
    act(() => client.put(`/users/${u.id}`, { role }), d => `${d.name} is now a ${ROLE_LABELS[d.role]}.`);
  }

  function deactivate(u) {
    if (!window.confirm(`Deactivate ${u.name}? They are signed out at once and can't sign in until reactivated. Their history stays.`)) return;
    act(() => client.post(`/users/${u.id}/deactivate`), d => `${d.name} was deactivated.`);
  }

  const pendingInvites = invites.filter(i => i.status === 'Pending');
  const pastInvites = invites.filter(i => i.status !== 'Pending').slice(0, 10);

  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900 mb-1">Team</h1>
      <p className="text-sm text-gray-500 mb-6">Invite people, set what they can do, and switch off access when someone leaves.</p>

      {created && <NewInviteLink invite={created} onClose={() => setCreated(null)} />}
      <Notice notice={notice} onClose={() => setNotice(null)} />

      <form id="invite-form" onSubmit={sendInvite} className="bg-white rounded-xl border border-gray-200 p-4 mb-8">
        <h2 className="text-sm font-semibold text-gray-900 mb-3">Invite someone</h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] items-end">
          <div>
            <label htmlFor="invite-name" className="block text-xs font-medium text-gray-600 mb-1">Name</label>
            <input id="invite-name" required maxLength={120} value={form.name}
              onChange={e => { setForm(f => ({ ...f, name: e.target.value })); setFormError(''); }}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label htmlFor="invite-email" className="block text-xs font-medium text-gray-600 mb-1">Email</label>
            <input id="invite-email" type="email" required value={form.email}
              onChange={e => { setForm(f => ({ ...f, email: e.target.value })); setFormError(''); }}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label htmlFor="invite-role" className="block text-xs font-medium text-gray-600 mb-1">Role</label>
            <select id="invite-role" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
              {ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
          </div>
          <button id="btn-send-invite" type="submit" disabled={busy}
            className="bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg px-4 py-2 text-sm font-medium">
            {busy ? 'Creating…' : 'Create invite link'}
          </button>
        </div>
        {formError && <p id="invite-error" className="mt-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{formError}</p>}
      </form>

      <h2 className="text-sm font-semibold text-gray-900 mb-2">People</h2>
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mb-8">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['Name', 'Email', 'Role', 'Status', 'Joined', 'Actions'].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {users.map(u => {
              const self = u.id === me.id;
              return (
                <tr key={u.id} id={`user-${u.id}`} className={u.active ? 'hover:bg-gray-50' : 'bg-gray-50 text-gray-500'}>
                  <td className="px-4 py-3 font-medium">{u.name}{self && <span className="text-xs text-gray-400"> (you)</span>}</td>
                  <td className="px-4 py-3">{u.email}</td>
                  <td className="px-4 py-3">
                    {self || !u.active ? ROLE_LABELS[u.role] : (
                      <select id={`role-${u.id}`} value={u.role} onChange={e => changeRole(u, e.target.value)}
                        aria-label={`Role for ${u.name}`}
                        className="border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
                        {ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={u.active ? 'Active' : 'Deactivated'} /></td>
                  <td className="px-4 py-3 text-gray-500 whitespace-nowrap">
                    {localDate(u.created_at)}
                    {u.invited_by_name && <span className="block text-xs text-gray-400">invited by {u.invited_by_name}</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {self ? <span className="text-xs text-gray-400">—</span> : u.active
                      ? <ActionButton id={`btn-deactivate-${u.id}`} tone="danger" onClick={() => deactivate(u)}>Deactivate</ActionButton>
                      : <ActionButton id={`btn-activate-${u.id}`} onClick={() => act(() => client.post(`/users/${u.id}/activate`), d => `${d.name} can sign in again.`)}>Reactivate</ActionButton>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2 className="text-sm font-semibold text-gray-900 mb-2">Invites</h2>
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['Email', 'Role', 'Invited by', 'Status', 'Expires', ''].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {invites.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-400">No invites yet.</td></tr>
            )}
            {[...pendingInvites, ...pastInvites].map(i => (
              <tr key={i.id} id={`invite-${i.id}`}>
                <td className="px-4 py-3">{i.name} <span className="text-gray-400">({i.email})</span></td>
                <td className="px-4 py-3">{ROLE_LABELS[i.role]}</td>
                <td className="px-4 py-3">{i.invited_by_name}</td>
                <td className="px-4 py-3"><StatusBadge status={i.status} /></td>
                <td className="px-4 py-3 whitespace-nowrap text-gray-500">{i.status === 'Pending' ? localDateTime(i.expires_at) : '—'}</td>
                <td className="px-4 py-3">
                  {i.status === 'Pending' && (
                    <ActionButton id={`btn-revoke-${i.id}`} tone="danger"
                      onClick={() => act(() => client.post(`/invites/${i.id}/revoke`), () => `The invite for ${i.email} was revoked; its link no longer works.`)}>
                      Revoke
                    </ActionButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
