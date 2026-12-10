import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

function createMockContext(user: unknown): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  it('allows access when no roles metadata is required', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(undefined),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    expect(guard.canActivate(createMockContext(undefined))).toBe(true);
  });

  it('rejects a non-admin user with platform scope_type on @Roles("admin")', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(['admin']),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    const customerUser = {
      id: 'user-1',
      user_roles: [{ scope_type: 'platform', roles: { code: 'customer' } }],
    };
    const riderUser = {
      id: 'user-2',
      user_roles: [{ scope_type: 'platform', roles: { code: 'rider' } }],
    };

    expect(guard.canActivate(createMockContext(customerUser))).toBe(false);
    expect(guard.canActivate(createMockContext(riderUser))).toBe(false);
  });

  it('allows a user with roles.code === "admin" on @Roles("admin")', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(['admin']),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    const adminUser = {
      id: 'admin-1',
      user_roles: [{ scope_type: 'platform', roles: { code: 'admin' } }],
    };

    expect(guard.canActivate(createMockContext(adminUser))).toBe(true);
  });
});
