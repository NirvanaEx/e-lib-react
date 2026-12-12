import { BadRequestException, CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { FileInterceptor } from "@nestjs/platform-express";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { diskStorage } from "multer";
import { catchError } from "rxjs";
import { uploadLimits } from "../../common/upload-limits";
import { decodeUploadFilename } from "../../common/utils/filename";

const logger = new Logger("DocumentUpload");
const defaultMaxSizeMb = 10;

export async function removeDocumentFile(filePath: string) {
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      logger.warn("Could not remove an upload file");
    }
  }
}

// This wraps Multer and the route, including parameter and DTO validation.
@Injectable()
export class DocumentUploadCleanup implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<{ file?: Express.Multer.File }>();
    return next.handle().pipe(catchError(async (error) => {
      if (request.file?.path) await removeDocumentFile(request.file.path);
      throw error;
    }));
  }
}

export const DocumentUpload = FileInterceptor("file");

export function documentUploadOptions(config: ConfigService) {
  const maxSizeMb = Number(config.get("MAX_UPLOAD_SIZE_MB", defaultMaxSizeMb));
  return {
    storage: diskStorage({
      destination: path.resolve(config.get("UPLOAD_DIR", "uploads")),
      filename: (_req, _file, callback) => callback(null, `${randomUUID()}.tmp`)
    }),
    limits: uploadLimits(maxSizeMb * 1024 * 1024)
  };
}

export function validateDocumentUpload(file: Express.Multer.File, config: ConfigService) {
  if (!file) throw new BadRequestException("File is required");
  const maxSizeMb = Number(config.get("MAX_UPLOAD_SIZE_MB", defaultMaxSizeMb));
  if (file.size > maxSizeMb * 1024 * 1024) throw new BadRequestException("File too large");

  const allowedExtensions = getAllowlist(config, "ALLOWED_EXTENSIONS", "pdf,txt,docx");
  const originalName = decodeUploadFilename(file.originalname);
  const extension = path.extname(originalName).slice(1).toLowerCase();
  if (allowedExtensions.length && !allowedExtensions.includes(extension)) {
    throw new BadRequestException("File extension not allowed");
  }
  const allowedMimeTypes = getAllowlist(config, "ALLOWED_MIME_TYPES", "");
  if (allowedMimeTypes.length && !allowedMimeTypes.includes((file.mimetype || "").toLowerCase())) {
    throw new BadRequestException("File type not allowed");
  }
  return originalName;
}

function getAllowlist(config: ConfigService, key: string, fallback: string) {
  return config.get<string>(key, fallback).split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
}

export async function newDocumentPath(config: ConfigService, originalName: string) {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const dateDir = path.resolve(config.get("UPLOAD_DIR", "uploads"), year, month, day);
  await fs.mkdir(dateDir, { recursive: true });
  // The original name is stored separately and still used for downloads.
  const extension = path.extname(originalName).toLowerCase();
  return path.join(dateDir, randomUUID() + (/^\.[a-z0-9]{1,16}$/.test(extension) ? extension : ""));
}
