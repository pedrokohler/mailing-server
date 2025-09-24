import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'service_accounts', timestamps: true })
export class ServiceAccountEntity {
  @Prop({ required: true, unique: true })
  accountId!: string;

  @Prop()
  displayName?: string;

  @Prop({ required: true, unique: true })
  apiKeyHash!: string;

  @Prop({ required: true })
  encryptedPayload!: string;
}

export type ServiceAccountDocument = ServiceAccountEntity & Document;

export const ServiceAccountSchema = SchemaFactory.createForClass(ServiceAccountEntity);
