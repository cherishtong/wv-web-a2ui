/**
 * Tools behind the vault page. All are closed to agents: the chat assistant may
 * not read or touch the vault, and the server never receives a plaintext
 * password, account or note — only ciphertext and the login proof.
 */
import { z } from 'zod';
import { defineTool, ToolError, type ToolContext, type ToolDef } from '../../server/core/plugin';
import { VaultEntry, VaultSetting, type Kdf, type Sealed } from './entities';

const sealed = z.object({ iv: z.string().min(8).max(64), ct: z.string().min(8).max(8000) }).strict();
const kdfSchema = z.object({ t: z.number().int().min(1).max(10), m: z.number().int().min(1000).max(1_000_000), p: z.number().int().min(1).max(8), salt: z.string().min(8).max(64) }).strict();

function loggedIn(ctx: ToolContext): void {
  if (!ctx.session) throw new ToolError('UNAUTHENTICATED', '请先登录');
}

const settingOf = (ctx: ToolContext) => ctx.em.findOne(VaultSetting, { id: 'master' });

export const tools: ToolDef[] = [
  defineTool({
    name: 'ping',
    title: '检查密码库状态',
    description: '返回是否已经设置过二级密码。',
    input: {},
    readOnly: true,
    agent: false,
    handler: async (_args, ctx) => {
      loggedIn(ctx);
      if (!(await settingOf(ctx))) throw new ToolError('CONFLICT', '还没有设置二级密码');
      return {};
    },
  }),
  defineTool({
    name: 'params',
    title: '读取解锁参数',
    description: '返回派生密钥用的盐和参数，以及被二级密码加密的数据密钥。没有二级密码它们毫无用处。还没设置时 params 为 null。',
    input: {},
    readOnly: true,
    agent: false,
    handler: async (_args, ctx) => {
      loggedIn(ctx);
      const setting = await settingOf(ctx);
      if (!setting) return { params: null };
      return {
        params: {
          kdf: setting.kdf,
          wrappedDk: setting.wrappedDk,
          loginSalt: setting.loginSalt,
          iterations: setting.iterations,
        },
      };
    },
  }),
  defineTool({
    name: 'kdf',
    title: '补存解锁参数',
    description: '旧版本设置的密码库，盐只存在原来的浏览器里；在那台浏览器解锁时补存到这里。',
    input: { kdf: kdfSchema },
    agent: false,
    handler: async (args, ctx) => {
      loggedIn(ctx);
      const setting = await settingOf(ctx);
      if (!setting) throw new ToolError('NOT_FOUND', '还没有设置二级密码');
      if (setting.kdf) return { kdf: setting.kdf };
      setting.kdf = args.kdf as Kdf;
      await ctx.em.flush();
      return { kdf: setting.kdf };
    },
  }),
  defineTool({
    name: 'init',
    title: '设置二级密码',
    description: '第一次设置二级密码时调用：保存登录口令、盐和加密后的数据密钥。只能调用一次。',
    input: {
      login: z.string().min(20).max(100),
      loginSalt: z.string().max(100),
      iterations: z.number().int().min(10_000).max(5_000_000),
      wrappedDk: sealed,
      kdf: kdfSchema,
    },
    agent: false,
    handler: async (args, ctx) => {
      loggedIn(ctx);
      if (await settingOf(ctx)) throw new ToolError('CONFLICT', '密码库已经设置过二级密码，不能重复设置');
      const now = new Date();
      ctx.em.create(VaultSetting, {
        id: 'master',
        loginHash: args.login,
        loginSalt: args.loginSalt,
        iterations: args.iterations,
        wrappedDk: args.wrappedDk,
        kdf: args.kdf as Kdf,
        createdAt: now,
      });
      await ctx.em.flush();
      return { wrappedDk: args.wrappedDk };
    },
  }),
  defineTool({
    name: 'entries',
    title: '列出密码条目',
    description: '返回全部条目。账号、密码、备注是密文，只有浏览器能解开。',
    input: {},
    readOnly: true,
    agent: false,
    handler: async (_args, ctx) => {
      loggedIn(ctx);
      const rows = await ctx.em.find(VaultEntry, {}, { orderBy: { title: 'asc' } });
      return {
        entries: rows.map(({ id, title, category, url, enc, updatedAt }) => ({
          id,
          title,
          category,
          url,
          enc,
          updatedAt: updatedAt.toISOString(),
        })),
      };
    },
  }),
  defineTool({
    name: 'save',
    title: '保存密码条目',
    description: '新增或覆盖一条密码记录。密文由浏览器生成。',
    input: {
      id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
      title: z.string().trim().min(1, '请填写标题').max(200, '标题不能超过 200 个字符'),
      category: z.string().max(300, '分类不能超过 300 个字符'),
      url: z.string().max(500, '网址不能超过 500 个字符'),
      enc: z.object({ account: sealed, password: sealed, note: sealed }).strict(),
    },
    agent: false,
    handler: async (args, ctx) => {
      loggedIn(ctx);
      const now = new Date();
      const existing = await ctx.em.findOne(VaultEntry, { id: args.id });
      if (existing) {
        existing.title = args.title;
        existing.category = args.category;
        existing.url = args.url;
        existing.enc = args.enc;
        existing.updatedAt = now;
      } else {
        ctx.em.create(VaultEntry, { ...args, createdAt: now, updatedAt: now });
      }
      await ctx.em.flush();
      return { id: args.id, updatedAt: now.toISOString() };
    },
  }),
  defineTool({
    name: 'remove',
    title: '删除密码条目',
    description: '删除一条密码记录，不能恢复。',
    input: { id: z.string().min(1).max(64) },
    destructive: true,
    agent: false,
    handler: async (args, ctx) => {
      loggedIn(ctx);
      const entry = await ctx.em.findOne(VaultEntry, { id: args.id });
      if (!entry) throw new ToolError('NOT_FOUND', '这条记录已经不存在');
      ctx.em.remove(entry);
      await ctx.em.flush();
      return {};
    },
  }),
];

export type { Sealed };
