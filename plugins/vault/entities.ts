import { defineEntity, p } from '@mikro-orm/core';

export interface Sealed {
  iv: string;
  ct: string;
}

export interface EntryCipher {
  account: Sealed;
  password: Sealed;
  note: Sealed;
}

/** Argon2id parameters for turning the 二级密码 into a key. Not secret: useless without the password. */
export interface Kdf {
  t: number;
  m: number;
  p: number;
  salt: string;
}

/** One row: set once, when the 二级密码 is first chosen. */
export const VaultSetting = defineEntity({
  name: 'VaultSetting',
  tableName: 'vault_setting',
  properties: {
    id: p.string().length(20).primary(),
    loginHash: p.string().length(100),
    loginSalt: p.string().length(100),
    iterations: p.integer(),
    wrappedDk: p.json<Sealed>(),
    /** Null only for vaults set up before this was stored on the server. */
    kdf: p.json<Kdf>().nullable(),
    createdAt: p.datetime(3),
  },
});

/** The data key is wrapped on the browser and only ever stored wrapped. */
export const VaultEntry = defineEntity({
  name: 'VaultEntry',
  tableName: 'vault_entries',
  properties: {
    id: p.string().length(64).primary(),
    title: p.string().length(200),
    category: p.string().length(300),
    url: p.string().length(500),
    enc: p.json<EntryCipher>(),
    createdAt: p.datetime(3),
    updatedAt: p.datetime(3),
  },
});
