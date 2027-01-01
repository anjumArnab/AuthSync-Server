import express from 'express';
import admin from 'firebase-admin';
import { asyncHandler } from '../lib/asyncHandler';
import { HttpError } from '../lib/httpError';
import verifyFirebaseToken from '../middleware/verifyFirebaseToken';
import { validate } from '../middleware/validate';
import { generateTokenBody, type GenerateTokenBody } from '../schemas/token';
import { profileParams } from '../schemas/profile';
import { generateCustomToken } from '../services/tokens';
import accountsRoutes from './accounts';

const router = express.Router();

// Every /api route requires a valid Firebase ID token.
router.use(verifyFirebaseToken);

router.use('/accounts', accountsRoutes);

// Generate a custom token for the caller's own UID or a linked account.
router.post(
  '/generateCustomToken',
  validate({ body: generateTokenBody }),
  asyncHandler(async (req, res) => {
    const { uid } = req.body as GenerateTokenBody;

    try {
      const result = await generateCustomToken(req.user!.uid, uid);

      console.log(`Custom token generated for user: ${uid} at ${new Date().toISOString()}`);

      res.json({
        success: true,
        ...result,
      });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      console.error('Error generating custom token:', error);
      res.status(500).json({
        error: 'Internal Server Error',
        message: 'Failed to generate custom token',
        details: process.env.NODE_ENV === 'development'
          ? error instanceof Error ? error.message : undefined
          : undefined,
      });
    }
  })
);

router.get('/userProfile/:uid', validate({ params: profileParams }), async (req, res) => {
  try {
    const { uid } = req.params;
    const user = req.user!;

    if (user.uid !== uid && !user.admin) {
      res.status(403).json({
        error: 'Forbidden',
        message: 'Access denied',
      });
      return;
    }

    const userRecord = await admin.auth().getUser(uid);

    res.json({
      success: true,
      user: {
        uid: userRecord.uid,
        email: userRecord.email,
        displayName: userRecord.displayName,
        photoURL: userRecord.photoURL,
        emailVerified: userRecord.emailVerified,
        creationTime: userRecord.metadata.creationTime,
        lastSignInTime: userRecord.metadata.lastSignInTime,
      },
    });
  } catch (error) {
    console.error('Error fetching user profile:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to fetch user profile',
    });
  }
});

export default router;
