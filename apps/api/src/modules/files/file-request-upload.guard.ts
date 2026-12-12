import { BadRequestException, CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { FileRequestsService } from "./file-requests.service";

@Injectable()
export class FileRequestUploadGuard implements CanActivate {
  constructor(private readonly fileRequests: FileRequestsService) {}

  async canActivate(context: ExecutionContext) {
    const { params, user } = context.switchToHttp().getRequest();
    const id = Number(params.id);
    if (!/^\d+$/.test(params.id) || id < 1 || id > 2147483647) {
      throw new BadRequestException("Invalid request id");
    }
    await this.fileRequests.assertCanUpload(id, user.id);
    return true;
  }
}
