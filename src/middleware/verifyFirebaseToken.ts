import type { NextFunction, Request, Response } from 'express';
import admin from 'firebase-admin';

async function verifyFirebaseToken(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Missing or invalid authorization header',
    });
    return;
  }

  try {
    const idToken = authHeader.slice('Bearer '.length);
    req.user = await admin.auth().verifyIdToken(idToken, true);
    next();
  } catch (error) {
    console.error('Token verification error:', error);
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Invalid or expired token',
    });
  }
}

export default verifyFirebaseToken;
