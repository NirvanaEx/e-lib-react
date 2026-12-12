const assert = require("node:assert/strict");
const { test } = require("node:test");
const { gzipSync } = require("node:zlib");
const { Controller, Module, Post, Req, Res } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const pinoHttp = require("pino-http");
const { configureHttpBodyParsing } = require("../dist/common/http-body-parsing");
const { httpLogOptions } = require("../dist/common/http-logging");

test("API parses ordinary requests, rejects compressed bodies and logs no credentials", async () => {
  const entries = [];
  const log = pinoHttp(httpLogOptions, { write: (line) => entries.push(line) });
  class EchoController {
    echo(req, res) {
      res.cookie("session", "fixture-response-secret");
      return req.body;
    }
  }
  Controller()(EchoController);
  Post()(EchoController.prototype, "echo", Object.getOwnPropertyDescriptor(EchoController.prototype, "echo"));
  Req()(EchoController.prototype, "echo", 0);
  Res({ passthrough: true })(EchoController.prototype, "echo", 1);
  class TestModule {}
  Module({ controllers: [EchoController] })(TestModule);
  const app = await NestFactory.create(TestModule, { bodyParser: false, logger: false });
  try {
    app.use(log);
    configureHttpBodyParsing(app);
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    const body = JSON.stringify({ login: "example" });
    const plain = await fetch(url + "/?secret=fixture-query-secret", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "access_token=fixture-cookie-secret",
        authorization: "Bearer fixture-auth-secret"
      },
      body
    });
    assert.equal(plain.status, 201);
    assert.deepEqual(await plain.json(), { login: "example" });
    assert.match(plain.headers.get("set-cookie"), /fixture-response-secret/);

    const form = await fetch(url, { method: "POST", body: new URLSearchParams({ login: "example" }) });
    assert.equal(form.status, 201);
    assert.deepEqual(await form.json(), { login: "example" });

    const compressed = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "content-encoding": "gzip" },
      body: gzipSync(body)
    });
    assert.equal(compressed.status, 415);
    await compressed.text();

    const malformed = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"password":fixture-json-secret}'
    });
    assert.equal(malformed.status, 400);
    assert.equal((await malformed.json()).message, "Invalid request body");

    log.logger.error({ err: Object.assign(new SyntaxError("fixture-parse-secret"), {
      body: "fixture-password-secret", statusCode: 400, type: "entity.parse.failed"
    }) }, "Request body failed validation");
    const records = entries.map((line) => JSON.parse(line));
    assert.ok(records.some((record) => record.req?.method === "POST" && record.res?.statusCode === 201));
    assert.ok(records.some((record) => record.err?.type === "RequestBodyError"));
    assert.doesNotMatch(entries.join(""), /fixture-\w+-secret/);
  } finally {
    await app.close();
  }
});
