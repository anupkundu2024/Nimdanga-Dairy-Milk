import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { User, Member, audit, transaction } from './models.js';
import { read, httpError, password, id, route } from './validation.js';

const lifetimeSeconds = 8 * 60 * 60;
const cookieName = 'nimdanga_session';
const issuer = 'nimdanga-dairy';
const digest = (value) => createHash('sha256').update(value).digest('hex');
const dummyHash =
  '$2b$12$3EUulQ95NOhrDkLRsOJ3j.CE0BRVClp7iAy4tH0Bx98SE7In3YHMC';

export function validateAuthConfig() {
  if (Buffer.byteLength(process.env.JWT_SECRET || '') < 32)
    throw new Error('Set JWT_SECRET to a random value of at least 32 bytes.');
  const options = cookieOptions();
  if (!['strict', 'lax', 'none'].includes(options.sameSite))
    throw new Error('COOKIE_SAME_SITE must be strict, lax, or none.');
  if (
    (process.env.NODE_ENV === 'production' || options.sameSite === 'none') &&
    !options.secure
  )
    throw new Error(
      'Production and cross-site cookies require HTTPS and COOKIE_SECURE=true.',
    );
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure:
      process.env.COOKIE_SECURE === undefined
        ? process.env.NODE_ENV === 'production'
        : process.env.COOKIE_SECURE === 'true',
    sameSite: (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase(),
    path: '/',
  };
}

export function publicUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    login: user.login,
    role: user.role,
    memberId: user.memberId ? String(user.memberId) : null,
    canSell: Boolean(user.canSell),
    canWaste: Boolean(user.canWaste),
    active: user.active,
  };
}

export function authorize(...roles) {
  return (req, _res, next) =>
    roles.includes(req.user?.role)
      ? next()
      : next(
          httpError(403, 'Your account does not have access to this action.'),
        );
}

export const authenticate = route(async (req, res, next) => {
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith('Bearer ');
  const token = bearer ? authHeader.slice(7) : req.cookies?.[cookieName];
  if (!token) throw httpError(401, 'Please sign in.');
  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer,
      audience: bearer ? 'mobile' : 'browser',
    });
  } catch {
    throw httpError(401, 'Your session has ended. Please sign in again.');
  }
  const user = await User.findById(claims.sub);
  if (!user?.active || user.sessionVersion !== claims.version)
    throw httpError(401, 'Your session has ended. Please sign in again.');
  if (!bearer && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const supplied = Buffer.from(req.get('X-CSRF-Token') || '');
    const expected = Buffer.from(claims.csrf || '');
    if (
      !expected.length ||
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    )
      throw httpError(403, 'Please reload the page and try again.');
  }
  req.user = publicUser(user);
  req.csrf = claims.csrf;
  req.sessionVersion = claims.version;
  res.set('Cache-Control', 'no-store');
  next();
});

function sendSession(res, user, mobile = false) {
  validateAuthConfig();
  const csrfToken = randomBytes(24).toString('base64url');
  const accessToken = jwt.sign(
    { version: user.sessionVersion, csrf: csrfToken },
    process.env.JWT_SECRET,
    {
      algorithm: 'HS256',
      subject: String(user._id),
      issuer,
      audience: mobile ? 'mobile' : 'browser',
      expiresIn: lifetimeSeconds,
    },
  );
  res.set('Cache-Control', 'no-store');
  if (mobile)
    return res.json({
      user: publicUser(user),
      accessToken,
      expiresIn: lifetimeSeconds,
    });
  res.cookie(cookieName, accessToken, {
    ...cookieOptions(),
    maxAge: lifetimeSeconds * 1000,
  });
  return res.json({ user: publicUser(user), csrfToken });
}

const loginInput = z
  .object({
    login: z.string().trim().min(1).max(100),
    password: z.string().min(1).max(100),
  })
  .strict();
