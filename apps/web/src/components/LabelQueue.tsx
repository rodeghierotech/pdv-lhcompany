import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { printLabels } from '@/lib/printLabels';
import type { LabelJob, LabelLayout } from '@/lib/printLabels';

const maxQueuedCopies = 500;
const listeners = new Set<() => void>();
let queuedJobs: LabelJob[] = [];

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function updateQueue(jobs: LabelJob[]) {
  queuedJobs = jobs;
  listeners.forEach((listener) => listener());
}

const getQueue = () => queuedJobs;
const countCopies = (jobs: LabelJob[]) => jobs.reduce((sum, job) => sum + job.copies, 0);

export function LabelQueue({
  jobs,
  layout,
  valid,
}: {
  jobs: LabelJob[];
  layout: LabelLayout;
  valid: boolean;
}) {
  const queue = useSyncExternalStore(subscribe, getQueue);
  const total = countCopies(queue);

  function enqueue() {
    if (countCopies(queuedJobs) + countCopies(jobs) > maxQueuedCopies) {
      toast.error('A fila aceita até 500 etiquetas.');
      return;
    }
    updateQueue([...queuedJobs, ...jobs]);
  }

  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Fila de impressão · {total} {total === 1 ? 'etiqueta' : 'etiquetas'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={!valid} onClick={enqueue}>
          Adicionar à fila
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={total === 0}
          onClick={() =>
            printLabels(queue, layout, () => toast.error('Não foi possível abrir a impressão'))
          }
        >
          Imprimir fila
        </Button>
        {total > 0 && (
          <Button type="button" variant="ghost" onClick={() => updateQueue([])}>
            Limpar fila
          </Button>
        )}
      </div>
    </div>
  );
}
