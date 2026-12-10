import { ArgumentsHost, ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { RateLimitGuard } from './guards/rate-limit.guard';
import { PrismaExceptionFilter } from './filters/prisma-exception.filter';
import { buildDatabaseUrl } from '../prisma/prisma.service';
import { hasValidImageMagicBytes } from '../upload/upload.controller';

describe('buildDatabaseUrl', () => {
  it('adds connection_limit and pool_timeout when absent', () => {
    const url = buildDatabaseUrl(
      'postgresql://user:pass@localhost:5432/appdb',
      '12',
    );
    expect(url).toContain('connection_limit=12');
    expect(url).toContain('pool_timeout=10');
  });

  it('defaults connection_limit to 10 and preserves explicit query params', () => {
    const defaultUrl = buildDatabaseUrl(
      'postgresql://user:pass@localhost:5432/appdb',
    );
    expect(defaultUrl).toContain('connection_limit=10');
    expect(defaultUrl).toContain('pool_timeout=10');

    const explicitUrl = buildDatabaseUrl(
      'postgresql://user:pass@localhost:5432/appdb?connection_limit=5&pool_timeout=20',
      '15',
    );
    expect(explicitUrl).toContain('connection_limit=5');
    expect(explicitUrl).toContain('pool_timeout=20');
  });
});

describe('hasValidImageMagicBytes', () => {
  it('accepts valid JPEG, PNG, GIF, and WebP headers', () => {
    expect(
      hasValidImageMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 4),
    ).toBe(true);
    expect(
      hasValidImageMagicBytes(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        8,
      ),
    ).toBe(true);
    expect(hasValidImageMagicBytes(Buffer.from('GIF89a'), 6)).toBe(true);
    expect(
      hasValidImageMagicBytes(Buffer.from('RIFF\x00\x00\x00\x00WEBP'), 12),
    ).toBe(true);
  });

  it('rejects spoofed text/SVG/HTML files', () => {
    expect(hasValidImageMagicBytes(Buffer.from('<svg></svg>'), 11)).toBe(
      false,
    );
    expect(hasValidImageMagicBytes(Buffer.from('not an image'), 12)).toBe(
      false,
    );
  });
});

describe('PrismaExceptionFilter', () => {
  const filter = new PrismaExceptionFilter();

  function runFilter(code: string) {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost;

    const err = new Prisma.PrismaClientKnownRequestError('test error', {
      code,
      clientVersion: '5.11.0',
    });
    filter.catch(err, host);
    return { status: status.mock.calls[0]?.[0], body: json.mock.calls[0]?.[0] };
  }

  it.each([
    ['P2023', HttpStatus.BAD_REQUEST],
    ['P2002', HttpStatus.CONFLICT],
    ['P2003', HttpStatus.CONFLICT],
    ['P2025', HttpStatus.NOT_FOUND],
    ['P2024', HttpStatus.SERVICE_UNAVAILABLE],
  ])('maps %s to HTTP %d', (code, expectedStatus) => {
    const result = runFilter(code);
    expect(result.status).toBe(expectedStatus);
    expect(result.body.statusCode).toBe(expectedStatus);
  });
});

describe('RateLimitGuard', () => {
  class DummyController {
    login() {}
  }

  function createContext(ip: string, setHeader = jest.fn()): ExecutionContext {
    return {
      getClass: () => DummyController,
      getHandler: () => DummyController.prototype.login,
      switchToHttp: () => ({
        getRequest: () => ({ ip }),
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;
  }

  it('enforces sliding window limit per IP and sets Retry-After on 429', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue({
        limit: 2,
        windowMs: 60_000,
      }),
    } as unknown as Reflector;
    const guard = new RateLimitGuard(reflector);
    const setHeader = jest.fn();

    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1_000);

    expect(guard.canActivate(createContext('10.0.0.1', setHeader))).toBe(true);
    expect(guard.canActivate(createContext('10.0.0.1', setHeader))).toBe(true);

    expect(() => guard.canActivate(createContext('10.0.0.1', setHeader))).toThrow(
      HttpException,
    );
    expect(setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));

    // Different IP is unaffected
    expect(guard.canActivate(createContext('10.0.0.2', setHeader))).toBe(true);

    // After window elapses, original IP is allowed again
    nowSpy.mockReturnValue(62_000);
    expect(guard.canActivate(createContext('10.0.0.1', setHeader))).toBe(true);

    nowSpy.mockRestore();
  });
});
