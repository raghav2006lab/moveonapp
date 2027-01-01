import {PG_POOL} from '../../db/db.module';
import {Pool} from 'pg';
import { Inject, CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { verifyJwt, JwtPayload } from './jwt';

export const ROLES_KEY = 'roles';
/** Require at least one of these VERIFIED roles. */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): JwtPayload => ctx.switchToHttp().getRequest().user);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(@Inject(PG_POOL) private pool:Pool){}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const h: string | undefined = req.headers['authorization'];
    if (!h?.startsWith('Bearer ')) throw new UnauthorizedException();
    const payload = verifyJwt(h.slice(7));
    if (!payload) throw new UnauthorizedException('Invalid or expired token');
    if(!(await this.pool.query('SELECT 1 FROM users WHERE id=$1',[payload.sub])).rowCount)
      throw new UnauthorizedException('Sign in again');
    req.user = payload;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector,@Inject(PG_POOL) private db:Pool) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const needed = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!needed?.length) return true;
    const user: JwtPayload = ctx.switchToHttp().getRequest().user;
    if (!user?.roles?.some((r) => needed.includes(r))) throw new ForbiddenException('Insufficient role');
    const active=await this.db.query("SELECT 1 FROM user_roles WHERE user_id=$1 AND status='VERIFIED' AND role::text=ANY($2::text[]) LIMIT 1",[user.sub,user.roles.filter(r=>needed.includes(r))]);
    if(!active.rowCount)throw new ForbiddenException('Role no longer active');
    return true;
  }
}
