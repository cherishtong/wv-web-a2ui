/**
 * Rule-based planner, used when no LLM is configured or it is unreachable.
 * Page edits are generic; feature phrases come from each plugin's `commands`.
 */
import type { PatchOp } from '../../shared/page';
import type { PageSnapshot } from '../../shared/protocol';
import type { PlannedCall, PluginDefinition } from '../core/plugin';
import { editableTexts } from './texts';

export type Plan = { calls: PlannedCall[] } | { reply: string };

const TO = '(?:改为|改成|换成|设为|变成|更新为|替换为)';
const POLITE = '^(?:请|帮我)?\\s*';

function unquote(raw: string): string {
  const text = raw.trim().replace(/[。.!！]$/u, '');
  const match = text.match(/^[「『“"'`]([\s\S]*)[」』”"'`]$/u);
  return (match ? match[1] : text).trim();
}

export async function planLocally(
  message: string,
  page: PageSnapshot,
  plugins: PluginDefinition[],
  read: (tool: string) => Promise<unknown>,
): Promise<Plan> {
  const text = message.trim();
  const document = page.document;
  const patch = (...ops: PatchOp[]): Plan => ({
    calls: [{ tool: 'page__patch', args: { pageId: page.pageId, baseVersion: page.version, ops } }],
  });
  const rollback = (to: string): Plan => ({ calls: [{ tool: 'page__rollback', args: { pageId: page.pageId, to } }] });

  if (/^(?:撤销|撤回|undo)(?:上一?次)?(?:修改)?$/i.test(text)) return rollback('previous');
  if (/^(?:请|帮我)?\s*(?:重置|还原|恢复默认|reset)\s*(?:页面|模板|页面模板)?$/i.test(text)) return rollback('plugin');

  // Feature phrases first: they are specific, page rules are broad.
  for (const plugin of plugins) {
    for (const command of plugin.commands ?? []) {
      const match = text.match(command.pattern);
      if (!match) continue;
      const planned = await command.run(match, { read });
      return typeof planned === 'string' ? { reply: planned } : { calls: planned };
    }
  }

  const nodes = new Map(document.components.map((node) => [node.id, node]));
  const texts = editableTexts(document);
  const resolveNode = (raw: string): string | undefined => {
    const name = unquote(raw).toLowerCase();
    if (nodes.has(name)) return name;
    return Object.entries(document.aliases ?? {}).find(([, names]) => names.some((item) => item.toLowerCase() === name))?.[0];
  };
  const setText = (nodeId: string, next: string): Plan => {
    const entry = texts.find((item) => item.nodeId === nodeId);
    if (!entry) return { reply: `「${nodeId}」没有可以直接修改的文案。` };
    if (!next) return { reply: '新文案不能为空。' };
    return patch({ op: 'set_props', id: nodeId, props: { [entry.field]: next } });
  };

  const edit = text.match(new RegExp(`${POLITE}(?:把|将)?\\s*(.+?)\\s*(?:的(?:文案|文本|内容|文字))?\\s*${TO}\\s*([\\s\\S]+)$`));
  if (edit) {
    const target = unquote(edit[1]);
    const next = unquote(edit[2]);
    const state = target.match(/^\/([A-Za-z0-9_/-]+)$/);
    if (state) {
      const value = /^(?:true|开|开启)$/i.test(next)
        ? true
        : /^(?:false|关|关闭)$/i.test(next)
          ? false
          : /^-?\d+(?:\.\d+)?$/.test(next)
            ? Number(next)
            : next;
      return patch({ op: 'set_state', path: target, value });
    }
    const nodeId = resolveNode(target);
    if (nodeId) return setText(nodeId, next);
    const byText = texts.find((item) => item.text === target) ?? texts.find((item) => item.text.includes(target));
    if (byText) return setText(byText.nodeId, byText.text.replace(target, () => next));
    return { reply: `没找到「${target}」。可以直接引用页面上的原文，或使用组件 id。` };
  }

  const suffix = '\\s*(?:区块|区域|部分)?';
  const move = text.match(new RegExp(`${POLITE}(?:把|将)?\\s*(.+?)${suffix}\\s*(?:移到|移动到|挪到|放到)\\s*(.+?)${suffix}\\s*(?:的)?(前面|之前|上面|后面|之后|下面)$`));
  if (move) {
    const [id, target] = [resolveNode(move[1]), resolveNode(move[2])];
    if (!id || !target) return { reply: `没找到「${id ? move[2] : move[1]}」这个区块。` };
    return patch({ op: 'move_component', id, ...(/前|上/.test(move[3]) ? { before: target } : { after: target }) });
  }

  const toggle = text.match(new RegExp(`${POLITE}(隐藏|显示)\\s*(.+?)${suffix}$`));
  if (toggle) {
    const id = resolveNode(toggle[2]);
    if (!id) return { reply: `没找到「${toggle[2]}」这个区块。` };
    return patch({ op: 'set_visible', id, visible: toggle[1] === '显示' });
  }

  return {
    reply: [
      '没有听懂这条指令。可以试试：',
      '• 把「页面上的原文」改成「新文案」',
      '• 撤销，或 重置页面',
      ...plugins.flatMap((plugin) => plugin.suggestions ?? []).map((item) => `• ${item}`),
      '配置大模型后可以自由描述。',
    ].join('\n'),
  };
}
