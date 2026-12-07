import { cn } from '@/lib/utils';

export function LoadingSkeleton({
  layout = 'list',
  label = 'Carregando conteúdo',
  className,
}: {
  layout?: 'list' | 'cards' | 'field';
  label?: string;
  className?: string;
}) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      <div
        aria-hidden="true"
        className={cn('motion-safe:animate-pulse', {
          'grid gap-3 sm:grid-cols-2 xl:grid-cols-4': layout === 'cards',
          'space-y-4 rounded-lg border p-4': layout === 'list',
        })}
      >
        {layout === 'cards' && (
          <>
            <div className="h-24 rounded-lg border bg-muted" />
            <div className="h-24 rounded-lg border bg-muted" />
            <div className="h-24 rounded-lg border bg-muted" />
            <div className="h-24 rounded-lg border bg-muted" />
          </>
        )}
        {layout === 'list' && (
          <>
            <div className="h-4 w-2/5 rounded bg-muted" />
            <div className="h-4 w-3/4 rounded bg-muted" />
            <div className="h-4 w-3/5 rounded bg-muted" />
          </>
        )}
        {layout === 'field' && <div className="h-10 w-full rounded-md bg-muted" />}
      </div>
    </div>
  );
}

export function TableSkeleton({ columns }: { columns: number }) {
  return (
    <>
      {[0, 1, 2].map((row) => (
        <tr key={row} aria-hidden={row > 0} className="border-t">
          {Array.from({ length: columns }, (_, column) => (
            <td key={column} className="px-3 py-3 sm:px-4">
              {row === 0 && column === 0 && (
                <span role="status" className="sr-only">
                  Carregando resultados
                </span>
              )}
              <span
                aria-hidden="true"
                className={cn(
                  'block h-4 rounded bg-muted motion-safe:animate-pulse',
                  column === 0 ? 'w-3/4' : 'w-1/2',
                )}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
