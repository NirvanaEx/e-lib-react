import { BadRequestException } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { ErrorRequestHandler } from "express";

const handleInvalidJson: ErrorRequestHandler = (error, _req, _res, next) => {
  // The underlying parser's message can include part of the submitted JSON.
  next(error?.type === "entity.parse.failed" ? new BadRequestException("Invalid request body") : error);
};

export function configureHttpBodyParsing(app: NestExpressApplication) {
  app.useBodyParser("json", { inflate: false });
  app.useBodyParser("urlencoded", { extended: true, inflate: false });
  app.use(handleInvalidJson);
}
