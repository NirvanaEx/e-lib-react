import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors
} from "@nestjs/common";
import { ApiBearerAuth, ApiConsumes, ApiTags } from "@nestjs/swagger";
import { DocumentUpload, DocumentUploadCleanup } from "./document-upload";
import { FileRequestUploadGuard } from "./file-request-upload.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { Access } from "../../common/decorators/access.decorator";
import { User } from "../../common/decorators/user.decorator";
import { Lang } from "../../common/decorators/lang.decorator";
import { FileRequestsService } from "./file-requests.service";
import { CreateFileRequestDto } from "./dto/create-file-request.dto";
import { FileRequestsQueryDto } from "./dto/file-requests-query.dto";
import { UploadAssetDto } from "./dto/upload-asset.dto";
import { UpdateFileRequestDto } from "./dto/update-file-request.dto";

@ApiTags("user/requests")
@ApiBearerAuth()
@Roles("superadmin", "admin", "manager", "user")
@Controller("user/requests")
export class FileRequestsUserController {
  constructor(private readonly fileRequestsService: FileRequestsService) {}

  @Get("access-options")
  @Access("file.read")
  async accessOptions(@User() user: any) {
    return this.fileRequestsService.getAccessOptions(user);
  }

  @Get()
  @Access("file.read")
  async list(@Query() query: FileRequestsQueryDto, @User() user: any, @Lang() lang: string | null) {
    return this.fileRequestsService.listUserRequests(
      {
        page: query.page || 1,
        pageSize: query.pageSize || 20,
        status: query.status,
        scope: query.scope,
        q: query.q
      },
      user,
      lang
    );
  }

  @Post()
  @Access("file.read")
  async create(@Body() body: CreateFileRequestDto, @User() user: any) {
    return this.fileRequestsService.createRequest(body, user);
  }

  @Post("update/:id")
  @Access("file.read")
  async updateRequest(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: UpdateFileRequestDto,
    @User() user: any
  ) {
    return this.fileRequestsService.createUpdateRequest(id, body, user);
  }

  @ApiConsumes("multipart/form-data")
  @UseGuards(FileRequestUploadGuard)
  @UseInterceptors(DocumentUploadCleanup, DocumentUpload)
  @Post(":id/assets")
  @Access("file.read")
  async uploadAsset(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: UploadAssetDto,
    @UploadedFile() file: Express.Multer.File,
    @User() user: any
  ) {
    return this.fileRequestsService.uploadRequestAsset(id, body.lang, file, user);
  }

  @Post(":id/cancel")
  @Access("file.read")
  async cancel(@Param("id", ParseIntPipe) id: number, @User() user: any) {
    return this.fileRequestsService.cancelRequest(id, user);
  }
}
