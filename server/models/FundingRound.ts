import mongoose, { Schema, type InferSchemaType } from "mongoose";

const fundingRoundSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 120 },
    description: { type: String, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

export type FundingRoundDoc = InferSchemaType<typeof fundingRoundSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const FundingRound =
  (mongoose.models.FundingRound as mongoose.Model<FundingRoundDoc>) ||
  mongoose.model<FundingRoundDoc>("FundingRound", fundingRoundSchema);
