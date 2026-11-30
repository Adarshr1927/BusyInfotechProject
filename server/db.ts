import mongoose from "mongoose";

let connectPromise: Promise<typeof mongoose> | null = null;

export function getMongoUri(): string {
  return (
    process.env.MONGODB_URI?.trim() ||
    "mongodb://127.0.0.1:27017/grant_review"
  );
}

export async function connectDb(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  if (!connectPromise) {
    const uri = getMongoUri();
    connectPromise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 10000,
      })
      .catch((err) => {
        connectPromise = null;
        throw err;
      });
  }
  return connectPromise;
}

export async function closeDb(): Promise<void> {
  connectPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
