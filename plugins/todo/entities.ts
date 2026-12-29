import { defineEntity, p } from '@mikro-orm/core';

export const Todo = defineEntity({
  name: 'Todo',
  tableName: 'todo_items',
  properties: {
    id: p.string().length(64).primary(),
    title: p.string().length(200),
    done: p.boolean().default(false),
    position: p.integer(),
    createdAt: p.datetime(3),
    updatedAt: p.datetime(3),
  },
});
