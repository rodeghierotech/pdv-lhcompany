import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { ErrorNotice } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';

export function ConfirmAction({
  trigger,
  title,
  description,
  confirmLabel,
  destructive = false,
  onConfirm,
}: {
  trigger: ReactElement;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const confirm = useMutation({ mutationFn: onConfirm, onSuccess: () => setOpen(false) });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (confirm.isPending) return;
        if (next) confirm.reset();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title} description={description} closeDisabled={confirm.isPending}>
        <ErrorNotice error={confirm.error} />
        <div className="flex flex-wrap justify-end gap-2">
          <DialogClose asChild>
            <Button variant="ghost" disabled={confirm.isPending} autoFocus>
              Cancelar
            </Button>
          </DialogClose>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            disabled={confirm.isPending}
            onClick={() => confirm.mutate()}
          >
            {confirm.isPending ? 'Processando…' : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
