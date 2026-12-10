import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';

export const RATE_LIMIT_KEY = 'rate_limit_options';

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_KEY, options);

const MAX_TRACKED_KEYS = 10_000;

// shortcut: bounded in-memory sliding window per process; replace with Redis-backed limiter for multi-instance deployments.
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${context.getClass().name}:${context.getHandler().name}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;

    const existing = this.buckets.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= options.limit) {
      const oldestInWindow = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestInWindow + options.windowMs - now) / 1000),
      );
      if (typeof res?.setHeader === 'function') {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      this.buckets.set(key, recent);
      throw new HttpException(
        'Too many requests, please try again later',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    recent.push(now);
    // Refresh insertion order so Map acts as a simple bounded LRU cache.
    this.buckets.delete(key);
    this.buckets.set(key, recent);

    if (this.buckets.size > MAX_TRACKED_KEYS) {
      this.prune(cutoff);
    }

    return true;
  }

  private prune(cutoff: number) {
    for (const [bucketKey, timestamps] of this.buckets) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= cutoff) {
        this.buckets.delete(bucketKey);
      }
    }
    while (this.buckets.size > MAX_TRACKED_KEYS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}
