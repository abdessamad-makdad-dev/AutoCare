import { Router } from 'express';
import { roleOf } from '../auth/identity.js';
import { requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Notification } from '../models/notification.js';
import { ServiceCenter } from '../models/service-center.js';

function present({ id, type, title, message, booking, createdAt, readAt }) {
  return { id, type, title, message, bookingId: String(booking), createdAt, readAt };
}

export function createNotificationRouter(config) {
  const router = Router();
  router.use(config.sessions.middleware, requireUser, sessionRequestPolicy(config));
  router.use(async (request, response, next) => {
    const manager = roleOf(request.user) === 'manager';
    const managerCenter = manager ? request.user.managedCenter : null;
    if (manager && (!managerCenter || !await ServiceCenter.exists({ _id: managerCenter }))) {
      return response.status(403).json({ message: 'Votre centre n’est pas disponible.' });
    }
    request.notificationScope = { recipient: request.user._id, managerCenter };
    next();
  });

  router.get('/', async (request, response) => {
    const scope = request.notificationScope;
    const [recent, unreadCount] = await Promise.all([
      Notification.find(scope).sort({ createdAt: -1, _id: -1 }).limit(30),
      Notification.countDocuments({ ...scope, readAt: null }),
    ]);
    response.json({ notifications: recent.map(present), unreadCount });
  });

  router.get('/unread-count', async (request, response) => {
    const unreadCount = await Notification.countDocuments({ ...request.notificationScope, readAt: null });
    response.json({ unreadCount });
  });

  router.patch('/read-all', async (request, response) => {
    const unread = { ...request.notificationScope, readAt: null };
    await Notification.updateMany(unread, { $set: { readAt: new Date() } });
    response.json({ unreadCount: await Notification.countDocuments(unread) });
  });

  router.patch('/:id/read', async (request, response) => {
    const { id } = request.params;
    if (!/^[0-9a-f]{24}$/i.test(id)) return response.status(400).json({ message: 'L’identifiant de notification est invalide.' });
    const scope = { ...request.notificationScope, _id: id };
    const notification = await Notification.findOneAndUpdate({ ...scope, readAt: null }, { $set: { readAt: new Date() } }, {
      returnDocument: 'after',
    }) ?? await Notification.findOne(scope);
    if (!notification) return response.status(404).json({ message: 'Cette notification est introuvable.' });
    response.json({ notification: present(notification) });
  });

  return router;
}
