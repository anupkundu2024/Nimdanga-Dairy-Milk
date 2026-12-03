import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../app.js';
import { businessDate, memberStatus, User, Member } from '../core/models.js';
import { startTestDb, stopTestDb, createTestAdmin } from './harness.js';

const testPassword = 'Local-Test-Password-456';
let owner;
let testAdmin;

async function signIn(login, password = testPassword) {
  const client = request.agent(app);
  const response = await client
    .post('/api/auth/login')
    .send({ login, password })
    .expect(200);
  return { client, token: response.body.csrfToken, user: response.body.user };
}

const post = (identity, path, body) =>
  identity.client
    .post(`/api${path}`)
    .set('X-CSRF-Token', identity.token)
    .send(body);
const patch = (identity, path, body) =>
  identity.client
    .patch(`/api${path}`)
    .set('X-CSRF-Token', identity.token)
    .send(body);

describe('Society accounts and member records', () => {
  beforeAll(async () => {
    await startTestDb();
    testAdmin = await createTestAdmin();
    owner = await signIn(testAdmin.login, testAdmin.password);
  });
  afterAll(stopTestDb);

  it('requires a signed-in account and a CSRF header for changes made with a cookie', async () => {
    await request(app).get('/api/members').expect(401);
    await owner.client
      .post('/api/members')
      .send({ name: 'Test Missing Token', mobile: '9000000110' })
      .expect(403);
    const me = await owner.client.get('/api/auth/me').expect(200);
    expect(me.body).toMatchObject({
      csrfToken: owner.token,
      user: { role: 'admin' },
    });
    const failed = await request(app)
      .post('/api/auth/login')
      .send({ login: testAdmin.login, password: 'incorrect' })
      .expect(401);
    expect(failed.headers['set-cookie']).toBeUndefined();
    expect(me.body.user.passwordHash).toBeUndefined();
  });

  it('creates a unique member, signs in by ID or mobile, and isolates profiles', async () => {
    const first = await post(owner, '/members', {
      name: 'Test Member One',
      mobile: '+91 9000000101',
      password: testPassword,
      paymentDetails: 'Test only',
    }).expect(201);
    const second = await post(owner, '/members', {
      name: 'Test Member Two',
      mobile: '9000000102',
    }).expect(201);
    expect(first.body.memberCode).toMatch(/^ND-\d{4,}$/);
    expect(first.body.memberCode).not.toBe(second.body.memberCode);
    expect(first.body.mobile).toBe('9000000101');
    await post(owner, '/members', {
      name: 'Test duplicate',
      mobile: '9000000101',
    }).expect(409);
    expect(await User.countDocuments({ login: '9000000101' })).toBe(1);
    const member = await signIn(first.body.memberCode);
    const profile = await member.client.get('/api/profile').expect(200);
    expect(profile.body.member._id).toBe(first.body._id);
    await member.client.get(`/api/members/${second.body._id}`).expect(404);
    await member.client.get('/api/members').expect(403);
    await member.client.get('/api/staff').expect(403);
    await post(member, '/members', {
      name: 'Test deny',
      mobile: '9000000122',
    }).expect(403);
    const mobile = await request(app)
      .post('/api/auth/mobile-login')
      .send({ login: '9000000101', password: testPassword })
      .expect(200);
    expect(mobile.headers['set-cookie']).toBeUndefined();
    await request(app)
      .get('/api/profile')
      .set('Authorization', `Bearer ${mobile.body.accessToken}`)
      .expect(200);
    await post(member, '/auth/logout', {}).expect(204);
    await request(app)
      .get('/api/profile')
      .set('Authorization', `Bearer ${mobile.body.accessToken}`)
      .expect(401);
  });

  it('authorizes staff search, omits private member fields, and revokes disabled staff sessions', async () => {
    const member = await post(owner, '/members', {
      name: 'Test Search Target',
      mobile: '9000000103',
      paymentDetails: 'Private test account',
    }).expect(201);
    const created = await post(owner, '/staff', {
      name: 'Test Clerk',
      login: 'test-clerk',
      password: testPassword,
      canSell: true,
    }).expect(201);
    const clerk = await signIn('test-clerk');
    expect(clerk.user).toMatchObject({
      role: 'staff',
      canSell: true,
      canWaste: false,
    });
    const rows = await clerk.client
      .get('/api/members')
      .query({ search: member.body.memberCode })
      .expect(200);
    expect(rows.body.map((row) => row._id)).toEqual([member.body._id]);
    expect(rows.body[0]).not.toHaveProperty('paymentDetails');
    await patch(clerk, '/settings', { cycleDays: 5 }).expect(403);
    await owner.client.get('/api/audit').expect(200);
    await clerk.client.get('/api/audit').expect(403);
    await patch(owner, `/staff/${created.body._id}`, { active: false }).expect(
      200,
    );
    await clerk.client.get('/api/members').expect(401);
  });

  it('uses single-use expiring reset codes and invalidates old passwords and sessions', async () => {
    const entry = await post(owner, '/members', {
      name: 'Test Reset Member',
      mobile: '9000000104',
      password: testPassword,
    }).expect(201);
    const member = await signIn(entry.body.mobile);
    await post(member, `/users/${entry.body.userId}/reset-token`, {}).expect(
      403,
    );
    const issued = await post(
      owner,
      `/users/${entry.body.userId}/reset-token`,
      {},
    ).expect(200);
    const stored = await User.findById(entry.body.userId).select(
      '+resetHash +resetExpiresAt',
    );
    expect(stored.resetHash).not.toBe(issued.body.token);
    expect(
      Math.abs(stored.resetExpiresAt.valueOf() - Date.now() - 900000),
    ).toBeLessThan(60000);
    const reset = {
      token: issued.body.token,
      newPassword: 'Replacement-Test-123',
    };
    await request(app).post('/api/auth/reset-password').send(reset).expect(204);
    await request(app).post('/api/auth/reset-password').send(reset).expect(400);
    await member.client.get('/api/profile').expect(401);
    await request(app)
      .post('/api/auth/login')
      .send({ login: entry.body.mobile, password: testPassword })
      .expect(401);
    const changed = await signIn(entry.body.mobile, reset.newPassword);
    const renewed = await post(changed, '/auth/change-password', {
      currentPassword: reset.newPassword,
      newPassword: testPassword,
    }).expect(200);
    expect(renewed.body.csrfToken).toBeTruthy();
    const expired = await post(
      owner,
      `/users/${entry.body.userId}/reset-token`,
      {},
    ).expect(200);
    await User.updateOne(
      { _id: entry.body.userId },
      { resetExpiresAt: new Date(0) },
    );
    await request(app)
      .post('/api/auth/reset-password')
      .send({ ...reset, token: expired.body.token })
      .expect(400);
  });

  it('previews the entire CSV, rejects duplicate rows, and imports valid members atomically', async () => {
    const invalid = {
      csv: 'name,mobile\nTest CSV One,9000000111\nTest CSV Two,9000000111',
    };
    const preview = await post(
      owner,
      '/members/import/preview',
      invalid,
    ).expect(200);
    expect(preview.body.valid).toBe(false);
    expect(preview.body.rows.every((row) => row.errors.length > 0)).toBe(true);
    await post(owner, '/members/import', invalid).expect(400);
    expect(await Member.exists({ mobile: '9000000111' })).toBeNull();
    const valid = {
      csv: 'name,mobile,address,joinedOn\n"Test, CSV One",9000000111,Nimdanga,2025-12-01\nTest CSV Two,9000000112,,',
    };
    const good = await post(owner, '/members/import/preview', valid).expect(
      200,
    );
    expect(good.body).toMatchObject({ valid: true, total: 2 });
    const imported = await post(owner, '/members/import', valid).expect(201);
    expect(imported.body.count).toBe(2);
    await post(owner, '/members/import', valid).expect(400);
    expect(
      await User.countDocuments({
        login: { $in: ['9000000111', '9000000112'] },
      }),
    ).toBe(2);
  });

  it('validates dates and keeps cycle boundaries stable once accounting starts', async () => {
    await post(owner, '/members', {
      name: 'Test invalid',
      mobile: '9000000113',
      joinedOn: '2025-02-30',
    }).expect(400);
    await patch(owner, '/settings', { cycleDays: 0 }).expect(400);
    await patch(owner, '/settings', {
      cycleDays: 7,
      cycleStart: '2025-12-01',
    }).expect(200);
    await mongoose.connection.db
      .collection('dairy_ledger_locks')
      .updateOne(
        { _id: 'ledger' },
        { $set: { cycleFrozen: true } },
        { upsert: true },
      );
    await patch(owner, '/settings', { cycleDays: 15 }).expect(409);
    await patch(owner, '/settings', {
      inactivityDays: 14,
      cycleDays: 7,
    }).expect(200);
  });

  it('tracks inactivity and resumption across Kolkata business dates and honors suspension', () => {
    expect(businessDate(new Date('2025-12-31T18:29:59Z'))).toBe('2025-12-31');
    expect(businessDate(new Date('2025-12-31T18:30:00Z'))).toBe('2026-01-01');
    const member = { joinedOn: '2025-12-15' };
    const settings = { inactivityDays: 30 };
    expect(memberStatus(member, settings, '2026-01-13')).toBe('Active');
    expect(memberStatus(member, settings, '2026-01-14')).toBe('Inactive');
    member.lastMilkDate = '2026-01-14';
    expect(memberStatus(member, settings, '2026-01-14')).toBe('Active');
    member.suspended = true;
    expect(memberStatus(member, settings, '2026-01-14')).toBe('Suspended');
  });
});
