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
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { RateLimit, RateLimitGuard } from '../common/guards/rate-limit.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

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

  // Example of a protected admin route
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Get('admin/me')
  getProfile(@Request() req: any) {
    return req.user;
  }
}
