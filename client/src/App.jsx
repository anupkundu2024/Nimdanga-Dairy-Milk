import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  Link,
} from 'react-router-dom';
import {
  LayoutDashboard,
  UsersRound,
  Milk,
  ClipboardList,
  Warehouse,
  ShoppingBasket,
  Droplets,
  Tags,
  Wallet,
  ReceiptText,
  ChartNoAxesCombined,
  UserRoundCog,
  Settings,
  LogOut,
  UserRound,
  Menu,
  X,
  ChevronRight,
  PanelLeft,
} from 'lucide-react';
import { useAuth } from './auth';
import Login, { Brand } from './Login';
import { errorText } from './api';
const Dashboard = lazy(() => import('./Dashboard'));
const Directory = lazy(() => import('./Directory'));
const Operations = lazy(() => import('./operations/Operations'));
export const menu = [
  [
    'Workspace',
    [
      ['/', 'Dashboard', LayoutDashboard],
      ['/members', 'Members', UsersRound],
      ['/add-milk', 'Add Milk', Milk],
      ['/records', 'Milk Records', ClipboardList],
    ],
  ],
  [
    'Dairy operations',
    [
      ['/stock', 'Milk Stock', Warehouse],
      ['/sales', 'Milk Sales', ShoppingBasket],
      ['/waste', 'Milk Waste', Droplets],
      ['/rates', 'Milk Rate', Tags],
    ],
  ],
  [
    'Finance',
    [
      ['/payments', 'Payments', Wallet],
      ['/finance', 'Income & Expenses', ReceiptText],
      ['/reports', 'Reports', ChartNoAxesCombined],
    ],
  ],
  [
    'Administration',
    [
      ['/staff', 'Staff', UserRoundCog],
      ['/settings', 'Settings', Settings],
    ],
  ],
];
export function navigation(user) {
  if (user.role === 'member')
    return [
      [
        'My account',
        [
          ['/', 'My Dashboard', LayoutDashboard],
          ['/records', 'My Milk', Milk],
          ['/payments', 'My Payments', Wallet],
          ['/profile', 'My Profile', UserRound],
        ],
      ],
    ];
  if (user.role === 'admin') return menu;
  const allowed = [
    '/',
    '/members',
    '/add-milk',
    '/records',
    ...(user.canSell ? ['/sales'] : []),
    ...(user.canWaste ? ['/waste'] : []),
  ];
  return menu
    .map(([name, items]) => [name, items.filter((i) => allowed.includes(i[0]))])
    .filter((g) => g[1].length);
}
class PageError extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="panel">
        <h2>This page could not load</h2>
        <button className="btn secondary" onClick={() => location.reload()}>
          Reload page
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
export default function App() {
  const { user, settings, loading, logout } = useAuth();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    setDrawer(false);
    setError('');
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    function esc(e) {
      if (e.key === 'Escape') setDrawer(false);
    }
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  if (loading)
    return (
      <main className="splash">
        <Brand />
        <p>Opening your dairy…</p>
      </main>
    );
  if (!user) return <Login />;
  const groups = navigation(user),
    allowed = groups.flatMap((g) => g[1]).map((i) => i[0]);
  const title =
    groups.flatMap((g) => g[1]).find((i) => i[0] === location.pathname)?.[1] ||
    'My Profile';
  const role =
    user.role === 'admin'
      ? 'Administrator'
      : user.role === 'member'
        ? 'Member'
        : 'Staff';
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join('');
  const exit = async () => {
    try {
      await logout();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="app-shell">
      <a href="#main" className="skip">
        Skip to content
      </a>
      {drawer && (
        <button
          className="nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside
        className={'sidebar ' + (drawer ? 'open' : '')}
        aria-label="Main navigation"
      >
        <div className="side-brand">
          <Brand name={settings.societyName} logo={settings.logo} />
          <button
            className="mobile-only icon-btn"
            aria-label="Close menu"
            onClick={() => setDrawer(false)}
          >
            <X />
          </button>
        </div>
        <nav>
          {groups.map(([group, items]) => (
            <div className="nav-group" key={group}>
              <div className="nav-heading">{group}</div>
              {items.map(([url, label, Icon]) => (
                <NavLink
                  key={url}
                  to={url}
                  end
                  className={({ isActive }) =>
                    'nav-item ' + (isActive ? 'selected' : '')
                  }
                >
                  <Icon size={18} strokeWidth={1.7} />
                  {label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <button className="signout nav-item" onClick={exit}>
          <LogOut size={18} />
          Log out
        </button>
      </aside>
      <div className="app-body">
        <header className="topbar">
          <div className="crumb">
            <button
              className="mobile-only icon-btn"
              aria-label="Open menu"
              onClick={() => setDrawer(true)}
            >
              <Menu />
            </button>
            <PanelLeft size={17} className="desktop-only" />
            <span className="crumb-root">Workspace</span>
            <ChevronRight size={14} />
            <b>{title}</b>
          </div>
          <div className="top-user">
            <Link to="/profile" className="user-link">
              <span className="avatar">{initials}</span>
              <span className="user-text">
                <b>{user.name}</b>
                <small>{role}</small>
              </span>
            </Link>
          </div>
        </header>
        <main id="main" className="content">
          {error && (
            <div role="alert" className="notice error">
              {error}
            </div>
          )}
          <PageError key={location.pathname}>
            <Suspense fallback={<p role="status">Loading page…</p>}>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/profile" element={<Directory />} />
                {allowed
                  .filter((p) => p !== '/' && p !== '/profile')
                  .map((path) => (
                    <Route
                      key={path}
                      path={path}
                      element={
                        ['/members', '/staff', '/settings'].includes(path) ? (
                          <Directory />
                        ) : (
                          <Operations />
                        )
                      }
                    />
                  ))}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </PageError>
        </main>
        <footer className="credit-footer">
          Created by Anup Kundu using React and MongoDB
        </footer>
      </div>
    </div>
  );
}
