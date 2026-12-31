import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import client from '../api/client';
import { localDateTime } from '../format';

// Live demo (step 6.7): when the server runs with DEMO_MODE=true, GET /api/demo lists the
// roles, and each gets a one-click sign-in button. Otherwise only the normal form shows.
function useDemo() {
  const [demo, setDemo] = useState({ status: 'loading' });
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => active && setSlow(true), 3000);
    client.get('/demo')
      .then(({ data }) => active && setDemo(data.enabled ? { status: 'on', ...data } : { status: 'off' }))
      .catch(() => active && setDemo({ status: 'off' }))
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); };
  }, []);

  return { demo, slow: slow && demo.status === 'loading' };
}

function DemoPanel({ demo, busyRole, onPick }) {
  return (
    <section id="demo-panel" className="mb-6">
      <h2 className="text-sm font-semibold text-gray-900">Try the live demo</h2>
      <p className="text-xs text-gray-500 mt-0.5 mb-3">
        Pick a role to sign in with one click. Each role sees only what its job needs.
      </p>
      <div className="grid gap-2">
        {demo.roles.map(({ role, label, summary }) => (
          <button
            key={role}
            id={`btn-demo-${role}`}
            type="button"
            disabled={Boolean(busyRole)}
            onClick={() => onPick(role)}
            className="text-left border border-gray-200 hover:border-blue-500 hover:bg-blue-50 disabled:opacity-60 rounded-lg px-3 py-2 transition-colors"
          >
            <span className="block text-sm font-medium text-gray-900">
              {busyRole === role ? 'Signing in…' : label}
            </span>
            <span className="block text-xs text-gray-500">{summary}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-400 mt-3">
        Made-up fleet data. Change anything you like: it is all reloaded every night
        {demo.loadedAt ? ` (last loaded ${localDateTime(demo.loadedAt)})` : ''}.
      </p>
      <div className="flex items-center gap-3 mt-5">
        <div className="h-px bg-gray-200 flex-1" />
        <span className="text-xs text-gray-400">or sign in with an account</span>
        <div className="h-px bg-gray-200 flex-1" />
      </div>
    </section>
  );
}

export default function Login() {
  const [form, setForm]       = useState({ email: '', password: '' });
  // Why the app signed you out (deactivated, token expired …), shown once.
  const [error, setError]     = useState(() => sessionStorage.getItem('transitops_signed_out') || '');
  useEffect(() => sessionStorage.removeItem('transitops_signed_out'), []);
  const [loading, setLoading] = useState(false);
  const [busyRole, setBusyRole] = useState(null);
  const { login, demoLogin }  = useAuth();
  const { demo, slow }        = useDemo();
  const navigate              = useNavigate();

  function handleChange(e) {
    setForm(f => ({ ...f, [e.target.name]: e.target.value }));
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(form.email, form.password);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemo(role) {
    setBusyRole(role);
    setError('');
    try {
      await demoLogin(role);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.error || 'Could not reach the server. Try again in a minute.');
    } finally {
      setBusyRole(null);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4 py-8">
      <div className="bg-white rounded-2xl shadow-lg w-full max-w-md p-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-1">TransitOps</h1>
        <p className="text-sm text-gray-500 mb-6">Smart Transport Operations Platform</p>

        {demo.status === 'on' && <DemoPanel demo={demo} busyRole={busyRole} onPick={handleDemo} />}
        {slow && (
          <p id="server-waking" className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 mb-4">
            Connecting to the server. A free-hosted server can take up to a minute to wake up…
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <input
              id="input-email"
              name="email"
              type="email"
              required
              value={form.email}
              onChange={handleChange}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="you@company.com"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
            <input
              id="input-password"
              name="password"
              type="password"
              required
              value={form.password}
              onChange={handleChange}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <p id="auth-error" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            id="btn-submit-auth"
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg px-4 py-2.5 text-sm font-medium transition-colors"
          >
            {loading ? 'Please wait…' : 'Sign In'}
          </button>
        </form>

        <p className="text-xs text-gray-500 mt-6 text-center">
          No account? Ask your fleet manager to invite you.
        </p>
      </div>
    </div>
  );
}
