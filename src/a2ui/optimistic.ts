/** Evaluates the optimistic rules a page declares for its actions. Pure functions, no network. */
import type { ActionSpec, OptimisticRule } from '@shared/page';

type Context = Record<string, unknown>;

function resolve(value: unknown, context: Context): unknown {
  if (Array.isArray(value)) return value.map((item) => resolve(item, context));
  if (value && typeof value === 'object') {
    const key = (value as { $ctx?: unknown }).$ctx;
    if (typeof key === 'string') return context[key];
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, resolve(item, context)]));
  }
  return value;
}

const matches = (item: any, match: Record<string, unknown>) =>
  Object.entries(match).every(([key, value]) => item?.[key] === value);

/** Every rule can be replayed over newer server data without duplicating its effect. */
export function applyRule(current: unknown, rule: OptimisticRule, context: Context): unknown {
  if (rule.op === 'set') return resolve(rule.value, context);
  const list = Array.isArray(current) ? current : [];
  if (rule.op === 'append') {
    const row = resolve(rule.value, context) as { id?: unknown };
    return row.id !== undefined && list.some((item) => item?.id === row.id) ? list : [...list, row];
  }
  const match = resolve(rule.match, context) as Record<string, unknown>;
  if (rule.op === 'remove') return list.filter((item) => !matches(item, match));
  const set = resolve(rule.set, context) as object;
  return list.map((item) => (matches(item, match) ? { ...item, ...set } : item));
}

export function checkContext(spec: ActionSpec, context: Context): string | undefined {
  for (const [key, rule] of Object.entries(spec.validate ?? {})) {
    const value = typeof context[key] === 'string' ? (context[key] as string).trim() : context[key];
    if (rule.required && (value === undefined || value === null || value === '')) return rule.required;
    if (rule.maxLength && typeof value === 'string' && value.length > rule.maxLength) {
      return `不能超过 ${rule.maxLength} 个字符`;
    }
    context[key] = value;
  }
  return undefined;
}
