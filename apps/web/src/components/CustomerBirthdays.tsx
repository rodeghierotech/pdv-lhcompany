import { useQuery } from '@tanstack/react-query';
import type { CustomerDTO } from '@pdv/shared';
import { Cake, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

type Birthday = Pick<CustomerDTO, 'id' | 'name'>;

const storeDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });

function useBirthdays() {
  return useQuery({
    queryKey: ['customers', 'birthdays', 'today'],
    queryFn: async () => {
      const day = storeDate.format();
      const { items } = await api<{ items: Birthday[] }>('/customers/birthdays/today');
      return { day, items };
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  }).data;
}

function BirthdayLinks({ customers }: { customers: Birthday[] }) {
  return (
    <ul className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
      {customers.map(({ id, name }) => (
        <li key={id} className="max-w-full break-words">
          <Link to={`/clientes/${id}`} className="underline underline-offset-2">
            {name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function CustomerBirthdayCard() {
  const birthdays = useBirthdays();
  if (!birthdays?.items.length) return null;

  return (
    <section
      aria-labelledby="dashboard-birthdays"
      className="mb-4 flex w-fit max-w-full flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border bg-muted/40 px-3 py-1.5 text-sm"
    >
      <h2 id="dashboard-birthdays" className="flex items-center gap-1.5 font-semibold">
        <Cake className="size-3.5" aria-hidden="true" /> Aniversariantes de hoje
      </h2>
      <BirthdayLinks customers={birthdays.items} />
    </section>
  );
}

export function CustomerBirthdayPopup({ userId }: { userId: string }) {
  const storageKey = `pdv.birthday-dismissed.${userId}`;
  const [dismissedDay, setDismissedDay] = useState(() => localStorage.getItem(storageKey));
  const birthdays = useBirthdays();
  useEffect(() => {
    const syncDismissal = (event: StorageEvent) => {
      if (event.storageArea === localStorage && event.key === storageKey) {
        setDismissedDay(event.newValue);
      }
    };
    window.addEventListener('storage', syncDismissal);
    return () => window.removeEventListener('storage', syncDismissal);
  }, [storageKey]);

  if (!birthdays?.items.length || birthdays.day === dismissedDay) return null;

  return (
    <aside
      aria-labelledby="popup-birthdays"
      className="fixed inset-x-4 bottom-[calc(1rem+var(--mobile-nav-height)+env(safe-area-inset-bottom))] z-40 ml-auto max-w-xs rounded-lg border bg-card text-sm text-card-foreground shadow-lg lg:bottom-6 lg:left-auto lg:right-6 lg:w-80"
    >
      <div className="flex items-center justify-between gap-2 py-1 pl-3 pr-1">
        <h2 id="popup-birthdays" className="flex items-center gap-2 font-semibold">
          <Cake className="size-4" aria-hidden="true" /> Aniversariantes de hoje
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Fechar aviso de aniversário"
          onClick={() => {
            setDismissedDay(birthdays.day);
            localStorage.setItem(storageKey, birthdays.day);
          }}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="max-h-28 overflow-auto px-3 pb-3">
        <BirthdayLinks customers={birthdays.items} />
      </div>
    </aside>
  );
}
