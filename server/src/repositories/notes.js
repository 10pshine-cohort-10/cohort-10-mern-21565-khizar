import { AppError } from '../errors/app-error.js';
import { databaseOperation } from '../errors/database-error.js';
import { objectId, noteInput, noteUpdate, pagination } from './validation.js';

/** @param {import('../models/index.js').Note & { _id: import('mongoose').Types.ObjectId }} note */
function publicNote(note) {
  return {
    id: note._id.toString(),
    ownerId: note.ownerId.toString(),
    title: note.title,
    contentHtml: note.contentHtml,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  };
}

// The service supplies ownerId from its authenticated session, never from a request body.
/** @param {ReturnType<typeof import('../models/index.js').createModels>['Note']} Note */
export function createNoteRepository(Note) {
  return {
    /** @param {string} ownerId @param {import('zod').input<typeof noteInput>} input */
    create(ownerId, input) {
      return databaseOperation(async () =>
        publicNote(
          await Note.create({
            ...noteInput.parse(input),
            ownerId: objectId.parse(ownerId),
          }),
        ),
      );
    },
    /** @param {string} ownerId @param {import('zod').input<typeof pagination>} [options] */
    list(ownerId, options = {}) {
      return databaseOperation(async () => {
        const owner = objectId.parse(ownerId);
        const { page, pageSize } = pagination.parse(options);
        const notes = await Note.find({ ownerId: owner })
          .sort({ updatedAt: -1, _id: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize + 1)
          .exec();
        return {
          items: notes.slice(0, pageSize).map(publicNote),
          page,
          pageSize,
          hasMore: notes.length > pageSize,
        };
      });
    },
    /** @param {string} ownerId @param {string} id */
    get(ownerId, id) {
      return databaseOperation(async () => {
        const note = await Note.findOne({
          _id: objectId.parse(id),
          ownerId: objectId.parse(ownerId),
        }).exec();
        if (!note) throw new AppError('NOT_FOUND');
        return publicNote(note);
      });
    },
    /** @param {string} ownerId @param {string} id @param {import('zod').input<typeof noteUpdate>} input */
    update(ownerId, id, input) {
      return databaseOperation(async () => {
        const note = await Note.findOneAndUpdate(
          { _id: objectId.parse(id), ownerId: objectId.parse(ownerId) },
          { $set: noteUpdate.parse(input) },
          { returnDocument: 'after', runValidators: true },
        ).exec();
        if (!note) throw new AppError('NOT_FOUND');
        return publicNote(note);
      });
    },
    /** @param {string} ownerId @param {string} id */
    delete(ownerId, id) {
      return databaseOperation(async () => {
        const result = await Note.deleteOne({
          _id: objectId.parse(id),
          ownerId: objectId.parse(ownerId),
        }).exec();
        if (result.deletedCount !== 1) throw new AppError('NOT_FOUND');
      });
    },
  };
}
