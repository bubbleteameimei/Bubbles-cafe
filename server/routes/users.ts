import { Router, Request, Response } from 'express';
import { db } from '../db';
import { users } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { adminEmails, invalidateUserTokens, verifyAuthToken } from '../auth-google';
import { deleteAccount, deletePersonalData, hasAdminPosts } from '../services/account-data';
import { sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';

export function registerUserRoutes() {
  const router = Router();

  // ---- the signed-in reader's own account (before /:id so "me" isn't read as an id) ----

  /** DELETE /api/users/me/data: delete reading history, bookmarks, votes and preferences. */
  router.delete('/me/data', verifyAuthToken, async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.userId as number;
      await deletePersonalData(userId);
      return res.json({ success: true });
    } catch (error) {
      console.error('Error deleting account data:', error);
      return res.status(500).json({ error: 'Failed to delete your data' });
    }
  });

  /** GET /api/users/me/export: everything the site stores about the reader, as JSON. */
  router.get('/me/export', verifyAuthToken, async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.userId as number;
      const rows = (r: any) => (Array.isArray(r) ? r : r?.rows ?? []);
      const [account] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!account) return res.status(404).json({ error: 'Account not found' });
      const { password_hash, ...profile } = account as any;
      const q = async (query: ReturnType<typeof sql>) => rows(await db.execute(query));
      const data = {
        exportedAt: new Date().toISOString(),
        profile,
        comments: await q(sql`SELECT id, post_id, content, created_at FROM comments WHERE user_id = ${userId} ORDER BY created_at`),
        bookmarks: await q(sql`SELECT * FROM bookmarks WHERE user_id = ${userId}`),
        readingProgress: await q(sql`SELECT * FROM reading_progress WHERE user_id = ${userId}`),
        likesAndDislikes: await q(sql`SELECT post_id, state, created_at FROM post_reactions WHERE user_key = ${`user:${userId}`}`),
        stories: await q(sql`SELECT id, title, slug, created_at FROM posts WHERE author_id = ${userId}`),
      };
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', 'attachment; filename="bubbles-cafe-my-data.json"');
      return res.json(data);
    } catch (error) {
      console.error('Error exporting account data:', error);
      return res.status(500).json({ error: 'Failed to export your data' });
    }
  });

  /** DELETE /api/users/me: permanently delete the reader's own account. */
  router.delete('/me', verifyAuthToken, async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.userId as number;
      const [account] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!account) return res.status(404).json({ error: 'Account not found' });
      if (adminEmails().includes(String(account.email).toLowerCase())) {
        return res.status(400).json({ error: "The site owner's account can't be deleted." });
      }
      if (await hasAdminPosts(userId)) {
        return res
          .status(400)
          .json({ error: 'This account published site stories. Ask the site owner to move them before deleting it.' });
      }
      await deleteAccount(account as any);
      invalidateUserTokens(userId);
      return res.json({ success: true });
    } catch (error) {
      console.error('Error deleting own account:', error);
      return res.status(500).json({ error: 'Failed to delete your account' });
    }
  });

  /**
   * GET /api/users/:id
   * Get user profile
   */
  router.get('/:id', async (req: Request, res: Response) => {
    try {
      const userId = parseInt(req.params.id);
      const user = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user.length) {
        return res.status(404).json({ error: 'User not found' });
      }

      // Public endpoint: only expose public profile fields (no email or provider metadata).
      const meta = (user[0].metadata ?? {}) as Record<string, any>;
      res.json({
        id: user[0].id,
        username: user[0].username,
        displayName: meta.displayName || meta.fullName || null,
        bio: meta.bio || null,
        avatar: meta.photoURL || meta.avatar || null,
        createdAt: user[0].createdAt,
      });
    } catch (error) {
      console.error('Error fetching user:', error);
      res.status(500).json({ error: 'Failed to fetch user' });
    }
  });

  /**
   * PATCH /api/users/:id
   * Update user profile (self or admin only)
   */
  router.patch('/:id', verifyAuthToken, async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.userId;
      const targetId = parseInt(req.params.id);
      const { username, metadata } = req.body;

      // Check authorization
      if (userId !== targetId && !(req as any).user.isAdmin) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      const user = await db
        .select()
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);

      if (!user.length) {
        return res.status(404).json({ error: 'User not found' });
      }

      const updated = await db
        .update(users)
        .set({
          username: username ?? user[0].username,
          // Merge so provider data (photoURL, socialId, ...) isn't wiped by partial updates.
          metadata: metadata && typeof metadata === 'object'
            ? { ...((user[0].metadata ?? {}) as Record<string, unknown>), ...metadata }
            : user[0].metadata,
        })
        .where(eq(users.id, targetId))
        .returning();

      const { password_hash, ...userWithoutPassword } = updated[0];
      res.json(userWithoutPassword);
    } catch (error) {
      console.error('Error updating user:', error);
      res.status(500).json({ error: 'Failed to update user' });
    }
  });

  /**
   * POST /api/users/:id/change-password
   * Change password (self only)
   */
  router.post('/:id/change-password', verifyAuthToken, async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user.userId;
      const targetId = parseInt(req.params.id);
      const { currentPassword, newPassword } = req.body;

      // Check authorization
      if (userId !== targetId) {
        return res.status(403).json({ error: 'Not authorized' });
      }

      if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      const user = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user.length) {
        return res.status(404).json({ error: 'User not found' });
      }

      // Verify current password
      const isMatch = await bcrypt.compare(currentPassword, user[0].password_hash);
      if (!isMatch) {
        return res.status(401).json({ error: 'Current password is incorrect' });
      }

      // Hash new password
      const newHash = await bcrypt.hash(newPassword, 10);

      await db
        .update(users)
        .set({ password_hash: newHash })
        .where(eq(users.id, userId));

      res.json({ success: true });
    } catch (error) {
      console.error('Error changing password:', error);
      res.status(500).json({ error: 'Failed to change password' });
    }
  });

  return router;
}
