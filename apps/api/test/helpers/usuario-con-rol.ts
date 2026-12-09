import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../../src/database/schema';
import { runInTenantScope } from '../../src/database/tenant/tenant.utils';
import type { Rol } from '../../src/common/decorators/roles.decorator';

/**
 * Id de un usuario activo del negocio con ese rol (lo crea si no hay): la API
 * rechaza tokens cuyo rol no coincide con el de la base de datos.
 */
export function usuarioConRol(
  db: NodePgDatabase<typeof schema>,
  tenantId: string,
  rol: Rol,
): Promise<string> {
  return runInTenantScope(db, tenantId, async (tx) => {
    const [existente] = await tx
      .select({ id: schema.usuarios.id })
      .from(schema.usuarios)
      .where(
        and(
          eq(schema.usuarios.tenantId, tenantId),
          eq(schema.usuarios.rol, rol),
          eq(schema.usuarios.activo, true),
        ),
      )
      .limit(1);
    if (existente) return existente.id;

    const [nuevo] = await tx
      .insert(schema.usuarios)
      .values({ tenantId, rol, nombreCompleto: `E2E ${rol}` })
      .returning({ id: schema.usuarios.id });
    return nuevo.id;
  });
}
