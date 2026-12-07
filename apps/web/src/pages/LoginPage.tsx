import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/display';
import { Field, Input } from '@/components/ui/form';
import { ErrorNotice } from '@/components/shared';
import { useAuth } from '@/hooks/useAuth';

const STORE_NAME = import.meta.env.VITE_STORE_NAME ?? 'LH Company';

export function LoginPage() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    <main className="grid min-h-svh place-items-center bg-[radial-gradient(ellipse_at_top,var(--accent),transparent_65%)] px-4 py-8 sm:px-6">
      <Card className="w-full max-w-sm rounded-2xl">
        <CardHeader className="gap-0 p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-3 border-b pb-5">
            <img
              src="/lh-monograma.png"
              alt=""
              className="size-11 rounded-lg border"
              width={44}
              height={44}
            />
            <span className="min-w-0 wrap-break-word text-sm font-semibold">{STORE_NAME}</span>
          </div>
          <h1 className="text-2xl leading-tight font-semibold tracking-tight">Entrar no PDV</h1>
        </CardHeader>
        <CardContent className="px-6 pb-6 sm:px-8 sm:pb-8">
          <form onSubmit={onSubmit} className="space-y-5">
            <Field label="E-mail" htmlFor="email">
              <Input
                id="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                className="h-11"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Senha" htmlFor="password">
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="h-11 pr-12"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-controls="password"
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:-outline-offset-4"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
            </Field>
            <ErrorNotice error={error} />
            <Button type="submit" className="min-h-11 w-full" disabled={busy}>
              {busy ? 'Entrando…' : 'Entrar'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
