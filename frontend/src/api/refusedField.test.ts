import { describe, expect, it } from 'vitest';
import { ApiError } from './http-client';
import { fieldWords, refusedFieldOf } from './refusedField';

describe('refused fields', () => {
  it('reads the field of service and contract errors', () => {
    expect(refusedFieldOf({ code: 'validation_failed', details: { reason: 'endsOn' } })).toBe('endsOn');
    expect(refusedFieldOf({ code: 'invalid_request', details: { field: 'items.0.link' } })).toBe('items.0.link');
    expect(refusedFieldOf({ code: 'validation_failed', details: { reason: 'name: too long' } })).toBeUndefined();
    expect(
      refusedFieldOf({ code: 'invalid_request', details: { reason: 'request parameters are invalid' } }),
    ).toBeUndefined();
  });

  it('names the field in words', () => {
    expect(fieldWords('items.0.unitPrice')).toBe('item 1, unit price');
    expect(fieldWords('endsOn')).toBe('ends on');
    expect(fieldWords('projectItemId')).toBe('project item');
  });

  it('puts the field into the message of the API error', () => {
    const error = new ApiError(422, {
      code: 'validation_failed',
      message: 'Request validation failed',
      details: { reason: 'unitPrice' },
    });
    expect(error.message).toBe('“Unit price” was not accepted. Check this field.');
  });
});
