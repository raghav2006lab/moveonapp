import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { verifyJwt, JwtPayload } from './jwt';

export const ROLES_KEY = 'roles';
/** Require at least one of these VERIFIED roles. */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): JwtPayload => ctx.switchToHttp().getRequest().user);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const h: string | undefined = req.headers['authorization'];
    if (!h?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = verifyJwt(h.slice(7));
    if (!payload) throw new UnauthorizedException('Invalid or expired token');
    req.user = payload;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const needed = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!needed?.length) return true;
    const user: JwtPayload = ctx.switchToHttp().getRequest().user;
    if (!user?.roles?.some((r) => needed.includes(r))) throw new ForbiddenException('Insufficient role');
    return true;
  }
}
