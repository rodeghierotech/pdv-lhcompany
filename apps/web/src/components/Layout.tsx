import {
  AlertTriangle,
  Banknote,
  BarChart3,
  ChevronRight,
  Ellipsis,
  HandCoins,
  LogOut,
  Moon,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Sun,
  Users,
  Plug,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { CustomerBirthdayPopup } from '@/components/CustomerBirthdays';
import { Badge } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { LoadingSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { useCashSession } from '@/hooks/useCashSession';
import { useOffline } from '@/hooks/useOffline';
import { syncNow } from '@/lib/offline/sync';
import { saveTheme } from '@/lib/theme';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

const STORE_NAME = import.meta.env.VITE_STORE_NAME ?? 'LH Company';

const sell = { to: '/vender', label: 'Vender', icon: ShoppingCart };
const sales = { to: '/vendas', label: 'Vendas', icon: Receipt };
const register = { to: '/caixa', label: 'Caixa', icon: Banknote };
const products = { to: '/produtos', label: 'Produtos', icon: Package };
const mobileNav = [sales, register, sell, products];
const inventoryAndCustomers = [
  products,
  { to: '/lotes', label: 'Lotes', icon: Package },
  { to: '/clientes', label: 'Clientes', icon: Users },
  { to: '/fiado', label: 'Fiado', icon: HandCoins },
  { to: '/estoque-baixo', label: 'Estoque baixo', icon: AlertTriangle },
];
const nav = [sales, register, ...inventoryAndCustomers];
const mobileItem =
  'flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

function DeveloperCredit({ sidebar = false }: { sidebar?: boolean }) {
  return (
    <a
      href="https://www.instagram.com/rodeghierotech/"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Desenvolvido por Rodeghiero Tech. Abrir Instagram em nova aba"
      className={cn(
        'inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg px-3 py-1.5 text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        !sidebar && 'border bg-card',
      )}
    >
      <img
        src="/rodeghiero-tech.png"
        alt=""
        width={32}
        height={30}
        className="h-auto w-8 shrink-0 drop-shadow-[0_0_1px_#525252]"
      />
      <span className="grid gap-0.5">
        <span className="text-[11px] leading-none text-muted-foreground">Desenvolvido por</span>
        <span className="text-xs leading-tight font-medium">Rodeghiero Tech</span>
      </span>
    </a>
  );
}

export function Layout() {
  const [darkMode, setDarkMode] = useState(() => document.documentElement.dataset.theme === 'dark');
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
  const management = [...reports, ...settings];
  const navigation = [sell, ...nav, ...management];
  const menuGroups = [
    { label: 'Operação', items: nav.filter((item) => !mobileNav.includes(item)) },
    { label: 'Gestão', items: management },
  ];
  const desktopGroups = [
    { label: 'Operação', items: [sell, sales, register] },
    { label: 'Gestão', items: [...reports, ...inventoryAndCustomers] },
    { label: 'Configuração', items: settings },
  ];
  const activeSection = navigation.find(
    ({ to }) => pathname === to || pathname.startsWith(`${to}/`),
  );
  const ThemeIcon = darkMode ? Sun : Moon;
  const themeToggle = (
    <Button
      variant="ghost"
      size="sm"
      className="min-h-11 w-full justify-start text-muted-foreground"
      onClick={() => {
        saveTheme(darkMode ? 'light' : 'dark');
        setDarkMode(!darkMode);
      }}
    >
      <ThemeIcon aria-hidden="true" /> {darkMode ? 'Modo claro' : 'Modo escuro'}
    </Button>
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
    <div className="min-h-screen [--desktop-nav-width:14rem] [--mobile-nav-height:4rem] lg:pl-[var(--desktop-nav-width)]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[var(--desktop-nav-width)] flex-col border-r bg-card text-card-foreground lg:flex">
        <div className="flex min-h-16 shrink-0 items-center gap-2.5 border-b px-4">
          <img
            src="/lh-monograma.png"
            alt=""
            className="size-9 shrink-0 rounded-lg border"
            width={36}
            height={36}
          />
          <span className="font-serif text-base leading-tight font-semibold text-primary">
            {STORE_NAME}
          </span>
        </div>
        <nav aria-label="Principal" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {desktopGroups
            .filter(({ items }) => items.length > 0)
            .map(({ label, items }) => (
              <section key={label} aria-label={label}>
                <h3 className="mb-2 px-2 text-[11px] font-medium tracking-widest text-muted-foreground uppercase">
                  {label}
                </h3>
                <ul className="grid gap-0.5">
                  {items.map(({ to, label: itemLabel, icon: Icon }) => (
                    <li key={to}>
                      <NavLink
                        to={to}
                        className="group flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground pointer-coarse:min-h-11"
                      >
                        <Icon aria-hidden="true" className="size-4 shrink-0" />
                        <span className="flex-1">{itemLabel}</span>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 opacity-0 group-hover:opacity-100 group-aria-[current=page]:opacity-100"
                        />
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        </nav>
        <div className="shrink-0 space-y-2 border-t p-3">
          <DeveloperCredit sidebar />
          <div className="flex items-center gap-2.5 px-2">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-full border bg-secondary text-xs font-medium text-secondary-foreground"
            >
              {user?.name.trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="wrap-break-word text-sm font-medium">{user?.name}</p>
              <p className="text-xs text-muted-foreground capitalize">{user?.role}</p>
            </div>
          </div>
          {themeToggle}
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-muted-foreground"
            onClick={() => void requestLogout()}
          >
            <LogOut /> Sair
          </Button>
        </div>
      </aside>
      <header className="sticky top-0 z-40 border-b bg-card shadow-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1 lg:min-h-16 lg:gap-x-6 lg:gap-y-2 lg:py-2">
          <span className="flex items-center gap-2 text-base font-semibold">
            <img
              src="/lh-monograma.png"
              alt=""
              className="size-7 shrink-0 rounded-md border lg:hidden"
              width={28}
              height={28}
            />
            {activeSection?.label ?? (pathname === '/sincronizacao' ? 'Sincronização' : STORE_NAME)}
          </span>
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
        <Suspense fallback={<LoadingSkeleton layout="cards" />}>
          <Outlet />
        </Suspense>
      </main>
      {user && can('customer:read') && <CustomerBirthdayPopup key={user.id} userId={user.id} />}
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
              <div className="mt-3">
                {themeToggle}
                <DeveloperCredit />
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </nav>
    </div>
  );
}
