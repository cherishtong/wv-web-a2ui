import { definePlugin } from '../../server/core/plugin';
import { demoPage } from './page';

export default definePlugin({
  id: 'demo',
  name: '组件示例',
  description: '展示组件库里的全部组件，写新页面时可以参考。',
  version: '1.0.0',
  navGroup: '开发',
  order: 100,
  uses: ['todo'],
  pages: [demoPage],
});
