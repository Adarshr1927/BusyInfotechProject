import mongoose, { Schema, type InferSchemaType } from "mongoose";

const conflictSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "Application",
      required: true,
    },
    reviewerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reason: { type: String, required: true, trim: true, minlength: 1 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

conflictSchema.index({ applicationId: 1, reviewerId: 1 }, { unique: true });

export type ConflictOfInterestDoc = InferSchemaType<typeof conflictSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ConflictOfInterest =
  (mongoose.models.ConflictOfInterest as mongoose.Model<ConflictOfInterestDoc>) ||
  mongoose.model<ConflictOfInterestDoc>("ConflictOfInterest", conflictSchema);
