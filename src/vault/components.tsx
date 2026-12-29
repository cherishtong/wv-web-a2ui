/**
 * Browser-side vault components. They are compiled into the app shell, not
 * described by the page, because plaintext must never enter the A2UI data
 * model: the debugger, the chat and the server would all see it there.
 * The page still decides where they sit and what the surrounding text says.
 */
import * as React from 'react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff, Lock, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { Label } from '@/ui/label';
import { vault, useVault, type DraftField, type SecretField } from './store';

const MASK = '••••••••';
const FIELD_LABEL: Record<SecretField, string> = { account: '账号', password: '密码', note: '备注' };

/** Same shape the catalog's own layouts receive: component ids, or { id, basePath } inside list templates. */
function children(tokens: unknown, buildChild: (id: string, basePath?: string) => React.ReactNode): React.ReactNode {
  const list = Array.isArray(tokens) ? tokens : tokens == null ? [] : [tokens];
  return list.map((token, index) => {
    const ref = typeof token === 'string' ? { id: token, basePath: undefined } : (token as { id?: string; basePath?: string });
    return <React.Fragment key={`${ref?.id ?? 'child'}:${ref?.basePath ?? index}`}>{ref?.id ? buildChild(ref.id, ref.basePath) : null}</React.Fragment>;
  });
}

function nodeAttrs(context: any) {
  const id = context?.componentModel?.id;
  return typeof id === 'string' && id ? { 'data-a2ui-id': id } : {};
}

/** Reads a prop's bound value straight from the data model; the binder does not resolve `unknown`. */
function bound(props: any, context: any, key: string) {
  const raw = props[key];
  try {
    return context?.dataContext?.resolveDynamicValue ? context.dataContext.resolveDynamicValue(raw) : raw;
  } catch {
    return raw;
  }
}

