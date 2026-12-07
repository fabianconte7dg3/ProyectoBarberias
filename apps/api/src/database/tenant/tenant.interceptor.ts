import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnauthorizedException,
  Inject,
} from '@nestjs/common';
import { Observable, from, switchMap } from 'rxjs';
import { sql } from 'drizzle-orm';
import { DRIZZLE_POOL_DB } from './database.constants';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '../schema';
import { TenantContext } from './tenant-context';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';
import type { OptionalAuthRequest } from '../../common/types/authenticated-request.type';
import { getPgErrorCode } from '../../common/utils/pg-error.util';

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(
    @Inject(DRIZZLE_POOL_DB) private readonly db: NodePgDatabase<typeof schema>,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest<OptionalAuthRequest>();

    if (isPublic || request.user?.rol === 'superadmin') {
      return next.handle();
    }
    const tenantId: string | undefined = request.user?.tenantId;

    const UUID_REGEX =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!tenantId || !UUID_REGEX.test(tenantId)) {
      throw new UnauthorizedException('Tenant ID inválido o malformado.');
    }

    return from(
      new Promise((resolve, reject) => {
        this.db
          .transaction(async (tx) => {
            await tx.execute(sql`SET LOCAL ROLE app_user`);
            await tx.execute(
              sql`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`,
            );

            const result: unknown = await TenantContext.run(
              { tenantId, db: tx },
              () => firstValueFromObservable(next.handle()),
            );

            return result;
          })
          .then(resolve)
          .catch((err: unknown) => {
            console.error(
              'Interceptor caught error:',
              err,
              'Code:',
              getPgErrorCode(err),
            );
            reject(err instanceof Error ? err : new Error(String(err)));
          });
      }),
    ).pipe(switchMap((result) => from(Promise.resolve(result))));
  }
}

function firstValueFromObservable<T>(obs: Observable<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    obs.subscribe({ next: resolve, error: reject });
  });
}
