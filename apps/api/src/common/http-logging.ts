import type { Options } from "pino-http";

export const httpLogOptions: Options = {
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url?.split("?", 1)[0],
        remoteAddress: req.remoteAddress,
        remotePort: req.remotePort
      };
    },
    res(res) {
      return { statusCode: res.statusCode };
    },
    err(error) {
      // Both the body and the parser's error text can contain submitted secrets.
      if (error?.body !== undefined) {
        return { type: "RequestBodyError", statusCode: error.statusCode };
      }
      return error;
    }
  }
};
