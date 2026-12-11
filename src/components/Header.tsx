import { Clock, UtensilsCrossed, Calendar, LogIn, LogOut, UserCheck } from 'lucide-react';
import type { PublicUser, ServerClockInfo } from '../../shared/types';

export type AppRoute =
  | 'order'
  | 'login'
  | 'office-history'
  | 'kitchen-a'
  | 'kitchen-b'
  | 'admin-kitchen'
  | 'admin-orders'
  | 'admin-value'
  | 'admin-menu'
  | 'admin-users'
  | 'admin-audit';

interface HeaderProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  selectedDate: string;
  onDateChange: (date: string) => void;
  clock: ServerClockInfo | null;
  user: PublicUser | null;
  onLogout: () => void;
}

export function getAllowedRoutesForUser(user: PublicUser | null): { id: AppRoute; label: string }[] {
  if (!user) {
    return [
      { id: 'order', label: 'Office Ordering' },
      { id: 'login', label: 'Staff / Office Login' },
    ];
  }

  if (user.role === 'OFFICE') {
    return [
      { id: 'order', label: 'Office Ordering' },
      { id: 'office-history', label: 'My Office Orders' },
    ];
  }

  if (user.role === 'KITCHEN_A') {
    return [{ id: 'kitchen-a', label: 'Kitchen A Prep' }];
  }

  if (user.role === 'KITCHEN_B') {
    return [{ id: 'kitchen-b', label: 'Kitchen B Prep' }];
  }

  // ADMIN
  return [
    { id: 'order', label: 'Office Ordering' },
    { id: 'admin-kitchen', label: 'Kitchen Dashboard' },
    { id: 'admin-orders', label: 'Order Management' },
    { id: 'admin-value', label: 'Business Value' },
    { id: 'admin-menu', label: 'Menu Management' },
    { id: 'admin-users', label: 'User Management' },
    { id: 'admin-audit', label: 'Audit Logs' },
  ];
}

export function Header({
  activeRoute,
  onNavigate,
  selectedDate,
  onDateChange,
  clock,
  user,
  onLogout,
}: HeaderProps) {
  const tabs = getAllowedRoutesForUser(user);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 py-3.5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
              <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                Annapoorna Tiffin Centre
              </h1>
              <p className="text-xs text-slate-500">
                Mysuru • Daily Lunch Orders &amp; Dual-Kitchen Management
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {user && user.role !== 'OFFICE' && (
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
                <Calendar className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span className="sr-only">Order date</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                />
              </label>
            )}

            {clock && (
              <div
                className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  clock.isOrderingOpen
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
                title="Authoritative server time in Asia/Kolkata"
              >
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Server IST: <strong>{clock.serverTimeIst}</strong>
                </span>
                <span className="hidden sm:inline">•</span>
                <span className="hidden sm:inline">
                  {clock.isOrderingOpen
                    ? `Open (before ${clock.cutoffTimeIst})`
                    : `Closed (cutoff ${clock.cutoffTimeIst})`}
                </span>
              </div>
            )}

            {user ? (
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                  <UserCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  {user.username} ({user.role})
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Logout
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Staff Login
              </button>
            )}
          </div>
        </div>

        <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Primary navigation">
          {tabs.map((tab) => {
            const active = activeRoute === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id)}
                className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'border-amber-600 text-amber-700'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
