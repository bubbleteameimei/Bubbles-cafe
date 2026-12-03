import { pgTable, text, serial, integer, bigint, boolean, timestamp, index, unique, json, jsonb, decimal, doublePrecision, foreignKey, primaryKey } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Enhanced validation schemas for security
const emailSchema = z.string().email().min(1).max(255).transform(s => s.toLowerCase().trim());
const usernameSchema = z.string().min(2).max(50).regex(/^[a-zA-Z0-9_-]+$/, "Username can only contain letters, numbers, underscores, and hyphens");
const passwordSchema = z.string().min(8).max(128).regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, "Password must contain at least one lowercase letter, one uppercase letter, and one number");
const titleSchema = z.string().min(1).max(200).trim();
const contentSchema = z.string().min(1).max(50000).trim();
const slugSchema = z.string().min(1).max(255).regex(/^[a-zA-Z0-9-_]+$/, "Slug can only contain letters, numbers, hyphens, and underscores");

// Users table with social auth fields
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull(),
  email: text("email").notNull().unique(),
  password_hash: text("password_hash").notNull(),
  isAdmin: boolean("is_admin").default(false).notNull(),
  // Profile data stored in metadata
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow().notNull()
}, (table) => ({
  emailIdx: index("email_idx").on(table.email),
  usernameIdx: index("username_idx").on(table.username)
}));

// Enhanced validation for user operations
export const insertUserSchema = createInsertSchema(users, {
  email: emailSchema,
  username: usernameSchema,
  password_hash: z.string().min(1), // Already hashed
  metadata: z.record(z.string(), z.unknown()).optional().default({})
}).omit({
  id: true,
  createdAt: true
});

export const updateUserSchema = insertUserSchema.partial().omit({
  password_hash: true // Separate endpoint for password changes
});

// Legacy registration/login schemas (kept for backward compatibility; prefer registrationSchema/loginSchema below)
export const userRegistrationSchema = z.object({
  email: emailSchema,
  username: usernameSchema,
  password: passwordSchema
});

export const userLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  rememberMe: z.boolean().optional()
});

// Posts table - removed fear rating system
export const posts = pgTable("posts", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  excerpt: text("excerpt"),
  slug: text("slug").notNull().unique(),
  authorId: integer("author_id").references(() => users.id).notNull(),
  isSecret: boolean("is_secret").default(false).notNull(),
  isAdminPost: boolean("isAdminPost").default(false),
  matureContent: boolean("mature_content").default(false).notNull(),
  themeCategory: text("theme_category"),
  readingTimeMinutes: integer("reading_time_minutes"),
  likesCount: integer("likes_count").default(0),
  dislikesCount: integer("dislikes_count").default(0),
  baselineLikes: integer("baseline_likes").default(0),
  baselineDislikes: integer("baseline_dislikes").default(0),
  metadata: jsonb("metadata").default({}).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
}, (table) => ({
  // Indexes for frequently accessed columns
  authorIdIdx: index("post_author_idx").on(table.authorId),
  createdAtIdx: index("post_created_at_idx").on(table.createdAt),
  themeCategoryIdx: index("post_theme_category_idx").on(table.themeCategory),
  titleIdx: index("post_title_idx").on(table.title)
}));

// Enhanced validation for post operations
export const insertPostSchema = createInsertSchema(posts, {
  title: titleSchema,
  content: contentSchema,
  excerpt: z.string().max(500).trim().optional(),
  slug: slugSchema,
  authorId: z.number().int().positive(),
  themeCategory: z.string().max(50).optional(),
  readingTimeMinutes: z.number().int().min(1).max(999).optional(),
  metadata: z.record(z.string(), z.unknown()).optional().default({})
}).omit({
  id: true,
  createdAt: true,
  likesCount: true,
  dislikesCount: true
});

export const updatePostSchema = insertPostSchema.partial().omit({
  authorId: true, // Cannot change author
  slug: true // Cannot change slug after creation
});

