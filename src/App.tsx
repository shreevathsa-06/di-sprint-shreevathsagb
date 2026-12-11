import { useCallback, useEffect, useState } from 'react';
import { getIstDateParts } from '../shared/validation';
import type { BusinessValueBreakdown } from '../shared/businessValue';
import type {
  DailySummary,
  DailyTrendPoint,
  MenuItem,
  Order,
  PublicUser,
  ServerClockInfo,
} from '../shared/types';
import {
  fetchBusinessValue,
  fetchCurrentUser,
  fetchDailyTrends,
  fetchMenu,
  fetchOrders,
  fetchServerHealth,
  logout as apiLogout,
} from './lib/api';
import { Header, getAllowedRoutesForUser, type AppRoute } from './components/Header';
import { OrderForm } from './components/OrderForm';
import { KitchenDashboard } from './components/KitchenDashboard';
import { OrderManagement } from './components/OrderManagement';
import { BusinessValuePanel } from './components/BusinessValuePanel';
import { AdminMenuPanel } from './components/AdminMenuPanel';
import { LoginPanel } from './components/LoginPanel';
import { KitchenStaffPortal } from './components/KitchenStaffPortal';
import { OfficeHistoryPanel } from './components/OfficeHistoryPanel';
import { UserManagementPanel } from './components/UserManagementPanel';
import { AuditLogPanel } from './components/AuditLogPanel';

const TOKEN_STORAGE_KEY = 'annapoorna_session_token';

const ROUTE_HASH_MAP: Record<string, AppRoute> = {
  '#/order': 'order',
  '#/login': 'login',
  '#/office/history': 'office-history',
  '#/kitchen/a': 'kitchen-a',
  '#/kitchen/b': 'kitchen-b',
  '#/admin/kitchen': 'admin-kitchen',
  '#/admin/orders': 'admin-orders',
  '#/admin/business-value': 'admin-value',
  '#/admin/menu': 'admin-menu',
  '#/admin/users': 'admin-users',
  '#/admin/audit-logs': 'admin-audit',
};

const ROUTE_TO_HASH: Record<AppRoute, string> = {
  order: '#/order',
  login: '#/login',
  'office-history': '#/office/history',
  'kitchen-a': '#/kitchen/a',
  'kitchen-b': '#/kitchen/b',
  'admin-kitchen': '#/admin/kitchen',
  'admin-orders': '#/admin/orders',
  'admin-value': '#/admin/business-value',
  'admin-menu': '#/admin/menu',
  'admin-users': '#/admin/users',
  'admin-audit': '#/admin/audit-logs',
};

function defaultRouteForUser(user: PublicUser | null): AppRoute {
  if (!user) return 'order';
  if (user.role === 'ADMIN') return 'admin-kitchen';
  if (user.role === 'KITCHEN_A') return 'kitchen-a';
  if (user.role === 'KITCHEN_B') return 'kitchen-b';
  return 'order';
}

function isRouteAuthorized(route: AppRoute, user: PublicUser | null): boolean {
  if (route === 'order' || route === 'login') return true;
  if (!user) return false;
  return getAllowedRoutesForUser(user).some((t) => t.id === route);
}

