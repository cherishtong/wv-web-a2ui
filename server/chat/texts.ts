import type { EditableText } from '../../shared/chat';
import type { PageDocument } from '../../shared/page';

/** Nodes whose visible text is written in the page itself rather than bound to data. */
export function editableTexts(document: PageDocument): EditableText[] {
  return document.components.flatMap((node) => {
    const field = typeof node.text === 'string' ? 'text' : typeof node.label === 'string' ? 'label' : undefined;
    if (!field || !(node[field] as string).trim()) return [];
    return [{ nodeId: node.id, component: node.component, field, text: node[field] as string } satisfies EditableText];
  });
}
