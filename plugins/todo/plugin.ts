import { definePlugin } from '../../server/core/plugin';
import type { PageDocumentInput } from '../../shared/page';
import { commands } from './commands';
import { Todo } from './entities';
import listPage from './pages/list.json' with { type: 'json' };
import { tools } from './tools';

export default definePlugin({
  id: 'todo',
  name: '待办',
  description: '记录要做的事，支持对话添加和勾选。',
  version: '1.0.0',
  navGroup: '日常',
  entities: [Todo],
  tools,
  pages: [listPage as unknown as PageDocumentInput],
  commands,
  suggestions: ['添加待办：给妈妈打电话', '清空已完成'],
});
