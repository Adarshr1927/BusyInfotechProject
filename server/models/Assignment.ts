import mongoose, { Schema, type InferSchemaType } from "mongoose";

const assignmentSchema = new Schema(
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
      index: true,
    },
    assignedById: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    dueDate: { type: Date, required: true, index: true },
    reviewStatus: {
      type: String,
      required: true,
      enum: ["PENDING", "DRAFT", "COMPLETED"],
      default: "PENDING",
    },
    dismissedAt: { type: Date, default: null },
    dismissedForDueDate: { type: Date, default: null },
  },
  {
    timestamps: true,
  },
);

assignmentSchema.index({ applicationId: 1, reviewerId: 1 }, { unique: true });

export type AssignmentDoc = InferSchemaType<typeof assignmentSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Assignment =
  (mongoose.models.Assignment as mongoose.Model<AssignmentDoc>) ||
  mongoose.model<AssignmentDoc>("Assignment", assignmentSchema);
