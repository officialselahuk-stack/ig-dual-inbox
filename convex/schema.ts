import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  storyJobs: defineTable({
    accountId: v.union(v.literal("ig-1"), v.literal("ig-2")),
    videoUrl: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("processing"),
      v.literal("posted"),
      v.literal("failed")
    ),
    message: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_created", ["createdAt"])
    .index("by_status_created", ["status", "createdAt"]),
});
