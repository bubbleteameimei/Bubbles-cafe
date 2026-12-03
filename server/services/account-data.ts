/**
 * Removing a reader's data, for "Delete account data" and "Deactivate account" in their
 * settings, and for admins deleting a user.
 */
import { sql } from 'drizzle-orm';
import { db } from '../db';
import { createSupabaseServiceRoleClient } from '../utils/supabase';

type Tx = { execute: (q: ReturnType<typeof sql>) => Promise<unknown> };

/**
 * Their likes/dislikes: the per-story counters are lowered to match, then the votes go.
 * (Votes are stored per visitor key; a signed-in reader's key is `user:<id>`.)
 */
async function removeReactions(tx: Tx, userId: number) {
  const key = `user:${userId}`;
  await tx.execute(sql`
    UPDATE posts p SET
      likes_count = greatest(0, coalesce(p.likes_count, 0) - r.likes),
      dislikes_count = greatest(0, coalesce(p.dislikes_count, 0) - r.dislikes)
    FROM (
      SELECT post_id,
             count(*) FILTER (WHERE state = 'like')::int AS likes,
             count(*) FILTER (WHERE state = 'dislike')::int AS dislikes
      FROM post_reactions WHERE user_key = ${key} GROUP BY post_id
    ) r
    WHERE p.id = r.post_id
  `);
  await tx.execute(sql`DELETE FROM post_reactions WHERE user_key = ${key}`);
}

/** Reading history, bookmarks, votes, notifications and saved preferences. The account stays. */
export async function deletePersonalData(userId: number) {
  await db.transaction(async (tx: any) => {
    await removeReactions(tx, userId);
    for (const table of [
      'reading_progress',
      'bookmarks',
      'user_progress',
      'secret_progress',
      'reading_streaks',
      'user_notifications',
      'user_preferences',
      'user_notification_preferences',
      'user_privacy_settings',
    ]) {
      await tx.execute(sql`DELETE FROM ${sql.identifier(table)} WHERE user_id = ${userId}`);
    }
  });
}

/**
 * Delete the account. Their comments (and replies to them) and their community stories
 * are deleted with it; site stories they authored as an admin are handed to
 * `reassignAdminPostsTo` if given (otherwise they block the deletion).
 */
export async function deleteAccount(
  user: { id: number; email?: string | null; metadata?: unknown },
  opts: { reassignAdminPostsTo?: number } = {},
) {
  // The sign-in record to remove: stored on newer accounts, otherwise found by email.
  let supabaseId: string | null = ((user.metadata as any)?.supabaseId as string) || null;
  if (!supabaseId && user.email) {
    try {
      const res: any = await db.execute(sql`SELECT id FROM auth.users WHERE lower(email) = lower(${user.email}) LIMIT 1`);
      const rows = Array.isArray(res) ? res : res?.rows ?? [];
      supabaseId = rows[0]?.id ? String(rows[0].id) : null;
    } catch (e) {
      console.warn('Could not look up the sign-in record by email:', e);
    }
  }

  await db.transaction(async (tx: any) => {
    await removeReactions(tx, user.id);
    if (opts.reassignAdminPostsTo) {
      await tx.execute(sql`UPDATE posts SET author_id = ${opts.reassignAdminPostsTo} WHERE author_id = ${user.id}`);
    } else {
      await tx.execute(sql`DELETE FROM posts WHERE author_id = ${user.id} AND coalesce("isAdminPost", false) = false`);
    }
    await tx.execute(sql`DELETE FROM comments WHERE user_id = ${user.id}`);
    // Tables whose link to users doesn't cascade.
    await tx.execute(sql`DELETE FROM author_stats WHERE author_id = ${user.id}`);
    await tx.execute(sql`DELETE FROM reading_streaks WHERE user_id = ${user.id}`);
    await tx.execute(sql`DELETE FROM user_preferences WHERE user_id = ${user.id}`);
    await tx.execute(sql`DELETE FROM users WHERE id = ${user.id}`);
  });

  // Their sign-in record (Google or email), so the address can't sign straight back in
  // to an empty account. Best effort: the site account is already gone.
  if (supabaseId) {
    try {
      await createSupabaseServiceRoleClient().auth.admin.deleteUser(supabaseId);
    } catch (e) {
      console.warn('Could not delete Supabase auth user:', e);
    }
  }
}

/** Does this user still author site stories (as an admin)? Those can't be deleted with them. */
export async function hasAdminPosts(userId: number): Promise<boolean> {
  const res: any = await db.execute(
    sql`SELECT 1 FROM posts WHERE author_id = ${userId} AND coalesce("isAdminPost", false) = true LIMIT 1`,
  );
  const rows = Array.isArray(res) ? res : res?.rows ?? [];
  return rows.length > 0;
}
