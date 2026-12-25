require('dotenv').config();
const app = require('./app');
const { demoEnabled, resetToken, MIN_TOKEN_LENGTH } = require('./demo');

if (demoEnabled()) {
  console.warn('DEMO_MODE is on: one-click demo logins are open, and a reset wipes this database.');
  if (!resetToken()) console.warn(`DEMO_RESET_TOKEN is missing or shorter than ${MIN_TOKEN_LENGTH} characters: the nightly reset is off.`);
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`TransitOps API running on port ${PORT}`));
