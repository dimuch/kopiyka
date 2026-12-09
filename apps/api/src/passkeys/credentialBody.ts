import { z } from 'zod';

export const Base64Url = z.string().regex(/^[A-Za-z0-9_-]*$/);

/**
 * The body of both verify routes: the browser's credential, as `@simplewebauthn/browser` sends it. Only the shape is
 * checked here, loosely, so a new browser field can't break anything; the library checks what's inside.
 */
export function credentialBody<Inner extends z.ZodRawShape>(inner: Inner) {
  return z.object({
    response: z.looseObject({
      id: Base64Url,
      rawId: Base64Url,
      type: z.literal('public-key'),
      response: z.looseObject({ clientDataJSON: Base64Url, ...inner }),
      clientExtensionResults: z.looseObject({}),
    }),
  });
}
