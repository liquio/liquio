import { BadRequestException, Type } from '@nestjs/common';

import { createValidationPipe } from '../common/pipes/validation.pipe';
import { GetSignatureInfoDto, HashDataDto, HashToInternalSignatureDto, VerifyHashDto } from './x509.dto';

const transform = (metatype: Type<unknown>, body: object) => createValidationPipe().transform(body, { type: 'body', metatype, data: '' });

const expectPass = async (metatype: Type<unknown>, body: object) => {
  await expect(transform(metatype, body)).resolves.toEqual(body);
};

const expectReject = async (metatype: Type<unknown>, body: object, message: string) => {
  const error = await transform(metatype, body).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getResponse()).toEqual({ statusCode: 400, message, error: 'Bad Request' });
};

interface Case {
  dto: Type<unknown>;
  minimal: Record<string, unknown>;
  full: Record<string, unknown>;
  required: Record<string, string>;
  optional: string[];
  wrongType: [string, unknown, string];
}

const cases: Case[] = [
  {
    dto: GetSignatureInfoDto,
    minimal: { sign: 'c2lnbg==' },
    full: { sign: 'c2lnbg==', content: 'Y29udGVudA==' },
    required: { sign: 'Sign is required' },
    optional: ['content'],
    wrongType: ['sign', 123, 'sign must be a string'],
  },
  {
    dto: VerifyHashDto,
    minimal: { hash: 'aGFzaA==', sign: 'c2lnbg==' },
    full: { hash: 'aGFzaA==', sign: 'c2lnbg==' },
    required: { hash: 'Hash is required', sign: 'Sign is required' },
    optional: [],
    wrongType: ['sign', 123, 'sign must be a string'],
  },
  {
    dto: HashDataDto,
    minimal: { data: 'aGVsbG8=' },
    full: { data: 'aGVsbG8=', isReturnAsBase64: true },
    required: { data: 'Data is required' },
    optional: ['isReturnAsBase64'],
    wrongType: ['isReturnAsBase64', 'true', 'isReturnAsBase64 must be a boolean value'],
  },
  {
    dto: HashToInternalSignatureDto,
    minimal: { hash: 'aGFzaA==' },
    full: { hash: 'aGFzaA==', content: 'token' },
    required: { hash: 'Hash is required' },
    optional: ['content'],
    wrongType: ['content', 123, 'content must be a string'],
  },
];

for (const { dto, minimal, full, required, optional, wrongType } of cases) {
  describe(dto.name, () => {
    it('accepts minimal and full bodies', async () => {
      await expectPass(dto, minimal);
      await expectPass(dto, full);
    });

    it('rejects a missing, null or empty required field', async () => {
      for (const [field, message] of Object.entries(required)) {
        const rest = Object.fromEntries(Object.entries(minimal).filter(([key]) => key !== field));
        await expectReject(dto, rest, message);
        await expectReject(dto, { ...minimal, [field]: null }, message);
        await expectReject(dto, { ...minimal, [field]: '' }, message);
      }
    });

    it('rejects a wrong type', async () => {
      const [field, value, message] = wrongType;
      await expectReject(dto, { ...minimal, [field]: value }, message);
    });

    it('rejects an unknown field', async () => {
      await expectReject(dto, { ...minimal, foo: 1 }, 'property foo should not exist');
    });

    it('accepts null and omitted optional fields', async () => {
      await expectPass(dto, minimal);
      for (const field of optional) {
        await expectPass(dto, { ...minimal, [field]: null });
      }
    });
  });
}

describe('VerifyHashDto with no fields', () => {
  it('rejects both missing fields', async () => {
    await expectReject(VerifyHashDto, {}, 'Hash is required; Sign is required');
  });
});
