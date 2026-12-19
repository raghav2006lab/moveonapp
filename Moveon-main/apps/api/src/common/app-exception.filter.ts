import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';

/**
 * Maps database-level rule violations to clean API errors and never leaks SQL details.
 *  P0001 = RAISE EXCEPTION from our invariants/triggers -> 409 with our message
 *  23505 = unique violation (duplicate request) -> 409
 */
@Catch()
export class AppExceptionFilter implements ExceptionFilter {
  private log = new Logger('Errors');
  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (e instanceof HttpException) {
      const r = e.getResponse();
      return res.status(e.getStatus()).json(typeof r === 'string' ? { statusCode: e.getStatus(), message: r } : r);
    }
    if (e?.code === 'P0001') return res.status(409).json({ statusCode: 409, message: e.message });
    if (e?.code === '23505') return res.status(409).json({ statusCode: 409, message: 'Duplicate request' });
    this.log.error(e?.stack ?? String(e));
    return res.status(500).json({ statusCode: 500, message: 'Internal server error' });
  }
}
