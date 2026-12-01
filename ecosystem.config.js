// pm2 process file. The deploy job copies the app to ~/gym-app and runs
//   pm2 start ecosystem.config.js
// so both servers always run the same two processes with the same settings.
const path = require('path');

module.exports = {
  apps: [
    {
      name: 'backend',
      cwd: path.join(__dirname, 'backend'),
      script: 'server.js', // reads backend/.env (written by the deploy job from the PROD secret)
      env: { NODE_ENV: 'production' },
      max_memory_restart: '300M',
    },
    {
      name: 'frontend',
      script: 'serve', // pm2's built-in static file server for the React build
      env: {
        PM2_SERVE_PATH: path.join(__dirname, 'frontend', 'build'),
        PM2_SERVE_PORT: 3000,
        PM2_SERVE_SPA: 'true',
        PM2_SERVE_HOMEPAGE: '/index.html',
      },
    },
  ],
};
