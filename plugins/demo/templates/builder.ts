/**
 * Tiny authoring helpers for the A2UI v1.0 surface template.
 *
 * Every call registers one flat component node (`{ id, component, ...props }`)
 * into a shared builder; layout helpers just wire `children` arrays. Sections
 * under `server/templates/sections/*` each populate a slice of the page and
 * return their root node id.
 */
export type WireComponent = {
  id: string;
  component: string;
  [key: string]: unknown;
};

export type Props = Record<string, unknown>;
export type WireAction = {
  event: { name: string; context: Record<string, unknown> };
};

/** Dynamic property binding: `{ "@path": "/some/path" }`. */
export const path = (p: string) => ({ '@path': p });

export const addTodoAction: WireAction = {
  event: {
    name: 'add_todo',
    context: { title: path('/newTodo') },
  },
};

export const setTodoDoneAction: WireAction = {
  event: {
    name: 'set_todo_done',
    // Checkbox writes the new value to its `checked` binding first, so `done`
    // already resolves to the target state when the action fires.
    context: { id: path('id'), done: path('done') },
  },
};

export const deleteTodoAction: WireAction = {
  event: {
    name: 'delete_todo',
    context: { id: path('id') },
  },
};

export class TemplateBuilder {
  private readonly nodes: WireComponent[] = [];
  private readonly ids = new Set<string>();

  push(component: string, id: string, props: Props = {}): string {
    if (this.ids.has(id)) throw new Error(`Duplicate template component id "${id}"`);
    this.ids.add(id);
    this.nodes.push({ id, component, ...props });
    return id;
  }

  all(): WireComponent[] {
    return this.nodes;
  }

  // ---- layout ----

  col(id: string, children: unknown[], props: Props = {}): string {
    return this.push('Column', id, { gap: 4, children, ...props });
  }

  row(id: string, children: unknown[], props: Props = {}): string {
    return this.push('Row', id, { gap: 2, align: 'center', children, ...props });
  }

  grid(id: string, children: unknown[], props: Props = {}): string {
    return this.push('Grid', id, { cols: 1, gap: 4, children, ...props });
  }

  // ---- content ----

  text(id: string, text: unknown, variant = 'body', props: Props = {}): string {
    return this.push('Text', id, { text, variant, ...props });
  }

  eyebrow(id: string, text: unknown, props: Props = {}): string {
    return this.text(id, text, 'eyebrow', props);
  }

  sub(id: string, text: unknown, props: Props = {}): string {
    return this.text(id, text, 'muted', { className: 'text-xs leading-relaxed', ...props });
  }

  card(id: string, children: unknown[], props: Props = {}): string {
    return this.push('Card', id, { children, ...props });
  }

  badge(id: string, text: unknown, props: Props = {}): string {
    return this.push('Badge', id, { text, ...props });
  }

  button(id: string, label: unknown, props: Props = {}): string {
    return this.push('Button', id, { label, ...props });
  }

  link(id: string, label: unknown, href: unknown, props: Props = {}): string {
    return this.push('Link', id, { label, href, ...props });
  }

  icon(id: string, name: string, props: Props = {}): string {
    return this.push('Icon', id, { name, ...props });
  }

  separator(id: string, props: Props = {}): string {
    return this.push('Separator', id, props);
  }

  kbd(id: string, text: unknown, props: Props = {}): string {
    return this.push('Kbd', id, { text, ...props });
  }

  avatar(id: string, name: unknown, props: Props = {}): string {
    return this.push('Avatar', id, { name, ...props });
  }

  /** Small square icon tile (rounded background + centered lucide icon). */
  tile(
    id: string,
    name: string,
    className = 'flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground',
  ): string {
    const iconId = `${id}_icon`;
    this.icon(iconId, name, { className: 'size-4' });
    return this.push('Column', id, { gap: 0, className, children: [iconId] });
  }

  /** Decorative solid pill (window dots, status bars, color chips). */
  dot(id: string, className: string): string {
    return this.push('Column', id, { gap: 0, className, children: [] });
  }

  /** Section heading block: centered eyebrow + title + lead. */
  sectionHeader(
    prefix: string,
    options: { eyebrow: string; title: string; lead: string; className?: string },
  ): string {
    const eyebrowId = this.eyebrow(`${prefix}_eyebrow`, options.eyebrow, {
      className: 'text-primary/70',
    });
    const titleId = this.text(`${prefix}_title`, options.title, 'h2', {
      className: 'text-3xl font-semibold tracking-tight text-balance sm:text-4xl',
    });
    const leadId = this.text(`${prefix}_lead`, options.lead, 'lead', {
      className: 'mx-auto max-w-2xl text-balance text-base sm:text-lg',
    });
    return this.col(`${prefix}_header`, [eyebrowId, titleId, leadId], {
      gap: 3,
      className: options.className ?? 'mx-auto flex max-w-2xl flex-col items-center text-center',
    });
  }

  /** Card header with title, optional mono tag and optional description. */
  cardHeader(
    prefix: string,
    options: { title: string; tag?: string; description?: string; tagVariant?: string },
  ): string {
    const titleId = this.text(`${prefix}_title`, options.title, 'h3', {
      className: 'text-base font-semibold tracking-tight',
    });
    const top: unknown[] = [titleId];
    if (options.tag) {
      const tagId = this.badge(`${prefix}_tag`, options.tag, {
        variant: options.tagVariant ?? 'outline',
        className: 'rounded-full px-2 py-0 font-mono text-[10px] font-normal text-muted-foreground',
      });
      top.push(tagId);
      return this.col(
        `${prefix}_head`,
        [
          this.row(`${prefix}_head_top`, top, {
            gap: 2,
            justify: 'between',
            className: 'w-full',
          }),
          ...(options.description
            ? [this.sub(`${prefix}_desc`, options.description)]
            : []),
        ],
        { gap: 1, className: 'flex flex-col' },
      );
    }
    return this.col(
      `${prefix}_head`,
      [
        top[0] as string,
        ...(options.description ? [this.sub(`${prefix}_desc`, options.description)] : []),
      ],
      { gap: 1 },
    );
  }
}
