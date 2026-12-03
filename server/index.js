import mongoose from 'mongoose';
import app from './app.js';
import { validateAuthConfig } from './core/auth.js';
validateAuthConfig();

if (!process.env.MONGODB_URI)
  throw new Error('Set MONGODB_URI in .env or run npm run local:setup.');
if (
  process.env.NODE_ENV === 'production' &&
  !process.env.CLIENT_ORIGIN?.startsWith('https://')
)
  throw new Error('Set CLIENT_ORIGIN to the public HTTPS address.');
await mongoose.connect(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 12000,
});
const hello = await mongoose.connection.db.admin().command({ hello: 1 });
if (!hello.setName && hello.msg !== 'isdbgrid')
  throw new Error(
    'MongoDB must support transactions. Use Atlas or a replica set.',
  );
await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
const server = app.listen(
  Number(process.env.PORT || 4000),
  process.env.HOST ||
    (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
  () => console.log('Nimdanga Dairy ready on port', server.address().port),
);
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  server.close(async () => {
    await mongoose.disconnect();
    process.exit(0);
  });
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
