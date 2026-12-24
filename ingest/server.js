import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import inventoryRoutes from './routes/inventory.js';
import authRoutes from './routes/auth.js';

const app = express();
const PORT = process.env.PORT || 3002;

app.use(cors());
app.use(express.json({ limit: '1mb' }));
// Express 5 leaves req.body undefined when there is no JSON body; routes expect an object.
app.use((req, _res, next) => {
  if (req.body === undefined) req.body = {};
  next();
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'ingest', date: new Date().toISOString() });
});

app.use('/v1/auth', authRoutes);
app.use('/v1/inventory', inventoryRoutes);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Ingest API running on port ${PORT}`);
});
