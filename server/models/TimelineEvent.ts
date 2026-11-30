import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { APPLICATION_STATUSES, TIMELINE_EVENT_TYPES } from "./types.js";

const timelineEventSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "Application",
      required: true,
      index: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    eventType: {
      type: String,
      required: true,
      enum: TIMELINE_EVENT_TYPES,
    },
    oldStatus: {
      type: String,
      enum: [...APPLICATION_STATUSES, null],
      default: null,
    },
    newStatus: {
      type: String,
      enum: [...APPLICATION_STATUSES, null],
      default: null,
    },
    targetUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    comment: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

timelineEventSchema.index({ applicationId: 1, createdAt: -1 });

function rejectTimelineMutation() {
  throw new Error("timeline_events is append-only and cannot be modified or deleted.");
}

timelineEventSchema.pre("updateOne", rejectTimelineMutation);
timelineEventSchema.pre("updateMany", rejectTimelineMutation);
timelineEventSchema.pre("findOneAndUpdate", rejectTimelineMutation);
timelineEventSchema.pre("replaceOne", rejectTimelineMutation);
timelineEventSchema.pre("deleteOne", rejectTimelineMutation);
timelineEventSchema.pre("deleteMany", rejectTimelineMutation);
timelineEventSchema.pre("findOneAndDelete", rejectTimelineMutation);

timelineEventSchema.pre("save", function () {
  if (!this.isNew) {
    throw new Error("timeline_events is append-only and cannot be modified or deleted.");
  }
});

export type TimelineEventDoc = InferSchemaType<typeof timelineEventSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const TimelineEvent =
  (mongoose.models.TimelineEvent as mongoose.Model<TimelineEventDoc>) ||
  mongoose.model<TimelineEventDoc>("TimelineEvent", timelineEventSchema);
