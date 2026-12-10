import { ErrorNotice } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';

export function CatalogRemovalDialog({
  title,
  description,
  canArchive,
  pending,
  error,
  onAction,
  onOpenChange,
}: {
  title: string;
  description: string;
  canArchive: boolean;
  pending: boolean;
  error: unknown;
  onAction: (action: 'delete' | 'archive') => void;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description} closeDisabled={pending}>
        <ErrorNotice error={error} />
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          {canArchive && (
            <Button variant="outline" disabled={pending} onClick={() => onAction('archive')}>
              Arquivar
            </Button>
          )}
          <Button variant="destructive" disabled={pending} onClick={() => onAction('delete')}>
            Excluir definitivamente
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
