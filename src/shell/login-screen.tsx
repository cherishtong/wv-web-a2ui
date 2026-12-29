import { useRef, useState, type FormEvent } from 'react';
import { LoaderCircle } from 'lucide-react';
import { BrandMark } from './brand';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';

/** Web login. The 二级密码 of the vault is a separate thing and is asked for later, inside the vault page. */
export function LoginScreen({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const body = (await response.json().catch(() => null)) as
        | { ok: true }
        | { ok: false; error: { message: string } }
        | null;
      if (!response.ok || !body?.ok) {
        setError(body && 'error' in body ? body.error.message : `登录失败（${response.status}）`);
        setPassword('');
        input.current?.focus();
        return;
      }
      onLoggedIn();
    } catch {
      setError('网络异常，请重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-svh flex-col items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-5 rounded-2xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <BrandMark className="size-9 text-foreground" />
          <div>
            <h1 className="text-base font-semibold tracking-tight">无为管家</h1>
            <p className="text-xs text-muted-foreground">登录后才能查看和修改数据</p>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="login-password" className="text-xs font-medium text-muted-foreground">
            登录密码
          </Label>
          <Input
            ref={input}
            id="login-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            aria-label="登录密码"
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={busy || !password}>
          {busy ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
          {busy ? '登录中…' : '登录'}
        </Button>
      </form>
    </div>
  );
}
