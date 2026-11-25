'use strict';

const { createApp } = require('./app');

const PORT = Number(process.env.API_PORT || process.env.PORT || 3010);

const app = createApp();

app.listen(PORT, () => {
  console.log(`Onboarding API server listening on http://localhost:${PORT}`);
  console.log(`Health endpoint: GET http://localhost:${PORT}/api/health`);
  console.log(`Submissions endpoint: POST http://localhost:${PORT}/api/submissions`);
});

module.exports = { app };