// Author Stats - removed fear rating
export const authorStats = pgTable("author_stats", {
  id: serial("id").primaryKey(),
  authorId: integer("author_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  totalPosts: integer("total_posts").default(0).notNull(),
  totalLikes: integer("total_likes").default(0).notNull(),
  totalTips: decimal("total_tips", { precision: 14, scale: 2 }).default("0").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
}, (table) => ({
  authorUnique: unique("author_stats_author_unique").on(table.authorId)
}));

// Unified comments table with self-referencing structure
export const comments = pgTable("comments", {
  id: serial("id").primaryKey(),
  content: text("content").notNull(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }),
  parentId: integer("parent_id"), // Remove circular reference temporarily
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }), // Optional for anonymous users
  is_approved: boolean("is_approved").default(false).notNull(),
  edited: boolean("edited").default(false).notNull(),
  editedAt: timestamp("edited_at"),
  metadata: jsonb("metadata").default({}).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
}, (table) => {
  return {
    // Add the foreign key constraint after table creation
    parentIdFk: foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id]
    }),
    // Add performance indexes for frequently queried fields
    postIdIdx: index("comment_post_id_idx").on(table.postId),
    userIdIdx: index("comment_user_id_idx").on(table.userId),
    parentIdIdx: index("comment_parent_id_idx").on(table.parentId),
    createdAtIdx: index("comment_created_at_idx").on(table.createdAt),
    approvedIdx: index("comment_approved_idx").on(table.is_approved)
  };
});

// Enhanced validation for comment operations
export const insertCommentSchema = createInsertSchema(comments, {
  content: z.string().min(1).max(2000).trim(),
  postId: z.number().int().positive(),
  parentId: z.number().int().positive().optional(),
  userId: z.number().int().positive().optional(),
  metadata: z.record(z.string(), z.unknown()).optional().default({})
}).omit({
  id: true,
  createdAt: true,
  is_approved: true,
  edited: true,
  editedAt: true
});

export const updateCommentSchema = z.object({
  content: z.string().min(1).max(2000).trim()
});

// Keeping this for backwards compatibility, will be deprecated
export const commentReplies = comments;

// Add comment reactions table
export const commentReactions = pgTable("comment_reactions", {
  id: serial("id").primaryKey(),
  commentId: integer("comment_id").references(() => comments.id).notNull(),
  userId: text("user_id").notNull(),
  emoji: text("emoji").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
}, (table) => ({
  userReactionUnique: unique().on(table.commentId, table.userId, table.emoji)
}));

// Update comment votes table
export const commentVotes = pgTable("comment_votes", {
  id: serial("id").primaryKey(),
  commentId: integer("comment_id").references(() => comments.id).notNull(),
  userId: text("user_id").notNull(),
  isUpvote: boolean("is_upvote").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
}, (table) => ({
  userVoteUnique: unique().on(table.commentId, table.userId)
}));

// Story reactions: one row per (post, visitor). user_key is "user:<id>" or
// "anon:<cookie id>". posts.likes_count / dislikes_count are recomputed from it.
export const postReactions = pgTable("post_reactions", {
  postId: bigint("post_id", { mode: "number" }).references(() => posts.id, { onDelete: "cascade" }).notNull(),
  userKey: text("user_key").notNull(),
  state: text("state").notNull(), // 'like' | 'dislike'
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  pk: primaryKey({ columns: [table.postId, table.userKey] })
}));

// Reading Progress
export const readingProgress = pgTable("reading_progress", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  progress: decimal("progress").notNull(),
  lastReadAt: timestamp("last_read_at").defaultNow().notNull()
}, (table) => ({
  userPostUnique: unique("reading_progress_user_post_unique").on(table.userId, table.postId)
}));

// Secret Progress
export const secretProgress = pgTable("secret_progress", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  discoveryDate: timestamp("discovery_date").defaultNow().notNull()
});

