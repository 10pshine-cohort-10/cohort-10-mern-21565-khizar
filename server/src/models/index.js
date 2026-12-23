import mongoose from 'mongoose';
import { z } from 'zod';

const options = /** @type {const} */ ({
  timestamps: true,
  strict: 'throw',
  bufferCommands: false,
  autoIndex: false,
  autoCreate: false,
  versionKey: false,
});

const userSchema = new mongoose.Schema(
  {
    displayName: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      validate: (/** @type {string} */ value) =>
        z.email().safeParse(value).success,
    },
    passwordHash: {
      type: String,
      required: true,
      maxlength: 1024,
      select: false,
    },
  },
  options,
);
userSchema.index({ email: 1 }, { unique: true, name: 'unique_user_email' });

const noteSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
      ref: 'User',
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    revision: { type: Number, required: true, default: 0 },
    contentHtml: { type: String, default: '', maxlength: 50000 },
  },
  options,
);
noteSchema.index(
  { ownerId: 1, updatedAt: -1, _id: -1 },
  { name: 'owner_recent_notes' },
);

/** @typedef {import('mongoose').InferSchemaType<typeof userSchema>} User */
/** @typedef {import('mongoose').InferSchemaType<typeof noteSchema>} Note */

/** @param {import('mongoose').Connection} connection */
export function createModels(connection) {
  return {
    User: connection.model('User', userSchema),
    Note: connection.model('Note', noteSchema),
  };
}
