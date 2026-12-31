import { BrowserRouter, Routes, Route, Navigate, NavLink, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login       from './pages/Login';
import Dashboard   from './pages/Dashboard';
import Vehicles    from './pages/Vehicles';
import Drivers     from './pages/Drivers';
import Trips       from './pages/Trips';
import Maintenance from './pages/Maintenance';
import FuelExpenses from './pages/FuelExpenses';
import Reports     from './pages/Reports';
import Team        from './pages/Team';
import Audit       from './pages/Audit';
import AcceptInvite from './pages/AcceptInvite';
import { PAGES, canSee, roleLabel, visiblePages } from './permissions';

// ── Private route wrapper ────────────────────────────────────────────────────
function PrivateRoute({ children }) {
  const { user } = useAuth();
  return user ? children : <Navigate to="/login" replace />;
}

// ── Pages (which roles see each one is decided in permissions.js) ────────────
const PAGE_COMPONENTS = {
  '/dashboard':   Dashboard,
  '/vehicles':    Vehicles,
  '/drivers':     Drivers,
  '/trips':       Trips,
  '/maintenance': Maintenance,
  '/fuel':        FuelExpenses,
  '/reports':     Reports,
  '/team':        Team,
  '/audit':       Audit,
};

// A page the role can't use redirects to the dashboard, even if the URL is typed in.
function RolePage({ page }) {
  const { user } = useAuth();
  const Page = PAGE_COMPONENTS[page.to];
  return canSee(user.role, page) ? <Page /> : <Navigate to="/dashboard" replace />;
}

function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <aside className="w-56 min-h-screen bg-gray-900 text-white flex flex-col shrink-0">
      <div className="px-4 py-5 border-b border-gray-700">
        <h1 className="text-lg font-bold tracking-tight">TransitOps</h1>
        <p className="text-xs text-gray-400 mt-0.5 truncate">{user?.name}</p>
        <span className="inline-block mt-1 text-xs bg-blue-700 px-2 py-0.5 rounded-full">
          {roleLabel(user?.role)}
        </span>
      </div>
      <nav className="flex-1 py-4">
        {visiblePages(user.role).map(({ to, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `block px-4 py-2 text-sm rounded-md mx-2 mb-1 transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white font-medium'
                  : 'text-gray-300 hover:bg-gray-700 hover:text-white'
              }`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="px-4 py-4 border-t border-gray-700">
        <button
          id="btn-logout"
          onClick={handleLogout}
          className="w-full text-sm text-gray-400 hover:text-white hover:bg-gray-700 rounded-md px-3 py-2 text-left transition-colors"
        >
          Sign Out
        </button>
      </div>
    </aside>
  );
}

// ── Live demo banner (step 6.7): only for one-click demo sessions ────────────
function DemoBanner() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user?.demo) return null;

  function switchRole() {
    logout();
    navigate('/login');
  }

  return (
    <div id="demo-banner" className="bg-amber-50 border-b border-amber-200 px-6 py-2 text-sm text-amber-900 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>
        Live demo: you are the <strong>{roleLabel(user.role)}</strong>. Made-up data, reloaded every night.
      </span>
      <button id="btn-demo-switch" onClick={switchRole} className="underline hover:text-amber-700">
        Try another role
      </button>
    </div>
  );
}

// ── App shell with sidebar ────────────────────────────────────────────────────
function AppShell({ children }) {
  return (
    <div className="flex min-h-screen bg-gray-50">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <DemoBanner />
        <main className="flex-1 overflow-auto p-6">{children}</main>
      </div>
    </div>
  );
}

// ── Root ─────────────────────────────────────────────────────────────────────
export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/accept-invite" element={<AcceptInvite />} />
          <Route
            path="/*"
            element={
              <PrivateRoute>
                <AppShell>
                  <Routes>
                    {PAGES.map(page => (
                      <Route key={page.to} path={page.to} element={<RolePage page={page} />} />
                    ))}
                    <Route path="*"            element={<Navigate to="/dashboard" replace />} />
                  </Routes>
                </AppShell>
              </PrivateRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
