import { randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/decorators/current-user.decorator';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /** argon2id por defecto en @node-rs/argon2. */
  static hash(password: string): Promise<string> {
    return argonHash(password);
  }

  /**
   * Hash señuelo contra el que se compara cuando el correo no existe, para que
   * el tiempo de respuesta no delate qué correos están registrados.
   *
   * Se genera con la misma función que los hashes reales, de modo que sus
   * parámetros de costo coinciden por construcción. Una constante escrita a
   * mano queda desfasada en cuanto la librería cambia sus valores por defecto,
   * y entonces el señuelo tarda distinto que un hash real: la fuga de tiempo no
   * se cierra, se invierte.
   *
   * Se calcula una sola vez y se reutiliza durante toda la vida del proceso.
   */
  private static decoy: Promise<string> | null = null;

  private static decoyHash(): Promise<string> {
    AuthService.decoy ??= argonHash(randomBytes(32).toString('hex'));
    return AuthService.decoy;
  }

  async validate(email: string, password: string): Promise<AuthUser> {
    const user = await this.prisma.user.findFirst({
      where: { email: email.trim().toLowerCase(), activo: true },
      include: { tenant: { select: { activo: true } } },
    });

    // Se verifica igual aunque el usuario no exista: ver decoyHash().
    const hash = user?.passwordHash ?? (await AuthService.decoyHash());
    const ok = await argonVerify(hash, password).catch(() => false);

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
