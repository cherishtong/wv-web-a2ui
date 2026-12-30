# 无为管家

赵无为的个人管家。功能都是插件，页面都是 A2UI，数据操作都走 MCP 工具。

**架构说明（图文版，推荐先读）**：[`docs/architecture.html`](docs/architecture.html) —— 理念、前后端、数据库设计、安全与部署，浏览器直接打开即可。

文字版设计和路线见 [`docs/个人管家架构方案.md`](docs/个人管家架构方案.md)。

## 运行

需要 Node.js 22.17 以上和 MySQL 8 以上。

```bash
cp .env.example .env     # 填入 DATABASE_URL 和 BUTLER_INIT_PASSWORD
npm install
npm run dev              # http://localhost:5173
```

第一次启动会用 `BUTLER_INIT_PASSWORD` 创建登录账号。之后再改它不会改掉已有账号的密码。

正式运行：`npm run build && npm start`，地址是 http://localhost:3100。

> 服务默认只监听本机。在 `.env` 里设置 `HOST=0.0.0.0` 可以让局域网访问；
> 访问仍需登录。不要开放到公网。

## 加一个功能

新建目录 `plugins/<id>/`，重启服务即可，不用改其他代码。最少只要一个 `plugin.ts`：

```
plugins/todo/
  plugin.ts         名称、版本，以及下面各部分
  entities.ts       表定义，表名以插件 id 开头
  tools.ts          MCP 工具
  pages/list.json   页面
  commands.ts       可选，没有大模型时能听懂的话
  migrations/       由命令生成，不要手改已执行过的文件
```

1. **出现在导航**：`plugin.ts` 里 `order` 决定先后（越小越靠前，第一个页面是首页），`navGroup` 是左侧导航的分组名（不填用插件名）。
2. **表**：改完 `entities.ts` 后运行 `npm run db:migration -- <id> <说明>`，检查生成的 SQL，下次启动时自动执行。
3. **工具**：用 `defineTool` 定义。标了 `readOnly` 的给页面提供数据；其他工具执行后，用到这个插件数据的页面会自动刷新。工具对外的名字是 `<id>__<工具名>`。
4. **页面**：`data` 声明哪个路径的数据来自哪个工具，`actions` 声明按钮调用哪个工具、点击后怎样立即显示。格式定义在 `shared/page.ts`，可用组件在 `shared/catalog.ts`。

参考 `plugins/todo`；全部组件的样子见“组件示例”页面。

界面是控制台式布局：左侧按分组列出所有页面，顶部显示“分组 › 当前页面”，`⌘K` 可搜索跳转；手机上导航收进左上角菜单。

## 密码库

- 登录后打开“密码库”，第一次进入时设置**二级密码**，以后每次解锁都要输入它。
- 账号、密码、备注先在浏览器里加密再发送，服务端只存密文；它们不进入页面的数据模型，调试器和对话都看不到。
- 列表上：标题、分类、网址和账号、备注直接显示，密码默认是圆点，点密码旁的眼睛才显示。列表右上角的“遮挡”会把标题、分类、网址一起显示成圆点。
- 换浏览器、清网站数据或换手机，输入同一个二级密码就能解锁同一个密码库；解密参数存在服务端，没有二级密码解不开。
- 密码库页面已锁定：对话助手不能修改它，也用不了它的工具。

## 线上部署

当前线上：`http://47.102.125.160:8090`（阿里云，Ubuntu，端口 8090，数据库用 RDS 的 `tongcloud`）。

- 目录 `/home/wuwei/butler`，由 systemd 服务 `butler` 托管：开机自启、崩溃 3 秒后重启。
- 配置在同目录 `.env`（权限 600，不进 git）。更新代码：上传新包解压，`systemctl restart butler`。
- 查看日志：`journalctl -u butler -n 50`。
- 同一个服务器上 1998～2001 端口被 pm2 管理的其他项目占用，所以没用 1998。

## 修改页面

- 在页面上点“对话”，例如“把标题改成「今天」”“隐藏底部”“撤销”。配置大模型后可以自由描述。
- 每次修改都是一个新版本，在“对话 → 版本”里可以恢复任意一个。
- 插件更新时，没改过的页面自动跟着更新；改过的保持不变，新版本留在版本列表里，由你决定是否切换。
- 外部 MCP 客户端可以连接 `http://localhost:3100/api/mcp`，使用同一套工具。

## 目录

```
server/core/     内核：插件、MCP 网关、页面版本、数据库
server/chat/     对话：大模型和内置规则
src/a2ui/        浏览器端运行时
src/catalog/     A2UI 组件的实现
shared/          前后端共用的格式定义
plugins/         功能
```

## 测试

```bash
npm test
# 内核测试再跑一遍 MySQL。库名必须以 _test 结尾，测试前后会删除这个库
TEST_MYSQL_URL=mysql://用户名:密码@127.0.0.1:3306/butler_test npm run test:kernel
```
