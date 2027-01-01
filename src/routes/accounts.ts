import express from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { validate } from '../middleware/validate';
import {
  accountParams,
  linkAccountBody,
  listAccountsQuery,
  preferredAccountBody,
  type LinkAccountBody,
  type ListAccountsQuery,
  type PreferredAccountBody,
} from '../schemas/accounts';
import {
  linkAccount,
  listAccounts,
  revokeAccountAccess,
  setPreferredAccount,
  unlinkAccount,
} from '../services/accounts';

const router = express.Router();

router.get(
  '/',
  validate({ query: listAccountsQuery }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as ListAccountsQuery;
    const result = await listAccounts(req.user!.uid, query);
    res.json({ success: true, ...result });
  })
);

router.post(
  '/link',
  validate({ body: linkAccountBody }),
  asyncHandler(async (req, res) => {
    const account = await linkAccount(req.user!.uid, req.body as LinkAccountBody);
    res.status(201).json({ success: true, account });
  })
);

router.put(
  '/preferred',
  validate({ body: preferredAccountBody }),
  asyncHandler(async (req, res) => {
    const { uid } = req.body as PreferredAccountBody;
    const preferredUid = await setPreferredAccount(req.user!.uid, uid);
    res.json({ success: true, preferredUid });
  })
);

router.post(
  '/:uid/revoke',
  validate({ params: accountParams }),
  asyncHandler(async (req, res) => {
    await revokeAccountAccess(
      { uid: req.user!.uid, admin: req.user!.admin },
      req.params.uid
    );
    res.json({ success: true });
  })
);

router.delete(
  '/:uid',
  validate({ params: accountParams }),
  asyncHandler(async (req, res) => {
    await unlinkAccount(req.user!.uid, req.params.uid);
    res.json({ success: true });
  })
);

export default router;
