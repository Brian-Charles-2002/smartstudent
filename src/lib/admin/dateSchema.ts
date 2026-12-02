import { z } from 'zod';

/**
 * Validates non-empty date strings or Date instances without z.coerce.date()'s
 * epoch coercion of null, booleans, numbers, or empty strings.
 */
export function strictDateSchema(fieldName = 'date') {
  return z.preprocess(
    (val) => {
      if (val === undefined) {
        return undefined;
      }
      if (val instanceof Date) {
        return val;
      }
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed.length === 0) {
          return null;
        }
        return new Date(trimmed);
      }
      return null;
    },
    z
      .date({
        required_error: `${fieldName} is required`,
        invalid_type_error: `Valid ${fieldName} is required`,
      })
      .refine((d) => !Number.isNaN(d.getTime()), `Valid ${fieldName} is required`)
  );
}
