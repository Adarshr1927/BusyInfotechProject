import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { APPLICATION_STATUSES, DECISION_OUTCOMES } from "./types.js";

const applicationSchema = new Schema(
  {
    organizationName: { type: String, required: true, trim: true, maxlength: 200 },
    contactEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 255,
    },
    fundingRoundId: {
      type: Schema.Types.ObjectId,
      ref: "FundingRound",
      required: true,
      index: true,
    },
    amountRequested: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    submissionDate: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    status: {
      type: String,
      required: true,
      enum: APPLICATION_STATUSES,
      default: "SUBMITTED",
      index: true,
    },
    decisionOutcome: {
      type: String,
      enum: [...DECISION_OUTCOMES, null],
      default: null,
    },
    decisionNotes: { type: String, default: null },
    decidedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null, index: true },
  },
  {
    timestamps: true,
  },
);

applicationSchema.index({ organizationName: 1, contactEmail: 1 });
applicationSchema.index({ submissionDate: -1 });

export type ApplicationDoc = InferSchemaType<typeof applicationSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const Application =
  (mongoose.models.Application as mongoose.Model<ApplicationDoc>) ||
  mongoose.model<ApplicationDoc>("Application", applicationSchema);
