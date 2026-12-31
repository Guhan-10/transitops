import { useEffect, useState } from 'react';
import client from '../api/client';
import { StatusBadge } from './Dashboard';
import { ActionButton, Modal, Notice } from './Vehicles';
import { useAuth, useCan } from '../context/AuthContext';
import { canRequest } from '../permissions';
import { RequestDialog } from './Requests';
import { statusActions } from '../rules';
import { daysUntil } from '../format';

// No status here: a new driver starts Available; the status buttons in the list change it.
const EMPTY = { name: '', license_number: '', license_category: '', license_expiry: '', contact_number: '', safety_score: 100 };
const FIELDS = Object.keys(EMPTY);

// Red once expired (a licence is still valid on its expiry day), amber within 30 days.
function expiryClass(day) {
  if (!day) return '';
  const diff = daysUntil(day);
  if (diff < 0)  return 'bg-red-50 text-red-700 font-semibold';
  if (diff < 30) return 'bg-yellow-50 text-yellow-700 font-semibold';
  return '';
}

const CONFIRM = {
  suspend:  d => `Suspend ${d.name}? They can't be put on trips until reinstated.`,
  off_duty: null,
  on_duty:  null,
  reinstate: null,
};

export default function Drivers() {
  const [drivers,  setDrivers]  = useState([]);
  const canDo      = useCan();
  const canAdd     = canDo('POST /api/drivers');
  const canEdit    = canDo('PUT /api/drivers/:id');
  const canDelete  = canDo('DELETE /api/drivers/:id');
  const canStatus  = canDo('POST /api/drivers/:id/status');
  const canRestore = canDo('POST /api/drivers/:id/restore');
  const { user }   = useAuth();
  const canAskArchive = canRequest(user.role, 'archive_driver'); // Safety Officer (Stage 4.3)
  const [asking, setAsking] = useState(null);
  const showActions = canEdit || canDelete || canStatus || canRestore || canAskArchive;
  const [search,   setSearch]   = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [modal,    setModal]    = useState(null);
  const [form,     setForm]     = useState(EMPTY);
  const [editId,   setEditId]   = useState(null);
  const [error,    setError]    = useState('');
  const [notice,   setNotice]   = useState(null);
  const [loading,  setLoading]  = useState(false);

  function load() {
    client.get('/drivers', { params: showArchived ? { archived: 'include' } : {} })
      .then(r => setDrivers(r.data)).catch(() => {});
  }
  useEffect(load, [showArchived]);

  function openAdd()   { setForm(EMPTY); setEditId(null); setError(''); setModal('add'); }
  function openEdit(d) {
    setForm({ ...Object.fromEntries(FIELDS.map(k => [k, d[k] ?? ''])), license_expiry: d.license_expiry ?? '' });
    setEditId(d.id); setError(''); setModal('edit');
  }
  function closeModal(){ setModal(null); }
  function handleChange(e) { setForm(f => ({ ...f, [e.target.name]: e.target.value })); setError(''); }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      modal === 'add'
        ? await client.post('/drivers', form)
        : await client.put(`/drivers/${editId}`, form);
      load();
      closeModal();
    } catch (err) {
      setError(err.response?.data?.error || 'Error saving driver');
    } finally {
      setLoading(false);
    }
  }

  async function act(request, okText) {
    setNotice(null);
    try {
      const res = await request();
      setNotice({ kind: 'ok', text: okText(res.data) });
      load();
    } catch (err) {
      setNotice({ kind: 'error', text: err.response?.data?.error || 'Something went wrong' });
    }
  }

  function changeStatus(d, action) {
    const ask = CONFIRM[action.event]?.(d);
    if (ask && !window.confirm(ask)) return;
    act(() => client.post(`/drivers/${d.id}/status`, { status: action.send }), data => `${d.name} is now ${data.status}.`);
  }

  function handleDelete(d) {
    if (!window.confirm(`Delete ${d.name}? If they have any trips they will be archived instead, and can be restored.`)) return;
    act(() => client.delete(`/drivers/${d.id}`), data => data.message);
  }

  function handleRestore(d) {
    act(() => client.post(`/drivers/${d.id}/restore`), () => `${d.name} was restored.`);
  }

  const q = search.toLowerCase();
  const filtered = drivers.filter(d => d.name.toLowerCase().includes(q) || d.license_number.toLowerCase().includes(q));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-xl font-bold text-gray-900">Driver Management</h1>
        {canAdd && (
          <button id="btn-add-driver" onClick={openAdd}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg">
            + Add Driver
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input id="search-drivers" type="text" placeholder="Search by name or license…"
          value={search} onChange={e => setSearch(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm w-full max-w-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input id="toggle-archived-drivers" type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['Name','License No.','Category','Expiry','Contact','Safety Score','Status', ...(showActions ? ['Actions'] : [])].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.length === 0 && (
              <tr><td colSpan={showActions ? 8 : 7} className="px-4 py-8 text-center text-gray-400">No drivers found</td></tr>
            )}
            {filtered.map(d => (
              <tr key={d.id} className={d.archived_at ? 'bg-gray-50 text-gray-500' : 'hover:bg-gray-50'}>
                <td className="px-4 py-3 font-medium">{d.name}</td>
                <td className="px-4 py-3 font-mono text-xs">{d.license_number}</td>
                <td className="px-4 py-3">{d.license_category}</td>
                <td className={`px-4 py-3 text-xs rounded ${expiryClass(d.license_expiry)}`}>
                  {d.license_expiry || '—'}
                </td>
                <td className="px-4 py-3">{d.contact_number || '—'}</td>
                <td className="px-4 py-3 text-right">{d.safety_score}</td>
                <td className="px-4 py-3 space-x-1 whitespace-nowrap">
                  <StatusBadge status={d.status} />
                  {d.archived_at && <StatusBadge status="Archived" />}
                </td>
                {showActions && (
                  <td className="px-4 py-3 whitespace-nowrap space-x-3">
                    {d.archived_at ? (
                      canRestore && <ActionButton id={`btn-restore-driver-${d.id}`} onClick={() => handleRestore(d)}>Restore</ActionButton>
                    ) : (
                      <>
                        {canEdit && <ActionButton id={`btn-edit-driver-${d.id}`} onClick={() => openEdit(d)}>Edit</ActionButton>}
                        {canStatus && statusActions('driver', d.status).map(a => (
                          <ActionButton key={a.event} id={`btn-${a.event}-driver-${d.id}`} onClick={() => changeStatus(d, a)}
                            tone={a.event === 'suspend' ? 'warn' : 'normal'}>{a.label}</ActionButton>
                        ))}
                        {canDelete && <ActionButton id={`btn-delete-driver-${d.id}`} onClick={() => handleDelete(d)} tone="danger">Delete</ActionButton>}
                        {canAskArchive && <ActionButton id={`btn-request-archive-${d.id}`} onClick={() => setAsking(d)} tone="warn">Request archive</ActionButton>}
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal && (
        <Modal title={modal === 'add' ? 'Add Driver' : 'Edit Driver'} onClose={closeModal}>
          <form onSubmit={handleSubmit} className="space-y-3">
            {[
              { name: 'name',             label: 'Full Name',         required: true },
              { name: 'license_number',   label: 'License Number',    required: true },
              { name: 'license_category', label: 'License Category',  required: true },
              { name: 'license_expiry',   label: 'License Expiry',    type: 'date', required: true },
              { name: 'contact_number',   label: 'Contact Number' },
              { name: 'safety_score',     label: 'Safety Score',      type: 'number' },
            ].map(({ name, label, type = 'text', required }) => (
              <div key={name}>
                <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
                <input id={`driver-${name}`} name={name} type={type} required={required}
                  value={form[name]} onChange={handleChange}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
            ))}
            {modal === 'add' && (
              <p className="text-xs text-gray-500">New drivers start <strong>Available</strong>. Use the buttons in the list to mark them Off Duty or suspend them.</p>
            )}
            {error && <p className="text-xs text-red-600 bg-red-50 rounded p-2">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={closeModal}
                className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
              <button id="btn-save-driver" type="submit" disabled={loading}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-blue-400">
                {loading ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {asking && (
        <RequestDialog type="archive_driver" target={{ id: asking.id, label: `${asking.name} (${asking.license_number})` }}
          onClose={() => setAsking(null)}
          onDone={text => { setAsking(null); setNotice({ kind: 'ok', text }); }} />
      )}
    </div>
  );
}
