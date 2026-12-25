import { query, mutation } from "./_generated/server";
import { v } from "convex/values";

function checkSecret(provided: string) {
  const expected = process.env.CONVEX_API_SECRET;
  if (expected && provided !== expected) {
    throw new Error("Unauthorized");
  }
}

export const list = query({
  args: {
    secret: v.string(),
    account: v.optional(v.string()),
  },
  handler: async (ctx, { secret, account }) => {
    checkSecret(secret);
    const rows = await ctx.db
      .query("storyJobs")
      .withIndex("by_created")
      .order("desc")
      .take(30);
    const filtered =
      account === "ig-1" || account === "ig-2"
        ? rows.filter((r) => r.accountId === account)
        : rows;
    return filtered.map((r) => ({
      id: r._id,
      account_id: r.accountId,
      video_url: r.videoUrl,
      status: r.status,
      message: r.message,
      created_at: r.createdAt,
      updated_at: r.updatedAt,
    }));
  },
});

export const enqueue = mutation({
  args: {
    secret: v.string(),
    accountId: v.union(v.literal("ig-1"), v.literal("ig-2")),
    videoUrl: v.string(),
  },
  handler: async (ctx, { secret, accountId, videoUrl }) => {
    checkSecret(secret);
    const now = Date.now();
    const id = await ctx.db.insert("storyJobs", {
      accountId,
      videoUrl,
      status: "pending",
      message: "Waiting for worker...",
      createdAt: now,
      updatedAt: now,
    });
    return { id, account_id: accountId, video_url: videoUrl, status: "pending" };
  },
});

export const nextPending = query({
  args: { secret: v.string() },
  handler: async (ctx, { secret }) => {
    checkSecret(secret);
    const job = await ctx.db
      .query("storyJobs")
      .withIndex("by_status_created", (q) => q.eq("status", "pending"))
      .order("asc")
      .first();
    if (!job) return null;
    return {
      id: job._id,
      account_id: job.accountId,
      video_url: job.videoUrl,
      status: job.status,
    };
  },
});

export const update = mutation({
  args: {
    secret: v.string(),
    id: v.id("storyJobs"),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("posted"),
      v.literal("failed")
    ),
    message: v.string(),
  },
  handler: async (ctx, { secret, id, status, message }) => {
    checkSecret(secret);
    await ctx.db.patch(id, { status, message, updatedAt: Date.now() });
    return { id, status, message };
  },
});

export const remove = mutation({
  args: {
    secret: v.string(),
    id: v.id("storyJobs"),
  },
  handler: async (ctx, { secret, id }) => {
    checkSecret(secret);
    await ctx.db.delete(id);
    return { deleted: true };
  },
});
