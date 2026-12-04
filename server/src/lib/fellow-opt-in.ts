import type { NextFunction, Response } from 'express';
import type { AuthedRequest } from './auth';

export const OPT_IN_REQUIRED =
  'The Fellow integration is off for your account. Turn it on from the Fellow page first.';

// The real enforcement; hidden client buttons are only courtesy. Mount after requireAuth.
export function fellowOptInGate(isOptedIn: (userId: string) => boolean) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.userId || !isOptedIn(req.userId)) {
      res.status(403).json({ error: OPT_IN_REQUIRED });
      return;
    }
    next();
  };
}
