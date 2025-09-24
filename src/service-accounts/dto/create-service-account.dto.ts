import {
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateSesAccountDto {
  @IsString()
  @IsNotEmpty()
  id!: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsString()
  @IsNotEmpty()
  region!: string;

  @IsString()
  @IsNotEmpty()
  accessKeyId!: string;

  @IsString()
  @IsNotEmpty()
  secretAccessKey!: string;

  @IsOptional()
  @IsString()
  configurationSetName?: string;

  @IsOptional()
  @IsString()
  defaultCharset?: string;
}

export class CreateMailSettingsDto {
  @IsOptional()
  @IsString()
  defaultFrom?: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  allowedFroms?: string[];

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsEmail({}, { each: true })
  replyTo?: string[];

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsEmail({}, { each: true })
  defaultTo?: string[];

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  defaultCc?: string[];

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  defaultBcc?: string[];
}

export class CreateServiceAccountDto {
  @IsString()
  @IsNotEmpty()
  id!: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsString()
  @IsNotEmpty()
  apiKey!: string;

  @IsString()
  @IsNotEmpty()
  defaultSesAccountId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => CreateSesAccountDto)
  sesAccounts!: CreateSesAccountDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateMailSettingsDto)
  mail?: CreateMailSettingsDto;
}
