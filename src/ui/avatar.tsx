import { useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';

const gradients = [
  'bg-gradient-to-br from-violet-500 to-fuchsia-500',
  'bg-gradient-to-br from-sky-500 to-cyan-400',
  'bg-gradient-to-br from-emerald-500 to-teal-400',
  'bg-gradient-to-br from-amber-500 to-orange-500',
  'bg-gradient-to-br from-rose-500 to-pink-500',
  'bg-gradient-to-br from-indigo-500 to-blue-500',
  'bg-gradient-to-br from-teal-500 to-lime-500',
  'bg-gradient-to-br from-fuchsia-500 to-rose-500',
];

function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return hash;
}

export function avatarInitials(name: string): string {
  const clean = (name || '?').trim();
  if (!clean) return '?';
  const cjk = clean.match(/[\u3400-\u9fff]/g);
  if (cjk && cjk.length > 0) {
    if (clean.length <= 2) return clean;
    return cjk.slice(0, 2).join('');
  }
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

const sizeClasses = {
  sm: 'size-6 text-[9px]',
  default: 'size-8 text-[11px]',
  lg: 'size-10 text-xs',
} as const;

const statusClasses = {
  online: 'bg-emerald-500',
  away: 'bg-amber-500',
  busy: 'bg-rose-500',
} as const;

export function Avatar({
  name,
  src,
  size = 'default',
  status,
  className,
  style,
}: {
  name: string;
  src?: string;
  size?: keyof typeof sizeClasses;
  status?: keyof typeof statusClasses;
  className?: string;
  style?: CSSProperties;
}) {
  const [failed, setFailed] = useState(false);
  const gradient = gradients[hashName(name) % gradients.length];
  const showImage = Boolean(src) && !failed;
  return (
    <span
      data-slot="avatar"
      title={name}
      style={style}
      className={cn('relative inline-flex shrink-0 select-none', className)}
    >
      <span
        className={cn(
          'flex items-center justify-center overflow-hidden rounded-full font-semibold tracking-tight text-white shadow-xs ring-1 ring-black/5',
          gradient,
          sizeClasses[size],
        )}
      >
        {showImage ? (
          <img
            src={src}
            alt={name}
            loading="lazy"
            onError={() => setFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <span aria-hidden="true">{avatarInitials(name)}</span>
        )}
      </span>
      {status ? (
        <span
          className={cn(
            'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-background',
            statusClasses[status],
          )}
        />
      ) : null}
      <span className="sr-only">{name}</span>
    </span>
  );
}
