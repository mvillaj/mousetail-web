import { Router } from 'express';
import { db } from '../lib/db';
import { servePhoto } from '../lib/photos';

/**
 * Bag photos, by their unguessable id. Mounted ahead of the global limiter and
 * of Clerk, with a limit of its own (photoLimiter), so a page full of photos
 * doesn't spend the API budget.
 */
export const photoRouter: Router = Router();

photoRouter.get('/:photoId', servePhoto(db));
