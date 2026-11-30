import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { USER_ROLES } from "./types.js";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 255,
    },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true, enum: USER_ROLES },
    activeAssignmentCount: { type: Number, required: true, default: 0, min: 0 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

export type UserDoc = InferSchemaType<typeof userSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const User =
  (mongoose.models.User as mongoose.Model<UserDoc>) ||
  mongoose.model<UserDoc>("User", userSchema);