// Contact Messages
export const contactMessages = pgTable("contact_messages", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Newsletter subscribers table
export const newsletterSubscriptions = pgTable("newsletter_subscriptions", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  status: text("status").default("active").notNull(), // active, unsubscribed, bounced
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// Sessions
export const sessions = pgTable("sessions", {
  id: serial("id").primaryKey(),
  token: text("token").notNull().unique(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  lastAccessedAt: timestamp("last_accessed_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Password Reset Tokens
export const resetTokens = pgTable("reset_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  used: boolean("used").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Keep post likes table intact
export const postLikes = pgTable("post_likes", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  isLike: boolean("is_like").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Writing Challenges
export const writingChallenges = pgTable("writing_challenges", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Challenge Entries
export const challengeEntries = pgTable("challenge_entries", {
  id: serial("id").primaryKey(),
  challengeId: integer("challenge_id").references(() => writingChallenges.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  content: text("content").notNull(),
  submissionDate: timestamp("submission_date").defaultNow().notNull()
});

// Content Protection
export const contentProtection = pgTable("content_protection", {
  id: serial("id").primaryKey(),
  content: text("content").notNull(),
  hash: text("hash").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Reported Content
export const reportedContent = pgTable("reported_content", {
  id: serial("id").primaryKey(),
  contentType: text("content_type").notNull(),
  contentId: integer("content_id").notNull(),
  reporterId: integer("reporter_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  reason: text("reason").notNull(),
  status: text("status").default("pending").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Author Tips
export const authorTips = pgTable("author_tips", {
  id: serial("id").primaryKey(),
  authorId: integer("author_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  currency: text("currency").default("USD"),
  status: text("status").default("pending"), // pending, succeeded, failed
  providerId: text("provider_id"),
  message: text("message"),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Webhooks
export const webhooks = pgTable("webhooks", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  events: text("events").array().notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Analytics
export const analytics = pgTable("analytics", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  pageViews: integer("page_views").default(0).notNull(),
  uniqueVisitors: integer("unique_visitors").default(0).notNull(),
  averageReadTime: doublePrecision("average_read_time").default(0).notNull(),
  bounceRate: doublePrecision("bounce_rate").default(0).notNull(),
  deviceStats: jsonb("device_stats").default({}).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
}, (table) => ({
  // Add indexes for analytics queries
  postIdIdx: index("analytics_post_id_idx").on(table.postId),
  updatedAtIdx: index("analytics_updated_at_idx").on(table.updatedAt),
  postIdUnique: unique("analytics_post_id_unique").on(table.postId)
}));

// Add performance metrics table definition after the analytics table
export const performanceMetrics = pgTable("performance_metrics", {
  id: serial("id").primaryKey(),
  metricName: text("metric_name").notNull(),
  value: doublePrecision("value").notNull(),
  identifier: text("identifier").notNull(),
  navigationType: text("navigation_type"),
  timestamp: timestamp("timestamp").defaultNow().notNull(),
  url: text("url").notNull(),
  userAgent: text("user_agent"),
}, (table) => ({
  metricNameIdx: index("performance_metrics_metric_idx").on(table.metricName),
  timestampIdx: index("performance_metrics_timestamp_idx").on(table.timestamp),
  identifierIdx: index("performance_metrics_identifier_idx").on(table.identifier)
}));

// Activity Logs
export const activityLogs = pgTable("activity_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  details: jsonb("details").default({}).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// Site Settings
export const siteSettings = pgTable("site_settings", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  category: text("category").notNull(),
  description: text("description"),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// Admin Notifications
export const adminNotifications = pgTable("admin_notifications", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  type: text("type").notNull(), // 'info', 'warning', 'error'
  isRead: boolean("is_read").default(false).notNull(),
  priority: integer("priority").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// User Notifications (for user-facing in-app notifications)
export const userNotifications = pgTable("user_notifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  type: text("type").notNull(), // 'story', 'comment', 'system'
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  data: jsonb("data").default({}),
  createdAt: timestamp("created_at").defaultNow().notNull()
}, (table) => ({
  userIdx: index("user_notifications_user_idx").on(table.userId),
  readIdx: index("user_notifications_read_idx").on(table.isRead)
}));

// Achievement system tables removed

export const userProgress = pgTable("user_progress", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  progressType: text("progress_type").notNull(), // 'reading' or 'writing'
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }),
  progress: decimal("progress").notNull(),
  lastActivityAt: timestamp("last_activity_at").defaultNow().notNull()
}, (table) => ({
  userTypePostUnique: unique("user_progress_user_type_post_unique").on(
    table.userId,
    table.progressType,
    table.postId
  ),
  userTypeIdx: index("user_progress_user_type_idx").on(table.userId, table.progressType)
}));

export const siteAnalytics = pgTable("site_analytics", {
  id: serial("id").primaryKey(),
  identifier: text("identifier").notNull(),
  timestamp: timestamp("timestamp").defaultNow().notNull(),
  pageViews: integer("page_views").default(0).notNull(),
  uniqueVisitors: integer("unique_visitors").default(0).notNull(),
  averageReadTime: doublePrecision("average_read_time").default(0).notNull(),
  bounceRate: doublePrecision("bounce_rate").default(0).notNull(),
  deviceStats: jsonb("device_stats").default({}).notNull()
}, (table) => ({
  identifierIdx: index("site_analytics_identifier_idx").on(table.identifier),
  timestampIdx: index("site_analytics_timestamp_idx").on(table.timestamp)
}));

// Story Bookmarks
export const bookmarks = pgTable("bookmarks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  notes: text("notes"), // Optional user notes about the bookmark
  lastPosition: text("last_position").default("0").notNull(), // Reading position
  tags: text("tags").array(), // User-defined tags for organizing bookmarks
}, (table) => ({
  userPostUnique: unique().on(table.userId, table.postId), // A user can bookmark a post only once
  // Add indexes for better performance
  userIdIdx: index("bookmark_user_id_idx").on(table.userId),
  postIdIdx: index("bookmark_post_id_idx").on(table.postId),
  createdAtIdx: index("bookmark_created_at_idx").on(table.createdAt)
}));

// User Feedback
export const userFeedback = pgTable("user_feedback", {
  id: serial("id").primaryKey(),
  type: text("type").default("general").notNull(), // general, bug, feature, etc.
  content: text("content").notNull(),
  // rating field removed
  page: text("page").default("unknown"),
  status: text("status").default("pending").notNull(), // pending, reviewed, resolved, rejected
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }), // Optional, as feedback can be anonymous
  browser: text("browser").default("unknown"),
  operatingSystem: text("operating_system").default("unknown"),
  screenResolution: text("screen_resolution").default("unknown"),
  userAgent: text("user_agent").default("unknown"),
  category: text("category").default("general"),
  metadata: jsonb("metadata").default({}), // For storing additional info
  createdAt: timestamp("created_at").defaultNow().notNull()
});

// User Privacy Settings
export const userPrivacySettings = pgTable("user_privacy_settings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull().unique(),
  profileVisible: boolean("profile_visible").default(true).notNull(),
  shareReadingHistory: boolean("share_reading_history").default(false).notNull(),
  anonymousCommenting: boolean("anonymous_commenting").default(false).notNull(),
  twoFactorAuthEnabled: boolean("two_factor_auth_enabled").default(false).notNull(),
  loginNotifications: boolean("login_notifications").default(true).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});

// User Notification Preferences (persisted preferences for notifications)
export const userNotificationPreferences = pgTable("user_notification_preferences", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull().unique(),
  storyUpdates: boolean("story_updates").default(true).notNull(),
  communityActivity: boolean("community_activity").default(true).notNull(),
  securityAlerts: boolean("security_alerts").default(true).notNull(),
  readingReminders: boolean("reading_reminders").default(false).notNull(),
  recommendations: boolean("recommendations").default(true).notNull(),
  preferredTime: text("preferred_time"),
  timezone: text("timezone"),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
});


// Update login schema to use email instead of username
export const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

export type LoginCredentials = z.infer<typeof loginSchema>;

// Enhanced registration schema with password confirmation
export const registrationSchema = z.object({
  username: z.string().min(1, "Username is required"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  confirmPassword: z.string().min(1, "Please confirm your password"),
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords do not match",
  path: ["confirmPassword"],
});

// Use the insertUserSchema from above (already defined at line 30)

// Update PostMetadata type to include WordPress fields
export type PostMetadata = {
  isCommunityPost?: boolean;
  isApproved?: boolean;
  isAdminPost?: boolean; // Added to explicitly mark admin posts
  isHidden?: boolean; // Added to control visibility
  status?: 'pending' | 'approved' | 'publish';
  triggerWarnings?: string[];
  themeCategory?: string;
  themeIcon?: string; // Added explicit support for themeIcon in metadata
  // WordPress specific fields
  wordpressId?: number;
  modified?: string;
  type?: string;
  originalAuthor?: number;
  featuredMedia?: number;
  categories?: number[];
  [key: string]: any; // Allow for any additional properties
};

// Use the insertPostSchema from above (already defined at line 82)

// Use the insertCommentSchema from above (already defined at line 142)
export const insertCommentReactionSchema = createInsertSchema(commentReactions).omit({ id: true, createdAt: true });
export const insertCommentVoteSchema = createInsertSchema(commentVotes).omit({ id: true, createdAt: true });
export type CommentReaction = typeof commentReactions.$inferSelect;
export type InsertCommentReaction = z.infer<typeof insertCommentReactionSchema>;
export type CommentVote = typeof commentVotes.$inferSelect;
export type InsertCommentVote = z.infer<typeof insertCommentVoteSchema>;


export const insertProgressSchema = createInsertSchema(readingProgress).omit({ id: true });
export type InsertProgress = z.infer<typeof insertProgressSchema>;
export type ReadingProgress = typeof readingProgress.$inferSelect;

export const insertSecretProgressSchema = createInsertSchema(secretProgress).omit({ id: true, discoveryDate: true });
export type InsertSecretProgress = z.infer<typeof insertSecretProgressSchema>;
export type SecretProgress = typeof secretProgress.$inferSelect;

export const insertContactMessageSchema = createInsertSchema(contactMessages).omit({ id: true, createdAt: true }).extend({
  metadata: z.record(z.string(), z.any()).optional()
});
export type InsertContactMessage = z.infer<typeof insertContactMessageSchema>;
export type ContactMessage = typeof contactMessages.$inferSelect;

// Newsletter subscription schema
export const insertNewsletterSubscriptionSchema = createInsertSchema(newsletterSubscriptions).omit({ 
  id: true, 
  createdAt: true, 
  updatedAt: true,
  status: true 
});
export type InsertNewsletterSubscription = z.infer<typeof insertNewsletterSubscriptionSchema>;
export type NewsletterSubscription = typeof newsletterSubscriptions.$inferSelect;

export const insertSessionSchema = createInsertSchema(sessions).omit({ id: true, createdAt: true });
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Session = typeof sessions.$inferSelect;

// Reset Token Schema
export const insertResetTokenSchema = createInsertSchema(resetTokens).omit({ id: true, createdAt: true });
export type InsertResetToken = z.infer<typeof insertResetTokenSchema>;
export type ResetToken = typeof resetTokens.$inferSelect;

export type PostLike = typeof postLikes.$inferSelect;

// Update the insert schema for comment replies
export const insertCommentReplySchema = createInsertSchema(commentReplies)
  .omit({ id: true, createdAt: true })
  .extend({
    content: z.string().min(3, "Reply must be at least 3 characters"),
    userId: z.number().nullable(),
    metadata: z.object({
      author: z.string(),
      isAnonymous: z.boolean().default(true),
      moderated: z.boolean().default(false),
      originalContent: z.string(),
      upvotes: z.number().default(0),
      downvotes: z.number().default(0),
      ownerKey: z.string().optional()
    })
  });

export type InsertCommentReply = z.infer<typeof insertCommentReplySchema>;
export type CommentReply = typeof commentReplies.$inferSelect;

export type AuthorStats = typeof authorStats.$inferSelect;

export const insertWritingChallengeSchema = createInsertSchema(writingChallenges).omit({ id: true, createdAt: true });
export type InsertWritingChallenge = z.infer<typeof insertWritingChallengeSchema>;
export type WritingChallenge = typeof writingChallenges.$inferSelect;

export const insertChallengeEntrySchema = createInsertSchema(challengeEntries).omit({ id: true, submissionDate: true });
export type InsertChallengeEntry = z.infer<typeof insertChallengeEntrySchema>;
export type ChallengeEntry = typeof challengeEntries.$inferSelect;

export const insertContentProtectionSchema = createInsertSchema(contentProtection).omit({ id: true, createdAt: true });
export type InsertContentProtection = z.infer<typeof insertContentProtectionSchema>;
export type ContentProtection = typeof contentProtection.$inferSelect;

export const insertReportedContentSchema = createInsertSchema(reportedContent).omit({ id: true, createdAt: true });
export type InsertReportedContent = z.infer<typeof insertReportedContentSchema>;
export type ReportedContent = typeof reportedContent.$inferSelect;

export const insertAuthorTipSchema = createInsertSchema(authorTips).omit({ id: true, createdAt: true });
export type InsertAuthorTip = z.infer<typeof insertAuthorTipSchema>;
export type AuthorTip = typeof authorTips.$inferSelect;

export const insertWebhookSchema = createInsertSchema(webhooks).omit({ id: true, createdAt: true });
export type InsertWebhook = z.infer<typeof insertWebhookSchema>;
export type Webhook = typeof webhooks.$inferSelect;

export type Analytics = typeof analytics.$inferSelect;

export const insertActivityLogSchema = createInsertSchema(activityLogs).omit({ id: true, createdAt: true });
export type InsertActivityLog = z.infer<typeof insertActivityLogSchema>;
export type ActivityLog = typeof activityLogs.$inferSelect;

export const insertSiteSettingSchema = createInsertSchema(siteSettings).omit({ id: true, updatedAt: true });
export type InsertSiteSetting = z.infer<typeof insertSiteSettingSchema>;
export type SiteSetting = typeof siteSettings.$inferSelect;

export const insertAdminNotificationSchema = createInsertSchema(adminNotifications).omit({ id: true, createdAt: true });
export type InsertAdminNotification = z.infer<typeof insertAdminNotificationSchema>;
export type AdminNotification = typeof adminNotifications.$inferSelect;

// User notifications insert schema/types
export const insertUserNotificationSchema = createInsertSchema(userNotifications).omit({ id: true, createdAt: true });
export type InsertUserNotification = z.infer<typeof insertUserNotificationSchema>;
export type UserNotification = typeof userNotifications.$inferSelect;

// Add new insert schemas and types
// Achievement system schemas removed

export const insertUserProgressSchema = createInsertSchema(userProgress).omit({ 
  id: true,
  lastActivityAt: true 
});

export const insertSiteAnalyticsSchema = createInsertSchema(siteAnalytics).omit({ 
  id: true,
  timestamp: true 
});

// Streak-related schemas removed

// Achievement types removed

export type UserProgress = typeof userProgress.$inferSelect;
export type InsertUserProgress = z.infer<typeof insertUserProgressSchema>;

export type SiteAnalytics = typeof siteAnalytics.$inferSelect;
export type InsertSiteAnalytics = z.infer<typeof insertSiteAnalyticsSchema>;

// Streak types removed (previously for backward compatibility)
// Define custom streak type replacements as needed
export type ReadingStreak = {
  id: number;
  userId: number;
  currentStreak: number;
  longestStreak: number;
  lastActivityAt: Date;
};
export type InsertReadingStreak = Omit<ReadingStreak, 'id' | 'lastActivityAt'>;
export type WriterStreak = ReadingStreak;
export type InsertWriterStreak = InsertReadingStreak;

// Update CommentMetadata interface
export interface CommentMetadata {
  moderated?: boolean;
  originalContent?: string;
  editHistory?: Array<{
    content: string;
    editedAt: string;
  }>;
  isAnonymous?: boolean;
  author?: string;
  upvotes?: number;
  downvotes?: number;
  replyCount?: number;
  sanitized?: boolean; // Flag to indicate content was sanitized
  // Optional inline selection anchor for highlighted text ranges
  selectionAnchor?: {
    startOffset: number;
    endOffset: number;
    paragraphIndex?: number;
    text?: string;
  };
}

// Add insert schema and types for performance metrics
export const insertPerformanceMetricSchema = createInsertSchema(performanceMetrics).omit({ 
  id: true,
  timestamp: true 
});

export type InsertPerformanceMetric = z.infer<typeof insertPerformanceMetricSchema>;
export type PerformanceMetric = typeof performanceMetrics.$inferSelect;

// Bookmark schema and types
export const insertBookmarkSchema = createInsertSchema(bookmarks).omit({ 
  id: true, 
  createdAt: true 
});
export type InsertBookmark = z.infer<typeof insertBookmarkSchema>;
export type Bookmark = typeof bookmarks.$inferSelect;

// User Feedback schema and types
export const insertUserFeedbackSchema = createInsertSchema(userFeedback).omit({ 
  id: true, 
  createdAt: true 
}).extend({
  browser: z.string().optional(),
  operatingSystem: z.string().optional(),
  screenResolution: z.string().optional(),
  userAgent: z.string().optional()
});
export type InsertUserFeedback = z.infer<typeof insertUserFeedbackSchema>;
export type UserFeedback = typeof userFeedback.$inferSelect;

// Define relations between tables
export const usersRelations = relations(users, ({ many }) => ({
  posts: many(posts),
  comments: many(comments),
  bookmarks: many(bookmarks),
  sessions: many(sessions),
  resetTokens: many(resetTokens),
  postLikes: many(postLikes),
  challengeEntries: many(challengeEntries),
  authorTips: many(authorTips),
  activityLogs: many(activityLogs),
  userProgress: many(userProgress),
  userFeedback: many(userFeedback),
  authorStats: many(authorStats),
  readingProgress: many(readingProgress),
  secretProgress: many(secretProgress),
  reportedContent: many(reportedContent),
  userPrivacySettings: many(userPrivacySettings),
}));

export const postsRelations = relations(posts, ({ one, many }) => ({
  author: one(users, {
    fields: [posts.authorId],
    references: [users.id],
  }),
  comments: many(comments),
  bookmarks: many(bookmarks),
  postLikes: many(postLikes),
  analytics: many(analytics),
  readingProgress: many(readingProgress),
  secretProgress: many(secretProgress),
  userProgress: many(userProgress),
}));

export const commentsRelations = relations(comments, ({ one, many }) => ({
  post: one(posts, {
    fields: [comments.postId],
    references: [posts.id],
  }),
  user: one(users, {
    fields: [comments.userId],
    references: [users.id],
  }),
  parent: one(comments, {
    fields: [comments.parentId],
    references: [comments.id],
  }),
  replies: many(comments),
  reactions: many(commentReactions),
  votes: many(commentVotes),
}));

export const bookmarksRelations = relations(bookmarks, ({ one }) => ({
  user: one(users, {
    fields: [bookmarks.userId],
    references: [users.id],
  }),
  post: one(posts, {
    fields: [bookmarks.postId],
    references: [posts.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const resetTokensRelations = relations(resetTokens, ({ one }) => ({
  user: one(users, {
    fields: [resetTokens.userId],
    references: [users.id],
  }),
}));

export const postLikesRelations = relations(postLikes, ({ one }) => ({
  post: one(posts, {
    fields: [postLikes.postId],
    references: [posts.id],
  }),
  user: one(users, {
    fields: [postLikes.userId],
    references: [users.id],
  }),
}));

export const commentReactionsRelations = relations(commentReactions, ({ one }) => ({
  comment: one(comments, {
    fields: [commentReactions.commentId],
    references: [comments.id],
  }),
}));

export const commentVotesRelations = relations(commentVotes, ({ one }) => ({
  comment: one(comments, {
    fields: [commentVotes.commentId],
    references: [comments.id],
  }),
}));

export const readingProgressRelations = relations(readingProgress, ({ one }) => ({
  post: one(posts, {
    fields: [readingProgress.postId],
    references: [posts.id],
  }),
  user: one(users, {
    fields: [readingProgress.userId],
    references: [users.id],
  }),
}));

export const secretProgressRelations = relations(secretProgress, ({ one }) => ({
  post: one(posts, {
    fields: [secretProgress.postId],
    references: [posts.id],
  }),
  user: one(users, {
    fields: [secretProgress.userId],
    references: [users.id],
  }),
}));

export const analyticsRelations = relations(analytics, ({ one }) => ({
  post: one(posts, {
    fields: [analytics.postId],
    references: [posts.id],
  }),
}));

export const authorStatsRelations = relations(authorStats, ({ one }) => ({
  author: one(users, {
    fields: [authorStats.authorId],
    references: [users.id],
  }),
}));

export const writingChallengesRelations = relations(writingChallenges, ({ many }) => ({
  entries: many(challengeEntries),
}));

export const challengeEntriesRelations = relations(challengeEntries, ({ one }) => ({
  challenge: one(writingChallenges, {
    fields: [challengeEntries.challengeId],
    references: [writingChallenges.id],
  }),
  user: one(users, {
    fields: [challengeEntries.userId],
    references: [users.id],
  }),
}));

export const reportedContentRelations = relations(reportedContent, ({ one }) => ({
  reporter: one(users, {
    fields: [reportedContent.reporterId],
    references: [users.id],
  }),
}));

export const authorTipsRelations = relations(authorTips, ({ one }) => ({
  author: one(users, {
    fields: [authorTips.authorId],
    references: [users.id],
  }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  user: one(users, {
    fields: [activityLogs.userId],
    references: [users.id],
  }),
}));

export const userNotificationsRelations = relations(userNotifications, ({ one }) => ({
  user: one(users, {
    fields: [userNotifications.userId],
    references: [users.id]
  }),
}));

export const userProgressRelations = relations(userProgress, ({ one }) => ({
  user: one(users, {
    fields: [userProgress.userId],
    references: [users.id],
  }),
  post: one(posts, {
    fields: [userProgress.postId],
    references: [posts.id],
  }),
}));

export const userFeedbackRelations = relations(userFeedback, ({ one }) => ({
  user: one(users, {
    fields: [userFeedback.userId],
    references: [users.id],
  }),
}));

export const userPrivacySettingsRelations = relations(userPrivacySettings, ({ one }) => ({
  user: one(users, {
    fields: [userPrivacySettings.userId],
    references: [users.id],
  }),
}));

export const userNotificationPreferencesRelations = relations(userNotificationPreferences, ({ one }) => ({
  user: one(users, {
    fields: [userNotificationPreferences.userId],
    references: [users.id],
  }),
}));

// User Privacy Settings schema and types
export const insertUserPrivacySettingsSchema = createInsertSchema(userPrivacySettings).omit({ 
  id: true, 
  updatedAt: true 
});
export type InsertUserPrivacySettings = z.infer<typeof insertUserPrivacySettingsSchema>;

export type UserPrivacySettings = typeof userPrivacySettings.$inferSelect;

// Notification Preferences schema and types
export const insertUserNotificationPreferencesSchema = createInsertSchema(userNotificationPreferences).omit({ 
  id: true,
  updatedAt: true
});
export type InsertUserNotificationPreferences = z.infer<typeof insertUserNotificationPreferencesSchema>;
export type UserNotificationPreferences = typeof userNotificationPreferences.$inferSelect;

// Theme Categories table reflecting website themes used on reader and index pages
export const themeCategories = pgTable("theme_categories", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  icon: text("icon"),
  isActive: boolean("is_active").default(true).notNull(),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull()
}, (table) => ({
  activeIdx: index("theme_category_active_idx").on(table.isActive),
  sortIdx: index("theme_category_sort_idx").on(table.sortOrder)
}));

export const insertThemeCategorySchema = createInsertSchema(themeCategories).omit({
  id: true,
  createdAt: true,
  updatedAt: true
});
export type InsertThemeCategory = z.infer<typeof insertThemeCategorySchema>;
export type ThemeCategory = typeof themeCategories.$inferSelect;

// Add missing type exports
export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Post = typeof posts.$inferSelect;
export type InsertPost = typeof posts.$inferInsert;
export type Comment = typeof comments.$inferSelect;
export type InsertComment = typeof comments.$inferInsert;
// Machine translations of site text ('ui') and stories ('post'), cached per language.
export const translations = pgTable("translations", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  lang: text("lang").notNull(),
  sourceHash: text("source_hash").notNull(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }),
  sourceText: text("source_text").notNull(),
  translatedText: text("translated_text").notNull(),
  model: text("model"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  kindLangHashIdx: unique("translations_kind_lang_hash_idx").on(table.kind, table.lang, table.sourceHash),
}));
