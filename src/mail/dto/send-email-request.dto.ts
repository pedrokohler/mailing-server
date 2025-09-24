import {
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class EmailBodyDto {
  @IsString()
  @IsNotEmpty()
  subject!: string;

  @IsOptional()
  @IsString()
  html?: string;

  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsString()
  charset?: string;
}

export class SendEmailMessageDto {
  @IsOptional()
  @IsString()
  sesAccountId?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsEmail({}, { each: true })
  to?: string[];

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  cc?: string[];

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  bcc?: string[];

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  replyTo?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => EmailBodyDto)
  template?: EmailBodyDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => EmailBodyDto)
  content?: EmailBodyDto;

  @IsOptional()
  @IsObject()
  variables?: Record<string, unknown>;
}

export class SendEmailRequestDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SendEmailMessageDto)
  messages!: SendEmailMessageDto[];
}