export function SecretTextImpl({ props, context }: any) {
  const snap = useVault();
  const rowId = String(bound(props, context, 'rowId') ?? '');
  const field = props.field as SecretField;
  const name = props.name ?? FIELD_LABEL[field] ?? '内容';
  // Not from props: the value is read here, by id, so it stays out of the data model.
  const value = rowId && field ? vault.secret(rowId, field) : '';
  const revealed = Boolean(snap.reveal[`${rowId}:${field}`]);
  const masked = Boolean(props.masked) && !revealed;
  return (
    <span
      {...nodeAttrs(context)}
      data-slot="a2ui-secret"
      data-field={field}
      data-masked={masked ? 'true' : 'false'}
      className={cn('inline-flex max-w-full items-center gap-1 text-xs', props.className)}
    >
      {value ? (
        <span className={cn('font-mono break-all', masked && 'tracking-wider text-muted-foreground')}>
          {masked ? MASK : value}
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
      {props.eye && value ? (
        <button
          type="button"
          aria-label={`${revealed ? '隐藏' : '显示'}${name}`}
          title={revealed ? `隐藏${name}` : `显示${name}`}
          aria-pressed={revealed}
          onClick={() => vault.toggleReveal(`${rowId}:${field}`)}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {revealed ? <EyeOff aria-hidden="true" className="size-3.5" /> : <Eye aria-hidden="true" className="size-3.5" />}
        </button>
      ) : null}
    </span>
  );
}

/** Title, category and address: stored as-is, hidden on screen with one switch. */
export function MetaTextImpl({ props, context }: any) {
  const value = String(bound(props, context, 'value') ?? '');
  const { showMeta } = useVault();
  if (!value) return null;
  return (
    <span {...nodeAttrs(context)} data-slot="a2ui-meta" className={cn('min-w-0 break-all', props.className)}>
      {showMeta ? value : <span title="已遮挡，点右上角「显示」恢复">••••••</span>}
    </span>
  );
}

export function SecretFormImpl({ props, context }: any) {
  const snap = useVault();
  const base = useId();
  const [show, setShow] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void vault.start();
  }, []);
  useEffect(() => {
    if (!snap.formOpen) return setShow(false);
    first.current?.focus();
  }, [snap.formOpen, snap.editingId]);
  if (!snap.formOpen) return null;

  const field = (name: DraftField, label: string, props2: React.ComponentProps<'input'> = {}) => {
    const id = `${base}-${name}`;
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
          {label}
        </Label>
        <Input
          id={id}
          value={snap.draft[name]}
          aria-label={label}
          disabled={snap.busy}
          onChange={(event) => vault.setDraft(name, event.target.value)}
          {...props2}
        />
      </div>
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void vault.save();
  };

  return (
    <form
      {...nodeAttrs(context)}
      data-slot="vault-form"
      onSubmit={submit}
      className={cn('flex flex-col gap-3 rounded-xl border bg-card p-4', props.className)}
    >
      <p className="text-sm font-medium">{snap.editingId ? '编辑记录' : '新增记录'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {field('title', '标题', { ref: first, placeholder: '例如：GitHub', maxLength: 200 })}
        {field('category', '分类', { placeholder: '例如：开发', list: `${base}-categories`, maxLength: 300 })}
        <datalist id={`${base}-categories`}>
          {snap.categories.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
        {field('url', '网址', { placeholder: 'https://…', inputMode: 'url', maxLength: 500 })}
        {field('account', '账号')}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-password`} className="text-xs font-medium text-muted-foreground">
            密码
          </Label>
          <div className="flex gap-1.5">
            <Input
              id={`${base}-password`}
              aria-label="密码"
              className="flex-1 font-mono"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              spellCheck={false}
              value={snap.draft.password}
              disabled={snap.busy}
              onChange={(event) => vault.setDraft('password', event.target.value)}
            />
            <Button type="button" variant="outline" size="sm" aria-label={show ? '隐藏密码' : '显示密码'} onClick={() => setShow(!show)}>
              {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </Button>
            <Button type="button" variant="outline" size="sm" aria-label="生成密码" onClick={() => vault.generate()}>
              <RotateCcw aria-hidden="true" />
              生成
            </Button>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-note`} className="text-xs font-medium text-muted-foreground">
          备注
        </Label>
        <textarea
          id={`${base}-note`}
          aria-label="备注"
          rows={2}
          maxLength={5000}
          disabled={snap.busy}
          value={snap.draft.note}
          onChange={(event) => vault.setDraft('note', event.target.value)}
          className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60"
        />
      </div>
      {snap.error ? (
        <p role="alert" className="text-xs text-destructive">
          {snap.error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={snap.busy} onClick={() => vault.closeForm()}>
          取消
        </Button>
        <Button type="submit" disabled={snap.busy}>
          {snap.busy ? '保存中…' : '保存'}
        </Button>
      </div>
    </form>
  );
}

function SetupForm() {
  const snap = useVault();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void vault.setup(password, confirm);
  };
  return (
    <form
      onSubmit={submit}
      data-slot="vault-setup"
      className="flex max-w-md flex-col gap-3 rounded-xl border bg-card p-5"
    >
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold">设置二级密码</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          第一次使用，请设置二级密码。它不会发送给服务器，忘记了无法找回。
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="vault-setup-password" className="text-xs text-muted-foreground">
          二级密码（至少 6 位）
        </Label>
        <Input
          id="vault-setup-password"
          type="password"
          autoComplete="new-password"
          aria-label="二级密码"
          value={password}
          disabled={snap.busy}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="vault-setup-confirm" className="text-xs text-muted-foreground">
          再输一次
        </Label>
        <Input
          id="vault-setup-confirm"
          type="password"
          autoComplete="new-password"
          aria-label="再输一次"
          value={confirm}
          disabled={snap.busy}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </div>
      {snap.error ? (
        <p role="alert" className="text-xs text-destructive">
          {snap.error}
        </p>
      ) : null}
      <Button type="submit" disabled={snap.busy}>
        {snap.busy ? '正在设置…' : '设置并进入'}
      </Button>
    </form>
  );
}

function UnlockForm() {
  const snap = useVault();
  const [password, setPassword] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (snap.phase === 'locked') input.current?.focus();
  }, [snap.phase]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void vault.unlock(password).then(() => {
      if (vault.getSnapshot().phase === 'unlocked') setPassword('');
    });
  };
  return (
    <form
      onSubmit={submit}
      data-slot="vault-unlock"
      className="flex max-w-md flex-col gap-3 rounded-xl border bg-card p-5"
    >
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <Lock aria-hidden="true" className="size-3.5" />
          已锁定
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">输入二级密码解锁。</p>
      </div>
      <div className="flex gap-2">
        <Input
          ref={input}
          type="password"
          autoComplete="current-password"
          aria-label="输入二级密码"
          placeholder="二级密码"
          className="flex-1"
          value={password}
          disabled={snap.busy}
          onChange={(event) => setPassword(event.target.value)}
        />
        <Button type="submit" disabled={snap.busy}>
          {snap.busy ? '解锁中…' : '解锁'}
        </Button>
      </div>
      {snap.error ? (
        <p role="alert" className="text-xs text-destructive">
          {snap.error}
        </p>
      ) : null}
    </form>
  );
}

function Empty() {
  return null;
}

export function VaultImpl({ props, context, buildChild }: any) {
  const snap = useVault();
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    void vault.start();
  }, []);
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(timer);
  }, [confirming]);
  const kind: string = props.kind;
  const rowId = String(bound(props, context, 'rowId') ?? '');

  switch (kind) {
    case 'setup':
      return snap.phase === 'setup' ? <SetupForm /> : null;
    case 'unlock':
      return snap.phase === 'locked' ? <UnlockForm /> : null;
    case 'unlocked':
      if (snap.phase !== 'unlocked') return null;
      return (
        <div {...nodeAttrs(context)} className={cn('flex flex-col gap-3', props.className)}>
          {children(props.children, buildChild)}
        </div>
      );
    case 'status':
      return (
        <div {...nodeAttrs(context)} data-slot="vault-status" className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-muted-foreground">
          {snap.notice ? (
            <span role="status" className="text-foreground">
              {snap.notice}
            </span>
          ) : snap.phase === 'unlocked' ? (
            <span>
              已解锁 · 共 {snap.total} 条{snap.entries.length !== snap.total ? `，显示 ${snap.entries.length} 条` : ''}
            </span>
          ) : snap.phase === 'locked' ? (
            <span>已锁定</span>
          ) : (
            <span>还没有设置二级密码</span>
          )}
        </div>
      );
    case 'meta':
      if (snap.phase !== 'unlocked') return null;
      return (
        <Button
          {...nodeAttrs(context)}
          type="button"
          variant="outline"
          size="sm"
          aria-label={snap.showMeta ? '遮挡标题和网址' : '显示标题和网址'}
          title={snap.showMeta ? '遮挡标题和网址' : '显示标题和网址'}
          aria-pressed={!snap.showMeta}
          onClick={() => vault.toggleMeta()}
        >
          {snap.showMeta ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
          {snap.showMeta ? '遮挡' : '显示'}
        </Button>
      );
    case 'search':
      return (
        <div {...nodeAttrs(context)} data-slot="vault-search" className="relative min-w-0 flex-1 basis-56">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="搜索密码库"
            placeholder="搜索标题、网址、账号…"
            className="pl-8"
            value={snap.query}
            onChange={(event) => vault.setQuery(event.target.value)}
          />
        </div>
      );
    case 'new':
      return (
        <Button {...nodeAttrs(context)} type="button" size="sm" aria-label="新增记录" onClick={() => vault.openCreate()}>
          <Plus aria-hidden="true" />
          新增
        </Button>
      );
    case 'lock':
      return (
        <Button {...nodeAttrs(context)} type="button" variant="outline" size="sm" aria-label="立即锁定" title="立即锁定" onClick={() => vault.lock()}>
          <Lock aria-hidden="true" />
          锁定
        </Button>
      );
    case 'categories': {
      if (snap.phase !== 'unlocked' || snap.categories.length === 0 || !snap.showMeta) return null;
      const chip = (value: string, label: string) => (
        <button
          key={value || 'all'}
          type="button"
          aria-pressed={snap.category === value}
          onClick={() => vault.setCategory(value)}
          className={cn(
            'inline-flex h-7 items-center rounded-full border px-2.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
            snap.category === value ? 'border-primary/40 bg-primary/10 text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          {label}
        </button>
      );
      return (
        <div {...nodeAttrs(context)} data-slot="vault-categories" role="group" aria-label="按分类筛选" className="flex flex-wrap gap-1.5">
          {chip('', '全部')}
          {snap.categories.map((item) => chip(item, item))}
        </div>
      );
    }
    case 'copy': {
      const field = props.field as SecretField;
      const copied = snap.copied?.id === rowId && snap.copied?.field === field;
      const label = `复制${FIELD_LABEL[field]}`;
      return (
        <Button
          {...nodeAttrs(context)}
          type="button"
          variant="ghost"
          size="xs"
          aria-label={copied ? `${FIELD_LABEL[field]}已复制` : label}
          title={copied ? '已复制' : label}
          data-copied={copied ? 'true' : 'false'}
          className="text-muted-foreground"
          onClick={() => vault.copy(rowId, field)}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? '已复制' : FIELD_LABEL[field]}
        </Button>
      );
    }
    case 'edit':
      return (
        <Button {...nodeAttrs(context)} type="button" variant="ghost" size="icon-sm" aria-label="编辑" title="编辑" className="text-muted-foreground" onClick={() => vault.openEdit(rowId)}>
          <Pencil aria-hidden="true" />
        </Button>
      );
    case 'remove':
      return (
        <Button
          {...nodeAttrs(context)}
          type="button"
          variant="ghost"
          size={confirming ? 'xs' : 'icon-sm'}
          aria-label={confirming ? '确认删除' : '删除'}
          title={confirming ? '确认删除' : '删除'}
          className={cn(confirming ? 'text-destructive' : 'text-muted-foreground hover:text-destructive')}
          onClick={() => {
            if (!confirming) return setConfirming(true);
            setConfirming(false);
            void vault.remove(rowId);
          }}
        >
          <Trash2 aria-hidden="true" />
          {confirming ? '确认删除' : null}
        </Button>
      );
    default:
      return <Empty />;
  }
}
