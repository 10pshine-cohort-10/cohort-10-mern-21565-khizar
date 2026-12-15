import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from './app-error.js';

/** @param {unknown} error @returns {AppError} */
export function databaseError(error) {
  if (error instanceof AppError) return error;
  if (
    error instanceof mongoose.mongo.MongoServerError &&
    error.code === 11000
  ) {
    return new AppError('CONFLICT');
  }
  if (
    error instanceof ZodError ||
    error instanceof mongoose.Error.ValidationError ||
    error instanceof mongoose.Error.CastError ||
    error instanceof mongoose.Error.StrictModeError
  ) {
    return new AppError('VALIDATION_ERROR');
  }
  return new AppError('INTERNAL_ERROR');
}

/**
 * @template T
 * @param {() => Promise<T>} operation
 * @returns {Promise<T>}
 */
export async function databaseOperation(operation) {
  try {
    return await operation();
  } catch (error) {
    throw databaseError(error);
  }
}