export default function App() {
  const [token, setToken] = useState<string>(() => window.sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? '');
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!window.sessionStorage.getItem(TOKEN_STORAGE_KEY));

  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => {
    return ROUTE_HASH_MAP[window.location.hash] ?? 'order';
  });

  const [selectedDate, setSelectedDate] = useState<string>(() => getIstDateParts(new Date()).dateString);
  const [clock, setClock] = useState<ServerClockInfo | null>(null);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuLoading, setMenuLoading] = useState<boolean>(true);

  // Admin-only data
  const [orders, setOrders] = useState<Order[]>([]);
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [trends, setTrends] = useState<DailyTrendPoint[]>([]);
  const [businessValue, setBusinessValue] = useState<BusinessValueBreakdown | null>(null);
  const [lastUpdatedIst, setLastUpdatedIst] = useState<string | null>(null);
  const [adminLoading, setAdminLoading] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const navigate = useCallback((nextRoute: AppRoute) => {
    setActiveRoute(nextRoute);
    const nextHash = ROUTE_TO_HASH[nextRoute];
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  // Verify existing session token on mount / refresh
  useEffect(() => {
    if (!token) {
      setUser(null);
      setAuthReady(true);
      return;
    }
    setAuthReady(false);
    void fetchCurrentUser(token)
      .then((verifiedUser) => {
        setUser(verifiedUser);
      })
      .catch(() => {
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        setToken('');
        setUser(null);
      })
      .finally(() => {
        setAuthReady(true);
      });
  }, [token]);

  // Enforce route protection whenever hash, authReady, or user changes
  useEffect(() => {
    if (!authReady) return;
    if (!isRouteAuthorized(activeRoute, user)) {
      navigate(user ? defaultRouteForUser(user) : 'login');
    }
  }, [activeRoute, user, authReady, navigate]);

  // Listen to manual URL hash changes
  useEffect(() => {
    const onHashChange = () => {
      const requested = ROUTE_HASH_MAP[window.location.hash] ?? 'order';
      if (isRouteAuthorized(requested, user)) {
        setActiveRoute(requested);
      } else {
        navigate(user ? defaultRouteForUser(user) : 'login');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user, navigate]);

  const loadPublicData = useCallback(async (dateToLoad: string) => {
    setMenuLoading(true);
    try {
      const [healthRes, menuRes] = await Promise.all([
        fetchServerHealth(),
        fetchMenu(dateToLoad),
      ]);
      setClock(healthRes);
      setMenuItems(menuRes);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load server status.');
    } finally {
      setMenuLoading(false);
    }
  }, []);

  const loadAdminData = useCallback(
    async (dateToLoad: string, showSpinner = true) => {
      if (!token || user?.role !== 'ADMIN') return;
      if (showSpinner) setAdminLoading(true);
      setErrorBanner(null);
      try {
        const [ordersRes, trendsRes, bvRes] = await Promise.all([
          fetchOrders(dateToLoad, token),
          fetchDailyTrends(token),
          fetchBusinessValue(dateToLoad, token),
        ]);
        setOrders(ordersRes.orders);
        setSummary(ordersRes.summary);
        setTrends(trendsRes);
        setBusinessValue(bvRes);
        setLastUpdatedIst(getIstDateParts(new Date()).formattedTime);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to load admin data.');
      } finally {
        if (showSpinner) setAdminLoading(false);
      }
    },
    [token, user?.role]
  );

  useEffect(() => {
    void loadPublicData(selectedDate);
  }, [selectedDate, loadPublicData]);

  useEffect(() => {
    if (user?.role === 'ADMIN' && token) {
      void loadAdminData(selectedDate, true);
    }
  }, [user?.role, token, selectedDate, loadAdminData]);

  // Reliable 10-second polling for Admin dashboards
  useEffect(() => {
    if (user?.role !== 'ADMIN' || !token) return;
    const timer = window.setInterval(() => {
      void loadAdminData(selectedDate, false);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [user?.role, token, selectedDate, loadAdminData]);

  function handleLoginSuccess(newToken: string, loggedInUser: PublicUser) {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(loggedInUser);
    navigate(defaultRouteForUser(loggedInUser));
  }

  async function handleLogout() {
    if (token) {
      await apiLogout(token).catch(() => {});
    }
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken('');
    setUser(null);
    setOrders([]);
    setSummary(null);
    setTrends([]);
    setBusinessValue(null);
    navigate('order');
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Header
        activeRoute={activeRoute}
        onNavigate={navigate}
        selectedDate={selectedDate}
        onDateChange={setSelectedDate}
        clock={clock}
        user={user}
        onLogout={() => void handleLogout()}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {errorBanner && (
          <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            {errorBanner}
          </div>
        )}

        {activeRoute === 'order' && (
          <OrderForm
            selectedDate={selectedDate}
            clock={clock}
            menuItems={menuItems}
            menuLoading={menuLoading}
            defaultOfficeName={user?.role === 'OFFICE' ? user.officeName : null}
            onOrderProcessed={async () => {
              await loadPublicData(selectedDate);
              if (user?.role === 'ADMIN') {
                await loadAdminData(selectedDate, false);
              }
            }}
          />
        )}

        {activeRoute === 'login' && <LoginPanel onLoginSuccess={handleLoginSuccess} />}

        {activeRoute === 'office-history' && user?.role === 'OFFICE' && (
          <OfficeHistoryPanel token={token} />
        )}

        {activeRoute === 'kitchen-a' && (user?.role === 'KITCHEN_A' || user?.role === 'ADMIN') && (
          <KitchenStaffPortal kitchenSlug="a" selectedDate={selectedDate} token={token} />
        )}

        {activeRoute === 'kitchen-b' && (user?.role === 'KITCHEN_B' || user?.role === 'ADMIN') && (
          <KitchenStaffPortal kitchenSlug="b" selectedDate={selectedDate} token={token} />
        )}

        {activeRoute === 'admin-kitchen' && user?.role === 'ADMIN' && (
          <KitchenDashboard
            summary={summary}
            trends={trends}
            lastUpdatedIst={lastUpdatedIst}
            loading={adminLoading}
            onRefresh={() => loadAdminData(selectedDate, true)}
          />
        )}

        {activeRoute === 'admin-orders' && user?.role === 'ADMIN' && (
          <OrderManagement
            orders={orders}
            selectedDate={selectedDate}
            loading={adminLoading}
            token={token}
            onOrderUpdated={() => loadAdminData(selectedDate, true)}
          />
        )}

        {activeRoute === 'admin-value' && user?.role === 'ADMIN' && (
          <BusinessValuePanel value={businessValue} />
        )}

        {activeRoute === 'admin-menu' && user?.role === 'ADMIN' && (
          <AdminMenuPanel
            token={token}
            onMenuUpdated={() => loadPublicData(clock?.serverDateIst ?? selectedDate)}
          />
        )}

        {activeRoute === 'admin-users' && user?.role === 'ADMIN' && (
          <UserManagementPanel token={token} />
        )}

        {activeRoute === 'admin-audit' && user?.role === 'ADMIN' && (
          <AuditLogPanel token={token} />
        )}
      </main>
    </div>
  );
}
