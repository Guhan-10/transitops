import { useEffect, useState } from 'react';
import client, { API_URL } from '../api/client';
import { StatusBadge } from './Dashboard';
import { rupees, km, fixed2, percent } from '../format';

// Every number here comes straight from GET /api/reports/summary — the same
// function the CSV export uses — so the screen and the CSV always agree.
export default function Reports() {
  const [data,    setData]    = useState({ vehicles: [], totals: null });
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');

  useEffect(() => {
    client.get('/reports/summary')
      .then(r => { setData(r.data); setLoading(false); })
      .catch(() => { setError('Failed to load report data'); setLoading(false); });
  }, []);

  function handleCsvDownload() {
    const token = localStorage.getItem('transitops_token');
    fetch(`${API_URL}/api/reports/csv`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => { if (!r.ok) throw new Error(); return r.blob(); })
      .then(blob => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'transitops_report.csv';
        link.click();
        URL.revokeObjectURL(link.href);
      })
      .catch(() => alert('CSV export failed'));
  }

  const { vehicles, totals } = data;
  const onTrip  = vehicles.filter(v => v.status === 'On Trip').length;
  const utilPct = vehicles.length > 0 ? Math.round((onTrip / vehicles.length) * 100) : 0;
  const noRoi   = vehicles.filter(v => v.roi_pct == null).length;

  const cards = totals ? [
    { label: 'Vehicles',          value: totals.vehicles,           tone: 'blue'  },
    { label: 'Fleet Utilization', value: `${utilPct}%`,             tone: 'blue'  },
    { label: 'Revenue',           value: rupees(totals.revenue),    tone: 'green' },
    { label: 'Total Cost',        value: rupees(totals.total_cost), tone: 'gray'  },
    { label: 'Profit',            value: rupees(totals.profit),     tone: totals.profit >= 0 ? 'green' : 'red' },
  ] : [];
  const TONES = {
    blue:  'bg-blue-50 border-blue-200 text-blue-800',
    green: 'bg-green-50 border-green-200 text-green-800',
    gray:  'bg-gray-50 border-gray-200 text-gray-800',
    red:   'bg-red-50 border-red-200 text-red-700',
  };

  const HEADERS = ['Vehicle', 'Status', 'Trips', 'Revenue', 'Fuel', 'Maintenance', 'Other',
    'Total Cost', 'Profit', 'Driven (km)', 'km/L', 'ROI'];
  const num = 'px-4 py-3 text-right whitespace-nowrap';

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-xl font-bold text-gray-900">Reports &amp; Analytics</h1>
        <button id="btn-csv-export" onClick={handleCsvDownload}
          className="bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2 rounded-lg">
          ↓ Export CSV
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
        {cards.map(c => (
          <div key={c.label} className={`border rounded-xl p-4 ${TONES[c.tone]}`}>
            <p className="text-xs uppercase font-semibold tracking-wide opacity-80">{c.label}</p>
            <p className="text-xl font-bold mt-1">{c.value}</p>
          </div>
        ))}
      </div>

      {loading && <p className="text-gray-400">Loading…</p>}
      {error   && <p className="text-red-600">{error}</p>}

      {!loading && !error && (
        <>
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  {HEADERS.map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {vehicles.length === 0 && (
                  <tr><td colSpan={HEADERS.length} className="px-4 py-8 text-center text-gray-400">No data</td></tr>
                )}
                {vehicles.map(v => (
                  <tr key={v.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-medium">{v.name}</div>
                      <div className="text-xs text-gray-400">{v.registration_number}</div>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={v.status} /></td>
                    <td className={num}>{v.completed_trips}</td>
                    <td className={num}>{rupees(v.revenue)}</td>
                    <td className={num}>{rupees(v.fuel_cost)}</td>
                    <td className={num}>{rupees(v.maintenance_cost)}</td>
                    <td className={num}>{rupees(v.other_expenses)}</td>
                    <td className={`${num} font-semibold`}>{rupees(v.total_cost)}</td>
                    <td className={`${num} font-semibold ${v.profit >= 0 ? 'text-green-700' : 'text-red-600'}`}>{rupees(v.profit)}</td>
                    <td className={num}>{km(v.distance_driven)}</td>
                    <td className={num} title={v.fuel_efficiency == null ? 'No completed trip with a distance and fuel reading yet' : undefined}>
                      {fixed2(v.fuel_efficiency)}
                    </td>
                    <td className={`${num} font-semibold ${v.roi_pct == null ? 'text-gray-400' : v.roi_pct >= 0 ? 'text-green-700' : 'text-red-600'}`}
                      title={v.roi_pct == null ? 'No acquisition cost recorded for this vehicle' : undefined}>
                      {percent(v.roi_pct)}
                    </td>
                  </tr>
                ))}
              </tbody>
              {totals && vehicles.length > 0 && (
                <tfoot className="bg-gray-50 border-t border-gray-200 font-semibold">
                  <tr>
                    <td className="px-4 py-3" colSpan={2}>Fleet total</td>
                    <td className={num}>{totals.completed_trips}</td>
                    <td className={num}>{rupees(totals.revenue)}</td>
                    <td className={num}>{rupees(totals.fuel_cost)}</td>
                    <td className={num}>{rupees(totals.maintenance_cost)}</td>
                    <td className={num}>{rupees(totals.other_expenses)}</td>
                    <td className={num}>{rupees(totals.total_cost)}</td>
                    <td className={`${num} ${totals.profit >= 0 ? 'text-green-700' : 'text-red-600'}`}>{rupees(totals.profit)}</td>
                    <td className={num}>{km(totals.distance_driven)}</td>
                    <td className={num}>{fixed2(totals.fuel_efficiency)}</td>
                    <td className={num}></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <ul className="mt-3 text-xs text-gray-500 space-y-1">
            <li>Revenue counts completed trips only. Total cost = fuel + maintenance + other expenses. ROI = profit ÷ acquisition cost.</li>
            <li>km/L uses the distance actually driven (end minus start odometer) and the fuel used on those trips.</li>
            {totals?.trips_without_distance > 0 && (
              <li id="note-no-distance">
                {totals.trips_without_distance} completed trip{totals.trips_without_distance === 1 ? '' : 's'} from before v2 had no
                start odometer, so {totals.trips_without_distance === 1 ? 'it is' : 'they are'} left out of distance and km/L.
              </li>
            )}
            {noRoi > 0 && <li>ROI shows “—” where no acquisition cost is recorded.</li>}
          </ul>
        </>
      )}
    </div>
  );
}
