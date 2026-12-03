import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { dataRoot, mongoBinaryOptions } from './local-mongo.js';
const dbPath = resolve(dataRoot, 'database');
mkdirSync(dbPath, { recursive: true });
const db = await MongoMemoryReplSet.create({
  binary: mongoBinaryOptions(),
  instanceOpts: [{ port: 27028, dbPath }],
  replSet: {
    name: 'rs0',
    count: 1,
    ip: '127.0.0.1',
    storageEngine: 'wiredTiger',
  },
});
console.log(
  'Local dairy database ready at 127.0.0.1:27028. Data is stored in .local/database.',
);
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  await db.stop({ doCleanup: false });
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
