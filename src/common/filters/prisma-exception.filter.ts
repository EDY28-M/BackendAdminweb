import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

const PRISMA_ERROR_MAP: Record<
  string,
  { status: HttpStatus; message: string }
> = {
  P2023: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Invalid identifier format',
  },
  P2002: {
    status: HttpStatus.CONFLICT,
    message: 'A record with that unique value already exists',
  },
  P2003: {
    status: HttpStatus.CONFLICT,
    message: 'Operation violates a related record constraint',
  },
  P2025: {
    status: HttpStatus.NOT_FOUND,
    message: 'Record not found',
  },
  P2024: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'Database connection pool timed out, please retry',
  },
};

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const mapped = PRISMA_ERROR_MAP[exception.code] ?? {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Database request failed',
    };

    response.status(mapped.status).json({
      statusCode: mapped.status,
      message: mapped.message,
      error: HttpStatus[mapped.status],
    });
  }
}
