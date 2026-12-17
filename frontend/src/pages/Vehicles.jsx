import { useEffect, useState } from 'react';
import client from '../api/client';
import { StatusBadge } from './Dashboard';
import { useCan } from '../context/AuthContext';
import { statusActions, VEHICLE_STATUSES } from '../rules';

// No status here: a new vehicle starts Available; Retire / Reinstate, trips and maintenance change it.
const EMPTY = { registration_number: '', name: '', type: '', region: '', max_load_capacity: '', odometer: '', acquisition_cost: '' };
const FIELDS = Object.keys(EMPTY);

export default function Vehicles() {
  const [vehicles, setVehicles]   = useState([]);
  const [search,   setSearch]     = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [modal,    setModal]      = useState(null); // null | 'add' | 'edit'
  const [form,     setForm]       = useState(EMPTY);
  const [editId,   setEditId]     = useState(null);
  const [error,    setError]      = useState('');
  const [notice,   setNotice]     = useState(null); // { kind: 'ok' | 'warn' | 'error', text }
  const [loading,  setLoading]    = useState(false);
  const canDo      = useCan();
  const canAdd     = canDo('POST /api/vehicles');
  const canEdit    = canDo('PUT /api/vehicles/:id');
  const canDelete  = canDo('DELETE /api/vehicles/:id');
  const canStatus  = canDo('POST /api/vehicles/:id/status');
  const canRestore = canDo('POST /api/vehicles/:id/restore');
  const showActions = canEdit || canDelete || canStatus || canRestore;

  function loadVehicles() {
    const params = {};
    if (filterStatus) params.status = filterStatus;
    if (showArchived) params.archived = 'include';
    client.get('/vehicles', { params }).then(r => setVehicles(r.data)).catch(() => {});
  }
  useEffect(loadVehicles, [filterStatus, showArchived]);

  function openAdd()      { setForm(EMPTY); setEditId(null); setError(''); setModal('add'); }
  function openEdit(v)    {
    setForm(Object.fromEntries(FIELDS.map(k => [k, v[k] ?? ''])));
    setEditId(v.id); setError(''); setModal('edit');
  }
  function closeModal()   { setModal(null); }

  function handleChange(e) {
    setForm(f => ({ ...f, [e.target.name]: e.target.value }));
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (modal === 'add') {
        await client.post('/vehicles', form);
      } else {
        await client.put(`/vehicles/${editId}`, form);
      }
      loadVehicles();
      closeModal();
    } catch (err) {
      setError(err.response?.data?.error || 'Error saving vehicle');
    } finally {
      setLoading(false);
    }
  }

  // Every row action reports back in the notice bar: what happened, or why it was refused.
  async function act(request, okText) {
    setNotice(null);
    try {
      const res = await request();
      setNotice({ kind: 'ok', text: okText(res.data) });
      loadVehicles();
    } catch (err) {
      setNotice({ kind: 'error', text: err.response?.data?.error || 'Something went wrong' });
    }
  }

  function changeStatus(v, action) {
    if (action.send === 'Retired' && !window.confirm(`Retire ${v.name}? It won't be offered for trips until reinstated.`)) return;
    act(() => client.post(`/vehicles/${v.id}/status`, { status: action.send }),
      data => `${v.name} is now ${data.status}.`);
  }

  function handleDelete(v) {
    if (!window.confirm(`Delete ${v.name}? If it has any history it will be archived instead, and can be restored.`)) return;
    act(() => client.delete(`/vehicles/${v.id}`), data => data.message);
  }

  function handleRestore(v) {
    act(() => client.post(`/vehicles/${v.id}/restore`), () => `${v.name} was restored.`);
  }

  const q = search.toLowerCase();
  const filtered = vehicles.filter(v =>
    v.registration_number.toLowerCase().includes(q) ||
    v.name.toLowerCase().includes(q) ||
    v.type.toLowerCase().includes(q)
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-xl font-bold text-gray-900">Vehicle Registry</h1>
        {canAdd && (
          <button id="btn-add-vehicle" onClick={openAdd}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors">
            + Add Vehicle
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input id="search-vehicles" type="text" placeholder="Search vehicles…"
          value={search} onChange={e => setSearch(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 flex-1 min-w-48" />
        <select id="filter-vehicle-status" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
          <option value="">All statuses</option>
          {VEHICLE_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input id="toggle-archived-vehicles" type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['Reg. Number','Name','Type','Region','Capacity (kg)','Odometer','Acq. Cost','Status', ...(showActions ? ['Actions'] : [])].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.length === 0 && (
              <tr><td colSpan={showActions ? 9 : 8} className="px-4 py-8 text-center text-gray-400">No vehicles found</td></tr>
            )}
            {filtered.map(v => (
              <tr key={v.id} className={v.archived_at ? 'bg-gray-50 text-gray-500' : 'hover:bg-gray-50'}>
                <td className="px-4 py-3 font-mono text-xs">{v.registration_number}</td>
                <td className="px-4 py-3 font-medium">{v.name}</td>
                <td className="px-4 py-3">{v.type}</td>
                <td className="px-4 py-3">{v.region || '—'}</td>
                <td className="px-4 py-3 text-right">{Number(v.max_load_capacity).toLocaleString('en-IN')}</td>
                <td className="px-4 py-3 text-right">{Number(v.odometer).toLocaleString('en-IN')}</td>
                <td className="px-4 py-3 text-right">₹{Number(v.acquisition_cost).toLocaleString('en-IN')}</td>
                <td className="px-4 py-3 space-x-1 whitespace-nowrap">
                  <StatusBadge status={v.status} />
                  {v.archived_at && <StatusBadge status="Archived" />}
                </td>
                {showActions && (
                  <td className="px-4 py-3 whitespace-nowrap space-x-3">
                    {v.archived_at ? (
                      canRestore && <ActionButton id={`btn-restore-vehicle-${v.id}`} onClick={() => handleRestore(v)}>Restore</ActionButton>
                    ) : (
                      <>
                        {canEdit && <ActionButton id={`btn-edit-vehicle-${v.id}`} onClick={() => openEdit(v)}>Edit</ActionButton>}
                        {canStatus && statusActions('vehicle', v.status).map(a => (
                          <ActionButton key={a.event} id={`btn-${a.event}-vehicle-${v.id}`} onClick={() => changeStatus(v, a)}
                            tone={a.event === 'retire' ? 'warn' : 'normal'}>{a.label}</ActionButton>
                        ))}
                        {canDelete && <ActionButton id={`btn-delete-vehicle-${v.id}`} onClick={() => handleDelete(v)} tone="danger">Delete</ActionButton>}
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
        <Modal title={modal === 'add' ? 'Add Vehicle' : 'Edit Vehicle'} onClose={closeModal}>
          <form onSubmit={handleSubmit} className="space-y-3">
            {[
              { name: 'registration_number', label: 'Registration Number', required: true },
              { name: 'name',                label: 'Vehicle Name',        required: true },
              { name: 'type',                label: 'Type',                required: true },
              { name: 'region',              label: 'Region' },
              { name: 'max_load_capacity',   label: 'Max Load Capacity (kg)', type: 'number' },
              { name: 'odometer',            label: 'Current Odometer',       type: 'number' },
              { name: 'acquisition_cost',    label: 'Acquisition Cost (₹)',    type: 'number' },
            ].map(({ name, label, type = 'text', required }) => (
              <div key={name}>
                <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
                <input id={`vehicle-${name}`} name={name} type={type} required={required}
                  value={form[name]} onChange={handleChange}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
            ))}
            {modal === 'add' && (
              <p className="text-xs text-gray-500">New vehicles start <strong>Available</strong>. Use Retire / Reinstate in the list to change that later.</p>
            )}
            {error && <p className="text-xs text-red-600 bg-red-50 rounded p-2">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={closeModal}
                className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
              <button id="btn-save-vehicle" type="submit" disabled={loading}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-blue-400">
                {loading ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

const TONES = {
  normal: 'text-blue-600',
  warn:   'text-amber-700',
  danger: 'text-red-500',
};

export function ActionButton({ tone = 'normal', children, ...props }) {
  return <button type="button" {...props} className={`${TONES[tone]} hover:underline text-xs`}>{children}</button>;
}

/** Result of the last row action: green when it worked, amber with a caution, red with the server's reason. */
export function Notice({ notice, onClose }) {
  if (!notice) return null;
  const tone = {
    ok:    'bg-green-50 text-green-800 border-green-200',
    warn:  'bg-amber-50 text-amber-800 border-amber-200',
    error: 'bg-red-50 text-red-700 border-red-200',
  }[notice.kind];
  return (
    <div role={notice.kind === 'error' ? 'alert' : 'status'} id="row-action-notice"
      className={`mb-4 flex items-start justify-between gap-3 rounded-lg border px-4 py-2 text-sm ${tone}`}>
      <span>{notice.text}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="text-lg leading-none opacity-60 hover:opacity-100">×</button>
    </div>
  );
}

export function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button id="btn-modal-close" onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
        </div>
        <div className="px-6 py-4">{children}</div>
      </div>
    </div>
  );
}
