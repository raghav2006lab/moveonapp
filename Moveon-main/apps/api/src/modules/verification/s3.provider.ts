import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { BadRequestException } from '@nestjs/common';
import type { StorageProvider } from './storage.provider';

export class S3Storage implements StorageProvider {
  private client = new S3Client({region:process.env.AWS_REGION});
  private bucket = process.env.S3_BUCKET!;
  async presignUpload({key,contentType,maxBytes}: {key:string;contentType:string;maxBytes:number}) {
    const {url,fields} = await createPresignedPost(this.client, {
      Bucket:this.bucket, Key:key, Expires:300,
      Fields:{ 'Content-Type':contentType,'x-amz-server-side-encryption':'AES256' },
      Conditions:[['content-length-range',1,maxBytes],{'Content-Type':contentType},{'x-amz-server-side-encryption':'AES256'}],
    });
    return {uploadUrl:url,method:'POST',fields};
  }
  async check(key:string,limits:Record<string,number>) {
    const head = await this.client.send(new HeadObjectCommand({Bucket:this.bucket,Key:key}));
    if (!head.ContentType || !Object.hasOwn(limits,head.ContentType) || !head.ContentLength || head.ContentLength>limits[head.ContentType])
      throw new BadRequestException('Invalid document');
  }
  async presignDownload(key:string) {
    return getSignedUrl(this.client,new GetObjectCommand({Bucket:this.bucket,Key:key,ResponseContentDisposition:'attachment'}),{expiresIn:60});
  }
}
