import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Role } from '@prisma/client';
import type { AuthUser } from '../common/decorators/current-user.decorator';

interface JwtPayload { sub: string; tid: string; email: string; rol: Role; typ?: string }

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error('JWT_SECRET debe existir y tener al menos 32 caracteres');
    }
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  /** El tenantId viaja firmado en el token: nunca se acepta desde el body ni la query. */
  validate(payload: JwtPayload): AuthUser {
    if (payload.typ === 'refresh') throw new UnauthorizedException('Token de refresco no sirve para autenticar');
    return { userId: payload.sub, tenantId: payload.tid, email: payload.email, rol: payload.rol };
  }
}
