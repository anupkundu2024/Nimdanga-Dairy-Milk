import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { dataRoot, mongoBinaryOptions } from '../../scripts/local-mongo.js';
import { User } from '../core/models.js';
let db;
export async function startTestDb() {
  process.env.JWT_SECRET = randomBytes(40).toString('hex');
  const dir = resolve(dataRoot, 'test-databases');
  mkdirSync(dir, { recursive: true });
  const dbPath = mkdtempSync(join(dir, 'run-'));
  db = await MongoMemoryReplSet.create({
    binary: mongoBinaryOptions(),
    instanceOpts: [{ dbPath }],
    replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(db.getUri('nimdanga_test'));
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.init()),
  );
  return db;
}
export async function stopTestDb() {
  await mongoose.disconnect();
  if (db) await db.stop({ doCleanup: true, force: true });
}
export async function createTestAdmin() {
  const password = randomBytes(18).toString('hex');
  await User.create({
    name: 'Test owner',
    role: 'admin',
    login: 'test-owner',
    passwordHash: await bcrypt.hash(password, 4),
  });
  return { login: 'test-owner', password };
}
