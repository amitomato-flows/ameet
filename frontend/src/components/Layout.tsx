import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store/app';
import { useAuthStore } from '../store/auth';
import {
  LayoutDashboard,
  Mic,
  ListTodo,
  Search,
  BarChart3,
  Settings,
  Menu,
  LogOut,
  Globe,
} from 'lucide-react';

const navItems = [
  { path: '/', icon: LayoutDashboard, label: 'nav.dashboard' },
  { path: '/meetings', icon: Mic, label: 'nav.meetings' },
  { path: '/action-items', icon: ListTodo, label: 'nav.actionItems' },
  { path: '/search', icon: Search, label: 'nav.search' },
  { path: '/analytics', icon: BarChart3, label: 'nav.analytics' },
  { path: '/settings', icon: Settings, label: 'nav.settings' },
];

export default function Layout() {
  const { t, i18n } = useTranslation();
  const { sidebarOpen, toggleSidebar, language, setLanguage } = useAppStore();
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  const toggleLanguage = () => {
    const newLang = language === 'he' ? 'en' : 'he';
    setLanguage(newLang);
    i18n.changeLanguage(newLang);
  };

  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <aside
        className={`${
          sidebarOpen ? 'w-64' : 'w-16'
        } bg-card border-s border-border flex flex-col transition-all duration-200`}
      >
        {/* Logo */}
        <div className="p-4 border-b border-border flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-bold text-sm">
            Am
          </div>
          {sidebarOpen && (
            <span className="font-semibold text-sm">{t('app.name')}</span>
          )}
        </div>

        {/* Nav */}
        <nav className="flex-1 p-2 space-y-1">
          {navItems.map(({ path, icon: Icon, label }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                }`
              }
            >
              <Icon className="w-5 h-5 shrink-0" />
              {sidebarOpen && <span>{t(label)}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Bottom actions */}
        <div className="p-2 border-t border-border space-y-1">
          <button
            onClick={toggleLanguage}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-muted-foreground hover:bg-accent hover:text-foreground w-full"
          >
            <Globe className="w-5 h-5 shrink-0" />
            {sidebarOpen && <span>{language === 'he' ? 'English' : 'עברית'}</span>}
          </button>
          <button
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive w-full"
          >
            <LogOut className="w-5 h-5 shrink-0" />
            {sidebarOpen && <span>{t('auth.logout')}</span>}
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col">
        {/* Top bar */}
        <header className="h-14 border-b border-border flex items-center px-4 gap-4">
          <button
            onClick={toggleSidebar}
            className="p-2 rounded-lg hover:bg-accent"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex-1">
            <input
              type="search"
              placeholder={t('app.search')}
              dir="auto"
              className="w-full max-w-md px-3 py-1.5 rounded-lg border border-input bg-background text-sm"
            />
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
