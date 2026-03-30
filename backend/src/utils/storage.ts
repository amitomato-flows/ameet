import fs from 'fs/promises';
import path from 'path';
import { config } from './config.js';
import { logger } from './logger.js';
import { Client as MinioClient } from 'minio';

export interface StorageAdapter {
  save(filename: string, data: Buffer): Promise<string>;
  read(filepath: string): Promise<Buffer>;
  delete(filepath: string): Promise<void>;
  getSignedUrl(filepath: string): Promise<string>;
}

class LocalStorage implements StorageAdapter {
  private basePath: string;

  constructor() {
    this.basePath = config.storage.path;
  }

  async save(filename: string, data: Buffer): Promise<string> {
    await fs.mkdir(this.basePath, { recursive: true });
    const filepath = path.join(this.basePath, filename);
    await fs.writeFile(filepath, data);
    return filepath;
  }

  async read(filepath: string): Promise<Buffer> {
    return fs.readFile(filepath);
  }

  async delete(filepath: string): Promise<void> {
    try {
      await fs.unlink(filepath);
    } catch (err) {
      logger.warn('Failed to delete file', { filepath, error: (err as Error).message });
    }
  }

  async getSignedUrl(filepath: string): Promise<string> {
    // For local storage, return relative path served by Fastify static
    return `/api/v1/audio/${path.basename(filepath)}`;
  }
}

class S3Storage implements StorageAdapter {
  private client: MinioClient;
  private bucket: string;

  constructor() {
    const { endpoint, accessKey, secretKey, bucket } = config.storage.s3;
    const url = new URL(endpoint);
    this.client = new MinioClient({
      endPoint: url.hostname,
      port: url.port ? parseInt(url.port) : undefined,
      useSSL: url.protocol === 'https:',
      accessKey,
      secretKey,
    });
    this.bucket = bucket;
  }

  async save(filename: string, data: Buffer): Promise<string> {
    await this.client.putObject(this.bucket, filename, data);
    return filename;
  }

  async read(filepath: string): Promise<Buffer> {
    const stream = await this.client.getObject(this.bucket, filepath);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async delete(filepath: string): Promise<void> {
    await this.client.removeObject(this.bucket, filepath);
  }

  async getSignedUrl(filepath: string): Promise<string> {
    return this.client.presignedGetObject(this.bucket, filepath, 3600);
  }
}

export function createStorage(): StorageAdapter {
  if (config.storage.type === 's3') {
    return new S3Storage();
  }
  return new LocalStorage();
}

export const storage = createStorage();
