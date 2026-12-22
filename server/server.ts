import { app } from './app.js';
import { initDatabase } from './db/database.js';
import { seedData } from './db/seed.js';

const PORT = process.env.PORT || 5001;

// Ensure database tables and seed records are present
initDatabase();
seedData();

app.listen(PORT, () => {
  console.log(`=================================================`);
  console.log(` Clinic server is running`);
  console.log(` URL: http://localhost:${PORT}`);
  console.log(` Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(` Dev OTP Mode: ${process.env.DEV_OTP === 'true' ? 'Active' : 'Disabled'}`);
  console.log(`=================================================`);
});

