import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ValidationError } from 'class-validator';

import { HashDataDto } from '../../x509/x509.dto';
import { createValidationPipe, formatValidationErrors, MAX_BODY_KEYS, NESTED_VALUE_MESSAGE, TOO_MANY_PROPERTIES_MESSAGE } from './validation.pipe';

const transform = (body: unknown) => createValidationPipe().transform(body, { type: 'body', metatype: HashDataDto, data: '' });

const rejectionMessage = async (body: unknown): Promise<string> => {
  const error = await transform(body).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  return ((error as BadRequestException).getResponse() as { message: string }).message;
};

const unknownKeys = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${i}`, i]));

const errorsOf = (messages: string[]): ValidationError[] => messages.map((message, i) => ({ property: `p${i}`, constraints: { c: message } }));

describe('formatValidationErrors', () => {
  it('joins messages and recurses into children', () => {
    const errors: ValidationError[] = [
      { property: 'a', constraints: { x: 'first', y: 'second' }, children: [{ property: 'b', constraints: { z: 'third' } }] },
      { property: 'c', constraints: { w: 'fourth' } },
    ];
    expect(formatValidationErrors(errors)).toBe('first; second; third; fourth');
  });

  it('reports 10 messages without a suffix', () => {
    const messages = Array.from({ length: 10 }, (_, i) => `m${i}`);
    expect(formatValidationErrors(errorsOf(messages))).toBe(messages.join('; '));
  });

  it('adds a suffix for the 11th message', () => {
    const messages = Array.from({ length: 11 }, (_, i) => `m${i}`);
    expect(formatValidationErrors(errorsOf(messages))).toBe(`${messages.slice(0, 10).join('; ')}; ...`);
  });

  it('cuts a long joined message to 1024 characters', () => {
    const result = formatValidationErrors(errorsOf(['a'.repeat(800), 'b'.repeat(800)]));
    expect(result).toHaveLength(1024);
    expect(result.endsWith('...')).toBe(true);
  });
});

describe('createValidationPipe', () => {
  it('rejects a non-object body', async () => {
    await expect(transform([])).rejects.toThrow(BadRequestException);
  });

  it('rejects a string boolean without coercion', async () => {
    expect(await rejectionMessage({ data: 'aGVsbG8=', isReturnAsBase64: 'true' })).toBe('isReturnAsBase64 must be a boolean value');
  });

  it('rejects a huge property name with a truncated message', async () => {
    const message = await rejectionMessage({ data: 'aGVsbG8=', ['a'.repeat(100_000)]: 1 });
    expect(message).toBe(`property ${'a'.repeat(64)}... should not exist`);
  });

  it('rejects many unknown properties with a bounded message', async () => {
    const message = await rejectionMessage({ data: 'aGVsbG8=', ...unknownKeys(15) });
    expect(message.startsWith('property k0 should not exist; property k1 should not exist')).toBe(true);
    expect(message.match(/should not exist/g)).toHaveLength(10);
    expect(message.endsWith('; ...')).toBe(true);
    expect(message.length).toBeLessThanOrEqual(1024);
  });

  it('validates a body with the maximum number of properties', async () => {
    const message = await rejectionMessage({ data: 'aGVsbG8=', ...unknownKeys(MAX_BODY_KEYS - 1) });
    expect(message.startsWith('property k0 should not exist')).toBe(true);
  });

  it.each<[string, unknown]>([
    ['one property over the maximum', { data: 'aGVsbG8=', ...unknownKeys(MAX_BODY_KEYS) }],
    ['80000 properties', unknownKeys(80_000)],
    ['a long array', Array.from({ length: 80_000 }, (_, i) => i)],
  ])('rejects %s before the transformer', async (_name, body) => {
    const spy = jest.spyOn(ValidationPipe.prototype, 'transform');
    expect(await rejectionMessage(body)).toBe(TOO_MANY_PROPERTIES_MESSAGE);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it.each<[string, unknown]>([
    ['a large object value', { data: unknownKeys(80_000) }],
    ['an array value', { data: ['aGVsbG8='] }],
    ['a deeply nested value', { data: JSON.parse('['.repeat(100_000) + ']'.repeat(100_000)) as unknown }],
    ['an object under an inherited member name', { data: 'aGVsbG8=', toString: {} }],
    ['an object inside an array body', [unknownKeys(80_000)]],
  ])('rejects %s before the transformer', async (_name, body) => {
    const spy = jest.spyOn(ValidationPipe.prototype, 'transform');
    expect(await rejectionMessage(body)).toBe(NESTED_VALUE_MESSAGE);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it.each(['__proto__', 'constructor', 'prototype'])('strips a nested value under %s', async (key) => {
    const body: unknown = JSON.parse(`{"data":"aGVsbG8=","${key}":{"a":{"b":1}}}`);
    await expect(transform(body)).resolves.toEqual({ data: 'aGVsbG8=' });
  });

  it('rejects a long property name containing replacement patterns literally', async () => {
    const name = '$&'.repeat(40);
    const message = await rejectionMessage({ data: 'aGVsbG8=', [name]: 1 });
    expect(message).toBe(`property ${name.slice(0, 64)}... should not exist`);
  });

  it('strips built-in member names', async () => {
    const body: unknown = JSON.parse('{"data":"aGVsbG8=","constructor":"y","hasOwnProperty":"z","__proto__":{"a":1}}');
    await expect(transform(body)).resolves.toEqual({ data: 'aGVsbG8=' });
  });

  it('rejects required fields nested under __proto__', async () => {
    const body: unknown = JSON.parse('{"__proto__":{"data":"aGVsbG8="}}');
    expect(await rejectionMessage(body)).toBe('Data is required');
  });
});
