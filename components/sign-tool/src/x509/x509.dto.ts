import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsDefined, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class GetSignatureInfoDto {
  @IsDefined({ message: 'Sign is required' })
  @IsString()
  @IsNotEmpty({ message: 'Sign is required' })
  @ApiProperty({ description: 'Base64-encoded CMS/PKCS#7 signature' })
  sign: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ description: 'Base64-encoded signed content, for detached signatures' })
  content?: string;
}

export class GetSignatureInfoSigner {
  @ApiProperty()
  commonName: string;

  @ApiPropertyOptional()
  surname?: string;

  @ApiPropertyOptional()
  givenName?: string;

  @ApiPropertyOptional()
  organizationName?: string;

  @ApiPropertyOptional()
  organizationIdentifier?: string;

  @ApiPropertyOptional()
  countryName?: string;

  @ApiPropertyOptional()
  localityName?: string;

  @ApiPropertyOptional()
  personIdentifier?: string;
}

export class GetSignatureInfoIssuer {
  @ApiProperty()
  commonName: string;

  @ApiPropertyOptional()
  organizationName?: string;

  @ApiPropertyOptional()
  organizationIdentifier?: string;

  @ApiPropertyOptional()
  countryName?: string;

  @ApiPropertyOptional()
  localityName?: string;
}

export class GetSignatureInfoResponse {
  @ApiProperty({ type: GetSignatureInfoSigner })
  subject: GetSignatureInfoSigner;

  @ApiProperty({ type: GetSignatureInfoIssuer })
  issuer: GetSignatureInfoIssuer;

  @ApiProperty()
  serial: string;

  @ApiProperty()
  signTime: string;

  @ApiPropertyOptional()
  content?: string;

  @ApiPropertyOptional()
  pem?: string;
}

export class VerifyHashDto {
  @IsDefined({ message: 'Hash is required' })
  @IsString()
  @IsNotEmpty({ message: 'Hash is required' })
  @ApiProperty({ description: 'Base64-encoded hash' })
  hash: string;

  @IsDefined({ message: 'Sign is required' })
  @IsString()
  @IsNotEmpty({ message: 'Sign is required' })
  @ApiProperty({ description: 'Base64-encoded signature' })
  sign: string;
}

export class HashDataDto {
  @IsDefined({ message: 'Data is required' })
  @IsString()
  @IsNotEmpty({ message: 'Data is required' })
  @ApiProperty({ description: 'Base64-encoded data' })
  data: string;

  @IsOptional()
  @IsBoolean()
  @ApiPropertyOptional({ description: 'Need to return data in base64' })
  isReturnAsBase64?: boolean;
}

export class HashToInternalSignatureDto {
  @IsDefined({ message: 'Hash is required' })
  @IsString()
  @IsNotEmpty({ message: 'Hash is required' })
  @ApiProperty({ description: 'Base64-encoded hash' })
  hash: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional({ description: 'Base64-encoded content' })
  content?: string;
}
