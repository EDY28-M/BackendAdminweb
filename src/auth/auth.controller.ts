import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Get,
  UseGuards,
  Request,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { RiderSessionService } from './rider-session.service';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly riderSessions: RiderSessionService,
  ) {}

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @HttpCode(HttpStatus.OK)
  @Post('admin/login')
  async login(@Body() loginDto: LoginDto) {
    return this.authService.loginAdmin(loginDto);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @HttpCode(HttpStatus.OK)
  @Post('merchant/login')
  async loginMerchant(@Body() loginDto: LoginDto) {
    return this.authService.loginMerchant(loginDto);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60_000 })
  @HttpCode(HttpStatus.OK)
  @Post('rider/login')
  async loginRider(@Body() loginDto: LoginDto) {
    return this.authService.loginRider(loginDto);
  }

  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 30, windowMs: 60_000 })
  @HttpCode(HttpStatus.OK)
  @Post('rider/refresh')
  refreshRider(@Body() dto: RefreshTokenDto) {
    return this.riderSessions.rotate(dto.refresh_token);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('rider/logout')
  async logoutRider(@Body() dto: RefreshTokenDto) {
    await this.riderSessions.revoke(dto.refresh_token);
  }

  // Example of a protected admin route
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin/me')
  getProfile(@Request() req: any) {
    return req.user;
  }
}
