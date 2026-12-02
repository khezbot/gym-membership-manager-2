const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const connectDB = require('./config/db');
const { getHealth } = require('./controllers/healthController');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { ExpiryScheduler } = require('./services/expiry/ExpiryScheduler');

dotenv.config();

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', getHealth);
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/plans', require('./routes/planRoutes'));
app.use('/api/memberships', require('./routes/membershipRoutes'));

// Must stay after the routers: unknown /api paths, then the error handler.
app.use('/api', notFound);
app.use(errorHandler);

if (require.main === module) {
  if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is not set. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }
  connectDB();
  ExpiryScheduler.getInstance().start(); // FR-09: expiry check now and every hour
  const PORT = process.env.PORT || 5001;
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

module.exports = app;
