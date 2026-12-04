import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/display';
import { Field, Input } from '@/components/ui/form';
import { ErrorNotice } from '@/components/shared';
import { useAuth } from '@/hooks/useAuth';

const STORE_NAME = import.meta.env.VITE_STORE_NAME ?? 'LH Company';

export function LoginPage() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/vender" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
      <div className="hidden flex-col items-center justify-center gap-6 bg-primary p-10 text-primary-foreground lg:flex">
        <img
          src="/lh-monograma.png"
          alt=""
          className="size-32 rounded-3xl"
          width={128}
          height={128}
        />
        <p className="text-2xl font-semibold tracking-[0.12em] uppercase">{STORE_NAME}</p>
      </div>
      <div className="flex items-center justify-center px-4 py-8">
        <Card className="w-full max-w-md">
          <CardHeader>
            <div className="mb-3 flex items-center gap-3 lg:hidden">
              <img
                src="/lh-monograma.png"
                alt=""
                className="size-11 rounded-lg border"
                width={44}
                height={44}
              />
              <span className="text-sm font-semibold">{STORE_NAME}</span>
            </div>
            <CardTitle className="text-xl">Entrar no PDV</CardTitle>
            <p className="text-sm text-muted-foreground">Entre com sua conta para continuar.</p>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} className="space-y-4">
              <Field label="E-mail" htmlFor="email">
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field label="Senha" htmlFor="password">
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <ErrorNotice error={error} />
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Entrando…' : 'Entrar'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
