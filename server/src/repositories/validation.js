import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i);
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const userInput = z.strictObject({
  displayName: z.string().trim().min(1).max(100),
  email,
  passwordHash: z.string().min(1).max(1024),
});
export const noteInput = z.strictObject({
  title: z.string().trim().min(1).max(200),
  contentHtml: z.string().max(50000).default(''),
});
export const noteUpdate = z
  .strictObject({
    title: z.string().trim().min(1).max(200).optional(),
    contentHtml: z.string().max(50000).optional(),
  })
  .refine(
    (value) => value.title !== undefined || value.contentHtml !== undefined,
  );
export const pagination = z.strictObject({
  page: z.number().int().min(1).max(10000).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
});
