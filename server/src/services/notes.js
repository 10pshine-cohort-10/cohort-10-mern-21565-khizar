import { Parser } from 'htmlparser2';
import sanitizeHtml from 'sanitize-html';
import { noteInput, noteUpdate } from '../repositories/validation.js';

/** @param {string} html */
function clean(html) {
  return sanitizeHtml(html, {
    allowedTags: [
      'p',
      'br',
      'strong',
      'em',
      's',
      'u',
      'h2',
      'h3',
      'ul',
      'ol',
      'li',
      'blockquote',
      'pre',
      'code',
    ],
    allowedAttributes: {},
    allowedSchemes: [],
    nonTextTags: [
      'script',
      'style',
      'textarea',
      'option',
      'iframe',
      'svg',
      'math',
      'template',
    ],
    nestingLimit: 32,
  });
}

const blocks = new Set(['p', 'br', 'h2', 'h3', 'li', 'blockquote', 'pre']);

/** @param {string} html */
function preview(html) {
  let text = '';
  const parser = new Parser({
    ontext(value) {
      text += value;
    },
    onopentag(tag) {
      if (blocks.has(tag)) text += ' ';
    },
    onclosetag(tag) {
      if (blocks.has(tag)) text += ' ';
    },
  });
  parser.end(html);
  return Array.from(text.trim().replace(/\s+/gu, ' ')).slice(0, 160).join('');
}

/** @typedef {ReturnType<typeof import('../repositories/notes.js').createNoteRepository>} Notes */

/** @param {Awaited<ReturnType<Notes['get']>>} note */
function detail({ id, revision, title, contentHtml, createdAt, updatedAt }) {
  // Older records may predate the API's rich text policy.
  return {
    id,
    revision,
    title,
    contentHtml: clean(contentHtml),
    createdAt,
    updatedAt,
  };
}

/** @param {Notes} notes */
export function createNoteService(notes) {
  return {
    /** @param {string} owner @param {unknown} input */
    create(owner, input) {
      const { title, contentHtml } = noteInput.parse(input);
      return notes
        .create(owner, { title, contentHtml: clean(contentHtml) })
        .then(detail);
    },
    /** @param {string} owner @param {Parameters<Notes['list']>[1]} options */
    list(owner, options) {
      return notes.list(owner, options).then(({ items, ...page }) => ({
        ...page,
        items: items.map(
          ({ id, title, contentHtml, createdAt, updatedAt }) => ({
            id,
            title,
            preview: preview(clean(contentHtml)),
            createdAt,
            updatedAt,
          }),
        ),
      }));
    },
    /** @param {string} owner @param {string} id */
    get(owner, id) {
      return notes.get(owner, id).then(detail);
    },
    /** @param {string} owner @param {string} id @param {unknown} input */
    update(owner, id, input) {
      const changes = noteUpdate.parse(input);
      if (changes.contentHtml !== undefined)
        changes.contentHtml = clean(changes.contentHtml);
      return notes.update(owner, id, changes).then(detail);
    },
    /** @param {string} owner @param {string} id @param {string} revision */
    delete(owner, id, revision) {
      return notes.delete(owner, id, revision);
    },
  };
}
