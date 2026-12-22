import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  static hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  async validate(email: string, password: string): Promise<AuthUser> {
    const user = await this.prisma.user.findFirst({
      where: { email: email.trim().toLowerCase(), activo: true },
      include: { tenant: { select: { activo: true } } },
    });

    // Se verifica igual aunque el usuario no exista, para que el tiempo de
    // respuesta no delate qué correos están registrados.
    const hash = user?.passwordHash ?? '$argon2id$v=19$m=65536,t=3,p=4$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const ok = await argon2.verify(hash, password).catch(() => false);

    if (!user || !ok || !user.tenant.activo) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { ultimoAcceso: new Date() } });
    return { userId: user.id, tenantId: user.tenantId, email: user.email, rol: user.rol };
  }

  async issueTokens(user: AuthUser) {
    const payload = { sub: user.userId, tid: user.tenantId, email: user.email, rol: user.rol };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(payload),
      this.jwt.signAsync({ sub: user.userId, typ: 'refresh' }, {
        expiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '30d',
      }),
    ]);
    return { accessToken, refreshToken, user };
  }

  async refresh(refreshToken: string) {
    let payload: { sub: string; typ?: string };
    try {
      payload = await this.jwt.verifyAsync(refreshToken);
    } catch {
      throw new UnauthorizedException('Sesión expirada, vuelve a ingresar');
    }
    if (payload.typ !== 'refresh') throw new UnauthorizedException('Token inválido');

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, activo: true },
      include: { tenant: { select: { activo: true } } },
    });
    if (!user || !user.tenant.activo) throw new UnauthorizedException('Sesión inválida');

    return this.issueTokens({ userId: user.id, tenantId: user.tenantId, email: user.email, rol: user.rol });
  }
}
