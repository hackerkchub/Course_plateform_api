import { Router } from 'express';
import { verifyMigrationHmac } from './migrations.hmac.js';
import {
  getInternalMigrationStatus,
  runInternalMigrations,
} from './migrations.controller.js';

const router = Router();

router.use(verifyMigrationHmac);

router.get('/status', getInternalMigrationStatus);
router.post('/run', runInternalMigrations);

export default router;
