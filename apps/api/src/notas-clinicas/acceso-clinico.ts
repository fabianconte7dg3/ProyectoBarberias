import { ForbiddenException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import * as schema from '../database/schema';
import type { TenantDb } from '../database/tenant/tenant-context';
import type { AuthUser } from '../common/types/authenticated-request.type';

export type UsuarioClinico = Pick<AuthUser, 'userId' | 'rol' | 'imp'>;

/**
 * Puerta de todo contenido clínico (notas y recetas):
 * - El acceso de soporte (impersonación) no lo ve ni lo crea.
 * - En veterinaria lo comparten dirección y veterinarios; recepción no entra.
 * - En los demás rubros cada nota la ve solo su autor (lo aplica el servicio).
 */
export async function validarAccesoClinico(
  db: TenantDb,
  tenantId: string,
  user: UsuarioClinico,
): Promise<{ veterinaria: boolean }> {
  if (user.imp) {
    throw new ForbiddenException(
      'El acceso de soporte no incluye el contenido clínico.',
    );
  }

  const [tenant] = await db
    .select({ industria: schema.barberias.industria })
    .from(schema.barberias)
    .where(eq(schema.barberias.id, tenantId))
    .limit(1);
  const veterinaria = tenant?.industria === 'veterinaria';

  if (veterinaria && user.rol !== 'admin' && user.rol !== 'empleado') {
    throw new ForbiddenException(
      'La historia clínica es solo para veterinarios y dirección.',
    );
  }

  return { veterinaria };
}
