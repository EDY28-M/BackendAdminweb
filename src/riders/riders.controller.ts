import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RidersService } from './riders.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CreateRiderDto, UpdateRiderStatusDto } from './dto/rider.dto';
import { parseQueryLimit } from '../common/pagination';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('riders')
export class RidersController {
  constructor(private readonly ridersService: RidersService) {}

  @Get()
  findAll(@Query('limit') limit?: string) {
    return this.ridersService.findAll(parseQueryLimit(limit));
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.ridersService.findOne(id);
  }

  @Post()
  create(@Body() data: CreateRiderDto) {
    return this.ridersService.create(data);
  }

  @Post(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateRiderStatusDto,
  ) {
    return this.ridersService.updateStatus(id, body.status);
  }
}
