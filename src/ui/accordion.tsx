import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AccordionItem {
  title: string;
  content: string;
  icon?: string;
}

export function Accordion({
  items,
  defaultValue,
  className,
}: {
  items: AccordionItem[];
  defaultValue?: string;
  className?: string;
}) {
  const parsed = Number.parseInt(defaultValue ?? '0', 10);
  const [open, setOpen] = useState<number | null>(
    Number.isFinite(parsed) && parsed >= 0 && parsed < items.length ? parsed : null,
  );

  return (
    <div data-slot="accordion" className={cn('flex w-full flex-col', className)}>
      {items.map((item, index) => {
        const isOpen = open === index;
        const contentId = `accordion-panel-${index}`;
        const triggerId = `accordion-trigger-${index}`;
        return (
          <div key={`${item.title}-${index}`} className="border-b last:border-b-0">
            <button
              id={triggerId}
              type="button"
              aria-expanded={isOpen}
              aria-controls={contentId}
              onClick={() => setOpen(isOpen ? null : index)}
              className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm font-medium outline-none transition-colors first:pt-0 hover:text-foreground focus-visible:text-foreground focus-visible:underline focus-visible:underline-offset-4"
            >
              <span className="min-w-0">{item.title}</span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                  isOpen && 'rotate-180',
                )}
              />
            </button>
            <div
              id={contentId}
              role="region"
              aria-labelledby={triggerId}
              hidden={!isOpen}
              className="pb-4 text-sm leading-relaxed text-muted-foreground"
            >
              {item.content}
            </div>
          </div>
        );
      })}
    </div>
  );
}
