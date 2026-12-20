import { app } from '../backend/src/app';

// Vercel serves the Express API under /api/* while the frontend is deployed
// from frontend/dist in the same project.
export default app;
