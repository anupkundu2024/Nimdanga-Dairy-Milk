import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, audit, getSettings, transaction } from '../core/models.js';
import {
  login as loginSchema,
  password as passwordSchema,
  read,
} from '../core/validation.js';

async function main() {
  if (!process.env.MONGODB_URI)
    throw new Error('Set MONGODB_URI before running admin setup.');
  const login = read(loginSchema, process.env.ADMIN_LOGIN);
  const password = read(passwordSchema, process.env.ADMIN_PASSWORD);
  const name = (process.env.ADMIN_NAME || 'Society Admin').trim();
  if (name.length < 2 || name.length > 100)
    throw new Error('Set ADMIN_NAME to 2–100 characters.');
  const recover = process.argv.includes('--recover');
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 12000,
  });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid')
    throw new Error(
      'Use MongoDB Atlas or a replica set to enable transactions.',
    );
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.init()),
  );
  const passwordHash = await bcrypt.hash(password, 12);
  const message = await transaction(async (session) => {
    const existing = await User.findOne({ role: 'admin' }).session(session);
    if (existing) {
      if (!recover) return 'The society admin already exists.';
      if (existing.login !== login)
        throw new Error(
          'ADMIN_LOGIN must match the current owner login for recovery.',
        );
      await User.updateOne(
        { _id: existing._id },
        {
          $set: { passwordHash, active: true },
          $unset: { resetHash: '', resetExpiresAt: '' },
          $inc: { sessionVersion: 1 },
        },
        { session },
      );
      await audit(
        null,
        'Recovered owner password from server console',
        'User',
        existing.id,
        '',
        session,
      );
      return 'The owner password was updated. Previous sessions have ended.';
    }
    if (recover)
      throw new Error('No owner exists. Run npm run admin to create one.');
    const [user] = await User.create(
      [{ name, login, role: 'admin', passwordHash }],
      { session },
    );
    await getSettings(session);
    await audit(null, 'Created society owner', 'User', user.id, '', session);
    return 'The society admin is ready. Sign in with your configured login and password.';
  });
  console.log(message);
}

try {
  await main();
} catch (error) {
  // MongoDB errors can contain the supplied connection string.
  console.error(
    error.name?.startsWith('Mongo')
      ? 'MongoDB setup failed. Check database access, the replica set, and the owner login.'
      : error.message,
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
