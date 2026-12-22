import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Role } from '@prisma/client';

export interface AuthUser {
  userId: string;
  tenantId: string;
  email: string;
  rol: Role;
}

/** Inyecta el usuario autenticado. El tenantId sale del token, nunca del body. */
export const CurrentUser = createParamDecorator((data: keyof AuthUser | undefined, ctx: ExecutionContext) => {
  const user = ctx.switchToHttp().getRequest().user as AuthUser;
  return data ? user?.[data] : user;
});
