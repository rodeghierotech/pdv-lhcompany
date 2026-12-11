import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { LoadingSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { LoginPage } from '@/pages/LoginPage';

const Layout = lazy(() => import('@/components/Layout').then((m) => ({ default: m.Layout })));
const CashHistoryPage = lazy(() =>
  import('@/pages/CashHistoryPage').then((m) => ({ default: m.CashHistoryPage })),
);
const CashSessionPage = lazy(() =>
  import('@/pages/CashHistoryPage').then((m) => ({ default: m.CashSessionPage })),
);
const CashPage = lazy(() => import('@/pages/CashPage').then((m) => ({ default: m.CashPage })));
const CustomerDetailPage = lazy(() =>
  import('@/pages/CustomerDetailPage').then((m) => ({ default: m.CustomerDetailPage })),
);
const CustomersPage = lazy(() =>
  import('@/pages/CustomersPage').then((m) => ({ default: m.CustomersPage })),
);
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const DebtsPage = lazy(() => import('@/pages/DebtsPage').then((m) => ({ default: m.DebtsPage })));
const LowStockPage = lazy(() =>
  import('@/pages/LowStockPage').then((m) => ({ default: m.LowStockPage })),
);
const LotsPage = lazy(() => import('@/pages/LotsPage').then((m) => ({ default: m.LotsPage })));
const ProductDetailPage = lazy(() =>
  import('@/pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })),
);
const ProductFormPage = lazy(() =>
  import('@/pages/ProductFormPage').then((m) => ({ default: m.ProductFormPage })),
);
const PosPage = lazy(() => import('@/pages/PosPage').then((m) => ({ default: m.PosPage })));
const ProductsPage = lazy(() =>
  import('@/pages/ProductsPage').then((m) => ({ default: m.ProductsPage })),
);
const SaleDetailPage = lazy(() =>
  import('@/pages/SaleDetailPage').then((m) => ({ default: m.SaleDetailPage })),
);
const SalesPage = lazy(() => import('@/pages/SalesPage').then((m) => ({ default: m.SalesPage })));
const IntegrationsPage = lazy(() =>
  import('@/pages/IntegrationsPage').then((m) => ({ default: m.IntegrationsPage })),
);
const SyncPage = lazy(() => import('@/pages/SyncPage').then((m) => ({ default: m.SyncPage })));
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

function LoadingPage() {
  return <LoadingSkeleton layout="cards" className="mx-auto max-w-6xl p-6" />;
}

function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingPage />;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function RequirePermission({
  permission,
}: {
  permission: Parameters<ReturnType<typeof useAuth>['can']>[0];
}) {
  const { can } = useAuth();
  return can(permission) ? <Outlet /> : <Navigate to="/vender" replace />;
}

export function App() {
  return (
    <Suspense fallback={<LoadingPage />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<Layout />}>
            <Route index element={<Navigate to="/vender" replace />} />
            <Route path="/vender" element={<PosPage />} />
            <Route path="/sincronizacao" element={<SyncPage />} />
            <Route path="/vendas" element={<SalesPage />} />
            <Route path="/vendas/:id" element={<SaleDetailPage />} />
            <Route path="/caixa" element={<CashPage />} />
            <Route element={<RequirePermission permission="cash:read" />}>
              <Route path="/caixa/historico" element={<CashHistoryPage />} />
              <Route path="/caixa/sessoes/:id" element={<CashSessionPage />} />
            </Route>
            <Route path="/clientes" element={<CustomersPage />} />
            <Route path="/clientes/:id" element={<CustomerDetailPage />} />
            <Route path="/fiado" element={<DebtsPage />} />
            <Route element={<RequirePermission permission="report:read" />}>
              <Route path="/painel" element={<DashboardPage />} />
            </Route>
            <Route element={<RequirePermission permission="integration:read" />}>
              <Route path="/integracoes" element={<IntegrationsPage />} />
            </Route>
            <Route element={<RequirePermission permission="settings:manage" />}>
              <Route path="/configuracoes" element={<SettingsPage />} />
            </Route>
            <Route path="/produtos" element={<ProductsPage />} />
            <Route element={<RequirePermission permission="product:write" />}>
              <Route path="/produtos/novo" element={<ProductFormPage />} />
            </Route>
            <Route path="/produtos/:id" element={<ProductDetailPage />} />
            <Route path="/estoque-baixo" element={<LowStockPage />} />
            <Route element={<RequirePermission permission="stock:read" />}>
              <Route path="/lotes" element={<LotsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/vender" replace />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
