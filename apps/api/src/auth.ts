import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Patch, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, Matches, MinLength } from 'class-validator';
import * as bcrypt from 'bcrypt';
import { sign } from 'jsonwebtoken';
import { Request } from 'express';
import { AuthGuard } from './auth.guard';
import { DatabaseService } from './database.service';

export class UsernameDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(3, 30)
  @Matches(/^[a-zA-Z0-9_.-]+$/, { message: 'Username can contain only letters, numbers, dots, underscores, and hyphens' })
  username!: string;
}

export class RegisterCredentials extends UsernameDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class LoginCredentials {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsOptional()
  @IsString()
  @Length(1, 254)
  identifier?: string;

  // Preserve compatibility with clients that submit an email field.
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

type AuthedRequest = Request & { user: { sub: string } };

@Injectable()
export class AuthService {
  constructor(private db: DatabaseService) {}

  private token(userId: string) {
    return sign({ sub: userId }, process.env.JWT_SECRET || 'development-only-secret', {
      expiresIn: '7d',
    });
  }

  async register(dto: RegisterCredentials) {
    const hash = await bcrypt.hash(dto.password, 12);
    const client = await this.db.connect();

    try {
      await client.query('BEGIN');
      const user = await client.query(
        'INSERT INTO users(email,username,password_hash) VALUES($1,$2,$3) RETURNING id,email,username',
        [dto.email.trim().toLowerCase(), dto.username.trim(), hash],
      );
      const org = await client.query(
        'INSERT INTO organizations(name) VALUES($1) RETURNING id,name',
        [`${user.rows[0].username}'s workspace`],
      );
      await client.query(
        "INSERT INTO memberships(user_id,organization_id,role) VALUES($1,$2,'owner')",
        [user.rows[0].id, org.rows[0].id],
      );
      await client.query('COMMIT');
      return {
        token: this.token(user.rows[0].id),
        user: user.rows[0],
        organization: { ...org.rows[0], role: 'owner' },
      };
    } catch (error) {
      await client.query('ROLLBACK');
      this.rethrowConflict(error);
    } finally {
      client.release();
    }
  }

  async login(dto: LoginCredentials) {
    const identifier = (dto.identifier ?? dto.email ?? '').trim().toLowerCase();
    if (!identifier) throw new BadRequestException('Enter your email or username');
    // Usernames cannot contain @, so email and username identities cannot overlap.
    const result = await this.db.query(
      identifier.includes('@')
        ? 'SELECT id,email,username,password_hash FROM users WHERE email=$1'
        : 'SELECT id,email,username,password_hash FROM users WHERE lower(username)=$1',
      [identifier],
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(dto.password, user.password_hash))) {
      throw new UnauthorizedException('Invalid email, username, or password');
    }
    const org = await this.db.query(
      `SELECT o.id,o.name,m.role FROM organizations o
       JOIN memberships m ON m.organization_id=o.id WHERE m.user_id=$1 LIMIT 1`,
      [user.id],
    );
    return {
      token: this.token(user.id),
      user: { id: user.id, email: user.email, username: user.username },
      organization: org.rows[0],
    };
  }

  async profile(userId: string) {
    const result = await this.db.query('SELECT id,email,username FROM users WHERE id=$1', [userId]);
    if (!result.rows[0]) throw new UnauthorizedException();
    return result.rows[0];
  }

  async updateProfile(userId: string, dto: UsernameDto) {
    try {
      const result = await this.db.query(
        'UPDATE users SET username=$2 WHERE id=$1 RETURNING id,email,username',
        [userId, dto.username.trim()],
      );
      if (!result.rows[0]) throw new UnauthorizedException();
      return result.rows[0];
    } catch (error) {
      this.rethrowConflict(error);
    }
  }

  private rethrowConflict(error: unknown): never {
    const detail = error as { code?: string; constraint?: string };
    if (detail?.code === '23505') {
      throw new ConflictException(detail.constraint === 'users_username_lower_key'
        ? 'That username is already taken. Choose another one.'
        : 'An account with that email already exists. Sign in instead.');
    }
    throw error;
  }
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterCredentials) { return this.auth.register(dto); }

  @Post('login')
  login(@Body() dto: LoginCredentials) { return this.auth.login(dto); }

  @Get('me')
  @UseGuards(AuthGuard)
  profile(@Req() req: AuthedRequest) { return this.auth.profile(req.user.sub); }

  @Patch('me')
  @UseGuards(AuthGuard)
  updateProfile(@Req() req: AuthedRequest, @Body() dto: UsernameDto) {
    return this.auth.updateProfile(req.user.sub, dto);
  }
}
