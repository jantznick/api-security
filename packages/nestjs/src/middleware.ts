import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import { apiSensor } from '@apiglimpse/middleware';
import { API_GLIMPSE_OPTIONS, type ApiGlimpseOptions } from './options.js';

/**
 * Nest middleware that delegates to `@apiglimpse/middleware` (Express).
 * Used by {@link ApiGlimpseModule} on the default Express adapter.
 */
@Injectable()
export class ApiGlimpseMiddleware implements NestMiddleware {
  private readonly handler: ReturnType<typeof apiSensor>;

  constructor(@Inject(API_GLIMPSE_OPTIONS) options: ApiGlimpseOptions) {
    this.handler = apiSensor(options);
  }

  use(req: unknown, res: unknown, next: (error?: unknown) => void): void {
    this.handler(req, res, next);
  }
}
