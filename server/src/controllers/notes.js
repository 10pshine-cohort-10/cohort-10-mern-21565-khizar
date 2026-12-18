import { z } from 'zod';
import { AppError } from '../errors/app-error.js';
import { objectId, pagination } from '../repositories/validation.js';

const empty = z.strictObject({});
const positive = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number);
const listQuery = z
  .strictObject({
    page: positive.optional(),
    pageSize: positive.optional(),
  })
  .pipe(pagination);

/**
 * @param {ReturnType<typeof import('../services/notes.js').createNoteService>} notes
 * @returns {Record<'create'|'list'|'get'|'update'|'delete', import('express').RequestHandler>}
 */
export function noteController(notes) {
  return {
    async create(req, res, next) {
      try {
        const owner = ownerId(res);
        const expected = objectId.parse(req.get('X-Expected-User-Id'));
        if (expected.toLowerCase() !== owner)
          throw new AppError('ACCOUNT_CHANGED');
        const note = await notes.create(owner, req.body);
        req.log.info({ event: 'note_created' }, 'I created a note.');
        res
          .location('/api/notes/' + note.id)
          .status(201)
          .json({ note });
      } catch (error) {
        next(error);
      }
    },
    async list(req, res, next) {
      try {
        const owner = ownerId(res);
        const expected = req.get('X-Expected-User-Id');
        if (
          expected !== undefined &&
          objectId.parse(expected).toLowerCase() !== owner
        )
          throw new AppError('ACCOUNT_CHANGED');
        const result = await notes.list(owner, listQuery.parse(req.query));
        req.log.info(
          { event: 'notes_listed', count: result.items.length },
          'I listed my notes.',
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    },
    async get(req, res, next) {
      try {
        const note = await notes.get(
          ownerId(res),
          objectId.parse(req.params.id),
        );
        req.log.info({ event: 'note_read' }, 'I opened a note.');
        res.json({ note });
      } catch (error) {
        next(error);
      }
    },
    async update(req, res, next) {
      try {
        const note = await notes.update(
          ownerId(res),
          objectId.parse(req.params.id),
          req.body,
        );
        req.log.info({ event: 'note_updated' }, 'I updated a note.');
        res.json({ note });
      } catch (error) {
        next(error);
      }
    },
    async delete(req, res, next) {
      try {
        await notes.delete(ownerId(res), objectId.parse(req.params.id));
        req.log.info({ event: 'note_deleted' }, 'I deleted a note.');
        res.sendStatus(204);
      } catch (error) {
        next(error);
      }
    },
  };
}

/** @param {import('express').Response} res */
function ownerId(res) {
  if (!res.locals.user) throw new AppError('UNAUTHENTICATED');
  return res.locals.user.id;
}

/** @type {import('express').RequestHandler} */
export const validateNoteRequest = (req, _res, next) => {
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (!read || req.params.id !== undefined) empty.parse(req.query);
  if (read || req.method === 'DELETE')
    empty.parse(req.body === undefined ? {} : req.body);
  return next();
};
