import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-apple';
import { ConfigService } from '@nestjs/config';
import { LOGIN_PREFIX } from '../auth.controller';

// callbackArity=6: @nestjs/passport v11은 미지정 시 verify 콜백 length가 0이라
// passport-oauth2가 (req, accessToken, refreshToken, profile, done)으로 호출해 id_token이 누락된다.
// 6으로 맞추면 (req, accessToken, refreshToken, idToken, profile, done)으로 호출된다.
@Injectable()
export class AppleStrategy extends PassportStrategy(Strategy, 'apple', 6) {
  constructor(private configService: ConfigService) {
    super({
      clientID: configService.get<string>('APPLE_CLIENT_ID'), // Service ID (웹) / Bundle ID (iOS)
      teamID: configService.get<string>('APPLE_TEAM_ID'),
      keyID: configService.get<string>('APPLE_KEY_ID'),
      privateKeyString: configService.get<string>('APPLE_PRIVATE_KEY'),
      callbackURL: `${configService.get<string>('SERVER_URL')}${LOGIN_PREFIX}/auth/apple/callback`,
      passReqToCallback: true,
      scope: ['name', 'email'],
    });
  }
  async validate(
    req: any,
    accessToken: string,
    refreshToken: string,
    idToken: string,
  ) {
    return { idToken };
  }
}
