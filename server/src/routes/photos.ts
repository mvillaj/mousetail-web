import { Router } from 'express';
import { db } from '../lib/db';
import { servePhoto } from '../lib/photos';

// Mounted ahead of the global limiter and Clerk, with its own photoLimiter.
export const photoRouter: Router = Router();

photoRouter.get('/:photoId', servePhoto(db));
