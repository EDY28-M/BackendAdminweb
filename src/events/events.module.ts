import { Module, Global } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { EventsGateway } from './events.gateway';

@Global()
@Module({
  imports: [
    // Same secret source as AuthModule (ConfigService -> 'JWT_SECRET'), registered here too
    // because AuthModule does not export JwtModule and EventsGateway needs JwtService to
    // verify the handshake token itself.
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService): any => ({
        secret: config.get<string>('JWT_SECRET') || 'fallback_secret',
        signOptions: {
          expiresIn: config.get<string>('JWT_EXPIRES_IN') || '24h',
        },
      }),
    }),
  ],
  providers: [EventsGateway],
  exports: [EventsGateway],
})
export class EventsModule {}
