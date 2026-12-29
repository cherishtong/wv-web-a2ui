import { definePlugin } from '../../server/core/plugin';
import { VaultEntry, VaultSetting } from './entities';
import listPage from './pages/list.json' with { type: 'json' };
import { tools } from './tools';

export default definePlugin({
  id: 'vault',
  name: '密码库',
  description: '在浏览器里加解密账号和密码，服务端只存密文。',
  version: '1.0.0',
  navGroup: '日常',
  order: 10,
  entities: [VaultSetting, VaultEntry],
  tools,
  pages: [listPage as never],
});