function signIn(mobile = false) {
  return route(async (req, res) => {
    if (!req.is('application/json'))
      throw httpError(415, 'Use a JSON request to sign in.');
    const input = read(loginInput, req.body);
    let user;
    if (/^nd-\d+$/i.test(input.login)) {
      const member = await Member.findOne({
        memberCode: input.login.toUpperCase(),
      }).select('userId');
      user = member
        ? await User.findById(member.userId).select('+passwordHash')
        : null;
    } else {
      const raw = input.login.toLowerCase();
      const normalized = /^[+\d\s()-]+$/.test(raw)
        ? raw.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
        : raw;
      user = await User.findOne({ login: raw }).select('+passwordHash');
      if (!user && normalized !== raw)
        user = await User.findOne({ login: normalized, role: 'member' }).select(
          '+passwordHash',
        );
    }
    const match = await bcrypt.compare(
      input.password,
      user?.passwordHash || dummyHash,
    );
    if (!match || !user?.active || !user.passwordHash)
      throw httpError(401, 'Your login or password is incorrect.');
    return sendSession(res, user, mobile);
  });
}

const resetInput = z
  .object({
    token: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/, 'The reset code is invalid.'),
    newPassword: password,
  })
  .strict();
const changeInput = z
  .object({
    currentPassword: z.string().min(1).max(100),
    newPassword: password,
  })
  .strict();

export function mountAuth(router) {
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { error: 'Too many attempts. Please try again in 15 minutes.' },
  });
  router.post('/auth/login', limiter, signIn());
  router.post('/auth/mobile-login', limiter, signIn(true));
  router.get('/auth/me', authenticate, (req, res) =>
    res.json({ user: req.user, csrfToken: req.csrf }),
  );
  router.post(
    '/auth/logout',
    authenticate,
    route(async (req, res) => {
      await User.updateOne(
        { _id: req.user.id, sessionVersion: req.sessionVersion },
        { $inc: { sessionVersion: 1 } },
      );
      res.clearCookie(cookieName, cookieOptions()).status(204).end();
    }),
  );
  router.post(
    '/auth/change-password',
    authenticate,
    limiter,
    route(async (req, res) => {
      const input = read(changeInput, req.body);
      const user = await User.findById(req.user.id).select('+passwordHash');
      if (
        !user?.passwordHash ||
        !(await bcrypt.compare(input.currentPassword, user.passwordHash))
      )
        throw httpError(400, 'The current password is incorrect.');
      const passwordHash = await bcrypt.hash(input.newPassword, 12);
      const updated = await transaction(async (session) => {
        const changed = await User.findOneAndUpdate(
          { _id: user.id, sessionVersion: req.sessionVersion },
          {
            $set: { passwordHash },
            $unset: { resetHash: '', resetExpiresAt: '' },
            $inc: { sessionVersion: 1 },
          },
          { new: true, session },
        );
        if (!changed)
          throw httpError(409, 'Your account changed. Sign in and try again.');
        await audit(req.user, 'Changed password', 'User', user.id, '', session);
        return changed;
      });
      sendSession(
        res,
        updated,
        req.headers.authorization?.startsWith('Bearer '),
      );
    }),
  );
  router.post(
    '/users/:id/reset-token',
    authenticate,
    authorize('admin'),
    route(async (req, res) => {
      const userId = id(req.params.id);
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      await transaction(async (session) => {
        const changed = await User.findOneAndUpdate(
          { _id: userId, active: true },
          { resetHash: digest(token), resetExpiresAt: expiresAt },
          { session },
        );
        if (!changed) throw httpError(404, 'Active account not found.');
        await audit(
          req.user,
          'Issued password reset',
          'User',
          userId,
          '',
          session,
        );
      });
      res.json({ token, expiresAt });
    }),
  );
  router.post(
    '/auth/reset-password',
    limiter,
    route(async (req, res) => {
      const input = read(resetInput, req.body);
      const filter = {
        resetHash: digest(input.token),
        resetExpiresAt: { $gt: new Date() },
        active: true,
      };
      if (!(await User.exists(filter)))
        throw httpError(400, 'Your reset code is invalid or has expired.');
      const passwordHash = await bcrypt.hash(input.newPassword, 12);
      await transaction(async (session) => {
        const user = await User.findOneAndUpdate(
          { ...filter, resetExpiresAt: { $gt: new Date() } },
          {
            $set: { passwordHash },
            $unset: { resetHash: '', resetExpiresAt: '' },
            $inc: { sessionVersion: 1 },
          },
          { session },
        );
        if (!user)
          throw httpError(400, 'Your reset code is invalid or has expired.');
        await audit(
          publicUser(user),
          'Reset password',
          'User',
          user.id,
          '',
          session,
        );
      });
      res.clearCookie(cookieName, cookieOptions()).status(204).end();
    }),
  );
}
