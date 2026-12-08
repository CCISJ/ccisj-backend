import { Router } from 'express';

import { requireAdmin, requireAuth } from '@/middlewares/auth.middleware';

import {
  create,
  getAll,
  getMine,
  getPendingPopups,
  markAllAsRead,
  markAsRead,
  markPopupAsSeen,
} from './notification.controller';

const router = Router();

// Ver todas las notificaciones enviadas y crear nuevas es tarea del
// administrador; cada usuario consulta y marca solo las que recibió.
router.get('/', requireAuth, requireAdmin, getAll);

router.get('/recibidas', requireAuth, getMine);

router.get('/emergentes', requireAuth, getPendingPopups);

router.post('/', requireAuth, requireAdmin, create);

router.patch('/leidas', requireAuth, markAllAsRead);

router.patch('/:id/leida', requireAuth, markAsRead);

router.patch('/:id/emergente-vista', requireAuth, markPopupAsSeen);

export default router;
