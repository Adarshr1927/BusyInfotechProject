import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { REVIEW_STATUSES } from "./types.js";

const reviewSchema = new Schema(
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
    impactScore: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: { validator: Number.isInteger, message: "Impact score must be an integer 1–5." },
    },
    feasibilityScore: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: "Feasibility score must be an integer 1–5.",
      },
    },
    budgetJustificationScore: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: "Budget justification score must be an integer 1–5.",
      },
    },
    comments: { type: String, default: "" },
    status: {
      type: String,
      required: true,
      enum: REVIEW_STATUSES,
      default: "DRAFT",
    },
    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  },
);

reviewSchema.index({ applicationId: 1, reviewerId: 1 }, { unique: true });
reviewSchema.index({ applicationId: 1, status: 1 });

async function guardCompletedReviewMutation(this: mongoose.Query<unknown, unknown>) {
  const doc = await this.model.findOne(this.getFilter()).select("status").lean<{ status?: string }>();
  if (doc?.status === "COMPLETED") {
    throw new Error("Completed reviews cannot be modified or deleted.");
  }
}

reviewSchema.pre("updateOne", guardCompletedReviewMutation);
reviewSchema.pre("findOneAndUpdate", guardCompletedReviewMutation);
reviewSchema.pre("deleteOne", guardCompletedReviewMutation);
reviewSchema.pre("findOneAndDelete", guardCompletedReviewMutation);

reviewSchema.pre("save", async function () {
  if (!this.isNew) {
    const existing = await this.model("Review")
      .findById(this._id)
      .select("status")
      .lean<{ status?: string }>();
    if (existing?.status === "COMPLETED") {
      throw new Error("Completed reviews cannot be modified or deleted.");
    }
  }
});

export type ReviewDoc = InferSchemaType<typeof reviewSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Review =
  (mongoose.models.Review as mongoose.Model<ReviewDoc>) ||
  mongoose.model<ReviewDoc>("Review", reviewSchema);
