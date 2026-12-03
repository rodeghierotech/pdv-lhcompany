import {
  AlertTriangle,
  Banknote,
  BarChart3,
  ChevronRight,
  Ellipsis,
  HandCoins,
  LogOut,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Users,
  Plug,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Badge } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/useAuth';
import { useCashSession } from '@/hooks/useCashSession';
import { useOffline } from '@/hooks/useOffline';
import { syncNow } from '@/lib/offline/sync';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

const STORE_NAME = import.meta.env.VITE_STORE_NAME ?? 'LH Company';

const sell = { to: '/vender', label: 'Vender', icon: ShoppingCart };
const sales = { to: '/vendas', label: 'Vendas', icon: Receipt };
const register = { to: '/caixa', label: 'Caixa', icon: Banknote };
const products = { to: '/produtos', label: 'Produtos', icon: Package };
const mobileNav = [sales, register, sell, products];
const nav = [
  sell,
  sales,
  register,
  { to: '/clientes', label: 'Clientes', icon: Users },
  { to: '/fiado', label: 'Fiado', icon: HandCoins },
  products,
  { to: '/estoque-baixo', label: 'Estoque baixo', icon: AlertTriangle },
];
const mobileItem =
  'flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

export function Layout() {
  const { pathname } = useLocation();
  const { user, logout, can } = useAuth();
  const { online, pending, conflicts, grantValid } = useOffline();
  const cash = useCashSession();
  const reports = can('report:read') ? [{ to: '/painel', label: 'Painel', icon: BarChart3 }] : [];
  const settings = [
    ...(can('integration:read') ? [{ to: '/integracoes', label: 'Integrações', icon: Plug }] : []),
    ...(can('settings:manage')
      ? [{ to: '/configuracoes', label: 'Configurações', icon: Settings }]
      : []),
  ];
  const navigation = [...reports, ...nav, ...settings];
  const menuGroups = [
    { label: 'Operação', items: nav.filter((item) => !mobileNav.includes(item)) },
    { label: 'Gestão', items: [...reports, ...settings] },
  ];
  const activeSection = navigation.find(
    ({ to }) => pathname === to || pathname.startsWith(`${to}/`),
  );

  // Sair com vendas ainda não confirmadas: sem conexão é bloqueado; com conexão, envia antes.
  async function requestLogout() {
    if (pending > 0) {
      if (!online) {
        toast.error(
          `Há ${pending} venda(s) não sincronizada(s). Reconecte-se para enviá-las antes de sair.`,
        );
        return;
      }
      await syncNow().catch(() => undefined);
    }
    logout();
  }

  return (
    <div className="min-h-screen [--mobile-nav-height:4rem]">
      <header className="sticky top-0 z-40 border-b bg-card shadow-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1 lg:justify-start lg:gap-x-6 lg:gap-y-2 lg:py-3">
          <span className="text-base font-semibold lg:hidden">
            {activeSection?.label ?? (pathname === '/sincronizacao' ? 'Sincronização' : STORE_NAME)}
          </span>
          <span className="hidden text-base font-semibold lg:inline">PDV · {STORE_NAME}</span>
          <nav aria-label="Principal" className="hidden min-w-0 flex-1 flex-wrap gap-1 lg:flex">
            {navigation.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'inline-flex min-h-10 items-center gap-2 rounded-md border border-transparent px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground motion-safe:transition-colors motion-safe:duration-150 pointer-coarse:min-h-11',
                    isActive && 'border-border bg-accent text-foreground',
                  )
                }
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {cash.data && (
              <Link
                to="/caixa"
                aria-label="Situação do caixa"
                className="hidden min-h-10 items-center rounded-md pointer-coarse:min-h-11 lg:inline-flex"
              >
                <Badge variant={cash.data.session ? 'success' : 'warning'}>
                  {cash.data.session
                    ? `Caixa #${cash.data.session.number} aberto`
                    : 'Caixa fechado'}
                </Badge>
              </Link>
            )}
            {(pending > 0 || conflicts > 0) && (
              <Link
                to="/sincronizacao"
                aria-label="Sincronização pendente"
                className="inline-flex min-h-10 items-center rounded-md pointer-coarse:min-h-11"
              >
                <Badge variant={conflicts > 0 ? 'destructive' : 'warning'} className="gap-1">
                  <RefreshCw className="size-3" />
                  {pending > 0 && `${pending} pendente(s)`}
                  {pending > 0 && conflicts > 0 && ' · '}
                  {conflicts > 0 && `${conflicts} conflito(s)`}
                </Badge>
              </Link>
            )}
            {online ? (
              <Badge variant="success" className="hidden lg:inline-flex">
                Online
              </Badge>
            ) : (
              <Badge variant="warning" className="gap-1">
                <WifiOff className="size-3" /> Sem conexão
              </Badge>
            )}
            <span className="hidden text-sm text-muted-foreground lg:inline">
              {user?.name} · {user?.role}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="hidden lg:inline-flex"
              onClick={() => void requestLogout()}
              aria-label="Sair"
            >
              <LogOut /> <span className="hidden sm:inline">Sair</span>
            </Button>
          </div>
        </div>
        {!online && (
          <div role="status" className="bg-warning/15 px-4 py-2 text-center text-sm text-warning">
            Sem conexão.{' '}
            {grantValid
              ? 'Você pode vender à vista (sem cliente); as vendas ficam salvas neste aparelho até a sincronização.'
              : 'Autorização offline ausente ou expirada: vendas bloqueadas até reconectar.'}{' '}
            <Link to="/sincronizacao" className="underline">
              Sincronização
            </Link>
          </div>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-[calc(1.5rem+var(--mobile-nav-height)+env(safe-area-inset-bottom))] lg:pb-6">
        <Outlet />
      </main>
      <nav
        aria-label="Principal no celular"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="mx-auto grid h-[var(--mobile-nav-height)] max-w-lg grid-cols-5 items-center gap-1 px-2">
          {mobileNav.map(({ to, label, icon: Icon }) => {
            const isSell = to === sell.to;
            return (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    mobileItem,
                    isActive && 'bg-accent text-foreground',
                    isSell && 'font-semibold text-foreground',
                  )
                }
              >
                <span
                  className={cn(
                    isSell && 'rounded-lg bg-primary px-3 py-1 text-primary-foreground',
                  )}
                >
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                {label}
              </NavLink>
            );
          })}
          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                className={cn(
                  mobileItem,
                  activeSection &&
                    !mobileNav.includes(activeSection) &&
                    'bg-accent text-foreground',
                )}
              >
                <Ellipsis aria-hidden="true" className="size-5" />
                Mais
              </button>
            </DialogTrigger>
            <DialogContent
              title="Mais"
              className="top-auto bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-h-[85dvh] w-[calc(100%-1rem)] translate-y-0 p-4"
            >
              <div className="grid gap-4">
                {menuGroups
                  .filter(({ items }) => items.length > 0)
                  .map(({ label, items }) => (
                    <section key={label} aria-label={label}>
                      <h3 className="mb-1 px-2 text-xs font-medium text-muted-foreground">
                        {label}
                      </h3>
                      <ul className="divide-y overflow-hidden rounded-xl border">
                        {items.map(({ to, label: itemLabel, icon: Icon }) => (
                          <li key={to}>
                            <DialogClose asChild>
                              <NavLink
                                to={to}
                                className="flex min-h-11 items-center gap-3 px-3 text-sm font-medium hover:bg-accent focus-visible:-outline-offset-2 aria-[current=page]:bg-accent aria-[current=page]:text-foreground"
                              >
                                <Icon
                                  aria-hidden="true"
                                  className="size-4 shrink-0 text-muted-foreground"
                                />
                                <span className="flex-1">{itemLabel}</span>
                                <ChevronRight
                                  aria-hidden="true"
                                  className="size-4 shrink-0 text-muted-foreground"
                                />
                              </NavLink>
                            </DialogClose>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 border-t pt-3">
                <div className="min-w-0">
                  <p className="wrap-break-word text-sm font-medium">{user?.name}</p>
                  <p className="text-xs text-muted-foreground capitalize">{user?.role}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11 shrink-0"
                  onClick={() => void requestLogout()}
                >
                  <LogOut /> Sair
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </nav>
    </div>
  );
}
