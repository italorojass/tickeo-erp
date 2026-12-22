import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { can, type Role } from '@tickeo/shared';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import type { AuthUser } from '../decorators/current-user.decorator';

/**
 * Los roles tienen efecto real: la comprobación ocurre en el servidor, no en la
 * interfaz. Un cajero que llame el endpoint de ajuste a mano recibe un 403.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!required?.length) return true;

    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user) throw new ForbiddenException('Sin sesión');

    const missing = required.filter((p) => !can(user.rol as Role, p));
    if (missing.length) {
      throw new ForbiddenException(
        `Tu rol (${user.rol}) no tiene permiso para esta acción: ${missing.join(', ')}`,
      );
    }
    return true;
  }
}
