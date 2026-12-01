const mongoose = require('mongoose');
const { instanceInfo } = require('../services/instance/InstanceInfo');

const DB_STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

// GET /api/health  (public)
// Used by the load balancer's health check and to show which EC2 instance
// answered a request (the instance ID and Availability Zone differ per server).
const getHealth = async (req, res) => {
  const instance = await instanceInfo.get();
  return res.json({
    status: 'ok',
    instance,
    database: DB_STATES[mongoose.connection.readyState] || 'unknown',
    uptimeSeconds: Math.round(process.uptime()),
    time: new Date().toISOString(),
  });
};

module.exports = { getHealth };
