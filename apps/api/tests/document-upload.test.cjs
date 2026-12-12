const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { Module, ValidationPipe } = require("@nestjs/common");
const { ConfigService } = require("@nestjs/config");
const { NestFactory } = require("@nestjs/core");
const { MulterModule } = require("@nestjs/platform-express");
const knex = require("knex");
const { FileRequestsUserController } = require("../dist/modules/files/file-requests.user.controller");
const { FileRequestUploadGuard } = require("../dist/modules/files/file-request-upload.guard");
const { FileRequestsService } = require("../dist/modules/files/file-requests.service");
const { documentUploadOptions } = require("../dist/modules/files/document-upload");

test("document upload permissions, cleanup, replacement and publication", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 30000
}, async () => {
  const schema = `upload_test_${process.pid}_${Date.now()}`;
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "elib-doc-upload-"));
  const admin = knex({ client: "pg", connection: process.env.TEST_DATABASE_URL });
  let db;
  let app;
  try {
    await admin.raw("create schema ??", [schema]);
    db = knex({ client: "pg", connection: process.env.TEST_DATABASE_URL, searchPath: [schema] });
    await db.migrate.latest({ directory: path.resolve(__dirname, "../migrations"), schemaName: schema });
    const config = new ConfigService({ UPLOAD_DIR: directory });
    const requests = new FileRequestsService({ db }, config, { log: async () => {} });
    const options = documentUploadOptions(config);
    const writes = [];
    const store = options.storage._handleFile.bind(options.storage);
    options.storage._handleFile = (req, file, done) => {
      writes.push(file.originalname);
      store(req, file, done);
    };

    class TestModule {}
    Module({
      imports: [MulterModule.register(options)],
      controllers: [FileRequestsUserController],
      providers: [FileRequestUploadGuard, { provide: FileRequestsService, useValue: requests }]
    })(TestModule);
    app = await NestFactory.create(TestModule, { logger: false });
    app.use((req, _res, next) => {
      req.user = { id: Number(req.headers["x-test-user"]) };
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, "127.0.0.1");

    await db("roles").insert({ id: 101, name: "test-user" });
    await db("users").insert([
      { id: 1, login: "owner", name: "Test", surname: "Owner", role_id: 101, password_hash: "unused", can_submit_files: true },
      { id: 2, login: "other", name: "Test", surname: "Other", role_id: 101, password_hash: "unused", can_submit_files: true }
    ]);
    await db("sections").insert({ id: 1 });
    await db("categories").insert({ id: 1 });
    await db("file_requests").insert({
      id: 1, section_id: 1, category_id: 1, created_by: 1, access_type: "restricted", status: "pending"
    });
    await db("file_request_translations").insert({ file_request_id: 1, lang: "ru", title: "Fixture" });
    const endpoint = `${await app.getUrl()}/user/requests/1/assets`;
    async function upload(user, lang, content) {
      const body = new FormData();
      body.set("file", new Blob([content], { type: "application/pdf" }), "document.pdf");
      body.set("lang", lang);
      const response = await fetch(endpoint, {
        method: "POST", headers: { "x-test-user": String(user) }, body, signal: AbortSignal.timeout(3000)
      });
      return { status: response.status, body: await response.json() };
    }
    assert.equal((await upload(2, "ru", "foreign request")).status, 403);
    await db("users").where({ id: 1 }).update({ can_submit_files: false });
    assert.equal((await upload(1, "ru", "submission disabled")).status, 403);
    assert.deepEqual(writes, []);
    await db("users").where({ id: 1 }).update({ can_submit_files: true });
    assert.equal((await upload(1, "invalid-language", "invalid metadata")).status, 400);
    assert.equal(writes.length, 1);
    assert.deepEqual(await fs.readdir(directory), []);

    const first = await upload(1, "ru", "first");
    assert.equal(first.status, 201);
    const initial = await db("file_request_assets").where({ id: first.body.id }).first();
    assert.equal(await fs.readFile(initial.path, "utf8"), "first");

    await assert.rejects(requests.uploadRequestAsset(1, "ru", {
      path: path.join(directory, "missing.tmp"),
      originalname: "document.pdf", mimetype: "application/pdf", size: 5
    }, { id: 1 }), { code: "ENOENT" });
    assert.equal((await db("file_request_assets").where({ id: initial.id }).first()).path, initial.path);
    assert.equal(await fs.readFile(initial.path, "utf8"), "first");

    const replacements = await Promise.all([
      upload(1, "ru", "replacement A"),
      upload(1, "ru", "replacement B")
    ]);
    assert.deepEqual(replacements.map((result) => [result.status, result.body.id]), [
      [201, initial.id], [201, initial.id]
    ]);
    const replacement = await db("file_request_assets").where({ id: initial.id }).first();
    assert.notEqual(replacement.path, initial.path);
    await assert.rejects(fs.access(initial.path), { code: "ENOENT" });
    assert.deepEqual(await fs.readdir(path.dirname(replacement.path)), [path.basename(replacement.path)]);

    const [lastUpload, approved] = await Promise.all([
      upload(1, "ru", "last replacement"),
      requests.approveRequest(1, { id: 2 })
    ]);
    assert.ok([201, 400].includes(lastUpload.status));
    const published = await db("file_items").where({ id: approved.fileItemId }).first();
    const asset = await db("file_version_assets").where({ file_version_id: published.current_version_id }).first();
    assert.match(await fs.readFile(asset.path, "utf8"), /^(replacement [AB]|last replacement)$/);
    assert.equal(await db("file_request_assets").where({ file_request_id: 1 }).first(), undefined);
    assert.equal((await db("file_requests").where({ id: 1 }).first()).status, "approved");
    const files = await fs.readdir(directory, { recursive: true });
    assert.equal(files.some((file) => file.endsWith(".tmp")), false);

    await db("file_requests").insert({
      id: 2, section_id: 1, category_id: 1, created_by: 1, access_type: "restricted",
      request_type: "update", file_item_id: published.id, status: "pending"
    });
    const nextUrl = endpoint.replace("/1/assets", "/2/assets");
    const body = new FormData();
    body.set("file", new Blob(["new version"], { type: "application/pdf" }), "document.pdf");
    body.set("lang", "ru");
    const response = await fetch(nextUrl, { method: "POST", headers: { "x-test-user": "1" }, body });
    assert.equal(response.status, 201);
    await response.json();
    assert.deepEqual(await requests.approveRequest(2, { id: 2 }), { fileItemId: published.id });
    const updated = await db("file_items").where({ id: published.id }).first();
    assert.notEqual(updated.current_version_id, published.current_version_id);
    const nextAsset = await db("file_version_assets").where({ file_version_id: updated.current_version_id }).first();
    assert.equal(await fs.readFile(nextAsset.path, "utf8"), "new version");
    assert.equal(updated.access_type, "restricted");
  } finally {
    if (app) await app.close();
    if (db) await db.destroy();
    try {
      await admin.raw("drop schema if exists ?? cascade", [schema]);
    } finally {
      await admin.destroy();
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
});
