import 'dotenv/config';

import { initFirebase } from './src/config/firebase';
import { createApp } from './src/app';

const PORT = process.env.PORT || 3000;

try {
  initFirebase();
} catch (error) {
  console.error('Error initializing Firebase Admin SDK:', error);
  process.exit(1);
}

createApp().listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

// Graceful shutdown
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down gracefully`);
    process.exit(0);
  });
}
