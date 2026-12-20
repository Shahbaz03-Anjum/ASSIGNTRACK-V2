import cors from 'cors';
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT, corsOrigins } from './lib/config.js';
import { fail } from './lib/http.js';
import { closeStore, now } from './lib/store.js';
import { securityHeaders } from './lib/security.js';
import './lib/views.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { commonRoutes } from './routes/common.js';
import { facultyRoutes } from './routes/faculty.js';
import { featuresRouter } from './routes/features.js';
import { studentRoutes } from './routes/student.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use(securityHeaders);
app.use(cors({ origin: (origin, callback) => callback(null, !origin || corsOrigins.includes(origin)) }));
app.use(express.json({ limit: '1mb' }));
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const hasFrontend = fs.existsSync(path.join(distDir, 'index.html'));
app.get('/', (_req, res, next) => (hasFrontend ? next() : res.json({ name: 'AssignTrack API', status: 'ok', frontend: 'http://localhost:5173', health: '/api/health' })));
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'assigntrack-api', timestamp: now() }));

app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api', featuresRouter);

app.use(studentRoutes);
app.use(facultyRoutes);
app.use(commonRoutes);
// When the frontend has been built (npm run build), serve it from the same server so one process runs everything.
if (hasFrontend) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use((error, _req, res, next) => {
  void next;
  if (error instanceof multer.MulterError) return fail(res, 400, 'The uploaded file is too large.');
  return fail(res, 500, 'Unexpected server error.');
});
export default app;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const httpServer = app.listen(PORT, '0.0.0.0', () => console.log(`AssignTrack API running on http://0.0.0.0:${PORT}`));
  const shutdown = () => { httpServer.close(); closeStore().finally(() => process.exit(0)); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
