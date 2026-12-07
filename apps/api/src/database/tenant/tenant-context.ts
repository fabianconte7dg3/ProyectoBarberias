import { AsyncLocalStorage } from 'async_hooks';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgTransaction } from 'drizzle-orm/pg-core';
import type * as schema from '../schema';

export type AppSchema = typeof schema;

export type TenantTransaction = PgTransaction<
  NodePgQueryResultHKT,
  AppSchema,
  ExtractTablesWithRelations<AppSchema>
>;

export type TenantDb = PgDatabase<
  NodePgQueryResultHKT,
  AppSchema,
  ExtractTablesWithRelations<AppSchema>
>;

export interface ITenantContext {
  tenantId: string;
  db: TenantDb; // Instancia de la transacción de Drizzle
}

const asyncLocalStorage = new AsyncLocalStorage<ITenantContext>();

export class TenantContext {
  static run<T>(
    context: ITenantContext,
    callback: () => Promise<T> | T,
  ): Promise<T> | T {
    return asyncLocalStorage.run(context, callback);
  }

  static getTenantId(): string {
    const store = asyncLocalStorage.getStore();
    if (!store?.tenantId) {
      throw new Error('Tenant ID no encontrado en el contexto actual');
    }
    return store.tenantId;
  }

  static getDb(): TenantDb {
    const store = asyncLocalStorage.getStore();
    if (!store?.db) {
      throw new Error('Transacción DB no encontrada en el contexto actual');
    }
    return store.db;
  }
}
