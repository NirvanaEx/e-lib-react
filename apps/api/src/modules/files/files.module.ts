import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { MulterModule } from "@nestjs/platform-express";
import { FilesService } from "./files.service";
import { FilesController } from "./files.controller";
import { FilesUserController } from "./files.user.controller";
import { AuditModule } from "../audit/audit.module";
import { DownloadsModule } from "../downloads/downloads.module";
import { ViewsModule } from "../views/views.module";
import { TrashCleanupService } from "./trash-cleanup.service";
import { FileRequestsService } from "./file-requests.service";
import { FileRequestsController } from "./file-requests.controller";
import { FileRequestsUserController } from "./file-requests.user.controller";
import { FileRequestUploadGuard } from "./file-request-upload.guard";
import { documentUploadOptions } from "./document-upload";

@Module({
  imports: [
    AuditModule,
    DownloadsModule,
    ViewsModule,
    MulterModule.registerAsync({ inject: [ConfigService], useFactory: documentUploadOptions })
  ],
  providers: [FilesService, FileRequestsService, TrashCleanupService, FileRequestUploadGuard],
  controllers: [FilesController, FilesUserController, FileRequestsController, FileRequestsUserController]
})
export class FilesModule {}
