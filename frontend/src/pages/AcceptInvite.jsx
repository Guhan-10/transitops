// Stage 4.1: the page an invite link opens. The token is in the URL after # (never sent to a
// server in the request line), so it is read here and posted to the API.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import { roleLabel } from '../permissions';
import { localDateTime } from '../format';

export default function AcceptInvite() {
  const token = decodeURIComponent(window.location.hash.slice(1));
  const [invite, setInvite]   = useState(null);
  const [problem, setProblem] = useState(token ? '' : 'This page needs the full invite link. Open the link you were sent.');
  const [form, setForm]       = useState({ name: '', password: '', confirm: '' });
  const [error, setError]     = useState('');
  const [busy, setBusy]       = useState(false);
  const { signIn }            = useAuth();
  const navigate              = useNavigate();

  useEffect(() => {
    if (!token) return;
    client.post('/auth/invite-info', { token })
      .then(({ data }) => { setInvite(data); setForm(f => ({ ...f, name: data.name })); })
      .catch(err => setProblem(err.response?.data?.error || 'Could not check this invite. Try again in a minute.'));
  }, [token]);

  function change(e) { setForm(f => ({ ...f, [e.target.name]: e.target.value })); setError(''); }

  async function submit(e) {
    e.preventDefault();
    if (form.password !== form.confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const { data } = await client.post('/auth/accept-invite', { token, name: form.name, password: form.password });
      signIn(data);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4 py-8">
      <div className="bg-white rounded-2xl shadow-lg w-full max-w-md p-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-1">TransitOps</h1>
        <p className="text-sm text-gray-500 mb-6">Join your fleet's team</p>

        {problem && (
          <div id="invite-problem">
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{problem}</p>
            <Link to="/login" className="inline-block mt-4 text-sm text-blue-600 hover:underline">Go to sign in</Link>
          </div>
        )}

        {!problem && !invite && <p className="text-sm text-gray-400">Checking your invite…</p>}

        {invite && (
          <form id="accept-form" onSubmit={submit} className="space-y-4">
            <p className="text-sm text-gray-700">
              <strong>{invite.invited_by_name}</strong> invited <strong>{invite.email}</strong> to join as{' '}
              <strong>{roleLabel(invite.role)}</strong>. Choose a password to finish.
              <span className="block text-xs text-gray-400 mt-1">The link expires {localDateTime(invite.expires_at)}.</span>
            </p>
            <div>
              <label htmlFor="accept-name" className="block text-sm font-medium text-gray-700 mb-1">Your name</label>
              <input id="accept-name" name="name" required maxLength={120} value={form.name} onChange={change} className={input} />
            </div>
            <div>
              <label htmlFor="accept-password" className="block text-sm font-medium text-gray-700 mb-1">Password</label>
              <input id="accept-password" name="password" type="password" required minLength={8} autoComplete="new-password"
                value={form.password} onChange={change} className={input} />
              <p className="text-xs text-gray-400 mt-1">At least 8 characters.</p>
            </div>
            <div>
              <label htmlFor="accept-confirm" className="block text-sm font-medium text-gray-700 mb-1">Password again</label>
              <input id="accept-confirm" name="confirm" type="password" required autoComplete="new-password"
                value={form.confirm} onChange={change} className={input} />
            </div>
            {error && <p id="accept-error" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
            <button id="btn-accept-invite" type="submit" disabled={busy}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg px-4 py-2.5 text-sm font-medium">
              {busy ? 'Setting up…' : 'Join and sign in'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
